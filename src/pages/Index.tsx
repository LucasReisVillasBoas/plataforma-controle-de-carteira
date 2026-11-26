import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CalendarDays, ChevronRight, Database, FileText, LayoutList, LockKeyhole, Plug } from 'lucide-react';
import { MoltrioCatalog } from '@/components/MoltrioCatalog';
import { MoltrioHealth } from '@/components/MoltrioHealth';
import { PilotReadiness } from '@/components/PilotReadiness';
import { billingToday } from '@/lib/prazos';

const navigation = [
  { id: 'queue', title: 'Fila D‑10', icon: LayoutList, description: 'Acompanhe os prazos de faturamento do pós-venda.' },
  { id: 'catalog', title: 'Catálogo de operadoras', icon: FileText, description: 'Consulte o cadastro de referência diretamente no Moltrio.' },
  { id: 'sources', title: 'Saúde das fontes', icon: Database, description: 'Verifique a conexão do G4 OS e as condições para liberar o faturamento.' },
] as const;
type View = typeof navigation[number]['id'];

export default function Index() {
  const [view, setView] = useState<View>('queue');
  const title = useRef<HTMLHeadingElement>(null);
  const navigated = useRef(false);
  const current = navigation.find(item => item.id === view)!;
  const today = billingToday().split('-').reverse().join('/');
  useEffect(() => { if (navigated.current) title.current?.focus(); }, [view]);
  function navigate(next: View) { navigated.current = true; setView(next); }

  return <div className="app-shell">
    <a className="skip" href="#conteudo">Ir para o conteúdo</a>
    <aside className="sidebar flex flex-col">
      <div className="brand"><div className="wordmark">Tua Seguros</div><div className="brand-caption">BENEFÍCIOS EMPRESARIAIS</div></div>
      <div className="side-main"><p className="eyebrow nav-label">FATURAMENTO</p><nav aria-label="Navegação principal">
        {navigation.map(({ id, title: label, icon: Icon }) => <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} aria-current={view === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={17} aria-hidden="true"/>{label}{view === id && <ChevronRight size={14} className="ml-auto nav-arrow" aria-hidden="true"/>}</button>)}
      </nav></div>
    </aside>
    <div className="workspace min-w-0">
      <header className="topbar flex items-center justify-between gap-3"><div className="breadcrumb"><span>Benefícios</span><ChevronRight size={13} aria-hidden="true"/><strong>Faturamento do pós-venda</strong></div><div className="top-user"><CalendarDays size={16} aria-hidden="true"/><span>São Paulo <strong>{today}</strong></span></div></header>
      <main id="conteudo" className="main-area">
        <div className="environment flex items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-2"><span className="demo-badge"><Plug size={13} aria-hidden="true"/> SOMENTE LEITURA</span><span>Fonte Moltrio via G4 OS</span></div><span>Faturamento não habilitado</span></div>
        <div className="page-heading"><div className="eyebrow section-label"><span/> MESA DE OPERAÇÕES</div><h1 tabIndex={-1} ref={title}>{current.title}</h1><p>{current.description}</p></div>
        {view === 'queue' && <section className="panel subpage" aria-labelledby="queue-unavailable"><div className="flex items-start gap-3"><span className="metric-icon shrink-0"><LockKeyhole size={19} aria-hidden="true"/></span><div><h2 id="queue-unavailable">Fila de faturamento indisponível</h2><p>O catálogo de operadoras está disponível para consulta. Os dados de contratos, faturas e documentos ainda não têm acesso validado para esta fila.</p><p>Os indicadores ficam indisponíveis até existir uma fonte financeira validada. Isso não significa que não há casos.</p></div></div><div className="mt-3 flex flex-wrap gap-2"><button className="btn primary" onClick={() => navigate('sources')}>Ver saúde das fontes <ArrowRight size={15} aria-hidden="true"/></button><button className="btn secondary" onClick={() => navigate('catalog')}>Abrir catálogo</button></div></section>}
        {view === 'catalog' && <MoltrioCatalog/>}
        {view === 'sources' && <><MoltrioHealth/><PilotReadiness/></>}
      </main>
    </div>
  </div>;
}
