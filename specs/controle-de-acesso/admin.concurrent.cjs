// Optional native PostgreSQL rehearsal. Requires embedded-postgres on NODE_PATH.
// The server creates its own local data directory and never uses a supplied database URL.
const assert = require('node:assert/strict');
const {mkdtempSync,readdirSync,readFileSync} = require('node:fs');
const {randomUUID,randomBytes} = require('node:crypto');
const {join,resolve} = require('node:path');
const {tmpdir} = require('node:os');
const {pathToFileURL} = require('node:url');
const {createServer} = require('node:net');

async function run() {
  const {default:Postgres} = await import(pathToFileURL(require.resolve('embedded-postgres')).href);
  const socket = createServer();
  await new Promise((ok,fail)=>socket.once('error',fail).listen(0,'127.0.0.1',ok));
  const port=socket.address().port;
  await new Promise(ok=>socket.close(ok));
  const server=new Postgres({databaseDir:mkdtempSync(join(tmpdir(),'tua-disposable-pg-')),port,user:'postgres',password:randomBytes(24).toString('hex'),persistent:false,autoRehydrateSymlinks:true,onLog:()=>{},onError:()=>{}});
  const connections=[];
  try {
    await server.initialise();
    await server.start();
    for(let i=0;i<3;i++){const client=server.getPgClient();await client.connect();connections.push(client);}
    const [db,a,b]=connections;
    await db.query(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz);
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
    const dir=resolve(__dirname,'../../supabase/migrations');
    for(const name of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()) await db.query(readFileSync(join(dir,name),'utf8'));
    const owner=randomUUID(),member=randomUUID();
    await db.query("insert into auth.users values($1,'a@example.invalid',now(),null),($2,'b@example.invalid',now(),null)",[owner,member]);
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'owner','active'),('tua',$2,'member','active')",[owner,member]);
    const rights=await db.query(`select has_function_privilege('anon','public.tua_admin(text,jsonb)','EXECUTE') as anon,
      has_function_privilege('authenticated','public.tua_invite_delivery(text,uuid,integer,uuid,text)','EXECUTE') as delivery,
      has_table_privilege('authenticated','public.tua_memberships','UPDATE') as membership_write,
      has_table_privilege('authenticated','public.tua_portfolios','UPDATE') as portfolio_write,
      has_schema_privilege('authenticated','tua_private','USAGE') as private_read`);
    assert(Object.values(rights.rows[0]).every(v=>v===false));
    for(const c of [a,b]) {
      await c.query('set role authenticated');
      await c.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
    }
    const command=(c,op,args)=>c.query('select public.tua_admin($1,$2) as data',[op,args]);
    const write=(c,id,status)=>command(c,'user.status',{requestId:id,userId:member,version:1,status});
    const contenders=await Promise.allSettled([write(a,randomUUID(),'suspended'),write(b,randomUUID(),'revoked')]);
    assert.equal(contenders.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(contenders.find(r=>r.status==='rejected').reason.code,'PT409');
    const args={name:'Carteira concorrente',requestId:randomUUID()};
    const [x,y]=await Promise.all([command(a,'scope.create',args),command(b,'scope.create',args)]);
    assert.equal(x.rows[0].data.id,y.rows[0].data.id);
    assert.equal((await db.query("select count(*)::integer as n from tua_private.events where operation='scope.create'")).rows[0].n,1);
    const candidates=[randomUUID(),randomUUID()];
    await db.query("insert into auth.users values($1,'c@example.invalid',now(),null),($2,'d@example.invalid',now(),null)",candidates);
    await db.query("insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','active'),('tua',$2,'member','active')",candidates);
    const claims=JSON.stringify({amr:[{method:'password',timestamp:Math.floor(Date.now()/1000)}]});
    for (const c of [a,b]) await c.query("select set_config('request.jwt.claims',$1,false)",[claims]);
    const proposals=await Promise.allSettled([a,b].map((c,i)=>command(c,'transfer.propose',{userId:candidates[i],requestId:randomUUID()})));
    const winner=proposals.findIndex(r=>r.status==='fulfilled');
    assert(winner>=0);
    assert.equal(proposals[1-winner].status,'rejected');
    assert.equal(proposals[1-winner].reason.code,'PT409');
    const proposalId=proposals[winner].value.rows[0].data.id;
    await b.query("select set_config('request.jwt.claim.sub',$1,false)",[candidates[winner]]);
    const verdict=await Promise.allSettled([command(a,'transfer.cancel',{id:proposalId,requestId:randomUUID()}),
      command(b,'transfer.accept',{id:proposalId,requestId:randomUUID()})]);
    assert.equal(verdict.filter(r=>r.status==='fulfilled').length,1);
    assert.equal((await db.query("select count(*)::integer as n from public.tua_memberships where management_role='owner' and status='active'")).rows[0].n,1);
    console.log('OK: PostgreSQL nativo '+(await db.query('show server_version')).rows[0].server_version+', duas conexões independentes, conflito 409, replay simultâneo sem duplicação e ACLs de navegador.');
  } finally {
    await Promise.allSettled(connections.map(c=>c.end()));
    await server.stop();
  }
}
run().catch(err=>{console.error(err.message);process.exitCode=1;});
