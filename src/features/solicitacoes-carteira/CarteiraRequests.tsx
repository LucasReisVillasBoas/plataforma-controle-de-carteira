import { useEffect, useState } from 'react';
import { call, problem, useOperation } from '@/features/carteiras/api';
import { Distribution } from '@/features/carteiras/Distribution';
import { Handoff } from '@/features/carteiras/Invoices';
import { can, closed, day, invoiceName, type PanelProps } from '@/features/carteiras/model';

type Case = {
  id: string; unitId: string | null; invoiceId: string | null; scopeId: string;
  status: 'open' | 'fulfilled' | 'declined' | 'withdrawn' | 'superseded';
  reason: string; resolution: string | null; createdAt: string;
  author: string; reviewer: string | null; mine: boolean; canReview: boolean;
};

const statuses = {open: 'Em análise', fulfilled: 'Atendida', declined: 'Recusada', withdrawn: 'Retirada', superseded: 'Encerrada por mudança na operação'};

export function CarteiraRequests(props: PanelProps) {
  const { data, userId } = props;
  const [rows, setRows] = useState<Case[]>();
  const [failure, setFailure] = useState('');
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState('');
  const [reason, setReason] = useState('');
  const [reviewId, setReviewId] = useState('');
  const [explanation, setExplanation] = useState('');
  const command = useOperation();
  useEffect(() => {
    const ctl = new AbortController();
    setFailure('');
    call<Case[]>('request.list', {}, ctl.signal)
      .then(items => { if (!ctl.signal.aborted) setRows(items); })
      .catch(err => { if (!ctl.signal.aborted) { setRows(undefined); setFailure(problem(err)); } });
    return () => ctl.abort();
  }, [revision, data]);

  function changed(message: string) {
    setReviewId('');
    setExplanation('');
    setRevision(n => n + 1);
    props.changed(message);
  }
  const options = [
    ...data.units.filter(u=>u.ownerId===userId || can(data,u.scopeId,'distribute')).map(u => ({id:u.id, kind:'unitId', label:u.company+' · '+u.number})),
    ...data.invoices.filter(i => !closed(i) && !i.summaryOnly &&
      (i.ownerId === userId || can(data,i.scopeId,'handoff')))
      .map(i => ({id:i.id, kind:'invoiceId', label:invoiceName(data,i)+' · '+day(i.competence)})),
  ];
  const selectedOption = options.find(o => o.id === selected);
  return <section className="adm-section" aria-label="Solicitações de carteira">
    <form className="adm-card" onSubmit={e => {
      e.preventDefault();
      if (!selectedOption) return;
      void command.run('request.create',{[selectedOption.kind]:selectedOption.id,reason:reason.trim()},() => {
        setSelected(''); setReason(''); changed('Solicitação registrada para a liderança.');
      });
    }}>
      <h2>Solicitar transferência ou repasse</h2>
      <label>Contrato ou fatura<select required value={selected} onChange={e=>setSelected(e.target.value)}>
        <option value="">Selecione o item</option>
        {['unitId','invoiceId'].map(kind=><optgroup key={kind} label={kind==='unitId'?'Contratos':'Faturas'}>
          {options.filter(o=>o.kind===kind).map(o=><option value={o.id} key={o.id}>{o.label}</option>)}
        </optgroup>)}
      </select></label>
      <label>Motivo e destino sugerido<textarea value={reason} required maxLength={1000} onChange={e=>setReason(e.target.value)}/></label>
      <button className="adm-primary" disabled={command.busy || !selectedOption || !reason.trim()}>Enviar solicitação</button>
    </form>
    {command.error && <p role="alert" className="adm-error">{command.error}</p>}
    {failure && <p role="alert">{failure} <button onClick={()=>setRevision(n=>n+1)}>Tentar novamente</button></p>}
    {!rows && !failure && <p role="status">Consultando solicitações…</p>}
    {rows?.length === 0 && <p className="adm-empty">Nenhuma solicitação para acompanhar.</p>}
    {rows?.map(item => {
      const unit = data.units.find(u=>u.id===item.unitId);
      const invoice = data.invoices.find(i=>i.id===item.invoiceId);
      const name = unit ? unit.company+' · '+unit.number : invoice ? invoiceName(data,invoice) : item.unitId ? 'Contrato' : 'Fatura';
      const review = item.id === reviewId;
      return <article className="adm-card" key={item.id}>
        <h3>{name}</h3>
        <p>{statuses[item.status]} · {item.author} · {day(item.createdAt)}</p><p>{item.reason}</p>
        {item.resolution && <p>{item.reviewer} · {item.resolution}</p>}
        {item.status === 'open' && (item.canReview || item.mine) && <button
          aria-expanded={review} onClick={()=>{setReviewId(review?'':item.id);setExplanation('');}}>
          {review?'Fechar solicitação':'Examinar solicitação'}
        </button>}
        {review && item.status === 'open' && <>
          {item.canReview && unit && <Distribution {...props} changed={changed} request={{id:item.id,unitId:unit.id}}/>}
          {item.canReview && invoice && !closed(invoice) && <Handoff {...props} changed={changed} invoice={invoice} caseId={item.id}/>}
          <form className="adm-section" onSubmit={e=>{
            e.preventDefault();
            void command.run('request.close',{caseId:item.id,reason:explanation.trim()},()=>changed('Solicitação encerrada.'));
          }}>
            <label>Motivo do encerramento<textarea required maxLength={1000} value={explanation} onChange={e=>setExplanation(e.target.value)}/></label>
            <button disabled={command.busy || !explanation.trim()}>{item.mine?'Retirar solicitação':'Recusar solicitação'}</button>
          </form>
        </>}
      </article>;
    })}
  </section>;
}
