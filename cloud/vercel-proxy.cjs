'use strict';
const {readBody,sessionId}=require('./request.cjs');

function reply(res,status,data){
  res.statusCode=status;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(JSON.stringify({error:data}));
}

function createProxy({env=process.env,fetchEdge=fetch}={}){
  return async (req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    if(!['GET','POST'].includes(req.method))return reply(res,405,'Método indisponível.');
    try {
      const endpoint=new URL('/functions/v1/pr03-central',env.TUA_SUPABASE_URL);
      if(endpoint.protocol!=='https:')throw Error('Endereço inválido.');
      const incoming=new URL(req.url,'https://central.invalid');
      endpoint.search=incoming.search;
      const route=incoming.searchParams.get('route')??incoming.pathname.replace(/^\/api\//,'');
      endpoint.searchParams.set('route',route);
      const integration=route==='galt'||route==='pedidos';
      if(req.method==='POST'&&!integration&&req.headers.origin!=='https://'+req.headers.host)return reply(res,403,'Origem inválida.');
      const headers=new Headers();
      if(req.headers['content-type'])headers.set('content-type',req.headers['content-type']);
      if((integration||route==='cron')&&req.headers.authorization)headers.set('authorization',req.headers.authorization);
      const sid=sessionId(req.headers.cookie);
      if(!integration&&route!=='cron'&&sid)headers.set('cookie','pr03='+sid);
      const body=req.method==='POST'?await readBody(req):undefined;
      const response=await fetchEdge(endpoint,{method:req.method,headers,body,redirect:'error',signal:AbortSignal.timeout(170000)});
      const data=Buffer.from(await response.arrayBuffer());
      for(const key of ['content-type','content-disposition','set-cookie']){
        const value=response.headers.get(key);
        if(value)res.setHeader(key,value);
      }
      res.statusCode=response.status;
      return res.end(data);
    }catch(err){
      if(err.status===413)return reply(res,413,'Conteúdo excedido.');
      return reply(res,503,'A Central não conseguiu acessar a função no Supabase.');
    }
  };
}
module.exports={createProxy};
