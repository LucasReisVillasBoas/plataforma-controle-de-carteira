'use strict';
const {createHash,timingSafeEqual,randomBytes,randomUUID}=require('node:crypto');
const {store}=require('./store.cjs');
const {sessionId}=require('./request.cjs');
const {moltrio}=require('./moltrio.cjs');
const {requestHeader,errorHeader,requestId,operation,traceFor}=require('./observability.cjs');
const {buildQueue}=require('../execucao/prototipo-faturamento/carteira.cjs');
const {demoRows,allowedDocs,sample,compare}=require('../execucao/prototipo-faturamento/demonstracao.cjs');
const {remoteQueue}=require('../execucao/prototipo-faturamento/central-galt.cjs');
const {repository,failure}=require('../execucao/prototipo-faturamento/galt-web/lib/pedidos.cjs');
const {handler:galtApi}=require('../execucao/prototipo-faturamento/galt-web/lib/http.cjs');

const digest=value=>createHash('sha256').update(value).digest('hex');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)));
const sessionAge=8*3600;
const cookie=value=>'pr03='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+(value?sessionAge:0);
function json(res,status,data){
  res.statusCode=status;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}
async function body(req){
  let value=req.body;
  if(value===undefined){
    const chunks=[];let size=0;
    for await(const chunk of req){size+=Buffer.byteLength(chunk);if(size>5000)throw failure(413,'Conteúdo excedido.');chunks.push(Buffer.from(chunk));}
    value=Buffer.concat(chunks).toString()||'{}';
  }
  if(Buffer.byteLength(typeof value==='string'?value:JSON.stringify(value))>5000)throw failure(413,'Conteúdo excedido.');
  try {return (typeof value==='string'?JSON.parse(value):value)||{};}catch{throw failure(400,'JSON inválido.');}
}
function galt(env){
  if(env.TUA_GALT_BASE_URL)return remoteQueue(env);
  const domain=env.VERCEL_ENV==='production'?env.VERCEL_PROJECT_PRODUCTION_URL:env.VERCEL_URL;
  const configured=Boolean(domain && env.TUA_CENTRAL_TOKEN?.length>=32 && env.TUA_GALT_TOKEN?.length>=32 && env.TUA_GALT_TOKEN!==env.TUA_CENTRAL_TOKEN);
  return {config:{base:domain?'https://'+domain:null,configurada:configured},async contract(row,method){
    const repo=repository(env);
    const context={empresa:row.company,subestipulante:row.sub||'',operadora:row.insurer,contrato:row.contract,produto:row.product};
    return {pedido:method==='POST'?await repo.submit(row.id,context):await repo.latest(row.id)};
  }};
}
const moltrioMessages={
  moltrio_secret_missing:'A credencial do Moltrio precisa ser configurada no Supabase.',
  moltrio_auth_rejected:'O Moltrio recusou a credencial da integração.',
  moltrio_rate_limited:'O Moltrio limitou temporariamente as consultas.',
  moltrio_http_error:'O Moltrio respondeu com erro.',
  moltrio_network:'Não foi possível conectar ao Moltrio.',
  moltrio_timeout:'A consulta ao Moltrio excedeu o tempo limite.',
  moltrio_invalid_response:'O Moltrio devolveu uma resposta fora do formato esperado.',
  moltrio_incomplete_pagination:'A consulta ao Moltrio veio incompleta ou contém duplicatas.'
};

function moltrioFailure(err,trace,message){
  const code=Object.hasOwn(moltrioMessages,err?.code)?err.code:'moltrio_unexpected';
  trace('moltrio_failed',{code,upstream_status:Number.isInteger(err?.upstreamStatus)?err.upstreamStatus:undefined});
  return Object.assign(failure(503,[moltrioMessages[code],message].filter(Boolean).join(' ')),{diagnosticCode:code});
}

async function sync(db,client,trace){
  const ticket=randomUUID();
  trace('sync_lock_requested');
  if(!await db.rpc('sync_start',{ticket})){
    trace('sync_already_running');
    return {ok:true,running:true};
  }
  trace('sync_started');
  let snapshot;
  try{snapshot=await client.snapshot(trace);}
  catch(err){
    const diagnostic=moltrioFailure(err,trace,'Falha na consulta do Moltrio. Nenhuma leitura foi substituída.');
    try{
      const completed=await db.rpc('sync_finish',{ticket,snapshot:null});
      trace('sync_failure_recorded',{completed});
    }catch{
      trace('sync_failure_record_failed');
    }
    throw diagnostic;
  }
  trace('sync_save_started');
  if(!await db.rpc('sync_finish',{ticket,snapshot}))throw failure(409,'Uma nova sincronização assumiu a fila.');
  trace('sync_saved',{contracts:snapshot.rows.length});
  return {ok:true};
}
async function queue(db,scope){
  const [snapshot,checks,attempt,reviews,docs]=await Promise.all([
    scope==='real'?db.get('snapshot'):null,scope==='real'?db.group('policy:'):{},db.get('attempt'),
    scope==='demo'?db.group('review:'):{},scope==='demo'?db.group('docs:'):{}
  ]);
  const active=attempt?.status==='running'&&Date.parse(attempt.started)>Date.now()-240000;
  const status=attempt?{started:attempt.started,status:attempt.status==='running'&&!active?'error':attempt.status}:null;
  const counts=Object.fromEntries(Object.entries(docs).map(([id,files])=>[id,files.length]));
  return buildQueue(scope,{snapshot,checks,attempt:status,reviews:new Set(Object.keys(reviews)),counts,syncing:Boolean(active)});
}
async function rowFor(db,id){
  const row=id.startsWith('D')?demoRows.find(r=>r.id===id):(await db.get('snapshot'))?.rows.find(r=>r.id===id);
  if(!row)throw failure(404,'Contrato indisponível.');
  return row;
}
async function detail(db,row,galtConfigurada){
  const [saved,review,policyCheck]=await Promise.all([db.get('docs:'+row.id),db.get('review:'+row.id),row.policy?db.get('policy:'+row.policy):null]);
  const files=(saved||[]).map(({kind,hash,at})=>({kind,hash,at}));
  const bytes=kind=>saved?.find(f=>f.kind===kind)?.bytes;
  const comparison=bytes('anterior')&&bytes('atual')?compare(Buffer.from(bytes('anterior'),'base64'),Buffer.from(bytes('atual'),'base64'),row.contract):null;
  return {row,files,review,policyCheck,comparison,galtConfigurada,collectionMode:'fixture'};
}
function createHandler({env=process.env,openStore=store,openMoltrio=moltrio,emitLog}={}){
  return async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    const url=new URL(req.url,'https://central.invalid');
    const route=url.searchParams.get('route')??url.pathname.replace(/^\/api\//,'');
    const op=operation(route);
    const id=op?requestId(req.headers[requestHeader.toLowerCase()]):null;
    const trace=op?traceFor('edge',id,op,emitLog):null;
    if(trace){
      res.setHeader(requestHeader,id);
      trace('request_started');
    }
    try {
      const method=req.method;
      if(route==='galt'||route==='pedidos')return await galtApi(route==='galt',repository,env)(req,res);
      if(route==='cron'){
        if(method!=='GET')throw failure(405,'Método indisponível.');
        if((env.CRON_SECRET||'').length<32||!same(req.headers.authorization,'Bearer '+env.CRON_SECRET))throw failure(401,'Credencial inválida.');
        return json(res,200,await sync(openStore(env),openMoltrio(env),trace));
      }
      if(!['GET','POST'].includes(method))throw failure(405,'Método indisponível.');
      if(method==='POST'&&req.headers.origin!=='https://'+req.headers.host)throw failure(403,'Origem inválida.');
      if(route==='login'&&method==='POST'){
        const db=openStore(env);
        // A Edge Function pode receber chamadas diretas. Limite as tentativas sem confiar em um IP enviado pelo cliente.
        if(!await db.rpc('login_slot',{bucket:'central-edge'}))throw failure(429,'Aguarde um minuto e tente novamente.');
        const {code}=await body(req);
        if(typeof code!=='string'||!/^\d{6}$/.test(code))throw failure(401,'Código incorreto.');
        const accepted=await db.rpc('validar_codigo',{candidato:code});
        if(accepted===null)throw failure(503,'O código da Central aguarda configuração no Supabase.');
        if(accepted!==true)throw failure(401,'Código incorreto.');
        const sid=randomBytes(32).toString('hex');
        await db.set('session:'+digest(sid),true,new Date(Date.now()+sessionAge*1000).toISOString());
        res.setHeader('Set-Cookie',cookie(sid));
        return json(res,200,{ok:true});
      }
      const sid=sessionId(req.headers.cookie);
      if(!sid)throw failure(401,'Sessão encerrada.');
      const db=openStore(env), key='session:'+digest(sid);
      if(!await db.get(key))throw failure(401,'Sessão encerrada.');
      if(route==='logout'&&method==='POST'){await db.remove(key);res.setHeader('Set-Cookie',cookie(''));return json(res,200,{ok:true});}
      if(route==='queue'&&method==='GET')return json(res,200,await queue(db,url.searchParams.get('source')==='real'?'real':'demo'));
      if(route==='sync'&&method==='POST')return json(res,200,await sync(db,openMoltrio(env),trace));
      const service=galt(env);
      if(route==='galts/config'&&method==='GET')return json(res,200,service.config);
      const match=/^contract\/([DM]\d+)(?:\/(collect|review|verify|file|galt)(?:\/(anterior|atual|boleto))?)?$/.exec(route);
      if(!match)throw failure(404,'Rota indisponível.');
      const [,id,action,kind]=match;
      const row=await rowFor(db,id);
      if(action==='galt'&&id.startsWith('M')){
        if(!service.config.configurada)throw failure(503,'A API do Galt aguarda configuração.');
        return json(res,method==='POST'?202:200,await service.contract(row,method));
      }
      if(action==='file'&&method==='GET'){
        const file=(await db.get('docs:'+id))?.find(f=>f.kind===kind);
        if(!file)throw failure(404,'Documento pendente.');
        const boleto=kind==='boleto';
        res.setHeader('Content-Type',boleto?'text/plain; charset=utf-8':'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition','attachment; filename="'+id+'-'+kind+(boleto?'.txt':'.csv')+'"');
        return res.end(Buffer.from(file.bytes,'base64'));
      }
      if(action==='collect'&&method==='POST'&&row.source==='demo'){
        const kinds=allowedDocs(row);
        if(!kinds.length)throw failure(409,'Acesso indisponível para este contrato.');
        const files=kinds.map(kind=>{const bytes=sample(row,kind);return {kind,bytes:bytes.toString('base64'),hash:digest(bytes),at:new Date().toISOString()};});
        await db.insertOnce('docs:'+id,files);
      }else if(action==='review'&&method==='POST'){
        const note=String((await body(req)).note||'').trim();
        if(!note||note.length>600||!(await detail(db,row,false)).comparison)throw failure(400,'Confira os documentos e informe a conclusão.');
        await db.set('review:'+id,{note,at:new Date().toISOString()});
      }else if(action==='verify'&&method==='POST'&&!kind&&row.policy){
        let policy;
        try{policy=await openMoltrio(env).policy(row.policy,trace);}
        catch(err){throw moltrioFailure(err,trace,'A apólice não foi atualizada.');}
        trace('policy_save_started');
        await db.set('policy:'+row.policy,policy);
        trace('policy_saved');
      }else if(action||method!=='GET')throw failure(405,'Operação indisponível.');
      return json(res,200,await detail(db,row,service.config.configurada));
    }catch(err){
      const status=err.status||503;
      if(trace){
        const code=err.diagnosticCode||(status>=500?'central_backend_error':'central_request_rejected');
        trace('request_failed',{http_status:status,code});
        res.setHeader(errorHeader,code);
      }
      return json(res,status,{error:err.status?err.message:'Serviço indisponível. Confira a configuração do backend.'});
    }
  };
}
module.exports={createHandler};
