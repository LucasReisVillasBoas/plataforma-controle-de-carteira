import { useRef, useState } from 'react';
import { Plug, RefreshCw } from 'lucide-react';
import { checkMoltrioAvailability } from '@/lib/moltrio-catalog';

export function MoltrioHealth() {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function check() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setResult(null);
    try {
      await checkMoltrioAvailability();
      setResult({ ok: true, message: 'O índice da API respondeu. O acesso ao faturamento não foi verificado.' });
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : 'Não foi possível verificar a conexão.' });
    } finally { pending.current = false; setBusy(false); }
  }
  return <section className="panel subpage" aria-labelledby="health-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3"><span className="metric-icon shrink-0"><Plug size={19} aria-hidden="true"/></span><div><h2 id="health-title">Conexão Moltrio</h2><p>Verifica a disponibilidade da API via G4 OS, sem buscar clientes ou faturas.</p></div></div>
      <button className="btn primary" disabled={busy} onClick={() => void check()}><RefreshCw size={16} aria-hidden="true"/> {busy ? 'Verificando…' : 'Testar conexão'}</button>
    </div>
    <div role="status" className={result ? `message mt-3 ${result.ok ? 'success' : 'warning'}` : 'muted text-sm'}>{busy ? 'Consultando o índice da API.' : result?.message ?? 'Conexão não testada nesta tela.'}</div>
  </section>;
}
