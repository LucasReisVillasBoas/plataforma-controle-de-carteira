import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { call } from './api';
import { contractStatuses, day, invoiceName, statuses, type History, type PanelProps, type Status } from './model';

const actions: Record<string, string> = {
  'import.apply': 'Cadastro por importação',
  'unit.update': 'Atualização cadastral',
  'invoice.distribution': 'Mudança da responsável pelo envio',
  'distribution.apply': 'Redistribuição de contrato',
  'invoice.create': 'Abertura de fatura',
  'invoice.handoff': 'Repasse de fatura',
  'invoice.distributed': 'Transferência da fatura aberta',
  'invoice.group_preserved': 'Continuidade da fatura agrupada',
};
function operationLabel(operation: string) {
  const state = operation.startsWith('invoice.') ? statuses[operation.slice(8) as Status] : undefined;
  return actions[operation] || (state ? 'Fatura · ' + state : operation);
}
export function HistoryPanel({ data, userId }: PanelProps) {
  const [filter, setFilter] = useState('');
  const [cursors, setCursors] = useState<(string | number)[]>([]);
  const cursor = cursors[cursors.length - 1];
  const query = useQuery({
    queryKey: ['tua-carteiras-history', userId, filter, cursor ?? '', data.history[0]?.id ?? ''],
    queryFn: ({ signal }) =>
      call<{ items: History[]; nextCursor: string | number | null }>(
        'history.list',
        {
          ...(filter ? { [filter.startsWith('u') ? 'unitId' : 'invoiceId']: filter.slice(1) } : {}),
          ...(cursor ? { beforeId: cursor } : {}),
          limit: 50,
        },
        signal,
      ),
    gcTime: 0,
    retry: false,
  });
  return (
    <section className="adm-card">
      <h2>Histórico da carteira</h2>
      <label>
        Contrato ou fatura
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setCursors([]);
          }}
        >
          <option value="">Todos os registros autorizados</option>
          <optgroup label="Contratos">
            {data.units.map((u) => (
              <option key={u.id} value={'u' + u.id}>
                {u.company} · {u.number} · {u.subsidiary}
              </option>
            ))}
          </optgroup>
          <optgroup label="Faturas">
            {data.invoices.map((i) => (
              <option key={i.id} value={'f' + i.id}>
                {invoiceName(data, i)} · {i.competence.slice(0, 7)}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      {query.error && (
        <p role="alert" className="adm-error">
          {query.error.message} <button onClick={() => void query.refetch()}>Tentar novamente</button>
        </p>
      )}
      {!query.data && !query.error && <p role="status">Carregando histórico…</p>}
      {query.data &&
        (query.data.items.length ? (
          <ul className="adm-rows">
            {query.data.items.map((ev) => {
              const unit = data.units.find((u) => u.id === ev.unitId);
              const invoice = data.invoices.find((i) => i.id === ev.invoiceId);
              return (
                <li key={ev.id}>
                  <div>
                    <strong>{operationLabel(ev.operation)}</strong>
                    <small>
                      {new Date(ev.at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
                      {!unit && !invoice && ev.itemLabel ? ' · ' + ev.itemLabel : ''}
                      {unit ? ' · ' + unit.company + ' · ' + unit.number : ''}
                      {invoice ? ' · ' + invoiceName(data, invoice) + ' · ' + invoice.competence.slice(0, 7) : ''}
                    </small>
                    {ev.effectiveDate && <p>Vigência {day(ev.effectiveDate)}</p>}
                    {ev.actorName && <p>Registrado por {ev.actorName}</p>}
                    {ev.fromOwnerName && <p>De {ev.fromOwnerName}</p>}
                    {ev.toOwnerName && <p>Para {ev.toOwnerName}</p>}
                    {ev.reason && <p>{ev.reason}</p>}
                    {ev.changes?.before && ev.changes?.after && (
                      <dl>
                        {(['before', 'after'] as const).map((phase) => {
                          const record = ev.changes![phase];
                          return (
                            <div key={phase}>
                              <dt>{phase === 'before' ? 'Antes' : 'Depois'}</dt>
                              <dd>
                                {contractStatuses[record.contractStatus]} · Vidas{' '}
                                {record.lives ?? 'sem informação'} · {day(record.livesDate)}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="adm-empty">Nenhum evento de carteira disponível para esta seleção.</p>
        ))}
      <div className="adm-toolbar">
        {cursors.length > 0 && <button onClick={() => setCursors((c) => c.slice(0, -1))}>Mais recentes</button>}
        {query.data?.nextCursor && (
          <button onClick={() => setCursors((c) => [...c, query.data!.nextCursor!])}>Mais antigos</button>
        )}
      </div>
    </section>
  );
}
