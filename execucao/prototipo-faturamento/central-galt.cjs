'use strict';
function remoteQueue(env=process.env) {
  let base;
  try {
    const addr=new URL(env.TUA_GALT_BASE_URL);
    if(addr.protocol==='https:'&&!addr.username&&!addr.password&&!addr.search&&!addr.hash&&addr.pathname==='/')base=addr.origin;
  }catch{}
  const token=env.TUA_CENTRAL_TOKEN;
  const configured=Boolean(base && token && token.length>=32);
  async function contract(row,method){
    if(!configured)throw Error('API pendente de configuração.');
    const context=method==='POST'?{empresa:row.company,subestipulante:row.sub||'',operadora:row.insurer,contrato:row.contract,produto:row.product}:undefined;
    const response=await fetch(base+'/api/pedidos?contrato='+encodeURIComponent(row.id),{method,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(context),redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Falha na API do Galt.');
    return response.json();
  }
  return {config:{base:base||null,configurada:configured},contract};
}
module.exports={remoteQueue};
