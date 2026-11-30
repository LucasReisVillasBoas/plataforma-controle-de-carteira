const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');

test('Cadastro, carteira, documentos, relatórios e histórico respeitam as equipes e a titularidade', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role authenticated; create role anon; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz,deleted_at timestamptz);`);
    const dir = join(__dirname,'../../supabase/migrations');
    for (const name of readdirSync(dir).filter(n=>n.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(join(dir,name),'utf8'));
    }
    const [manager,alice,bia,other,auditor,external] = Array.from({length:6},randomUUID);
    for (const [index,id] of [manager,alice,bia,other,auditor].entries()) {
      await db.query('insert into auth.users(id,email) values($1,$2)',[id,'tester'+index+'@example.invalid']);
      await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','active')",[id]);
    }
    const a = randomUUID(), b = randomUUID();
    await db.query("insert into tua_private.scopes values($1,'Equipe A'),($2,'Equipe B')",[a,b]);
    for (const [id,scope,actions] of [
      [manager,a,['read','distribute','audit_portfolio','export']],[manager,b,['read','distribute']],
      [alice,a,['read','edit','export']],[bia,a,['read','edit']],[other,b,['read','edit']],
      [auditor,a,['audit_portfolio']]
    ]) {
      for (const action of actions) await db.query('insert into tua_private.direct_grants values($1,$2,$3)',[id,scope,action]);
    }
    const as = (id,fn)=>db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);
      return fn(tx);
    });
    const call = (id,op,args={})=>as(id,async tx=>
      (await tx.query('select public.tua_carteiras($1,$2) as data',[op,args])).rows[0].data);
    const deny = (promise,code)=>assert.rejects(promise,e=>e.code===code);
    const base = {cnpj:'00.000.000/0001-91',company:'Empresa de exemplo',insurer:'Exemplo Seguros',
      branch:'Saúde',number:'0009',subsidiary:'01',lives:0,livesDate:'2025-10-31',ownerId:alice,contractStatus:'active'};
    const rows = [base,{...base,ownerId:bia,subsidiary:'02'},{...base,subsidiary:'03',ownerId:null,contractStatus:'unconfirmed'}];
    const preview = arr=>call(manager,'import.preview',{scopeId:a,rows:arr});
    const good = await preview(rows);
    assert.deepEqual(good.issues,[]); assert.equal(good.count,3);
    const bad = await preview([base,{...base,subsidiary:'01'},{...base,subsidiary:'04',portalLogin:'sensitive-sentinel'},
      {...base,subsidiary:'05',ownerId:other},{...base,subsidiary:'06',livesDate:'2025-02-30'}]);
    assert.equal(bad.issues.length,4); assert.ok(!JSON.stringify(bad).includes('sensitive-sentinel'));
    await deny(call(manager,'import.apply',{scopeId:a,rows,token:bad.token,requestId:randomUUID()}),'PT409');
    assert.equal((await call(manager,'workspace')).units.length,0);
    const apply={scopeId:a,rows,token:good.token,requestId:randomUUID()};
    assert.equal((await call(manager,'import.apply',apply)).count,3);
    assert.equal((await call(manager,'import.apply',apply)).count,3);
    assert.equal((await preview(rows)).issues.length,3);
    await deny(call(alice,'import.preview',{scopeId:a,rows}),'PT403');
    await deny(call(external,'workspace'),'PT403');
    await deny(as(alice,tx=>tx.query('select * from tua_private.carteira_units')),'42501');
    const team=await call(manager,'workspace');
    assert.equal(team.units.length,3); assert.equal(team.units.filter(u=>u.needsOwner).length,1);
    assert.equal(team.units[0].number,'0009'); assert.equal(team.units[0].lives,0);
    assert.equal((await call(alice,'workspace')).units.length,1);
    assert.deepEqual((await call(alice,'export')).map(u=>u.ownerId),[alice]);
    await deny(call(bia,'export'),'PT403');
    assert.equal((await call(auditor,'workspace')).history.length,3);
    assert.equal((await call(auditor,'workspace')).units.length,0);
    const firstEvents=await call(auditor,'history.list',{limit:2});
    assert.equal(firstEvents.items.length,2);
    const lastEvents=await call(auditor,'history.list',{limit:2,beforeId:firstEvents.nextCursor});
    assert.equal(lastEvents.items.length,1);
    assert.equal(lastEvents.nextCursor,null);
    assert.ok(firstEvents.items.every(e=>e.id>lastEvents.items[0].id));
    assert.equal((await call(other,'history.list',{unitId:team.units[0].id})).items.length,0);
    await db.query("insert into tua_private.direct_grants values($1,$2,'read'),($1,$2,'read_team')",[auditor,a]);
    assert.equal((await call(auditor,'workspace')).units.length,3);
    await deny(call(auditor,'import.preview',{scopeId:a,rows:[]}), 'PT403');
    await deny(call(auditor,'export'), 'PT403');
    const active=team.units.find(u=>u.ownerId===alice);
    const correction={id:active.id,version:active.version,reason:'Conciliação do cadastro',
      contractStatus:'inactive',lives:10,livesDate:'2025-11-30',requestId:randomUUID()};
    await deny(call(alice,'unit.update',correction),'PT403');
    await call(manager,'unit.update',correction);
    await deny(call(manager,'unit.update',{...correction,requestId:randomUUID()}),'PT409');
    const change=(await call(auditor,'history.list',{unitId:active.id,limit:1})).items[0];
    assert.equal(change.changes.before.lives,0);
    assert.equal(change.changes.after.lives,10);
    assert.equal(change.changes.after.livesDate,'2025-11-30');
    assert.equal((await call(manager,'export')).find(u=>u.id===active.id).contractStatus,'inactive');

    // Fixture of an in-flight bill after a transfer: the new holder can track the
    // delivery while the old executor retains only the identification needed to send.
    const unit=team.units.find(u=>u.ownerId===alice);
    const current=await db.query('select tua_private.carteira_today()::text as value');
    const today=current.rows[0].value;
    const bill=randomUUID();
    await db.query(`insert into tua_private.carteira_invoices(id,anchor_unit_id,scope_id,owner_id,competence,
      due_date,status,pending,evidence) values($1,$2,$3,$4,date_trunc('month',$5::date)::date,$5,'checking','retida','protocolo-exemplo')`,
      [bill,unit.id,a,alice,today]);
    await db.query(`insert into tua_private.carteira_invoice_units(invoice_id,unit_id,competence)
      select id,anchor_unit_id,competence from tua_private.carteira_invoices where id=$1`,[bill]);
    await db.query('update tua_private.carteira_assignments set owner_id=$2 where unit_id=$1',[unit.id,bia]);
    const before=await call(alice,'workspace'), after=await call(bia,'workspace');
    assert.equal(before.units.length,0);
    assert.equal(before.invoices[0].evidence,'protocolo-exemplo');
    assert.equal(before.invoices[0].references[0].number,'0009');
    assert.equal(after.invoices[0].summaryOnly,true);
    assert.equal(after.invoices[0].pending,null);
    assert.equal(after.invoices[0].evidence,null);
    assert.equal((await call(other,'workspace')).invoices.length,0);
    await db.query("update public.tua_memberships set status='suspended' where user_id=$1",[alice]);
    await deny(call(alice,'workspace'),'PT403');
    assert.equal((await call(manager,'workspace')).invoices[0].needsOwner,true);

    // Exercise one full workbook-sized batch and the history boundary using
    // deliberately synthetic references, including multiple units of one CNPJ.
    const volume=Array.from({length:702},(_,i)=>({...base,number:'LOTE-'+i,ownerId:other}));
    const batch={scopeId:b,rows:volume};
    const preflight=await call(manager,'import.preview',batch);
    assert.deepEqual(preflight.issues,[]);
    assert.equal((await call(manager,'import.apply',{...batch,token:preflight.token,requestId:randomUUID()})).count,702);
    const newHolder=await call(other,'workspace');
    assert.equal(newHolder.units.length,702);
    assert.equal(newHolder.history.length,500);
    const older=await call(other,'history.list',{beforeId:newHolder.history.at(-1).id,limit:100});
    assert.equal(older.items.length,100);
    assert.equal((await call(auditor,'history.list',{unitId:newHolder.units[0].id})).items.length,0);
  } finally {
    await db.close();
  }
});
