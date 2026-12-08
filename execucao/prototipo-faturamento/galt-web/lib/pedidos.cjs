'use strict';
const {isDeepStrictEqual} = require('node:util');
const {validateResult} = require('./resultado.cjs');
function failure(status, message) {
  return Object.assign(new Error(message), {status});
}
function repository(env=process.env, request=fetch) {
  const key=env.TUA_SUPABASE_KEY;
  const endpoint=new URL('/rest/v1/tua_galt_pedidos',env.TUA_SUPABASE_URL);
  if(endpoint.protocol!=='https:' || !key)throw Error('Banco indisponível.');
  async function execute(filters,method='GET',body) {
    const url=new URL(endpoint);
    url.search=new URLSearchParams(filters);
    const headers={apikey:key,Prefer:'return=representation','Content-Type':'application/json'};
    if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
    const response=await request(url,{method,headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(8000)});
    if(response.status===409 && method==='POST')return [];
    if(!response.ok)throw Error('Banco indisponível.');
    return response.json();
  }
  const first=async filters=>(await execute({...filters,limit:1}))[0]||null;
  const read=id=>first({id:'eq.'+id});
  const latest=contrato=>first({contrato:'eq.'+contrato,order:'criado.desc'});
  const next=()=>first({resultado:'is.null',order:'criado.asc,id.asc'});
  async function submit(contrato,contexto) {
    const [created]=await execute({},'POST',{contrato,contexto});
    if(created)return created;
    const existing=await latest(contrato);
    if(!existing)throw Error('Pedido indisponível.');
    return existing;
  }
  async function complete(id,input) {
    let resultado;
    try {resultado=validateResult(input);}catch(err){throw failure(422,err.message);}
    const [updated]=await execute({id:'eq.'+id,resultado:'is.null'},'PATCH',{resultado,concluido:new Date().toISOString()});
    const row=updated||await read(id);
    if(!row)throw failure(404,'Pedido não encontrado.');
    if(!isDeepStrictEqual(row.resultado,resultado))throw failure(409,'Pedido já concluído com outro resultado.');
    return {pedido:id,situacao:resultado.situacao,concluido:row.concluido};
  }
  return {read,latest,next,submit,complete};
}
module.exports={repository,failure};
