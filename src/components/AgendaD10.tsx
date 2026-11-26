import { ArrowRight, CalendarDays, LockKeyhole } from 'lucide-react';
import { agendaDates, type AgendaResult } from '@/lib/agenda-d10';

const br = (date: string) => date.split('-').reverse().join('/');

export function AgendaD10({ result, onSources }: { result?: AgendaResult; onSources: () => void }) {
  const { today, target } = agendaDates();
  const active = result?.date === target ? result : undefined;
  return <section aria-labelledby="agenda-title" className="panel overflow-hidden">
    <div className="flex flex-wrap items-center gap-4 border-b px-5 py-4">
      <span className="metric-icon shrink-0"><CalendarDays size={18} aria-hidden="true"/></span>
      <div className="min-w-0 flex-1"><h2 id="agenda-title" className="text-base font-bold">Vencimentos previstos em 10 dias</h2><p className="muted mt-1 text-sm">Dia contratual do Moltrio · sem consulta a faturas</p></div>
      <dl className="grid grid-cols-2 gap-x-5 rounded-lg bg-slate-50 px-3 py-2 text-sm"><div><dt className="muted text-xs">Hoje · São Paulo</dt><dd className="font-semibold">{br(today)}</dd></div><div><dt className="muted text-xs">Data-alvo · +10 dias</dt><dd className="font-semibold">{br(target)}</dd></div></dl>
    </div>
    <p className="muted px-5 pt-4 text-sm">Previsão em dias corridos, sem ajuste de feriados ou fins de semana. O dia contratual não confirma o vencimento efetivo.</p>
    {!active ? <div className="m-5 rounded-lg border bg-slate-50 p-4"><div className="flex items-start gap-3"><LockKeyhole size={17} className="mt-0.5 shrink-0" aria-hidden="true"/><div><h3 className="text-sm font-bold">Lista de vencimentos indisponível</h3><p className="muted mt-1 text-sm">O teste de listagem de contratos ativos retornou erro no Moltrio. A leitura de detalhe e o acesso por carteira ainda não foram validados. Isso não significa que não há vencimentos.</p><button className="btn secondary mt-3" onClick={onSources}>Ver requisitos da fonte <ArrowRight size={15} aria-hidden="true"/></button></div></div></div> : <>
      <p className="mx-5 my-4 text-sm" role="status">Contratos conferidos no recorte: {active.checked}. Não conferidos: {active.unresolved}.</p>
      {active.rows.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Contratos com vencimento previsto"><table className="min-w-[540px]"><thead><tr><th scope="col">Cliente · estipulante</th><th scope="col">Subestipulante</th><th scope="col">Contrato / sequência</th><th scope="col">Data prevista</th></tr></thead><tbody>{active.rows.map(row => <tr key={row.id}><td>{row.stipulator ?? 'Não informado'}</td><td>{row.substipulator ?? 'Não informado'}</td><td>{row.contract} {row.sequence ? ` / ${row.sequence}` : ''}</td><td>{br(active.date)}</td></tr>)}</tbody></table></div> : <p className="mx-5 mb-5 text-sm">{active.checked ? 'Nenhum vencimento previsto entre os contratos conferidos.' : 'Nenhum contrato pôde ser conferido neste recorte.'}{active.unresolved > 0 ? ' A consulta ficou incompleta.' : ''}</p>}
    </>}
  </section>;
}
