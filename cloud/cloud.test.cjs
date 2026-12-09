'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');
const {createEdge}=require('./edge.cjs');
const {createProxy}=require('./vercel-proxy.cjs');
const {moltrio}=require('./moltrio.cjs');
const {store}=require('./store.cjs');

test('Supabase sela as sessões, limita tentativas e publica somente cargas completas',async t=>{
  const sql=new PGlite({extensions:{pgcrypto}});
  t.after(()=>sql.close());
  await sql.exec('create role anon; create role authenticated; create role service_role;');
  await sql.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261208140000_pr03_central.sql'),'utf8'));
  await sql.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261208144500_pr03_codigo_acesso.sql'),'utf8'));
  // Este transporte só simula as operações do PostgREST usadas pela Central. O estado e as RPCs executam no Postgres.
  async function rest(url,options){
    const params=url.searchParams, payload=options.body?JSON.parse(options.body):null;
    assert.equal(options.headers.apikey,'test-key');
    let rows;
    if(url.pathname.endsWith('/rpc/tua_pr03_login_slot'))rows=(await sql.query('select public.tua_pr03_login_slot($1) as result',[payload.bucket])).rows[0].result;
    else if(url.pathname.endsWith('/rpc/tua_pr03_validar_codigo'))rows=(await sql.query('select public.tua_pr03_validar_codigo($1) as result',[payload.candidato])).rows[0].result;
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
  const env={CRON_SECRET:randomUUID(),SUPABASE_SERVICE_ROLE_KEY:'test-key',SUPABASE_URL:'https://example.invalid',TUA_GALT_TOKEN:randomUUID(),TUA_CENTRAL_TOKEN:randomUUID()};
  const db=store({TUA_SUPABASE_KEY:env.SUPABASE_SERVICE_ROLE_KEY,TUA_SUPABASE_URL:env.SUPABASE_URL},rest);
  let fail=false;
  const source={async snapshot(){if(fail)throw Error();return {at:new Date().toISOString(),rows:[{id:'M77',company:'Empresa de ensaio',contract:'E77',policy:7,source:'real'}]};}};
  let cookie='';
  const logs=[];
  const emitLog=line=>logs.push(JSON.parse(line));
  const edge=createEdge({getEnv:name=>env[name],emitLog,openStore:settings=>{
    assert.equal(settings.TUA_SUPABASE_KEY,'test-key');
    return db;
  },openMoltrio:()=>source});
  const proxy=createProxy({env:{TUA_SUPABASE_URL:env.SUPABASE_URL},emitLog,fetchEdge:async(url,init)=>{
    assert.equal(url.pathname,'/functions/v1/pr03-central');
    assert.equal(init.headers.has('apikey'),false);
    assert.doesNotMatch(init.headers.get('cookie')||'',/other=/);
    const response=await edge(new Request(url,init));
    const setCookie=response.headers.get('set-cookie');
    if(setCookie)response.headers.set('set-cookie',setCookie+'; Domain=example.invalid');
    return response;
  }});
  async function run(route,method='GET',body,headers={}){
    const req={url:'/api/central?route='+route,method,body:body??'',headers:{host:'central.example',origin:'https://central.example',cookie,...headers}};
    const res={statusCode:200,headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},end(data){this.data=data;}};
    await proxy(req,res);
    return res;
  }
  assert.equal((await run('queue')).statusCode,401);
  assert.equal((await edge(new Request('https://example.invalid/functions/v1/pr03-central?route=login',{
    method:'POST',headers:{origin:'https://outro.example'},body:'{}'
  }))).status,403);
  for(const route of ['galt','pedidos']){
    const denied=await run(route,'POST',{}, {origin:undefined,authorization:'Bearer invalid'});
    assert.equal(denied.statusCode,401);
  }
  const initialCode='015743', rotatedCode='024631';
  const loginWith=code=>run('login','POST',{code});
  const setCode=code=>sql.query('update public.tua_pr03_acesso set codigo=$1 where id=1',[code]);
  assert.equal((await run('login','POST',{code:initialCode},{origin:'https://outro.example'})).statusCode,403);
  assert.equal((await loginWith(initialCode)).statusCode,503);
  await setCode(initialCode);
  await assert.rejects(()=>setCode('1234'),/seis dígitos/);
  assert.equal((await sql.query('select codigo is null and length(codigo_hash)=60 as hashed from public.tua_pr03_acesso')).rows[0].hashed,true);
  assert.equal((await loginWith(rotatedCode)).statusCode,401);
  const login=await loginWith(initialCode);
  assert.equal(login.statusCode,200);
  assert.doesNotMatch(String(login.headers['set-cookie']),/\bDomain=/i);
  const [browserCookie,expiredLegacy]=login.headers['set-cookie'];
  assert.match(browserCookie,/^__Host-tua-pr03=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800$/);
  assert.match(expiredLegacy,/^pr03=; .*Max-Age=0$/);
  cookie='other=irrelevant; pr03='+'a'.repeat(64)+'; '+browserCookie.split(';')[0];
  assert.equal((await run('queue')).statusCode,200);
  await setCode(rotatedCode);
  assert.equal((await loginWith(initialCode)).statusCode,401);
  assert.equal((await loginWith(rotatedCode)).statusCode,200);
  assert.equal((await run('cron')).statusCode,401);
  assert.equal((await run('cron','GET',null,{authorization:'Bearer '+env.CRON_SECRET})).statusCode,200);
  fail=true;
  const unavailable=await run('sync','POST');
  assert.equal(unavailable.statusCode,503);
  assert.match(unavailable.data.toString(),/Falha na consulta do Moltrio/);
  const failed=logs.filter(l=>l.request_id===unavailable.headers['x-tua-request-id']);
  assert.equal(unavailable.headers['x-tua-error-code'],'moltrio_unexpected');
  assert.deepEqual(failed.map(l=>l.event),['edge_request','request_started','sync_lock_requested','sync_started','moltrio_failed','sync_failure_recorded','request_failed','edge_response']);
  assert.equal(failed.at(-1).edge_traced,true);
  const real=JSON.parse((await run('queue&source=real')).data);
  assert.equal(real.attempt.status,'error');assert.equal(real.rows[0].id,'M77');
  const docs=JSON.parse((await run('contract/D101/collect','POST')).data);
  assert.equal(docs.files.length,3);assert.ok(docs.comparison.rows.length);
  assert.deepEqual(JSON.parse((await run('contract/D101/collect','POST')).data).files,docs.files);
  assert.equal((await run('contract/D101/file/boleto')).statusCode,200);
  assert.equal(JSON.parse((await run('contract/D101/review','POST',{note:'Conferido'})).data).review.note,'Conferido');
  const logout=await run('logout','POST');
  assert.equal(logout.statusCode,200);
  assert.match(logout.headers['set-cookie'][0],/^__Host-tua-pr03=; .*Max-Age=0$/);
  assert.equal((await run('queue')).statusCode,401);
  const ticket=randomUUID();
  assert.equal(await db.rpc('sync_start',{ticket}),true);
  assert.equal(await db.rpc('sync_start',{ticket:randomUUID()}),false);
  assert.equal(await db.rpc('sync_finish',{ticket:randomUUID(),snapshot:null}),false);
  for(let i=0;i<12;i++)assert.equal(await db.rpc('login_slot',{bucket:'teste'}),true);
  assert.equal(await db.rpc('login_slot',{bucket:'teste'}),false);
  for(let i=0;i<12;i++)await db.rpc('login_slot',{bucket:'central-edge'});
  const blocked=await edge(new Request('https://example.invalid/functions/v1/pr03-central?route=login',{
    method:'POST',headers:{'x-vercel-forwarded-for':'spoofed'},body:JSON.stringify({code:rotatedCode})
  }));
  assert.equal(blocked.status,429);
  for(const role of ['anon','authenticated','service_role']){
    await sql.exec('set role '+role);
    await assert.rejects(()=>sql.query('select codigo_hash from public.tua_pr03_acesso'),/permission denied/);
    if(role==='service_role'){
      assert.equal((await sql.query('select public.tua_pr03_validar_codigo($1) as ok',[rotatedCode])).rows[0].ok,true);
    }else{
      await assert.rejects(()=>sql.query('select public.tua_pr03_validar_codigo($1)',[rotatedCode]),/permission denied/);
      await assert.rejects(()=>sql.query('select * from public.tua_pr03_state'),/permission denied/);
    }
    await sql.exec('reset role');
  }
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
  await assert.rejects(()=>client.snapshot(),{code:'moltrio_incomplete_pagination'});
});

test('Moltrio registra a etapa e distingue credencial ausente, rejeitada e resposta inválida',async()=>{
  const events=[];
  const trace=(event,fields)=>events.push({event,...fields});
  const secret='fixture-not-for-logs';
  const missing=moltrio({TUA_MOLTRIO_BASIC:' Basic '},()=>assert.fail('Consulta sem credencial'));
  await assert.rejects(()=>missing.snapshot(trace),{code:'moltrio_secret_missing'});
  for(const status of [401,403,429,503]){
    const denied=moltrio({TUA_MOLTRIO_BASIC:secret},async()=>new Response(secret,{status}));
    const code=status===429?'moltrio_rate_limited':status===503?'moltrio_http_error':'moltrio_auth_rejected';
    await assert.rejects(()=>denied.snapshot(trace),{code,upstreamStatus:status});
  }
  const invalid=moltrio({TUA_MOLTRIO_BASIC:secret},async()=>new Response(secret));
  await assert.rejects(()=>invalid.snapshot(trace),{code:'moltrio_invalid_response'});
  assert.ok(events.some(e=>e.event==='moltrio_response'&&e.page===1&&e.upstream_status===401));
  assert.doesNotMatch(JSON.stringify(events),new RegExp(secret));
});
