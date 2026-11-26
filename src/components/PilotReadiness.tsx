import { CheckCircle2, LockKeyhole } from 'lucide-react';

const items = [
  { label: 'Catálogo de referência', status: 'Verificado', text: 'O recorte da Porto Saúde foi validado anteriormente pela conexão em Ler.' },
  { label: 'Agenda contratual D‑10', status: 'Pendente', text: 'Danielle e TI: indicar um contrato ativo autorizado e o dia nominal exibido na tela do Moltrio. Validar a leitura de detalhe e o recorte por carteira. A agenda não depende de faturas.' },
  { label: 'Ambiente privado e isolamento por carteira', status: 'Bloqueado', text: 'Lucas, Fernando e TI: comprovar workspace, autorização no servidor e armazenamento privado; testar leitura, alteração e download com duas carteiras.' },
  { label: 'Referência de faturamento e calendário', status: 'Pendente', text: 'Danielle e TI: indicar um contrato e uma competência autorizados por canal seguro e aprovar o calendário D‑10 e a origem dos dados da carga inicial.' },
  { label: 'Primeira fila com dados reais', status: 'Bloqueado', text: 'Após comprovar os controles privados, iniciar em base separada, sem fixtures, com carga operacional autorizada. A leitura financeira depende de validação separada.' },
];

export function PilotReadiness() {
  return <section className="panel subpage mt-4" aria-labelledby="pilot-title">
    <div className="flex items-start gap-3">
      <span className="metric-icon shrink-0"><LockKeyhole size={19}/></span>
      <div><h2 id="pilot-title">Liberação do piloto interno</h2><p>O piloto está bloqueado. Este preview não aceita clientes, faturas ou documentos reais.</p></div>
    </div>
    <ul className="mt-3 divide-y">
      {items.map(({ label, status, text }) => <li key={label} className="flex items-start gap-3 py-3">
        {status === 'Verificado' ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-green-800" aria-hidden="true"/> : <LockKeyhole size={17} className="mt-0.5 shrink-0 text-amber-800" aria-hidden="true"/>}
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><strong className="text-sm">{label}</strong><span className={`status ${status === 'Verificado' ? 'reviewed' : 'pending'}`}>{status}</span></div><p className="mb-0">{text}</p></div>
      </li>)}
    </ul>
  </section>;
}
