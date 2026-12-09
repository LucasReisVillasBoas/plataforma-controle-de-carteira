'use strict';
const {readBody,sessionId}=require('./request.cjs');
const {requestHeader,errorHeader,requestId,operation,traceFor}=require('./observability.cjs');

const browserCookieName='__Host-tua-pr03';

function browserCookie(name,value,maxAge){
  return name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge;
}

function loginCookie(headers){
  const upstream=headers.getSetCookie().find(cookie=>cookie.startsWith('pr03='));
  const value=upstream&&sessionId(upstream);
  const maxAge=Number(upstream?.match(/(?:^|;\s*)Max-Age=(\d+)(?:;|$)/i)?.[1]);
  if(!value||!Number.isSafeInteger(maxAge)||maxAge<=0)throw Error('Sessão do Supabase ausente.');
  // O Supabase pode anexar seu próprio Domain. O navegador deve receber um cookie do host da Central.
  return browserCookie(browserCookieName,value,maxAge);
}

function reply(res,status,data){
  res.statusCode=status;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(JSON.stringify({error:data}));
}

function createProxy({env=process.env,fetchEdge=fetch,emitLog}={}){
  return async (req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    if(!['GET','POST'].includes(req.method))return reply(res,405,'Método indisponível.');
    const incoming=new URL(req.url,'https://central.invalid');
    const route=incoming.searchParams.get('route')??incoming.pathname.replace(/^\/api\//,'');
    const op=operation(route);
    const id=op?requestId():null;
    const trace=op?traceFor('vercel',id,op,emitLog):null;
    if(trace)res.setHeader(requestHeader,id);
    try {
      const endpoint=new URL('/functions/v1/pr03-central',env.TUA_SUPABASE_URL);
      if(endpoint.protocol!=='https:')throw Error('Endereço inválido.');
      endpoint.search=incoming.search;
      endpoint.searchParams.set('route',route);
      const integration=route==='galt'||route==='pedidos';
      if(req.method==='POST'&&!integration&&req.headers.origin!=='https://'+req.headers.host)return reply(res,403,'Origem inválida.');
      const headers=new Headers();
      if(trace)headers.set(requestHeader,id);
      if(req.headers['content-type'])headers.set('content-type',req.headers['content-type']);
      if((integration||route==='cron')&&req.headers.authorization)headers.set('authorization',req.headers.authorization);
      const sid=sessionId(req.headers.cookie,browserCookieName)??sessionId(req.headers.cookie);
      if(!integration&&route!=='cron'&&sid)headers.set('cookie','pr03='+sid);
      const body=req.method==='POST'?await readBody(req):undefined;
      if(trace)trace('edge_request');
      const response=await fetchEdge(endpoint,{method:req.method,headers,body,redirect:'error',signal:AbortSignal.timeout(170000)});
      const data=Buffer.from(await response.arrayBuffer());
      if(trace){
        const upstreamCode=response.headers.get(errorHeader);
        const code=upstreamCode&&/^[a-z_]{3,48}$/.test(upstreamCode)?upstreamCode:undefined;
        if(code)res.setHeader(errorHeader,code);
        trace('edge_response',{http_status:response.status,code,edge_traced:response.headers.get(requestHeader)===id});
      }
      if(req.method==='POST'&&response.ok&&(route==='login'||route==='logout')){
        const session=route==='login'?loginCookie(response.headers):browserCookie(browserCookieName,'',0);
        res.setHeader('Set-Cookie',[session,browserCookie('pr03','',0)]);
      }
      for(const key of ['content-type','content-disposition']){
        const value=response.headers.get(key);
        if(value)res.setHeader(key,value);
      }
      res.statusCode=response.status;
      return res.end(data);
    }catch(err){
      if(trace)trace('proxy_failed',{code:err.status===413?'request_too_large':'edge_unavailable'});
      if(err.status===413)return reply(res,413,'Conteúdo excedido.');
      return reply(res,503,'A Central não conseguiu acessar a função no Supabase.');
    }
  };
}
module.exports={createProxy};
