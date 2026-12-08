'use strict';
const {snapshotFrom,normalizeDue}=require('../execucao/prototipo-faturamento/carteira.cjs');
function moltrio(env, request=fetch) {
  async function read(route, signal) {
    if (!env.TUA_MOLTRIO_BASIC) throw Error('Moltrio pendente.');
    const raw=env.TUA_MOLTRIO_BASIC.trim().replace(/^Basic\s+/i,'');
    const url=new URL(route,'https://tuaseguros-insurance.moltrio.com.br/api/v1/');
    const res=await request(url,{headers:{Accept:'application/json',Authorization:'Basic '+raw},redirect:'error',signal});
    if (!res.ok) throw Error('Consulta Moltrio indisponível.');
    return res.json();
  }
  return {
    async snapshot(){
      const signal=AbortSignal.timeout(140000);
      const items=[];
      let pages, total;
      for(let page=1;;page++){
        const data=await read('benefit_contracts?status=active&page='+page, signal);
        const meta=data.meta||{};
        if(page===1){pages=Number(meta.total_pages);total=Number(meta.total_entries);}
        if(!Array.isArray(data.contracts)||meta.total_entries==null||meta.total_pages==null||!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(pages)||pages<0||Number(meta.current_page)!==page||Number(meta.total_pages)!==pages||Number(meta.total_entries)!==total)throw Error('Paginação incompleta.');
        items.push(...data.contracts);
        if(page>=pages)break;
      }
      if(items.some(r=>!r||!/^\d+$/.test(String(r.id)))||new Set(items.map(r=>String(r.id))).size!==total)throw Error('Contratos inconsistentes.');
      return snapshotFrom({items,total},new Date().toISOString());
    },
    async policy(id){
      const data=await read('policies/'+encodeURIComponent(id),AbortSignal.timeout(30000));
      const rows=data.policies?.filter(row=>Number(row.id)===Number(id));
      if(rows?.length!==1||!Array.isArray(rows[0].pending_invoices))throw Error('Apólice incompleta.');
      return {at:new Date().toISOString(),pending:rows[0].pending_invoices.filter(x=>x&&x.still_pending!==false).map(x=>({due:normalizeDue(x.due_date),period:x.scope_month||null})).filter(x=>x.due)};
    }
  };
}
module.exports={moltrio};
