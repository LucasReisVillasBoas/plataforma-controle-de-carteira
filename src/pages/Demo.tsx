import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, ArrowDown, ArrowRight, ArrowUp, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, Database, FileCheck2, FileText, FlaskConical, LayoutList, Plug, RefreshCw, Search, ShieldCheck, Upload } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { loadDemo, saveDemo } from '@/lib/demo-store';
import { classifySource, clock, dateLabel, isLate, isToday, key, monthLabel, offset, previewCsv, sample, states, target, columns, type BillingCase, type Demo, type PreviewRow } from '@/lib/faturamento';
import { CasePanel } from '@/components/CasePanel';
import { MoltrioCatalog } from '@/components/MoltrioCatalog';
import { PilotReadiness } from '@/components/PilotReadiness';

type View = 'queue' | 'issues' | 'import' | 'sources' | 'catalog' | 'help';
const nav = [{ id: 'queue', label: 'Fila D‑10', icon: LayoutList }, { id: 'issues', label: 'Pendências', icon: AlertCircle }, { id: 'import', label: 'Importação', icon: Upload }, { id: 'sources', label: 'Saúde das fontes', icon: Database }] as const;
const metricList = [
  { id: 'today', label: 'Hoje', note: 'Com data-alvo hoje', icon: CalendarDays, color: 'blue', test: (c: BillingCase) => isToday(c) },
  { id: 'late', label: 'Atrasadas', note: 'Com data-alvo vencida', icon: Clock3, color: 'red', test: (c: BillingCase) => isLate(c) },
  { id: 'pending', label: 'Pendências', note: 'Aguardando resolução', icon: AlertCircle, color: 'amber', test: (c: BillingCase) => !!c.issue },
  { id: 'review', label: 'Em revisão', note: 'Prontas para validar', icon: FileCheck2, color: 'green', test: (c: BillingCase) => c.stage === 'ready' },
];
const emptyFilters = { search: '', month: '', stage: '', portfolio: '', operator: '', issue: '', overdue: '' };
const size = 6;

export function Status({ stage }: { stage: BillingCase['stage'] }) { return <span className={`status ${stage}`}><span aria-hidden="true" className="status-dot" />{states[stage]}</span>; }
function Select({ label, value, onChange, children, placeholder }: { label: string; value: string; onChange: (s: string) => void; children: ReactNode; placeholder?: string }) {
  return <label className="field"><span>{label}</span><span className="select-wrap"><select value={value} onChange={e => onChange(e.target.value)}><option value="">{placeholder ?? 'Todas'}</option>{children}</select><ChevronDown size={14} aria-hidden="true" /></span></label>;
}
function nextAction(c: BillingCase) { return ({ collect: 'Coletar documentos', checking: 'Conferir valores', ready: 'Revisar caso', reviewed: 'Ver revisão', pending: 'Ver pendência' })[c.stage]; }
const heading: Record<View, [string, string]> = { queue: ['Fila D‑10', 'Acompanhe os prazos de faturamento e priorize a próxima ação de cada caso.'], issues: ['Pendências', 'Acompanhe os impedimentos, os responsáveis e a próxima ação.'], import: ['Importação', 'Valide e aplique uma carga controlada de casos sintéticos.'], sources: ['Saúde das fontes', 'Veja a origem dos dados e teste a continuidade do fluxo manual.'], catalog: ['Catálogo de operadoras', 'Valide a conexão Moltrio sem importar dados para a fila.'], help: ['Guia de operação', 'Como testar e operar a fatia vertical no modo demonstração.'] };

// Preserved for isolated QA; not mounted by the application router.
export default function DemoPage() {
  const [store, setStore] = useState<{ revision: number; data: Demo } | null>(null);
  const [view, setView] = useState<View>('queue');
  const [filters, setFilters] = useState(emptyFilters);
  const [metric, setMetric] = useState('');
  const [upcoming, setUpcoming] = useState(false);
  const [page, setPage] = useState(1);
  const [ascending, setAscending] = useState(true);
  const [opened, setOpened] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [raw, setRaw] = useState('');
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [step, setStep] = useState(1);
  const [result, setResult] = useState('');
  const opener = useRef<HTMLElement | null>(null);
  const locking = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const mainTitle = useRef<HTMLHeadingElement>(null);
  function refresh(announce = false) {
    setError(''); setBusy(true);
    return loadDemo().then(value => { setStore(value); if (announce) setNotice('Consulta local concluída.'); }).catch(() => setError('Não foi possível carregar a base de demonstração. Reabra o preview no App Builder e tente novamente.')).finally(() => setBusy(false));
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => { if (error && !opened) errorRef.current?.focus(); }, [error, opened]);
  const data = store?.data;
  const cases = data?.cases ?? [];
  const selected = cases.find(c => key(c) === opened);
  function navigate(v: View) { setView(v); setError(''); setNotice(''); setPage(1); requestAnimationFrame(() => mainTitle.current?.focus()); }
  async function persist(next: Demo, message: string) {
    if (!store || locking.current) return false;
    locking.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const saved = await saveDemo(store.revision, next);
      if (!saved) { setStore(await loadDemo()); setError('A base mudou em outra sessão. Revise os dados atualizados e tente novamente.'); return false; }
      setStore(saved); setNotice(message); return true;
    } catch { setError('Não foi possível salvar. Nenhuma alteração foi confirmada; tente novamente.'); return false; }
    finally { locking.current = false; setBusy(false); }
  }
  function setFilter(k: keyof typeof filters, value: string) { setFilters(f => ({ ...f, [k]: value })); setPage(1); }
  function clear() { setFilters(emptyFilters); setMetric(''); setUpcoming(false); setPage(1); }
  function open(c: BillingCase, el: HTMLElement) { opener.current = el; setOpened(key(c)); setError(''); setNotice(''); }
  const visible = cases.filter(c => {
    if (view === 'issues' && !c.issue) return false;
    if (view === 'queue' && metric && !metricList.find(m => m.id === metric)?.test(c)) return false;
    if (view === 'queue' && upcoming && (c.stage === 'reviewed' || target(c) <= clock() || target(c) > offset(clock(), 7))) return false;
    if (view === 'issues' && (filters.issue && c.issue?.type !== filters.issue || filters.overdue && (!c.issue || (c.issue.due < clock()) !== (filters.overdue === 'late')))) return false;
    return (!filters.search || `${c.client} ${c.contract} ${c.operator} ${c.owner}`.toLocaleLowerCase('pt-BR').includes(filters.search.trim().toLocaleLowerCase('pt-BR'))) && (!filters.month || c.month === filters.month) && (view === 'issues' || !filters.stage || c.stage === filters.stage) && (!filters.portfolio || c.portfolio === filters.portfolio) && (view === 'issues' || !filters.operator || c.operator === filters.operator);
  }).sort((a, b) => (ascending ? 1 : -1) * (target(a).localeCompare(target(b)) || Number(!!b.issue) - Number(!!a.issue) || a.client.localeCompare(b.client)));
  const pageCount = Math.max(1, Math.ceil(visible.length / size));
  const activePage = Math.min(page, pageCount);
  const first = (activePage - 1) * size;
  const unique = (field: 'month' | 'portfolio' | 'operator') => [...new Set(cases.map(c => c[field]))].sort();

  return <div className="app-shell">
    <a className="skip" href="#conteudo">Ir para o conteúdo</a>
    <aside className="sidebar flex flex-col">
      <div className="brand"><div className="wordmark">Tua Seguros</div><div className="brand-caption">BENEFÍCIOS EMPRESARIAIS</div></div>
      <div className="side-main"><p className="eyebrow nav-label">FATURAMENTO</p><nav aria-label="Navegação principal">{nav.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => navigate(id)} aria-current={view === id ? 'page' : undefined} className={`nav-item ${view === id ? 'active' : ''}`}><Icon size={17}/>{label}{view === id && <ChevronRight size={14} className="ml-auto nav-arrow"/>}</button>)}</nav></div>
      <div className="sidebar-foot"><button className={`nav-item ${view === 'help' ? 'active' : ''}`} onClick={() => navigate('help')}><CircleHelp size={18}/> Guia de operação</button><div className="side-identity"><div className="avatar side-avatar"><ShieldCheck size={16}/></div><div><strong>Workspace DEMO</strong><small>Ambiente de demonstração</small></div></div></div>
    </aside>
    <div className="workspace min-w-0">
      <header className="topbar flex items-center justify-between gap-3"><div className="breadcrumb"><span>Benefícios</span><ChevronRight size={13}/><strong>Faturamento do pós-venda</strong></div><div className="top-user"><CalendarDays size={16}/><span>Data de referência <strong>{dateLabel(clock())}</strong></span></div></header>
      <main id="conteudo" className="main-area">
        <div className="environment flex items-center justify-between gap-3"><div className="flex items-center gap-2 flex-wrap">{view === 'catalog' ? <><span className="demo-badge"><Plug size={13}/> SOMENTE LEITURA</span><span>Conexão segura do G4 OS · fora da fila DEMO</span></> : <><span className="demo-badge"><FlaskConical size={13}/> DEMO</span><span>Fila com dados sintéticos</span></>}</div><div className="environment-actions flex flex-wrap items-center gap-x-4 gap-y-1">{view !== 'catalog' && <span className="freshness">Base local: {data ? dateLabel(data.updated) : '—'}</span>}<button className="source-link" onClick={() => navigate(view === 'catalog' ? 'sources' : 'catalog')}><Plug size={14}/> {view === 'catalog' ? 'Saúde das fontes' : 'Catálogo Moltrio'} <ChevronRight size={13}/></button></div></div>
        <div className="page-heading flex justify-between gap-4"><div><div className="eyebrow section-label"><span/> MESA DE OPERAÇÕES</div><h1 tabIndex={-1} ref={mainTitle}>{heading[view][0]}</h1><p>{heading[view][1]}</p></div>{view === 'queue' && <button className="btn primary" onClick={() => navigate('import')}><Upload size={16}/> Importar CSV</button>}</div>
        {error && !opened && <div tabIndex={-1} ref={errorRef} role="alert" className="message error"><AlertCircle size={17}/>{error}</div>}
        {notice && !opened && <div role="status" className="message success"><Check size={17}/>{notice}</div>}
        {data?.blocked && view !== 'sources' && view !== 'catalog' && <div className="message warning"><AlertCircle size={17}/> Moltrio financeiro indisponível (simulação). Atualização automática bloqueada; dados manuais preservados. <button className="link" onClick={() => navigate('sources')}>Ver fonte</button></div>}
        {view === 'catalog' ? <MoltrioCatalog/> : !data ? <div className="panel p-6" role="status">{busy || !error ? 'Carregando a fila sintética…' : <button className="btn secondary" onClick={() => void refresh()}><RefreshCw size={16}/> Tentar novamente</button>}</div> : <>
          {view === 'queue' && <div className="metrics grid grid-cols-2 xl:grid-cols-4 gap-4">{metricList.map(({ id, label, note, icon: Icon, color, test }) => <button key={id} aria-pressed={metric === id} className={`metric ${color}`} onClick={() => { setMetric(metric === id ? '' : id); setUpcoming(false); setPage(1); }}><div className="metric-top"><span className="metric-icon"><Icon size={18}/></span><ChevronRight className="metric-arrow" size={16}/></div><div className="metric-value">{cases.filter(test).length}</div><strong>{label}</strong><small>{note}</small></button>)}</div>}
          {(view === 'queue' || view === 'issues') && <section className="panel queue-panel" aria-labelledby="queue-title">
            <div className="table-heading"><div><h2 id="queue-title">{view === 'queue' ? 'Casos de faturamento' : 'Pendências abertas'}</h2><p>{view === 'queue' ? 'Priorize pela data-alvo e acompanhe a situação de cada contrato.' : 'Selecione uma pendência para registrar o tratamento.'}</p></div><button className="btn secondary compact" disabled={busy} onClick={() => void refresh(true)}><RefreshCw size={15}/> Atualizar fila</button></div>
            <div className="filters"><label className="field search-field"><span>Buscar</span><span className="search-wrap"><Search size={16}/><input placeholder="Cliente, contrato ou operadora" value={filters.search} onChange={e => setFilter('search', e.target.value)} /></span></label>
              <Select label="Competência" value={filters.month} onChange={v => setFilter('month', v)}>{unique('month').map(v => <option key={v} value={v}>{monthLabel(v)}</option>)}</Select>
              {view === 'queue' ? <Select label="Status" placeholder="Todos" value={filters.stage} onChange={v => setFilter('stage', v)}>{Object.entries(states).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Select> : <Select label="Tipo" placeholder="Todos" value={filters.issue} onChange={v => setFilter('issue', v)}>{[...new Set(cases.flatMap(c => c.issue?.type ?? []))].map(x => <option key={x}>{x}</option>)}</Select>}
              <Select label="Carteira" value={filters.portfolio} onChange={v => setFilter('portfolio', v)}>{unique('portfolio').map(x => <option key={x}>{x}</option>)}</Select>
              {view === 'queue' ? <Select label="Operadora" value={filters.operator} onChange={v => setFilter('operator', v)}>{unique('operator').map(x => <option key={x}>{x}</option>)}</Select> : <Select label="Prazo" placeholder="Todos" value={filters.overdue} onChange={v => setFilter('overdue', v)}><option value="late">Atrasadas</option><option value="soon">No prazo</option></Select>}
              <button className="link clear" onClick={clear}>Limpar filtros</button>
            </div>
            {view === 'queue' && <div className="queue-period" role="group" aria-label="Período da fila"><button aria-pressed={!metric && !upcoming} onClick={() => { setMetric(''); setUpcoming(false); setPage(1); }}>Todas as datas</button><button aria-pressed={upcoming} onClick={() => { setMetric(''); setUpcoming(!upcoming); setPage(1); }}>Próximos 7 dias</button></div>}
            <p className="px-4 pb-2 text-xs muted xl:hidden" id="table-tip">Abra o caso pelo nome. Deslize a tabela para ver todas as colunas.</p>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabela de casos" aria-describedby="table-tip"><table><thead><tr><th scope="col">Cliente / Contrato</th><th scope="col">Operadora</th><th scope="col">Competência</th><th scope="col">Vencimento</th><th scope="col" aria-sort={ascending ? 'ascending' : 'descending'}><button className="sort" onClick={() => { setAscending(!ascending); setPage(1); }}>Data-alvo {ascending ? <ArrowDown size={13}/> : <ArrowUp size={13}/>}</button></th><th scope="col">{view === 'issues' ? 'Responsável / Prazo' : 'Responsável'}</th><th scope="col">{view === 'issues' ? 'Motivo / Próxima ação' : 'Status'}</th><th scope="col">{view === 'issues' ? 'Ação' : 'Próxima ação'}</th></tr></thead><tbody>
              {visible.slice(first, first + size).map(c => <tr key={key(c)}><td><button className="client-link" onClick={e => open(c, e.currentTarget)}>{c.client}</button><small>{c.contract}{c.sub && ` · ${c.sub}`}</small></td><td>{c.operator}</td><td>{monthLabel(c.month)}</td><td>{dateLabel(c.due)}</td><td><strong className={isLate(c) ? 'text-late' : isToday(c) ? 'text-today' : ''}>{dateLabel(target(c))}</strong>{isLate(c) ? <small className="text-late">Atrasada</small> : isToday(c) ? <small className="text-today">Hoje</small> : null}</td><td>{c.issue?.owner ?? c.owner}<small>{view === 'issues' && c.issue ? dateLabel(c.issue.due) : `${c.origin} · ${dateLabel(c.updated).slice(0, 5)}`}</small></td><td>{view === 'issues' && c.issue ? <><strong>{c.issue.reason}</strong><small>{c.issue.next}</small></> : <Status stage={c.stage}/>}</td><td><button className="action-link" onClick={e => open(c, e.currentTarget)}>{nextAction(c)}<ChevronRight size={15}/></button></td></tr>)}
              {!visible.length && <tr><td colSpan={8} className="empty">Nenhum caso corresponde à seleção. <button className="link" onClick={clear}>Limpar filtros</button></td></tr>}
            </tbody></table></div>
            <div className="table-footer"><span role="status">{visible.length ? `Mostrando ${first + 1}–${Math.min(first + size, visible.length)} de ${visible.length} casos` : '0 casos'}</span><div className="pagination"><button className="btn square" aria-label="Página anterior" disabled={activePage <= 1} onClick={() => setPage(activePage - 1)}><ChevronLeft size={16}/></button><span aria-label={`Página ${activePage} de ${pageCount}`}>{activePage}</span><button className="btn square" aria-label="Próxima página" disabled={activePage >= pageCount} onClick={() => setPage(activePage + 1)}><ChevronRight size={16}/></button></div></div>
          </section>}
          {view === 'import' && <section className="panel subpage"><div className="steps" aria-label="Etapas da importação">{['Carregar','Mapear','Prévia','Aplicar','Resultado'].map((s,i) => <span key={s} aria-current={step === i + 1 ? 'step' : undefined}><b>{i + 1}</b> {s}</span>)}</div>
            <p className="message warning"><FlaskConical size={17}/> Use apenas o catálogo sintético. Arquivos reais, logins e senhas são proibidos.</p>
            {step === 1 && <><h2>Carregar CSV sintético</h2><p>UTF‑8, separado por vírgula, sem aspas ou campos multilinha. Valores no formato 1234.56.</p><button className="btn secondary" onClick={() => setRaw(sample)}><FileText size={16}/> Carregar modelo sintético</button><label className="field mt-4"><span>Ler arquivo .csv (somente sintético)</span><input type="file" accept=".csv,text/csv" onChange={async e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!file) return; setError(''); try { if (!/\.csv$/i.test(file.name) || file.size > 64000) throw new Error(); const contents = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); if (contents.length > 32000) throw new Error(); setRaw(contents); } catch { setError('Selecione um CSV sintético UTF‑8 com até 32 mil caracteres.'); } }}/></label><label className="field mt-4"><span>Conteúdo do CSV</span><textarea rows={7} value={raw} onChange={e => setRaw(e.target.value)} maxLength={32000}/></label><button className="btn primary mt-4" disabled={!raw.trim()} onClick={() => setStep(2)}>Mapear colunas <ArrowRight size={16}/></button></>}
            {step === 2 && <><h2>Mapeamento por cabeçalho</h2><p>Os nomes abaixo são mapeados pelo cabeçalho, não pela posição. Campos extras são rejeitados.</p><ul className="mapping">{columns.map(c => <li key={c}><code>{c}</code> <span>{raw.replace(/^\uFEFF/, '').trim().split(/\r?\n/)[0].split(',').includes(c) ? 'Presente' : 'Não informado'}</span></li>)}</ul><button className="btn secondary" onClick={() => { setStep(1); setError(''); }}>Voltar</button> <button className="btn primary" onClick={() => { setError(''); try { setRows(previewCsv(raw, data)); setStep(3); } catch (e) { setError((e as Error).message); } }}>Gerar prévia</button></>}
            {(step === 3 || step === 4) && rows && <><h2>{step === 3 ? 'Prévia da carga' : 'Confirmar aplicação'}</h2><div className="preview-counts">{['Novo','Repetido','Conflito','Rejeitado'].map(k => <span key={k}>{k}: <strong>{rows.filter(r => r.kind === k).length}</strong></span>)}</div><ul className="mapping">{rows.map(r => <li key={r.line}><strong>Linha {r.line} · {r.kind}</strong><span>{r.message}</span></li>)}</ul><button className="btn secondary" onClick={() => setStep(step - 1)}>Voltar</button> {step === 3 ? <button className="btn primary" disabled={!rows.some(r => r.item)} onClick={() => setStep(4)}>Preparar aplicação</button> : <button className="btn primary" disabled={busy} onClick={async () => { const current = previewCsv(raw, data); if (JSON.stringify(current) !== JSON.stringify(rows)) { setRows(current); setStep(3); setError('A base mudou. Confira novamente a prévia.'); return; } const added = current.flatMap(r => r.item ? [r.item] : []); if (await persist({ ...data, cases: [...cases, ...added], updated: clock(), batches: [...data.batches, { date: clock(), added: added.length }] }, 'Carga aplicada.')) { setResult(`${added.length} caso(s) novo(s). ${current.length - added.length} linha(s) não alterada(s).`); setStep(5); } }}>Aplicar novos casos</button>}</>}
            {step === 5 && <><h2>Resultado</h2><p>{result}</p><button className="btn primary" onClick={() => { clear(); navigate('queue'); }}>Abrir fila</button> <button className="btn secondary" onClick={() => { setRows(null); setStep(1); }}>Nova importação</button></>}
            <p className="mt-5 muted">Lotes aplicados: {data.batches.length}. Revisões, documentos e valores de casos existentes não são sobrescritos.</p>
          </section>}
          {view === 'sources' && <section className="panel subpage"><div className="connection-card"><span className="metric-icon"><Plug size={19}/></span><div><h2>Moltrio vinculado em Ler</h2><p>O catálogo tem uma consulta ao vivo. A leitura financeira segue desligada.</p><button className="btn secondary" onClick={() => navigate('catalog')}>Abrir catálogo Moltrio <ArrowRight size={15}/></button></div></div><h2 className="mt-5">Fontes e recursos</h2><p>Base DEMO: {dateLabel(data.updated)} · America/Sao_Paulo</p><ul className="mapping"><li><strong>Fixtures e CSV sintético</strong><span>Implementado · SQLite do preview</span></li><li><strong>Documentos</strong><span>Simulado · fixture por caso · upload real bloqueado</span></li><li><strong>Moltrio financeiro</strong><span>{data.blocked ? 'Simulação: HTTP 500 · acesso negado · dado desatualizado · sem retentativa' : 'Desligado · requer validação de contrato e competência'}</span></li><li><strong>IA e jobs</strong><span>Desligados</span></li><li><strong>Piloto interno</strong><span>Bloqueado · permissões por carteira e upload privado não comprovados</span></li></ul><details className="simulation"><summary>Testar falha de conexão (DEMO)</summary><button className="btn secondary" disabled={busy || data.blocked} onClick={() => { if (classifySource(500, 'AccessControl::Unauthorized') === 'blocked') void persist({ ...data, blocked: true }, 'Bloqueio simulado. Dados da fila preservados.'); }}>Simular acesso negado (500)</button> <button className="btn primary" disabled={busy || !data.blocked} onClick={() => void persist({ ...data, blocked: false }, 'Aviso simulado removido. A operação segue manual.')}>Manter somente modo manual</button></details></section>}
          {view === 'help' && <section className="panel subpage"><h2>Mini-runbook · DEMO</h2><ol className="runbook"><li>Em Fila D‑10, use Atualizar fila para reler o SQLite. O D‑10 é calculado em dias corridos a partir do vencimento informado; Danielle deve validar esse calendário.</li><li>Em Importação, carregue o modelo, mapeie, confira a prévia e aplique só novas linhas. Reimporte o modelo para verificar repetidos. Trate conflitos no vínculo, nunca pelo nome.</li><li>Abra um caso, vincule documentos sintéticos, confira a evidência e prepare para revisão. Valide internamente para ver o rascunho. Trocar documento reabre a conferência.</li><li>Em Pendências, registre motivo, responsável, prazo e próxima ação. Resolva e reavalie o caso; divergência continua impedindo revisão.</li><li>Reprocesse na conferência do próprio caso e da mesma competência. Em Saúde das fontes, simule acesso negado e volte a somente modo manual. Não há chamada real ou envio externo.</li></ol></section>}
        </>}
        {view === 'sources' && <PilotReadiness/>}
        {view === 'queue' && <footer className="workspace-footer"><CalendarDays size={14}/> D‑10 em dias corridos · Regra provisória <span>·</span> Referência DEMO: {dateLabel(clock())}</footer>}
      </main>
    </div>
    <Dialog open={!!selected} onOpenChange={o => { if (!o) { setOpened(null); setError(''); setNotice(''); } }}><DialogContent className="case-dialog" onCloseAutoFocus={e => { e.preventDefault(); opener.current?.focus(); }}><DialogTitle className="sr-only">Conferência: {selected?.client}</DialogTitle><DialogDescription className="sr-only">Documentos, valores, pendências e histórico do caso sintético.</DialogDescription>{selected && data && <CasePanel key={key(selected)} item={selected} busy={busy} error={error} notice={notice} close={() => { setOpened(null); setError(''); setNotice(''); }} save={(item, message) => persist({ ...data, updated: clock(), cases: cases.map(c => key(c) === key(item) ? item : c) }, message)}/>}</DialogContent></Dialog>
  </div>;
}
