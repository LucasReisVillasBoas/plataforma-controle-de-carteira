const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('Vigências, fatura agrupada, cobertura e encerramento preservam a executora e o isolamento', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz);`);
    const dir = join(__dirname,'../../supabase/migrations');
    for (const name of readdirSync(dir).filter(name=>name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(join(dir,name),'utf8'));
    }
    const [supervisor,first,second,third,limited,team,otherTeam] = Array.from({length:7},()=>randomUUID());
    for (const [index,id] of [supervisor,first,second,third,limited].entries()) {
      await db.query('insert into auth.users(id,email) values($1,$2)',[id,'analista'+index+'@example.invalid']);
      await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','active')",[id]);
    }
    await db.query("insert into tua_private.scopes values($1,'Equipe Sul'),($2,'Equipe Norte')",[team,otherTeam]);
    for (const [person,scope,caps] of [
      [supervisor,team,['read','edit','distribute','handoff']], [supervisor,otherTeam,['read','edit','distribute','handoff']],
      [first,team,['read','edit']], [second,team,['read','edit']], [third,otherTeam,['read','edit']],
      [limited,team,['read','distribute','handoff']],
    ]) {
      for (const cap of caps) await db.query('insert into tua_private.direct_grants values($1,$2,$3)',[person,scope,cap]);
    }
    const {today,tomorrow,month} = (await db.query(`select d::text today,(d+1)::text tomorrow,
      date_trunc('month',d)::date::text as "month" from (select tua_private.carteira_today() d) t`)).rows[0];
    const call = (actor,op,args={})=>db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);
      return (await tx.query('select public.tua_carteiras($1,$2) as data',[op,args])).rows[0].data;
    });
    const write = (actor,op,args)=>call(actor,op,{requestId:randomUUID(),...args});
    const deny = (promise,code)=>assert.rejects(promise,e=>e.code===code);
    const rows=[1,2,3].map(n=>({cnpj:'00000000000191',company:'Empresa de teste',insurer:'Operadora de teste',
      branch:'Saúde',number:'Contrato '+n,subsidiary:'01',lives:5,livesDate:today,ownerId:first,contractStatus:'active'}));
    const imp = await call(supervisor,'import.preview',{scopeId:team,rows});
    assert.deepEqual(imp.issues,[]);
    await write(supervisor,'import.apply',{scopeId:team,rows,token:imp.token});
    const ws = actor=>call(actor,'workspace');
    const [one,two,three] = (await ws(first)).units.map(u=>u.id);
    const invoice = (actor,id)=>ws(actor).then(data=>data.invoices.find(i=>i.id===id));
    const dist = (ids,owner,scope=team,when=today)=>({unitIds:ids,ownerId:owner,scopeId:scope,effectiveDate:when,reason:'Carga de teste'});
    async function move(data) {
      const preview = await call(supervisor,'distribution.preview',data);
      await write(supervisor,'distribution.apply',{...data,token:preview.token});
      return preview;
    }
    const create = (ids,key)=>write(first,'invoice.create',{unitIds:ids,competence:month,billingKey:key,dueDate:tomorrow});
    const group=(await create([one,two],'GRUPO')).id;
    await deny(create([one],'grupo'),'PT409');
    const open=(await create([one],'individual')).id;
    const started=(await create([one],'extra')).id;
    const docs=[{name:'Boleto',status:'received',reference:'protocolo-1'},{name:'Demonstrativo',status:'required'}];
    const nextDue=(await db.query("select (tua_private.carteira_today()+15)::text as day")).rows[0].day;
    const help=(await write(first,'request.create',{invoiceId:started,reason:'Cobertura durante férias'})).id;
    const priorRequest=(await write(limited,'request.create',{unitId:one,reason:'Solicito avaliação da passagem para a outra equipe'})).id;
    assert.ok((await call(supervisor,'request.list')).some(c=>c.id===help && c.canReview));
    assert.deepEqual(await call(third,'request.list'),[]);
    await deny(write(second,'request.close',{caseId:help,reason:'Indevido'}),'PT403');
    await deny(write(second,'request.create',{unitId:one,reason:'Sem titularidade'}),'PT403');
    const firstPreview=await call(supervisor,'distribution.preview',dist([one,two],second));
    await write(first,'invoice.update',{id:started,version:1,status:'discrepancy',pending:'Valor divergente',nextAction:'Conferir demonstrativo',documents:docs,contactName:'Equipe operadora',followUp:tomorrow,dueDate:nextDue});
    await deny(write(supervisor,'distribution.apply',{...dist([one,two],second),token:firstPreview.token}),'PT409');
    await deny(call(limited,'distribution.preview',dist([one],third,otherTeam)),'PT403');
    const impact=await move(dist([one,two],second));
    assert.equal(impact.metrics.find(p=>p.ownerId===first).after.sendsInTenDays,1);
    assert.equal(impact.metrics.find(p=>p.ownerId===first).after.dueInTenDays,0);
    assert.ok(impact.moveInvoices.includes(open) && impact.moveInvoices.includes(group) && impact.keepInvoices.includes(started));
    assert.equal(impact.metrics.find(p=>p.ownerId===second).after.units,2);
    assert.equal((await invoice(first,started)).ownerId,first);
    assert.equal((await invoice(second,started)).summaryOnly,true);
    assert.equal((await invoice(second,open)).ownerId,second);
    assert.equal((await invoice(second,group)).ownerId,second);
    assert.equal((await call(supervisor,'request.list')).find(c=>c.id===priorRequest).status,'superseded');
    const request=(await write(limited,'request.create',{unitId:one,reason:'Solicito transferência entre equipes'})).id;
    const nextMove=dist([one],third,otherTeam);
    const split=await call(supervisor,'distribution.preview',nextMove);
    await deny(write(supervisor,'distribution.apply',{...nextMove,caseId:request,token:'stale'}),'PT409');
    assert.equal((await call(supervisor,'request.list')).find(c=>c.id===request).status,'open');
    const confirmed={...nextMove,caseId:request,token:split.token,requestId:randomUUID()};
    assert.deepEqual(await call(supervisor,'distribution.apply',confirmed),await call(supervisor,'distribution.apply',confirmed));
    assert.equal((await call(supervisor,'request.list')).find(c=>c.id===request).status,'fulfilled');
    assert.deepEqual(split.partialGroups,[group]); assert.ok(split.keepInvoices.includes(group));
    assert.equal((await invoice(second,group)).ownerId,second);
    assert.equal((await invoice(third,open)).ownerId,third);
    await deny(write(limited,'invoice.handoff',{id:started,version:2,ownerId:third,scopeId:otherTeam,reason:'Transferência'}),'PT403');
    await deny(write(second,'invoice.update',{id:started,version:2,status:'checking'}),'PT403');
    await write(supervisor,'invoice.handoff',{id:started,version:2,ownerId:third,scopeId:otherTeam,reason:'Cobertura',caseId:help,returnDate:tomorrow});
    const covered=await invoice(third,started);
    assert.equal((await call(supervisor,'request.list')).find(c=>c.id===help).status,'fulfilled');
    assert.deepEqual(covered.documents,docs);
    assert.equal(covered.contactName,'Equipe operadora');
    assert.equal(covered.followUp,tomorrow);
    assert.equal(covered.returnOwnerId,first);
    assert.equal(covered.returnScopeId,team);
    assert.equal(covered.pending,'Valor divergente');
    await write(supervisor,'invoice.handoff',{id:started,version:covered.version,ownerId:first,scopeId:team,reason:'Retorno da cobertura'});
    const back=await invoice(first,started);
    assert.equal(back.returnDate,null);
    await deny(write(first,'invoice.update',{id:started,version:back.version,status:'sent',evidence:'Registro 42'}),'PT422');
    await deny(write(first,'invoice.update',{id:started,version:back.version,status:'checked'}),'PT422');
    const verified=docs.map(doc=>({...doc,status:'verified'}));
    await write(first,'invoice.update',{id:started,version:back.version,status:'checked',documents:verified});
    await deny(write(first,'invoice.update',{id:started,version:back.version+1,status:'sent'}),'PT422');
    await deny(write(first,'invoice.update',{id:started,version:back.version+1,status:'sent',evidence:'Registro de envio 42',documents:docs}),'PT422');
    await write(first,'invoice.update',{id:started,version:back.version+1,status:'sent',documents:verified,evidence:'Registro de envio 42'});
    assert.ok((await invoice(first,started)).sentAt);
    await deny(write(first,'invoice.update',{id:started,version:back.version+2,status:'checking'}),'PT409');
    const futureMonth=(await db.query("select (date_trunc('month',tua_private.carteira_today())+interval '2 months')::date::text as d")).rows[0].d;
    const earlyInvoice=(await write(first,'invoice.create',{unitIds:[three],competence:futureMonth,billingKey:'antecipada'})).id;
    const futureOpen=(await create([three],'agendada')).id;
    const futureStarted=(await create([three],'em andamento')).id;
    await write(first,'invoice.update',{id:futureStarted,version:1,status:'checking'});
    const scheduled=await move(dist([three],second,team,tomorrow));
    assert.ok(scheduled.moveInvoices.includes(futureOpen));
    assert.ok(scheduled.moveInvoices.includes(earlyInvoice));
    assert.equal((await invoice(first,earlyInvoice)).ownerId,first);
    assert.equal((await db.query('select owner_id from tua_private.carteira_invoice_assignment($1,$2)',[earlyInvoice,tomorrow])).rows[0].owner_id,second);
    const afterSchedule=(await write(supervisor,'invoice.create',{unitIds:[three],competence:futureMonth,billingKey:'após agendamento'})).id;
    assert.equal((await invoice(supervisor,afterSchedule)).ownerId,second);
    assert.ok(scheduled.keepInvoices.includes(futureStarted));
    assert.equal((await invoice(first,futureOpen)).ownerId,first);
    assert.equal((await ws(first)).units.find(u=>u.id===three).ownerId,first);
    const next=await db.query('select owner_id from tua_private.carteira_assignment($1,$2)',[three,tomorrow]);
    assert.equal(next.rows[0].owner_id,second);
    for (const [id,expected] of [[futureOpen,second],[futureStarted,first]]) {
      const forecast=await db.query('select owner_id from tua_private.carteira_invoice_assignment($1,$2)',[id,tomorrow]);
      assert.equal(forecast.rows[0].owner_id,expected);
    }
    await db.query("update public.tua_memberships set status='suspended' where user_id=$1",[first]);
    await deny(ws(first),'PT403');
    assert.equal((await invoice(supervisor,futureStarted)).needsOwner,true);
    await write(supervisor,'invoice.handoff',{id:futureStarted,version:2,ownerId:second,reason:'Cobertura de afastamento'});
    assert.equal((await invoice(second,futureStarted)).needsOwner,false);
  } finally {await db.close();}
});
