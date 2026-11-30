// Local PostgreSQL integration tests. No requests to Supabase and no real identities.
const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const migrations = [
  '20261130180232_tua_platform_entry.sql',
  '20261130184658_tua_admin_model.sql',
  '20261130184706_tua_admin_commands.sql',
];
test('Owner, delegated management, auditor, scoped data, suspension and ownership transfer', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role authenticated; create role anon;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb,
        email_confirmed_at timestamptz default now(),deleted_at timestamptz);`);
    for (const migration of migrations) {
      await db.exec(readFileSync(resolve(__dirname, '../../supabase/migrations', migration), 'utf8'));
    }
    const [owner, manager, auditor, member, colleague, outsider] = Array.from({ length: 6 }, () => randomUUID());
    for (const [i,id] of [owner,manager,auditor,member,colleague,outsider].entries()) {
      await db.query('insert into auth.users values ($1,$2,$3)', [id,`user${i}@example.invalid`,{ full_name: `Pessoa ${i}` }]);
      if (id !== outsider) await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,$2,'active')",
        [id,id === owner ? 'owner' : 'member']);
    }
    const as = (id, fn, recent = false) => db.transaction(async tx => {
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [
        id, JSON.stringify({ amr: [{ method:'password',timestamp: Math.floor(Date.now()/1000)-(recent ? 1 : 3600) }] }),
      ]);
      return fn(tx);
    });
    const call = (actor,op,args={},recent) => as(actor,async tx =>
      (await tx.query('select public.tua_admin($1,$2) as data',[op,args])).rows[0].data,recent);
    const write = (actor,op,args,recent) => call(actor,op,{requestId:randomUUID(),...args},recent);
    const expectCode = (promise, code) => assert.rejects(promise, error => error.code === code);
    const detail = id => call(owner,'user.get',{userId:id});
    const mutateUser = async (op, id, args, account = owner) => write(account,op,{userId:id,version:(await detail(id)).version,...args});
    assert.equal((await call(owner,'me')).capabilities.owner,true);
    assert.equal((await call(owner,'users.list',{limit:2})).total,5);
    const firstPage = await call(owner,'users.list',{limit:2});
    const secondPage = await call(owner,'users.list',{limit:2,cursor:firstPage.nextCursor});
    assert.ok(!secondPage.items.some(item => firstPage.items.some(old => item.id === old.id)));
    assert.equal((await call(owner,'users.list',{search:'Pessoa 3'})).items[0].id,member);
    await expectCode(call(outsider,'me'),'PT403');
    await expectCode(call(member,'users.list'),'PT403');
    await expectCode(call(member,'user.get',{userId:owner}),'PT404');
    const A=(await write(owner,'scope.create',{name:'A'})).id;
    const B=(await write(owner,'scope.create',{name:'B'})).id;
    const create={name:'Consulta',archived:false,actions:['read']};
    const {id:profile}=await write(owner,'profile.save',create);
    const direct={scopeId:A,action:'read'}, assigned={scopeId:A,profileId:profile};
    const readB={scopeId:B,action:'read'},editB={scopeId:B,action:'edit'};
    await mutateUser('user.grants',member,{grants:[direct,assigned,readB,editB]});
    assert.equal((await detail(member)).effective.filter(e=>e.scopeId===A).length,2);
    const impact=await call(owner,'profile.preview',{...create,id:profile,version:1,actions:['read','export']});
    assert.deepEqual(impact.affected.map(u=>u.id),[member]);
    assert.deepEqual(impact.added,['export']);
    const removePreview=await call(owner,'profile.preview',{...create,id:profile,version:1,actions:[]});
    assert.deepEqual(removePreview.affected[0].changes,[{scopeId:A,added:[],removed:[]}]); // A separate direct read survives.
    await mutateUser('user.grants',member,{grants:[direct,assigned,readB,editB]});
    const update={id:profile,version:1,...create,actions:['read','export']};
    await expectCode(write(owner,'profile.save',{...update,previewToken:impact.previewToken}),'PT409');
    const fresh=await call(owner,'profile.preview',update);
    const replay={...update,previewToken:fresh.previewToken,requestId:randomUUID()};
    await call(owner,'profile.save',replay);
    await call(owner,'profile.save',replay);
    await expectCode(write(owner,'profile.save',{...replay,requestId:randomUUID()}),'PT409');
    assert.equal((await call(member,'portfolio.export')).items[0].id,A);
    await mutateUser('user.grants',member,{grants:[direct,readB,editB]});
    assert.equal((await detail(member)).effective.filter(e=>e.scopeId===A).length,1);
    assert.deepEqual((await call(member,'portfolio.export')).items,[]);
    await write(member,'portfolio.edit',{id:B,version:1,notes:'Alterado'});
    await expectCode(write(member,'portfolio.edit',{id:A,version:1,notes:'Sem edição'}),'PT403');
    assert.deepEqual((await call(owner,'portfolio.list')).items,[]);
    const rawRows=actor=>as(actor,async tx=>(await tx.query('select * from public.tua_portfolios')).rows);
    assert.equal((await rawRows(member)).length,2);
    assert.equal((await rawRows(colleague)).length,0);
    await mutateUser('user.grants',colleague,{grants:[editB]});
    assert.deepEqual(await call(colleague,'portfolio.list'),{items:[],editableOnly:[{id:B,name:'B',version:2}]});
    assert.deepEqual((await call(colleague,'portfolio.export')).items,[]);
    assert.equal((await rawRows(colleague)).length,0);
    await write(colleague,'portfolio.edit',{id:B,version:2,notes:'Atualização somente escrita'});
    await mutateUser('user.grants',colleague,{grants:[]});
    await expectCode(as(member,tx=>tx.query('update public.tua_portfolios set notes=$1',['x'])),'42501');
    await expectCode(as(member,tx=>tx.query('select * from tua_private.direct_grants')),'42501');
    const mandate={members:[member],emails:['convidado@example.invalid'],actions:['read'],scopes:[A],auditor:false};
    await mutateUser('user.mandate',manager,{mandate});
    const directory=await call(manager,'users.list');
    assert.equal(directory.total,2);
    assert.deepEqual(new Set(directory.items.map(x=>x.id)),new Set([member,manager]));
    const toScopeB={scopeId:B,profileId:profile};
    await mutateUser('user.grants',member,{grants:[direct,assigned,toScopeB,readB,editB]});
    await mutateUser('user.mandate',auditor,{mandate:{...mandate,auditor:true,emails:[]}});
    for (const viewer of [manager,auditor]) {
      const partial=await call(viewer,'user.get',{userId:member});
      assert.deepEqual(partial.grants,[direct]);
      assert.equal(partial.canManage,false);
      assert.ok(partial.effective.length>0 && partial.effective.every(g=>g.scopeId===A && g.action==='read'));
      assert.ok(!JSON.stringify(partial).includes(profile));
      const catalog=await call(viewer,'catalog');
      assert.deepEqual(catalog.actions,['read']);
      assert.deepEqual(catalog.scopes.map(s=>s.id),[A]);
      assert.ok(!catalog.profiles.some(p=>p.id===profile));
      assert.equal((await call(viewer,'users.list',{profileId:profile})).total,0);
    }
    assert.equal((await call(owner,'users.list',{profileId:profile})).total,1);
    const oldHistory=await call(auditor,'audit.list',{userId:member});
    assert.ok(oldHistory.items.length>0);
    for (const secret of [B,'export',colleague,owner]) assert.ok(!JSON.stringify(oldHistory).includes(secret));
    await db.query('select tua_private.audit($1,$2,$3,$4)',[owner,'invite.accept',member,{
      issuer:owner,grants:[{...direct,actions:['read']},{...editB,actions:['edit']},{...assigned,actions:['read','export']}],
      status:'accepted',generation:1,
    }]);
    const accepted=(await call(auditor,'audit.list',{operation:'invite.accept'})).items[0];
    assert.deepEqual(accepted.details,{grants:[{...direct,actions:['read']}],status:'accepted',generation:1});
    assert.equal(accepted.actorId,null);
    const ownerHistory=await call(owner,'audit.list',{operation:'profile.save',userId:member});
    assert.equal(ownerHistory.items.length,1);
    assert.deepEqual(ownerHistory.items[0].details.changes,[{scopeId:A,added:['export'],removed:[]}]);
    assert.deepEqual((await call(auditor,'audit.list',{operation:'profile.save'})).items,[]);
    await mutateUser('user.mandate',auditor,{mandate:{...mandate,auditor:true,emails:[],actions:['export']}});
    const profileHistory=await call(auditor,'audit.list',{operation:'profile.save'});
    assert.deepEqual(profileHistory.items[0].details,{changes:[{scopeId:A,added:['export'],removed:[]}]});
    await expectCode(mutateUser('user.grants',member,{grants:[direct]},manager),'PT403'); // Hidden B must survive.
    await mutateUser('user.grants',member,{grants:[direct]});
    await expectCode(mutateUser('user.grants',member,{grants:[readB]},manager),'PT403');
    await mutateUser('user.grants',member,{grants:[direct]},manager);
    await mutateUser('user.mandate',auditor,{mandate:{...mandate,auditor:true,emails:[]}});
    assert.ok((await call(auditor,'audit.list')).items.every(event=>event.userId===member));
    assert.ok((await call(auditor,'audit.list')).items.length>0);
    await expectCode(mutateUser('user.grants',member,{grants:[]},auditor),'PT403');
    await mutateUser('user.mandate',member,{mandate:{...mandate,members:[colleague],emails:['restrito@example.invalid']}});
    const redacted=await call(auditor,'audit.list',{operation:'user.mandate'});
    assert.deepEqual(redacted.items[0].details,{changed:true});
    await mutateUser('user.mandate',member,{mandate:{members:[],emails:[],scopes:[],actions:[],auditor:false}});
    await mutateUser('user.status',member,{status:'suspended'},manager);
    assert.equal((await rawRows(member)).length,0);
    await expectCode(call(member,'me'),'PT403');
    await expectCode(mutateUser('user.status',member,{status:'active'},manager),'PT409');
    await mutateUser('user.status',member,{status:'active',reviewed:true},manager);
    assert.equal((await rawRows(member)).length,1);
    await mutateUser('user.status',member,{status:'revoked'});
    assert.deepEqual((await detail(member)).grants,[]);
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','pending')",[outsider]);
    await expectCode(mutateUser('user.status',outsider,{status:'active',reviewed:true}),'PT409');
    await mutateUser('user.status',outsider,{status:'revoked'});
    assert.equal((await detail(outsider)).status,'revoked');
    await expectCode(mutateUser('user.status',member,{status:'active',reviewed:true}),'PT409');
    await expectCode(mutateUser('user.status',owner,{status:'revoked'}),'PT403');
    await expectCode(write(owner,'transfer.propose',{userId:colleague}),'PT403');
    const transfer=await write(owner,'transfer.propose',{userId:colleague},true);
    await expectCode(write(owner,'transfer.accept',transfer,true),'PT403');
    await expectCode(write(owner,'transfer.propose',{userId:auditor},true),'PT409');
    await write(colleague,'transfer.accept',transfer,true);
    assert.equal((await call(colleague,'me')).role,'owner');
    assert.equal((await call(owner,'me')).role,'member');
    await expectCode(write(owner,'scope.create',{name:'C'}),'PT403');
    assert.equal((await db.query("select count(*)::int n from public.tua_memberships where management_role='owner'")).rows[0].n,1);
    const recovery=readFileSync(resolve(__dirname,'../../supabase/provisioning/recover-tua-owner.sql'),'utf8');
    for (const [key,value] of Object.entries({expected_owner:colleague,successor:owner,email:'wrong@example.invalid',reference:'LOCAL-REHEARSAL'})) {
      await db.query("select set_config($1,$2,false)",['tua.recovery_'+key,value]);
    }
    await assert.rejects(db.exec(recovery),/active confirmed member/);
    await db.exec('rollback');
    assert.equal((await call(colleague,'me')).role,'owner');
    await db.query("select set_config('tua.recovery_email','user0@example.invalid',false)");
    await db.exec(recovery);
    assert.equal((await call(owner,'me')).role,'owner');
    await expectCode(call(colleague,'me'),'PT403');
    const events=await call(owner,'audit.list',{operation:'owner.recover'});
    assert.equal(events.items.length,1);
    assert.equal(events.items[0].actorId,null);
    assert.equal(events.items[0].details.decision,'LOCAL-REHEARSAL');
    await assert.rejects(db.exec(recovery),/Expected owner changed/);
    await db.exec('rollback');
    assert.equal((await db.query("select count(*)::int n from public.tua_memberships where management_role='owner'")).rows[0].n,1);
  } finally { await db.close(); }
});

