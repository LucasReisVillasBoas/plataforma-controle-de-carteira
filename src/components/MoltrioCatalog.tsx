import { useRef, useState } from 'react';
import { AlertCircle, Database, RefreshCw } from 'lucide-react';
import { readMoltrioCatalog, type Insurer } from '@/lib/moltrio-catalog';

export function MoltrioCatalog() {
  const [last, setLast] = useState<{ records: Insurer[]; time: Date } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const locked = useRef(false);
  async function consult() {
    if (locked.current) return;
    locked.current = true; setLoading(true); setError('');
    try {
      const records = await readMoltrioCatalog();
      setLast(previous => previous?.records.length && !records.length ? previous : { records, time: new Date() });
      if (last?.records.length && !records.length) setError('A consulta não retornou registros. A última leitura válida foi preservada.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível consultar o Moltrio.'); }
    finally { locked.current = false; setLoading(false); }
  }
  return <section className="panel subpage" aria-labelledby="catalog-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3"><span className="metric-icon shrink-0"><Database size={19}/></span><div><h2 id="catalog-title">Catálogo Moltrio · leitura ao vivo</h2><p>Consulta restrita à Porto Saúde, no catálogo de benefícios ativos.</p></div></div>
      <button className="btn primary" disabled={loading} onClick={() => void consult()}><RefreshCw size={16}/> {loading ? 'Consultando…' : last ? 'Atualizar catálogo' : 'Consultar Moltrio'}</button>
    </div>
    <p>O resultado não é salvo nem alimenta a Fila D‑10. Faturamento, contratos e documentos não são consultados.</p>
    {error && <div role="alert" className="message warning"><AlertCircle size={16}/>{error}{last?.records.length ? ' Dados exibidos podem estar desatualizados.' : ''}</div>}
    <div role="status" aria-live="polite" className="muted text-sm">{loading ? 'Aguardando a conexão do G4 OS.' : last ? `Última leitura válida: ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(last.time)} (São Paulo)` : error ? '' : 'Nenhuma consulta nesta sessão.'}</div>
    {last && (last.records.length ? <dl className="mapping">{last.records.map(insurer => <div key={insurer.id} className="my-3 rounded-lg border p-3"><dt className="font-bold">{insurer.name}</dt><dd className="muted mt-1 text-sm">{insurer.abbr_name ?? 'Sem abreviação'} · Ativa</dd><dd className="muted mt-1 text-xs">ID do cadastro: {insurer.id} · ID da pessoa: {insurer.person_id}</dd></div>)}</dl> : <p>Nenhum cadastro encontrado para este recorte.</p>)}
  </section>;
}
