'use strict';
const {createHandler}=require('./central.cjs');
const {readBody}=require('./request.cjs');

function createEdge({getEnv,...options}){
  const handle=createHandler({
    ...options,
    env:{
      TUA_SUPABASE_URL:getEnv('SUPABASE_URL'),
      TUA_SUPABASE_KEY:getEnv('SUPABASE_SERVICE_ROLE_KEY'),
      TUA_GALT_BASE_URL:getEnv('TUA_GALT_BASE_URL'),
      VERCEL_ENV:'production',
      VERCEL_PROJECT_PRODUCTION_URL:getEnv('TUA_CENTRAL_DOMAIN'),
      TUA_MOLTRIO_BASIC:getEnv('TUA_MOLTRIO_BASIC'),
      CRON_SECRET:getEnv('CRON_SECRET'),
      TUA_GALT_TOKEN:getEnv('TUA_GALT_TOKEN'),
      TUA_CENTRAL_TOKEN:getEnv('TUA_CENTRAL_TOKEN')
    }
  });
  return async request=>{
    const headers=new Headers();
    const route=new URL(request.url).searchParams.get('route');
    if(request.method==='POST'&&request.headers.has('origin')&&route!=='galt'&&route!=='pedidos'){
      return Response.json({error:'Origem inválida.'},{status:403});
    }
    const host='central.internal';
    const requestHeaders=Object.fromEntries(request.headers);
    requestHeaders.host=host;
    requestHeaders.origin='https://'+host;
    let body;
    if(request.method==='POST'){
      try{body=await readBody(request.body||[]);}
      catch{return Response.json({error:'Conteúdo excedido.'},{status:413});}
    }
    return new Promise((resolve,reject)=>{
      const res={statusCode:200,setHeader:(key,value)=>headers.set(key,value),end:data=>resolve(new Response(data,{status:res.statusCode,headers}))};
      handle({url:request.url,method:request.method,headers:requestHeaders,body},res).catch(reject);
    });
  };
}
module.exports={createEdge};
