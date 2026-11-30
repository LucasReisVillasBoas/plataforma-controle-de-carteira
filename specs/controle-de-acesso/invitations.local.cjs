// Local PostgreSQL, real invite transactions and Edge dispatcher, simulated mail provider.
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const { PGlite } = require('@electric-sql/pglite')
const { dispatchInvite } = require('../../supabase/functions/tua-admin/invites.ts')
const migrations = join(__dirname, '../../supabase/migrations')

async function run() {
  const db = await PGlite.create()
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz);`)
    for (const name of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(join(migrations,name),'utf8'))
    }
    async function user(mail, confirmed = true) {
      const id = randomUUID()
      await db.query('insert into auth.users values($1,$2,case when $3::bool then now() end,null)',[id,mail,confirmed])
      return id
    }
    const owner = await user('titular@example.invalid')
    const other = await user('outra@example.invalid')
    const account = await user('existente@example.invalid')
    const scope = randomUUID(), profile = randomUUID()
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'owner','active')",[owner])
    await db.query("insert into tua_private.scopes(id,name) values($1,'Carteira A')",[scope])
    await db.query("insert into tua_private.profiles(id,name) values($1,'Analista')",[profile])
    await db.query("insert into tua_private.profile_actions values($1,'read')",[profile])

    let sendStatus = 200
    const deliveries = []
    function context(actor) {
      return {
        url: 'https://example.invalid', anonKey: 'public-test', serviceKey: 'private-test', authorization: '',
        redirectUrl:'http://localhost:5173/primeiro-acesso',
        async rpc(name, body, service) {
          assert.ok(['tua_invites','tua_invite_delivery'].includes(name))
          return db.transaction(async tx => {
            await tx.exec(service ? 'set local role service_role' : 'set local role authenticated')
            await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor])
            const rows = name==='tua_invites'
              ? await tx.query('select public.tua_invites($1,$2) as v',[body.p_op,JSON.stringify(body.p_args)])
              : await tx.query('select public.tua_invite_delivery($1,$2,$3,$4,$5) as v',[body.p_action,body.p_id,body.p_generation,body.p_request_id,body.p_outcome])
            return rows.rows[0].v
          })
        },
        async send(url, options) {
          const endpoint = new URL(url)
          assert.equal(endpoint.origin,'https://example.invalid')
          const destination = new URL(endpoint.searchParams.get('redirect_to'))
          assert.equal(destination.origin,'http://localhost:5173')
          assert.ok(destination.searchParams.has('convite') && destination.searchParams.has('geracao'))
          deliveries.push({path:endpoint.pathname,destination:destination.pathname,body:JSON.parse(options.body),key:options.headers.apikey})
          return new Response(null,{status:sendStatus})
        }
      }
    }
    const call = (actor,op,args={}) => dispatchInvite('invite.'+op,args,context(actor))
    const create = (mail,grants=[]) => ({email:mail,proposal:{grants},request_id:randomUUID()})
    const ref = (invite, extra={}) => ({id:invite.id,generation:invite.generation,request_id:randomUUID(),...extra})
    const denied = (promise,code) => assert.rejects(promise,e => e.code===code)
    const command = create(' NOVA@example.invalid ',[{scopeId:scope,action:'edit'}])
    await denied(call(other,'create',command),'PT403')
    await denied(call(other,'list'),'PT403')
    const invited = await call(owner,'create',command)
    assert.equal(invited.email,'nova@example.invalid')
    assert.equal(invited.status,'sent')
    assert.deepEqual(deliveries[0],{path:'/auth/v1/invite',destination:'/primeiro-acesso',body:{email:'nova@example.invalid'},key:'private-test'})
    assert.equal((await call(owner,'create',command)).id,invited.id)
    assert.equal(deliveries.length,1)
    await denied(call(owner,'create',create('nova@example.invalid')),'PT409')
    const invitee = await user('nova@example.invalid', false)
    await denied(call(invitee,'accept',ref(invited)),'PT403')
    await db.query('update auth.users set email_confirmed_at=now() where id=$1',[invitee])
    assert.deepEqual((await call(invitee,'mine')).items[0].access,[{scope:'Carteira A',actions:['edit']}])
    assert.deepEqual((await call(other,'mine')).items,[])
    await denied(call(other,'accept',ref(invited)),'PT403')
    const replacement = await call(owner,'resend',ref(invited))
    await denied(call(invitee,'accept',ref(invited)),'PT409')
    const accept = ref(replacement)
    assert.equal((await call(invitee,'accept',accept)).status,'accepted')
    assert.equal((await call(invitee,'accept',accept)).status,'accepted')
    assert.equal((await call(invitee,'accept',ref(replacement))).status,'accepted')
    assert.equal((await db.query('select count(*)::int n from tua_private.direct_grants where user_id=$1',[invitee])).rows[0].n,1)
    const existing = await call(owner,'create',create('existente@example.invalid',[{scopeId:scope,profileId:profile}]))
    assert.deepEqual(deliveries.at(-1),{path:'/auth/v1/otp',destination:'/plataforma',body:{email:'existente@example.invalid',create_user:false},key:'public-test'})
    await db.query("insert into tua_private.profile_actions values($1,'export')",[profile])
    await denied(call(account,'accept',ref(existing)),'PT409')
    assert.equal((await db.query('select count(*)::int n from public.tua_memberships where user_id=$1',[account])).rows[0].n,0)
    await call(owner,'cancel',ref(existing))
    await denied(call(account,'accept',ref(existing)),'PT409')
    const exp = await call(owner,'create',create('existente@example.invalid'))
    await db.query("update tua_private.invitations set expires_at=now()-interval '1 second' where id=$1",[exp.id])
    await denied(call(account,'accept',ref(exp)),'PT409')
    assert.equal((await call(owner,'list',{status:'expired'})).items[0].id,exp.id)
    sendStatus=500
    const uncertain = await call(owner,'create',create('entrega@example.invalid'))
    assert.equal(uncertain.status,'uncertain')
    await denied(call(owner,'resend',ref(uncertain)),'PT409')
    await call(owner,'reconcile',ref(uncertain,{outcome:'failed'}))
    sendStatus=429
    const failed = await call(owner,'resend',ref(uncertain))
    assert.equal(failed.status,'failed')
    sendStatus=200
    const success = await call(owner,'resend',ref(failed))
    assert.equal(success.status,'sent')
    await denied(call(owner,'resend',ref(success)),'PT429')
    const pending = await call(owner,'create',create('outra@example.invalid'))
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values ('tua',$1,'member','pending')",[other])
    await db.query("update auth.users set email='outro-endereco@example.invalid' where id=$1",[other])
    await db.transaction(async tx => {
      await tx.exec('set local role authenticated')
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[owner])
      await tx.query("select public.tua_admin('user.status',$1)",[JSON.stringify({userId:other,version:1,status:'revoked',requestId:randomUUID()})])
    })
    await db.query("update auth.users set email='outra@example.invalid' where id=$1",[other])
    await denied(call(other,'accept',ref(pending)),'PT409')
    await assert.rejects(context(other).rpc('tua_invite_delivery',{p_action:'claim',p_id:pending.id,p_generation:1,p_request_id:randomUUID(),p_outcome:null}),e=>e.code==='42501')
    const activationEvents = (await db.query("select details from tua_private.events where operation='invite.accept'")).rows
    assert.equal(activationEvents.length,1)
    assert.equal(activationEvents[0].details.issuer,owner)
    assert.deepEqual(activationEvents[0].details.grants,[{scopeId:scope,action:'edit',actions:['edit']}])
    const delegate = await user('delegado@example.invalid')
    const delegatedEmail = 'analista@example.invalid'
    const analyst = await user(delegatedEmail)
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values ('tua',$1,'member','active')",[delegate])
    await db.query("insert into tua_private.mandates(user_id,emails,scopes,actions) values ($1,array[$2],array[$3::uuid],array['read'])",[delegate,delegatedEmail,scope])
    await denied(call(delegate,'create',create('fora@example.invalid')),'PT403')
    await denied(call(delegate,'create',create(delegatedEmail,[{scopeId:scope,action:'edit'}])),'PT403')
    // Same recipient, different grant ceiling. Even an authorized email cannot
    // expose a proposal that includes a single action outside the mandate.
    sendStatus=500
    const broad = await call(owner,'create',create(delegatedEmail,[{scopeId:scope,action:'read'},{scopeId:scope,action:'edit'}]))
    assert.equal(broad.status,'uncertain')
    assert.deepEqual((await call(delegate,'list')).items,[])
    for (const op of ['cancel','resend','reconcile']) await denied(call(delegate,op,ref(broad,{outcome:'sent'})),'PT403')
    await call(owner,'cancel',ref(broad))

    // Claim happens in a separate transaction. Permissions may change while queued.
    const prepared = create(delegatedEmail,[{scopeId:scope,action:'read'}])
    const queued = await context(delegate).rpc('tua_invites',{p_op:'invite.create',p_args:prepared})
    await db.query("update tua_private.mandates set actions='{}' where user_id=$1",[delegate])
    const claim = {p_action:'claim',p_id:queued.id,p_generation:queued.generation,p_request_id:prepared.request_id,p_outcome:null}
    await denied(context(delegate).rpc('tua_invite_delivery',claim,true),'PT403')
    assert.equal((await context(delegate).rpc('tua_invite_delivery',{...claim,p_generation:99},true)).claimed,false)
    await call(owner,'cancel',ref(queued))
    await db.query("update tua_private.mandates set actions=array['read'] where user_id=$1",[delegate])
    sendStatus=200
    const scoped = await call(delegate,'create',create(delegatedEmail,[{scopeId:scope,action:'read'}]))
    assert.deepEqual((await call(delegate,'list',{status:'sent'})).items.map(i=>i.id),[scoped.id])
    await db.query("update tua_private.mandates set actions='{}' where user_id=$1",[delegate])
    await denied(call(analyst,'accept',ref(scoped)),'PT403')
    await db.query("update tua_private.mandates set actions=array['read'] where user_id=$1",[delegate])
    await call(analyst,'accept',ref(scoped))
    assert.equal((await db.query('select $2::uuid=any(members) ok from tua_private.mandates where user_id=$1',[delegate,analyst])).rows[0].ok,true)
    const pendingEmail='pending-scope@example.invalid', pendingId=await user(pendingEmail)
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','pending')",[pendingId])
    await db.query("update tua_private.mandates set members=array_append(members,$2::uuid),emails=array_append(emails,$3) where user_id=$1",[delegate,pendingId,pendingEmail])
    const outside=await call(owner,'create',create(pendingEmail,[{scopeId:scope,action:'edit'}]))
    const revokePending=()=>db.transaction(async tx=>{
      await tx.exec('set local role authenticated')
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[delegate])
      await tx.query("select public.tua_admin('user.status',$1)",[JSON.stringify({userId:pendingId,version:1,status:'revoked',requestId:randomUUID()})])
    })
    await denied(revokePending(),'PT403')
    assert.equal((await db.query('select status from public.tua_memberships where user_id=$1',[pendingId])).rows[0].status,'pending')
    assert.equal((await db.query('select status from tua_private.invitations where id=$1',[outside.id])).rows[0].status,'sent')
    await call(owner,'cancel',ref(outside))
    const inside=await call(owner,'create',create(pendingEmail,[{scopeId:scope,action:'read'}]))
    await revokePending()
    assert.equal((await db.query('select status from tua_private.invitations where id=$1',[inside.id])).rows[0].status,'cancelled')
    console.log('OK: convites novos e existentes, limites, geração, idempotência, identidade confirmada, isolamento, concessões atômicas, expiração, cancelamento, revogação, delegação, falha e reconciliação de envio.')
  } finally { await db.close() }
}
run().catch(err => { console.error(err); process.exitCode=1 })

