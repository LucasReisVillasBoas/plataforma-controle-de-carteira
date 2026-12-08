const entities = [
  ['Aurora Design','Amil','Saúde PME',10,'empresa'],
  ['Casa Maré','SulAmérica','Saúde Empresarial',17,'pago'],
  ['Estúdio Cedro','Amil','Saúde PME',12,'corretora'],
  ['Vila Norte','Amil','Saúde Empresarial',9,'empresa'],
  ['Grupo Horizonte','SulAmérica','Saúde PME',15,'empresa'],
  ['Ponto de Luz','Amil','Saúde PME',7,'empresa'],
  ['Oficina Ipê','SulAmérica','Saúde Empresarial',14,'empresa'],
  ['Lume Arquitetura','Amil','Saúde PME',null,'incompleto'],
  ['Vale Verde','Amil','Saúde PME',22,'empresa']
];
const demoRows = entities.map(([company,insurer,product,day,profile],i)=>({
  id:'D'+(101+i), company, insurer, product, profile, day, contract:'DEMO-'+(701+i),
  period:'2026-12', policy:null, source:'demo',
  exact:i!==4 && day!==null
}));
const labels = {boleto:'Boleto ilustrativo',anterior:'Demonstrativo anterior',atual:'Demonstrativo atual'};
function allowedDocs(row) {
  if (row.profile==='corretora') return ['boleto'];
  if (row.profile==='pago') return ['anterior','atual'];
  return row.profile==='empresa' ? Object.keys(labels) : [];
}
function sample(row, kind) {
  if (kind==='boleto') return Buffer.from('BOLETO ILUSTRATIVO • SEM VALOR PARA PAGAMENTO\r\n'+row.company+' | '+row.contract+' | Dezembro de 2026\r\nValor de exemplo: R$ 1.535,00\r\n');
  const previous=kind==='anterior';
  const lines=previous ? [['V01',48000],['V02',45000],['V03',35000]] : [['V01',52800],['V02',45000],['V04',55700]];
  const period=previous?'2026-11':'2026-12';
  const rows=lines.map(([key,cents])=>[row.contract,period,key,cents].join(';'));
  return Buffer.from('contrato;competencia;vida;valor_centavos\r\n'+rows.join('\r\n')+'\r\n');
}
function compare(before,after,contract) {
  function read(buf,period) {
    const [header,...lines]=buf.toString('utf8').trim().split(/\r?\n/);
    if(header!=='contrato;competencia;vida;valor_centavos') throw Error('Cabeçalho desconhecido.');
    const result=new Map();
    lines.forEach((line,i)=>{
      const [ref,month,life,raw]=line.split(';');
      if (ref!==contract || month!==period || !life || result.has(life) || !/^\d+$/.test(raw)) throw Error('Identidade ou valor do documento inconsistente.');
      result.set(life,{value:Number(raw),line:i+2});
    });
    return result;
  }
  const a=read(before,'2026-11'), b=read(after,'2026-12');
  const rows=[...new Set([...a.keys(),...b.keys()])].map(life=>{
    const old=a.get(life), cur=b.get(life);
    const before=old?.value??0, after=cur?.value??0;
    const evidence=life==='V04' && !old ? 'Inclusão · movimentação de exemplo' :
      life==='V03' && !cur ? 'Exclusão · movimentação de exemplo' :
      before===after ? 'Sem alteração' : 'Causa a conferir';
    return {life,before,after,delta:after-before,evidence,lines:[old?.line,cur?.line]};
  });
  return {rows,before:rows.reduce((s,r)=>s+r.before,0),after:rows.reduce((s,r)=>s+r.after,0)};
}
module.exports={demoRows,labels,allowedDocs,sample,compare};
