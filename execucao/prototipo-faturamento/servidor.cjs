const {buildQueue,normalizeDue,snapshotFrom,localTime,today}=require('./carteira.cjs');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {DatabaseSync}=require('node:sqlite');
const {demoRows,labels,allowedDocs,sample,compare}=require('./demonstracao.cjs');
const {abrirNavegador}=require('./navegador.cjs');
const {remoteQueue}=require('./central-galt.cjs');

const port=Number(process.env.PR03_PORT||8764), host='127.0.0.1:'+port, origin='http://'+host;
const store=process.env.PR03_DATA || path.resolve(__dirname,'../../secrets/prototipo-pr03');
fs.mkdirSync(store,{recursive:true});
const db=new DatabaseSync(path.join(store,'prototipo.sqlite'));
const galtQueue=remoteQueue();
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, expires INTEGER);
CREATE TABLE IF NOT EXISTS docs(id TEXT,kind TEXT,hash TEXT,bytes BLOB,at TEXT,PRIMARY KEY(id,kind));
CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,note TEXT,at TEXT);`);
const get=k=>{const row=db.prepare('SELECT v FROM kv WHERE k=?').get(k);return row?JSON.parse(row.v):null;};
const put=(k,v)=>db.prepare('INSERT OR REPLACE INTO kv VALUES (?,?)').run(k,JSON.stringify(v));
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const token=()=>crypto.randomBytes(32).toString('hex');
const run=promisify(execFile);
const imported=path.join(store,'primeira-leitura.json');
function saveSnapshot(raw,at) {
  put('snapshot',snapshotFrom(raw,at));
}
if(!get('snapshot') && fs.existsSync(imported)) saveSnapshot(JSON.parse(fs.readFileSync(imported,'utf8')),fs.statSync(imported).mtime.toISOString());
let syncing=false;
async function remote(policy) {
  const args=['-NoLogo','-NoProfile','-NonInteractive','-File',path.join(__dirname,'moltrio.ps1')];
  if(policy)args.push('-Policy',String(policy));
  const {stdout}=await run('powershell.exe',args,{timeout:180000,maxBuffer:12*1024*1024,windowsHide:true});
  return JSON.parse(stdout.replace(/^\uFEFF/,'').trim());
}
async function sync(){
  if(syncing)return;
  syncing=true;const started=new Date().toISOString();put('attempt',{started,status:'running'});
  try {saveSnapshot(await remote(),new Date().toISOString());put('attempt',{started,status:'ok'});}
  catch {put('attempt',{started,status:'error'});}finally{syncing=false;}
}
if(get('attempt')?.status==='running')put('attempt',{started:get('attempt').started,status:'error'});
const timer=setInterval(()=>{const stamp=localTime.format(new Date());if(stamp.slice(11,16)>='07:00' && get('daily')!==today()){put('daily',today());void sync();}},60000);timer.unref();
const portalKey=token(), jobs=new Set();
function list(scope){
  const reviews=new Set(db.prepare('SELECT id FROM reviews').all().map(row=>row.id));
  const counts=Object.fromEntries(db.prepare('SELECT id,COUNT(*) as n FROM docs GROUP BY id').all().map(row=>[row.id,row.n]));
  return buildQueue(scope,{snapshot:get('snapshot'),checks:get('policyChecks')||{},reviews,counts,attempt:get('attempt'),syncing});
}
function detail(id){
  const d=demoRows.find(r=>r.id===id);
  const row=d||(get('snapshot')?.rows||[]).find(r=>r.id===id);
  if(!row)throw new Error('Contrato indisponível.');
  const files=db.prepare('SELECT kind,at,hash FROM docs WHERE id=? ORDER BY kind').all(id);
  let comparison=null;
  if(d && files.some(f=>f.kind==='atual') && files.some(f=>f.kind==='anterior')){
    const data=k=>Buffer.from(db.prepare('SELECT bytes FROM docs WHERE id=? AND kind=?').get(id,k).bytes);
    comparison=compare(data('anterior'),data('atual'),row.contract);
  }
  return {row,files,comparison,galtConfigurada:galtQueue.config.configurada,review:db.prepare('SELECT note,at FROM reviews WHERE id=?').get(id)||null,policyCheck:row.policy?(get('policyChecks')||{})[row.policy]||null:null};
}
function contentType(kind){return kind==='boleto'?'text/plain; charset=utf-8':'text/csv; charset=utf-8';}
function filename(contract,k){return contract+'-'+k+(k==='boleto'?'.txt':'.csv');}
async function collect(id){
  const row=demoRows.find(r=>r.id===id);
  if(!row||row.profile==='incompleto')throw Error('Acesso indisponível para este contrato.');
  if(jobs.has(id))throw Error('Coleta em andamento.');
  jobs.add(id);let browser;
  try{
    const needed=allowedDocs(row).filter(k=>!db.prepare('SELECT 1 FROM docs WHERE id=? AND kind=?').get(id,k));
    if(!needed.length)return;
    browser=await abrirNavegador();
    const context=await browser.newContext({extraHTTPHeaders:{'X-Demo-Portal':portalKey},acceptDownloads:true});
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const page=await context.newPage();
    await page.goto(origin+'/portal-demo/'+id);
    for(const kind of needed){
      const [download]=await Promise.all([page.waitForEvent('download',{timeout:12000}),page.locator('[data-kind="'+kind+'"]').click()]);
      const f=await download.path();if(!f||await download.failure())throw Error('Download interrompido.');
      const bytes=fs.readFileSync(f);
      if(download.suggestedFilename()!==filename(row.contract,kind)||!bytes.toString('utf8').includes(row.contract)||!bytes.equals(sample(row,kind)))throw Error('Arquivo divergente.');
      db.prepare('INSERT OR IGNORE INTO docs VALUES (?,?,?,?,?)').run(id,kind,digest(bytes),bytes,new Date().toISOString());
    }
  }finally{try{if(browser)await browser.close();}finally{jobs.delete(id);}}
}
async function verifyPolicy(id){
  const {row}=detail(id);if(!row.policy)throw Error('Contrato sem apólice vinculada.');
  const data=await remote(row.policy);
  const pending=data.pending.filter(x=>x.still_pending!==false).map(x=>({due:normalizeDue(x.due_date),period:x.scope_month||null})).filter(x=>x.due);
  const checks=get('policyChecks')||{};checks[row.policy]={at:new Date().toISOString(),pending};put('policyChecks',checks);
}
function send(res,status,data,type='application/json; charset=utf-8',extra={}){
  res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra});
  res.end(type.startsWith('application/json')?JSON.stringify(data):data);
}
async function body(req){
  const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>5000)throw Error('Conteúdo excedido.');chunks.push(c);}
  return JSON.parse(Buffer.concat(chunks).toString()||'{}');
}
const fileTypes={'/':'text/html; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/style.css':'text/css; charset=utf-8'};
let failures=[];
const server=http.createServer(async(req,res)=>{
  try{
    if(req.headers.host!==host&&req.headers.host!=='localhost:'+port)return send(res,403,{});
    const url=new URL(req.url,origin), p=url.pathname;
    if(req.method==='POST' && req.headers.origin!==('http://'+req.headers.host))return send(res,403,{});
    if(req.method==='GET' && Object.hasOwn(fileTypes,p))return send(res,200,fs.readFileSync(path.join(__dirname,p==='/'?'index.html':p.slice(1))),fileTypes[p],{'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"});
    const portal=p.match(/^\/portal-demo\/(D\d+)(?:\/(atual|anterior|boleto))?$/);
    if(portal&&req.method==='GET'&&req.headers['x-demo-portal']===portalKey){
      const row=demoRows.find(r=>r.id===portal[1]);if(!row)return send(res,404,{});
      const kinds=allowedDocs(row), kind=portal[2];
      if(!kind)return send(res,200,'<!doctype html><title>Portal de demonstração</title>'+kinds.map(k=>'<a data-kind="'+k+'" href="/portal-demo/'+row.id+'/'+k+'">'+labels[k]+'</a>').join(' '),'text/html; charset=utf-8');
      if(kinds.includes(kind))return send(res,200,sample(row,kind),contentType(kind),{'Content-Disposition':'attachment; filename="'+filename(row.contract,kind)+'"'});
      return send(res,404,{});
    }
    if(p==='/api/login'&&req.method==='POST'){
      failures=failures.filter(t=>t>Date.now()-60000);
      if(failures.length>=12)return send(res,429,{error:'Aguarde um minuto e tente novamente.'});
      if((await body(req)).code!=='123456'){failures.push(Date.now());return send(res,401,{error:'Código incorreto.'});}
      const sid=token();db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?,?)').run(digest(sid),Date.now()+8*3600000);
      return send(res,200,{ok:true},undefined,{'Set-Cookie':'pr03='+sid+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'});
    }
    const cookie=(req.headers.cookie||'').match(/(?:^|; )pr03=([a-f0-9]{64})(?:;|$)/);
    if(!cookie||!db.prepare('SELECT 1 FROM sessions WHERE hash=? AND expires>?').get(digest(cookie[1]),Date.now()))return send(res,401,{error:'Sessão encerrada.'});
    if(req.method==='POST'&&p==='/api/logout'){db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(cookie[1]));return send(res,200,{ok:true},undefined,{'Set-Cookie':'pr03=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict'});}
    if(req.method==='GET'&&p==='/api/queue')return send(res,200,list(url.searchParams.get('source')==='real'?'real':'demo'));
    if(req.method==='POST'&&p==='/api/sync'){void sync();return send(res,202,{ok:true});}
    if(req.method==='GET' && p==='/api/galts/config') {
      return send(res,200,galtQueue.config);
    }
    const galtRoute=p.match(/^\/api\/contract\/(M\d+)\/galt$/);
    if(galtRoute){
      const row=get('snapshot')?.rows.find(r=>r.id===galtRoute[1]);
      if(!row)return send(res,404,{error:'Contrato indisponível.'});
      if(!galtQueue.config.configurada)return send(res,503,{error:'A API do Galt aguarda configuração no backend.'});
      if(req.method==='POST'||req.method==='GET'){
        try{return send(res,req.method==='POST'?202:200,await galtQueue.contract(row,req.method));}
        catch{return send(res,503,{error:'Não foi possível consultar a API do Galt. Tente novamente.'});}
      }
      return send(res,405,{});
    }
    const target=p.match(/^\/api\/contract\/([DM]\d+)(?:\/(collect|review|verify|file)(?:\/(atual|anterior|boleto))?)?$/);
    if(!target)return send(res,404,{error:'Página indisponível.'});
    const [,id,action,kind]=target;
    if(!action&&req.method==='GET')return send(res,200,detail(id));
    if(action==='file'&&req.method==='GET'){
      const doc=db.prepare('SELECT bytes FROM docs WHERE id=? AND kind=?').get(id,kind);if(!doc)return send(res,404,{error:'Documento pendente.'});
      return send(res,200,Buffer.from(doc.bytes),contentType(kind),{'Content-Disposition':'attachment; filename="'+filename(id,kind)+'"'});
    }
    if(req.method!=='POST')return send(res,405,{});
    if(action==='collect')await collect(id);
    else if(action==='verify')await verifyPolicy(id);
    else if(action==='review'){
      const item=detail(id);if(!item.comparison)throw Error('Comparação indisponível.');
      const note=String((await body(req)).note||'').trim();
      if(!note||note.length>600)throw Error('Registre a conclusão em até 600 caracteres.');
      db.prepare('INSERT OR REPLACE INTO reviews VALUES (?,?,?)').run(id,note,new Date().toISOString());
    }else return send(res,404,{});
    send(res,200,detail(id));
  }catch{send(res,400,{error:'Não foi possível concluir. Verifique a conexão ou a situação do contrato e tente novamente.'});}
});
server.listen(port,'127.0.0.1',()=>console.log('Tua Seguros PR03 · '+origin));
