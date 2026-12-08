const {demoRows,labels}=require('./demonstracao.cjs');
const localTime=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const today=()=>localTime.format(new Date()).slice(0,10);
function plus(day,n){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function recurring(day,base){
  if (!Number.isInteger(day)||day<1||day>31) return null;
  for(let i=0;i<=10;i++){const t=plus(base,i);if(Number(t.slice(-2))===day)return t;}
  return '';
}
const demoDate='2026-12-07';
function buildQueue(scope,{snapshot,checks,reviews,counts,attempt,syncing}){
  const demo=scope==='demo';
  const base=demo?demoDate:today(), last=plus(base,10);
  const dataset=demo?demoRows:(snapshot?.rows||[]);
  const required=Object.keys(labels).length;
  const rows=[];
  for(const r of dataset){
    const projected=recurring(r.day,base);
    const check=!demo&&r.policy?checks[r.policy]:null;
    const fresh=check && localTime.format(new Date(check.at)).slice(0,10)===base;
    const actual=fresh?check.pending.filter(p=>p.due>=base&&p.due<=last):[];
    const state=demo?(reviews.has(r.id)?'Revisado':counts[r.id]===required?'Para conferência':counts[r.id]?'Coleta parcial':'A coletar'):'A conferir';
    for(const item of actual.length?actual:(projected!==''?[{due:projected,period:r.period||null}]:[])){
      const due=item.due, exact=demo?r.exact:actual.length>0;
      rows.push({...r,due,period:item.period,deadline:due?plus(due,-10):null,exact,state,qty:counts[r.id]||0,checked:check?.at||null});
    }
  }
  rows.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||a.company.localeCompare(b.company,'pt-BR'));
  return {rows,base,last,total:dataset.length,missing:dataset.filter(r=>!Number.isInteger(r.day)||r.day<1||r.day>31).length,at:demo?null:snapshot?.at,
    syncing,attempt,source:scope};
}
function normalizeDue(day){if(typeof day!=='string')return null;
  if(/^\d{4}-\d\d-\d\d/.test(day))return day.slice(0,10);
  const m=day.match(/^(\d\d)\/(\d\d)\/(\d{4})$/);return m?m[3]+'-'+m[2]+'-'+m[1]:null;}
function snapshotFrom(raw,at){
  if(!Array.isArray(raw.items)||raw.items.length!==raw.total||new Set(raw.items.map(r=>r.id)).size!==raw.total) throw Error('Carga incompleta.');
  const rows=raw.items.map(r=>({id:'M'+r.id,company:r.stipulator_name||'Empresa a conferir',sub:r.substipulator_name||'',insurer:r.insurer_name||'A conferir',contract:String(r.number||r.id),product:r.product_name||'Benefícios',day:Number(r.due_day)||null,policy:Number(r.apolice_id)||null,source:'real'}));
  return {rows,at};
}
module.exports={buildQueue,normalizeDue,snapshotFrom,localTime,today};
