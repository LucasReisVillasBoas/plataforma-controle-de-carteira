import { useState } from 'react';
import { useOperation } from './api';
import { can, invoiceName, localDay, personName, type PanelProps, type Unit } from './model';
import { UnitPicker } from './UnitPicker';
type Measures = {
  companies: number;
  units: number;
  lives: number | null;
  missingLives: number;
  zeroLives: number;
  livesDates: unknown;
  branches: Record<string, number>;
  insurers: Record<string, number>;
  openInvoices: number;
  dueInTenDays: number;
  sendsInTenDays: number;
  missingDueDate: number;
  discrepancies: number;
};
function breakdown(value: Record<string, number>) {
  return (
    Object.entries(value || {})
      .map(([name, total]) => name + ' (' + total + ')')
      .join(', ') || '—'
  );
}
type Preview = {
  token: string;
  items: { unitId: string; fromOwnerId: string | null; toOwnerId: string }[];
  moveInvoices: string[];
  keepInvoices: string[];
  groupedInvoices: string[];
  partialGroups: string[];
  invoiceDetails?: { id: string; fromOwnerId: string | null; toOwnerId: string | null }[];
  metrics: { scopeId: string; ownerId: string | null; before: Measures; after: Measures }[];
};
export function Distribution({
  data,
  changed,
  request,
  unit,
}: PanelProps & { request?: { id: string; unitId: string }; unit?: Unit }) {
  const scopes = data.scopes.filter((s) => s.actions.includes('distribute') && s.actions.includes('read'));
  const fixedId = unit?.id ?? request?.unitId;
  const restricted = unit ?? data.units.find((u) => u.id === request?.unitId);
  const [origin, setOrigin] = useState('');
  const [sourceOwner, setSourceOwner] = useState('');
  const [destination, setDestination] = useState(restricted?.scopeId ?? '');
  const [ownerId, setOwnerId] = useState('');
  const [unitIds, setUnits] = useState<string[]>(fixedId ? [fixedId] : []);
  const [effectiveDate, setDate] = useState(localDay);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const { busy, run, error } = useOperation();
  const eligible = data.units.filter(
    (u) =>
      can(data, u.scopeId, 'distribute') &&
      (!origin || u.scopeId === origin) &&
      (!sourceOwner || (u.ownerId || '-') === sourceOwner),
  );
  const members = data.people.filter((p) => p.scopeId === destination);
  const assignment = restricted?.scheduled?.filter((s) => s.effectiveDate <= effectiveDate).pop() ?? restricted;
  const sameAssignment = (id: string) => assignment?.scopeId === destination && assignment?.ownerId === id;
  const args = { unitIds, scopeId: destination, ownerId, effectiveDate, reason: reason.trim() };
  const valid = unitIds.length && scopes.some((s) => s.id === destination) &&
    members.some((p) => p.id === ownerId) && !sameAssignment(ownerId) && effectiveDate && reason.trim();
  return (
    <form
      className="adm-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || busy) return;
        if (preview)
          void run(
            'distribution.apply',
            { ...args, token: preview.token, ...(request ? { caseId: request.id } : {}) },
            () => {
              setPreview(null);
              setUnits(fixedId ? [fixedId] : []);
              changed('Distribuição registrada para a vigência escolhida.');
            },
          );
        else void run<Preview>('distribution.preview', args, setPreview);
      }}
    >
      <h2>{unit ? 'Responsável pelo contrato' : 'Distribuir contratos'}</h2>
      <fieldset disabled={busy || Boolean(preview)} className="carteira-fields">
        {fixedId ? (
          <p>
            {request ? 'Contrato solicitado' : 'Contrato'}: {restricted?.company} · {restricted?.number}
          </p>
        ) : (
          <>
            <div className="adm-toolbar">
              <label>
                Equipe de origem
                <select
                  value={origin}
                  onChange={(e) => {
                    setOrigin(e.target.value);
                    setSourceOwner('');
                    setUnits([]);
                  }}
                >
                  <option value="">Todas as equipes autorizadas</option>
                  {scopes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Responsável atual
                <select
                  value={sourceOwner}
                  onChange={(e) => {
                    setSourceOwner(e.target.value);
                    setUnits([]);
                  }}
                >
                  <option value="">Todas</option>
                  {[
                    ...new Set(
                      data.units
                        .filter((u) => can(data, u.scopeId, 'distribute') && (!origin || u.scopeId === origin))
                        .map((u) => u.ownerId || '-'),
                    ),
                  ].map((id) => (
                    <option key={id} value={id}>
                      {personName(data, id === '-' ? null : id)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <UnitPicker units={eligible} selected={unitIds} change={setUnits} />
          </>
        )}
        <div className="adm-toolbar">
          <label>
            Equipe de destino
            <select
              required
              value={destination}
              onChange={(e) => {
                setDestination(e.target.value);
                setOwnerId('');
              }}
            >
              <option value="">Selecione</option>
              {scopes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nova responsável
            <select required value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">Selecione</option>
              {members.map((p) => (
                <option key={p.id} value={p.id} disabled={sameAssignment(p.id)}>
                  {p.name}{sameAssignment(p.id) ? ' (titular na vigência)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Início da vigência
            <input
              type="date"
              required
              min={localDay()}
              value={effectiveDate}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        </div>
        {destination && !members.length && (
          <p className="adm-notice">Nenhuma pessoa está habilitada a receber contratos nesta equipe.</p>
        )}
        <label>
          Motivo
          <textarea required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </fieldset>
      {preview && (
        <section className="carteira-preview" aria-label="Prévia da distribuição">
          <h3>Impacto da distribuição</h3>
          <p>
            {preview.items.length} unidade(s) · {preview.moveInvoices.length} fatura(s) acompanham a mudança ·{' '}
            {preview.keepInvoices.length} mantêm a responsável.
          </p>
          {preview.moveInvoices.length + preview.keepInvoices.length > 0 && (
            <div>
              <h3>Responsáveis pelo envio na vigência</h3>
              <ul className="adm-summary">
                {[...preview.moveInvoices, ...preview.keepInvoices].map((id) => {
                  const invoice = data.invoices.find((i) => i.id === id);
                  const moved = preview.moveInvoices.includes(id);
                  const details = preview.invoiceDetails?.find((i) => i.id === id);
                  const holder = details?.toOwnerId || (moved ? ownerId : invoice?.ownerId);
                  return (
                    <li key={id}>
                      {invoice
                        ? invoiceName(data, invoice) +
                          ' · ' +
                          invoice.competence.slice(0, 7) +
                          ' · ' +
                          (invoice.billingKey || 'principal')
                        : 'Fatura ' + id.slice(0, 8)}{' '}
                      · {moved ? 'Passa para ' : 'Permanece com '}
                      {invoice?.ownerId === holder && invoice?.ownerName
                        ? invoice.ownerName
                        : personName(data, holder || null)}
                      {preview.partialGroups.includes(id)
                        ? ' · Grupo parcialmente selecionado'
                        : preview.groupedInvoices.includes(id)
                          ? ' · Grupo completo'
                          : ''}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="carteira-table">
            <table>
              <caption>Carga de trabalho por responsável na data de vigência</caption>
              <thead>
                <tr>
                  {[
                    'Equipe e responsável',
                    'Cenário',
                    'Unidades',
                    'Empresas',
                    'Vidas informadas',
                    'Datas das vidas',
                    'Sem vidas informadas',
                    'Zero vidas',
                    'Faturas abertas',
                    'Vencem em 10 dias',
                    'Envios D−10 em 10 dias',
                    'Divergências',
                    'Sem vencimento',
                    'Ramos',
                    'Seguradoras',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.metrics.flatMap((m) =>
                  (['before', 'after'] as const).map((stage) => {
                    const v = m[stage];
                    const dates = Array.isArray(v.livesDates)
                      ? v.livesDates.join(', ')
                      : typeof v.livesDates === 'object' && v.livesDates
                        ? Object.keys(v.livesDates).join(', ')
                        : String(v.livesDates ?? '');
                    return (
                      <tr key={m.scopeId + (m.ownerId ?? '-') + stage}>
                        <th scope="row">
                          {data.scopes.find((s) => s.id === m.scopeId)?.name} · {personName(data, m.ownerId)}
                        </th>
                        <td>{stage === 'before' ? 'Antes' : 'Depois'}</td>
                        {[
                          v.units,
                          v.companies,
                          v.lives ?? 'Sem informação',
                          dates || '—',
                          v.missingLives,
                          v.zeroLives,
                          v.openInvoices,
                          v.dueInTenDays,
                          v.sendsInTenDays,
                          v.discrepancies,
                          v.missingDueDate,
                          breakdown(v.branches),
                          breakdown(v.insurers),
                        ].map((value, index) => (
                          <td key={index}>{value}</td>
                        ))}
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}
      <div className="adm-toolbar">
        {preview && (
          <button type="button" disabled={busy} onClick={() => setPreview(null)}>
            Revisar seleção
          </button>
        )}
        <button className="adm-primary" disabled={!valid || busy}>
          {busy ? 'Aguarde…' : preview ? 'Confirmar distribuição' : 'Simular distribuição'}
        </button>
      </div>
    </form>
  );
}
