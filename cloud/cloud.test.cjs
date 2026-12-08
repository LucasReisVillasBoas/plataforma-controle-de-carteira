'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {createHandler}=require('./central.cjs');
const {moltrio}=require('./moltrio.cjs');
const {store}=require('./store.cjs');

test('Supabase sela as sessões, limita tentativas e publica somente cargas completas',async t=>{
  const sql=new PGlite();
  t.after(()=>sql.close());
  await sql.exec('create role anon; create role authenticated; create role service_role;');
  await sql.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261208140000_pr03_central.sql'),'utf8'));
  // Este transporte só simula as operações do PostgREST usadas pela Central. O estado e as RPCs executam no Postgres.
  async function rest(url,options){
    const params=url.searchParams, payload=options.body?JSON.parse(options.body):null;
    assert.equal(options.headers.apikey,'test-key');
    let rows;
    if(url.pathname.endsWith('/rpc/tua_pr03_login_slot'))rows=(await sql.query('select public.tua_pr03_login_slot($1) as result',[payload.bucket])).rows[0].result;
    else if(url.pathname.endsWith('/rpc/tua_pr03_sync_start'))rows=(await sql.query('select public.tua_pr03_sync_start($1) as result',[payload.ticket])).rows[0].result;
    else if(url.pathname.endsWith('/rpc/tua_pr03_sync_finish'))rows=(await sql.query('select public.tua_pr03_sync_finish($1,$2::jsonb) as result',[payload.ticket,payload.snapshot===null?null:JSON.stringify(payload.snapshot)])).rows[0].result;
    else if(options.method==='POST'){
      const duplicate=options.headers.Prefer.includes('ignore-duplicates')?'nothing':'update set value=excluded.value, expires_at=excluded.expires_at';
      await sql.query('insert into public.tua_pr03_state values($1,$2::jsonb,$3) on conflict(id) do '+duplicate,[payload.id,JSON.stringify(payload.value),payload.expires_at||null]);
    }else if(options.method==='DELETE')await sql.query('delete from public.tua_pr03_state where id=$1',[params.get('id').slice(3)]);
    else if(params.get('id').startsWith('like.'))rows=(await sql.query('select * from public.tua_pr03_state where id like $1 order by id limit $2 offset $3',[params.get('id').slice(5,-1)+'%',params.get('limit'),params.get('offset')])).rows;
    else rows=(await sql.query('select * from public.tua_pr03_state where id=$1',[params.get('id').slice(3)])).rows;
    return new Response(JSON.stringify(rows));
  }
  const env={TUA_ACCESS_CODE:'325987',CRON_SECRET:randomUUID(),TUA_SUPABASE_KEY:'test-key',TUA_SUPABASE_URL:'https://example.invalid'};
  const db=store(env,rest);
  let fail=false;
  const source={async snapshot(){if(fail)throw Error();return {at:new Date().toISOString(),rows:[{id:'M77',company:'Empresa de ensaio',contract:'E77',policy:7,source:'real'}]};}};
  let cookie='';
  async function run(route,method='GET',body,headers={}){
    const req={url:'/api/central?route='+route,method,body,headers:{host:'central.example',origin:'https://central.example',cookie,...headers}};
    const res={statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v;},end(data){this.data=data;}};
    await createHandler({env,openStore:()=>db,openMoltrio:()=>source})(req,res);
    return res;
  }
  assert.equal((await run('queue')).statusCode,401);
  assert.equal((await run('login','POST',{code:env.TUA_ACCESS_CODE},{origin:'https://outro.example'})).statusCode,403);
  const login=await run('login','POST',{code:env.TUA_ACCESS_CODE});
  assert.equal(login.statusCode,200);
  cookie=login.headers['Set-Cookie'].split(';')[0];
  assert.match(login.headers['Set-Cookie'],/Secure; HttpOnly/);
  assert.equal((await run('cron')).statusCode,401);
  assert.equal((await run('cron','GET',null,{authorization:'Bearer '+env.CRON_SECRET})).statusCode,200);
  fail=true;
  assert.equal((await run('sync','POST')).statusCode,503);
  const real=JSON.parse((await run('queue&source=real')).data);
  assert.equal(real.attempt.status,'error');assert.equal(real.rows[0].id,'M77');
  const docs=JSON.parse((await run('contract/D101/collect','POST')).data);
  assert.equal(docs.files.length,3);assert.ok(docs.comparison.rows.length);
  assert.deepEqual(JSON.parse((await run('contract/D101/collect','POST')).data).files,docs.files);
  assert.equal((await run('contract/D101/file/boleto')).statusCode,200);
  assert.equal(JSON.parse((await run('contract/D101/review','POST',{note:'Conferido'})).data).review.note,'Conferido');
  assert.equal((await run('logout','POST')).statusCode,200);
  assert.equal((await run('queue')).statusCode,401);
  const ticket=randomUUID();
  assert.equal(await db.rpc('sync_start',{ticket}),true);
  assert.equal(await db.rpc('sync_start',{ticket:randomUUID()}),false);
  assert.equal(await db.rpc('sync_finish',{ticket:randomUUID(),snapshot:null}),false);
  for(let i=0;i<12;i++)assert.equal(await db.rpc('login_slot',{bucket:'teste'}),true);
  assert.equal(await db.rpc('login_slot',{bucket:'teste'}),false);
  await sql.exec('set role anon');
  await assert.rejects(()=>sql.query('select * from public.tua_pr03_state'),/permission denied/);
});

test('Moltrio percorre todas as páginas e rejeita duplicatas',async()=>{
  let duplicate=false;
  const client=moltrio({TUA_MOLTRIO_BASIC:'test'},async(url,options)=>{
    assert.equal(url.origin,'https://tuaseguros-insurance.moltrio.com.br');
    assert.equal(options.headers.Authorization,'Basic test');
    const page=Number(url.searchParams.get('page'));
    return Response.json({contracts:[{id:duplicate?1:page}],meta:{current_page:page,total_pages:2,total_entries:2}});
  });
  assert.deepEqual((await client.snapshot()).rows.map(r=>r.id),['M1','M2']);
  duplicate=true;
  await assert.rejects(()=>client.snapshot());
});
