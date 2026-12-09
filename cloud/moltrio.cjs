'use strict';
const {snapshotFrom,normalizeDue}=require('../execucao/prototipo-faturamento/carteira.cjs');

function fault(code,status){
  return Object.assign(new Error(code),{code,upstreamStatus:status});
}

function moltrio(env, request=fetch) {
  async function read(route,{signal,trace,resource,page}) {
    const raw=env.TUA_MOLTRIO_BASIC?.trim().replace(/^Basic(?:\s+|$)/i,'').trim();
    if(!raw)throw fault('moltrio_secret_missing');
    const url=new URL(route,'https://tuaseguros-insurance.moltrio.com.br/api/v1/');
    const started=Date.now();
    trace('moltrio_request',{resource,page});
    let res;
    try{res=await request(url,{headers:{Accept:'application/json',Authorization:'Basic '+raw},redirect:'error',signal});}
    catch{throw fault(signal.aborted?'moltrio_timeout':'moltrio_network');}
    trace('moltrio_response',{resource,page,upstream_status:res.status,elapsed_ms:Date.now()-started});
    if(!res.ok){
      const code=res.status===401||res.status===403?'moltrio_auth_rejected':res.status===429?'moltrio_rate_limited':'moltrio_http_error';
      throw fault(code,res.status);
    }
    try{
      const data=await res.json();
      if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
      return data;
    }catch{throw fault(signal.aborted?'moltrio_timeout':'moltrio_invalid_response',res.status);}
  }
  return {
    async snapshot(trace=()=>{}){
      const signal=AbortSignal.timeout(140000);
      const items=[];
      let pages, total;
      for(let page=1;;page++){
        const data=await read('benefit_contracts?status=active&page='+page,{signal,trace,resource:'benefit_contracts',page});
        const meta=data.meta||{};
        if(page===1){pages=Number(meta.total_pages);total=Number(meta.total_entries);}
        if(!Array.isArray(data.contracts)||meta.total_entries==null||meta.total_pages==null||!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(pages)||pages<0||Number(meta.current_page)!==page||Number(meta.total_pages)!==pages||Number(meta.total_entries)!==total)throw fault('moltrio_incomplete_pagination');
        items.push(...data.contracts);
        if(page>=pages)break;
      }
      if(items.length!==total||items.some(r=>!r||!/^\d+$/.test(String(r.id)))||new Set(items.map(r=>String(r.id))).size!==total)throw fault('moltrio_incomplete_pagination');
      trace('moltrio_snapshot',{pages,contracts:total});
      return snapshotFrom({items,total},new Date().toISOString());
    },
    async policy(id,trace=()=>{}){
      const data=await read('policies/'+encodeURIComponent(id),{signal:AbortSignal.timeout(30000),trace,resource:'policies'});
      const rows=Array.isArray(data.policies)?data.policies.filter(row=>Number(row?.id)===Number(id)):[];
      if(rows.length!==1||!Array.isArray(rows[0].pending_invoices))throw fault('moltrio_invalid_response');
      return {at:new Date().toISOString(),pending:rows[0].pending_invoices.filter(x=>x&&x.still_pending!==false).map(x=>({due:normalizeDue(x.due_date),period:x.scope_month||null})).filter(x=>x.due)};
    }
  };
}
module.exports={moltrio};
