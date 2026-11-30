import { useState } from 'react';
import { useOperation } from './api';
import { UnitPicker } from './UnitPicker';
import { InvoiceDocuments } from './InvoiceDocuments';
import {
  can,
  closed,
  documentStates,
  day,
  invoiceName,
  localDay,
  personName,
  scopeName,
  statuses,
  type Invoice,
  type PanelProps,
  type Status,
} from './model';

const progressing: Status[] = ['collecting', 'waiting', 'discrepancy', 'checking'];
function transitions(status: Status): Status[] {
  const choices =
    status === 'checked'
      ? ['checked', 'checking', 'waiting', 'discrepancy', 'sent', 'cancelled']
      : [status, ...progressing, ...(status === 'open' ? [] : ['checked']), 'cancelled'];
  return [...new Set(choices)] as Status[];
}
function NewInvoice({ data, userId, changed }: PanelProps) {
  const [ids, setIds] = useState<string[]>([]);
  const [billingKey, setBillingKey] = useState('principal');
  const [competence, setCompetence] = useState(localDay().slice(0, 7));
  const [dueDate, setDue] = useState('');
  const [cutoff, setCutoff] = useState('');
  const op = useOperation();
  return (
    <form
      className="adm-section"
      onSubmit={(e) => {
        e.preventDefault();
        void op.run(
          'invoice.create',
          {
            unitIds: ids,
            billingKey: billingKey.trim(),
            competence: competence + '-01',
            ...(dueDate ? { dueDate } : {}),
            ...(cutoff ? { cutoff } : {}),
          },
          () => {
            setIds([]);
            changed('Fatura aberta.');
          },
        );
      }}
    >
      <UnitPicker
        units={data.units.filter(
          (u) => can(data, u.scopeId, 'edit') && (u.ownerId === userId || can(data, u.scopeId, 'handoff')),
        )}
        selected={ids}
        change={setIds}
      />
      <small>
        Selecione várias unidades apenas quando a operadora emitir uma única fatura para a mesma responsável.
      </small>
      <label>
        Referência da cobrança
        <input
          required
          maxLength={100}
          value={billingKey}
          onChange={(e) => setBillingKey(e.target.value)}
          placeholder="Mensalidade ou coparticipação"
        />
      </label>
      <div className="adm-toolbar">
        <label>
          Competência
          <input required type="month" value={competence} onChange={(e) => setCompetence(e.target.value)} />
        </label>
        <label>
          Vencimento
          <input type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label>
          Data de corte
          <input type="date" value={cutoff} onChange={(e) => setCutoff(e.target.value)} />
        </label>
      </div>
      {op.error && (
        <p role="alert" className="adm-error">
          {op.error}
        </p>
      )}
      <button className="adm-primary" disabled={op.busy || !competence || !ids.length}>
        Abrir fatura
      </button>
    </form>
  );
}
function InvoiceUpdate({ invoice, changed }: { invoice: Invoice; changed: PanelProps['changed'] }) {
  const [status, setStatus] = useState(invoice.status);
  const [pending, setPending] = useState(invoice.pending || '');
  const [nextAction, setNext] = useState(invoice.nextAction || '');
  const [evidence, setEvidence] = useState(invoice.evidence || '');
  const [lastContact, setLast] = useState(invoice.lastContact?.slice(0, 10) || '');
  const [contactName, setContactName] = useState(invoice.contactName || '');
  const [followUp, setFollowUp] = useState(invoice.followUp || '');
  const [sentAt, setSentAt] = useState('');
  const [documents, setDocuments] = useState(invoice.documents || []);
  const [dueDate, setDue] = useState(invoice.dueDate || '');
  const [cutoff, setCutoff] = useState(invoice.cutoff || '');
  const op = useOperation();
  const waiting = status === 'waiting' || status === 'discrepancy';
  return (
    <form
      className="adm-section"
      onSubmit={(e) => {
        e.preventDefault();
        void op.run(
          'invoice.update',
          {
            id: invoice.id,
            version: invoice.version,
            status,
            pending: pending.trim(),
            nextAction: nextAction.trim(),
            evidence: evidence.trim(),
            lastContact: lastContact || null,
            contactName: contactName.trim(),
            followUp: followUp || null,
            documents: documents.map((d) => ({ ...d, name: d.name.trim(), reference: d.reference?.trim() || '' })),
            ...(status === 'sent' && sentAt ? { sentAt: sentAt + ':00-03:00' } : {}),
            dueDate: dueDate || null,
            cutoff: cutoff || null,
          },
          () => changed('Fatura atualizada.'),
        );
      }}
    >
      <div className="adm-toolbar">
        <label>
          Situação da fatura
          <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
            {transitions(invoice.status).map((s) => (
              <option key={s} value={s}>
                {statuses[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Vencimento
          <input type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label>
          Data de corte
          <input type="date" value={cutoff} onChange={(e) => setCutoff(e.target.value)} />
        </label>
        <label>
          Último contato
          <input type="date" max={localDay()} value={lastContact} onChange={(e) => setLast(e.target.value)} />
        </label>
      </div>
      <label>
        Quem foi contatado
        <input maxLength={160} value={contactName} onChange={(e) => setContactName(e.target.value)} />
      </label>
      <label>
        Próxima cobrança
        <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
      </label>
      <label>
        {status === 'cancelled' ? 'Motivo do cancelamento' : 'Pendência'}
        <input
          required={waiting || status === 'cancelled'}
          maxLength={500}
          value={pending}
          onChange={(e) => setPending(e.target.value)}
        />
      </label>
      <label>
        Próxima ação
        <input required={waiting} maxLength={500} value={nextAction} onChange={(e) => setNext(e.target.value)} />
      </label>
      <label>
        Referência da evidência
        <input
          required={status === 'sent'}
          maxLength={500}
          value={evidence}
          onChange={(e) => setEvidence(e.target.value)}
          placeholder="Protocolo ou referência do comprovante"
        />
      </label>
      <InvoiceDocuments value={documents} change={setDocuments} />
      {status === 'sent' && (
        <label>
          Data e hora do envio (Brasília)
          <input type="datetime-local" value={sentAt} onChange={(e) => setSentAt(e.target.value)} />
          <small>Deixe em branco para registrar o horário atual.</small>
        </label>
      )}
      {status === 'sent' && <p className="adm-notice">Confirme o envio já realizado. A fatura será encerrada.</p>}
      {op.error && (
        <p className="adm-error" role="alert">
          {op.error}
        </p>
      )}
      <button className="adm-primary" disabled={op.busy}>
        {status === 'sent'
          ? 'Registrar envio'
          : status === 'cancelled'
            ? 'Confirmar cancelamento'
            : 'Salvar fatura'}
      </button>
    </form>
  );
}
export function Handoff({ invoice, data, changed, caseId }: { invoice: Invoice; caseId?: string } & PanelProps) {
  const [scopeId, setScope] = useState(invoice.scopeId);
  const [ownerId, setOwner] = useState('');
  const [reason, setReason] = useState('');
  const [returnDate, setReturn] = useState('');
  const op = useOperation();
  const tomorrow = new Date(localDay() + 'T12:00:00Z');
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const destinationHasUnit = data.units.some((u) => u.scopeId === scopeId && invoice.unitIds.includes(u.id));
  const returningAcrossTeams =
    scopeId !== invoice.scopeId && scopeId === invoice.returnScopeId && !destinationHasUnit;
  const scopes = data.scopes.filter(
    (s) =>
      s.actions.includes('handoff') &&
      (s.id === invoice.scopeId ||
        s.id === invoice.returnScopeId ||
        data.units.some((u) => u.scopeId === s.id && invoice.unitIds.includes(u.id))),
  );
  return (
    <form
      className="adm-section"
      onSubmit={(e) => {
        e.preventDefault();
        void op.run(
          'invoice.handoff',
          {
            id: invoice.id,
            version: invoice.version,
            scopeId,
            ownerId,
            reason: reason.trim(),
            ...(caseId ? { caseId } : {}),
            ...(returnDate ? { returnDate } : {}),
          },
          () => changed('Repasse da fatura registrado.'),
        );
      }}
    >
      <div className="adm-toolbar">
        <label>
          Equipe de destino
          <select
            value={scopeId}
            onChange={(e) => {
              setScope(e.target.value);
              setOwner('');
            }}
          >
            {scopes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Responsável pelo envio
          <select required value={ownerId} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Selecione</option>
            {data.people
              .filter(
                (p) =>
                  p.scopeId === scopeId &&
                  (!returningAcrossTeams || p.id === invoice.returnOwnerId) &&
                  (p.id !== invoice.ownerId || scopeId !== invoice.scopeId),
              )
              .map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Revisar devolução em <small>Para cobertura temporária</small>
          <input
            type="date"
            min={tomorrow.toISOString().slice(0, 10)}
            value={returnDate}
            onChange={(e) => setReturn(e.target.value)}
          />
        </label>
      </div>
      <label>
        Motivo do repasse
        <input required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {op.error && (
        <p role="alert" className="adm-error">
          {op.error}
        </p>
      )}
      <button disabled={op.busy || !ownerId || !reason.trim()}>Confirmar repasse</button>
    </form>
  );
}
function InvoiceDetail({ invoice, ...props }: { invoice: Invoice } & PanelProps) {
  const { data, userId } = props;
  const update =
    !invoice.summaryOnly && !closed(invoice) && can(data, invoice.scopeId, 'edit') && invoice.ownerId === userId;
  if (invoice.summaryOnly)
    return (
      <p className="adm-notice">
        O envio segue com {invoice.ownerName || personName(data, invoice.ownerId)} · {statuses[invoice.status]} ·
        Envio previsto {day(invoice.sendBy)}.
      </p>
    );
  return (
    <div className="carteira-detail">
      {invoice.needsOwner && (
        <p className="adm-notice">A responsável perdeu a elegibilidade. A liderança deve repassar esta fatura.</p>
      )}
      <dl className="carteira-facts">
        {[
          ['Cobrança', invoice.billingKey || 'principal'],
          ['Responsável pelo envio', invoice.ownerName || personName(data, invoice.ownerId)],
          ['Equipe', scopeName(data, invoice.scopeId)],
          ['Competência', invoice.competence.slice(0, 7)],
          ['Vencimento', day(invoice.dueDate)],
          ['Envio previsto · D−10', day(invoice.sendBy)],
          ['Corte', day(invoice.cutoff)],
          ['Último contato', day(invoice.lastContact)],
          ['Contato', invoice.contactName || '—'],
          ['Próxima cobrança', day(invoice.followUp)],
          ['Pendência', invoice.pending || '—'],
          ['Próxima ação', invoice.nextAction || '—'],
          ['Evidência', invoice.evidence || '—'],
          ...(invoice.returnDate
            ? [
                ['Revisar devolução', day(invoice.returnDate)],
                ['Responsável de origem', personName(data, invoice.returnOwnerId || null)],
              ]
            : []),
          ...(invoice.sentAt
            ? [
                [
                  'Envio registrado',
                  new Date(invoice.sentAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
                ],
              ]
            : []),
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3>Documentos da competência</h3>
      {invoice.documents?.length ? (
        <ul className="adm-summary">
          {invoice.documents.map((d, i) => (
            <li key={i}>
              {d.name} · {documentStates[d.status]}
              {d.reference ? ' · ' + d.reference : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-muted">Nenhum documento cadastrado.</p>
      )}
      <h3>Unidades vinculadas</h3>
      <ul className="adm-summary">
        {invoice.unitIds.map((id) => {
          const u = invoice.references?.find((u) => u.id === id) || data.units.find((u) => u.id === id);
          return (
            <li key={id}>
              {u
                ? u.company + ' · ' + u.number + (u.subsidiary ? ' · ' + u.subsidiary : '')
                : 'Unidade ' + id.slice(0, 8)}
            </li>
          );
        })}
      </ul>
      {update && (
        <details>
          <summary>Atualizar andamento</summary>
          <InvoiceUpdate key={invoice.version} invoice={invoice} changed={props.changed} />
        </details>
      )}
      {!closed(invoice) && can(data, invoice.scopeId, 'handoff') && (
        <details>
          <summary>Repassar fatura</summary>
          <Handoff key={invoice.version} invoice={invoice} {...props} />
        </details>
      )}
    </div>
  );
}
export function Invoices(props: PanelProps) {
  const { data, userId } = props;
  const [status, setStatus] = useState('active');
  const [period, setPeriod] = useState('');
  const [owner, setOwner] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const now = localDay();
  const items = data.invoices
    .filter(
      (i) =>
        (!owner || i.ownerId === owner) &&
        (status === 'all' || (status === 'active' ? !closed(i) : i.status === status)) &&
        (!period ||
          (period === 'late'
            ? !closed(i) && i.sendBy && i.sendBy < now
            : period === 'missing'
              ? !i.dueDate
              : period === 'followup'
                ? !closed(i) && i.followUp && i.followUp <= now
                : period === 'owner'
                  ? i.needsOwner
                  : Boolean(i.returnDate && i.returnDate <= now && !closed(i)))) &&
        [
          invoiceName(data, i),
          i.competence,
          i.id,
          i.billingKey,
          ...(i.references || []).map((r) => r.company + ' ' + r.number),
        ]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) => (a.sendBy ?? '9999').localeCompare(b.sendBy ?? '9999'));
  const index = Math.min(page, Math.max(0, Math.ceil(items.length / 30) - 1));
  return (
    <div className="carteira-stack">
      {data.units.some(
        (u) => can(data, u.scopeId, 'edit') && (u.ownerId === userId || can(data, u.scopeId, 'handoff')),
      ) && (
        <details className="adm-card">
          <summary>Nova fatura</summary>
          <NewInvoice {...props} />
        </details>
      )}
      <section className="adm-card">
        <h2>Fila de faturamento</h2>
        <div className="adm-toolbar" onChange={() => setPage(0)}>
          <label>
            Buscar fatura
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Empresa ou competência"
            />
          </label>
          <label>
            Responsável
            <select value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Todas visíveis</option>
              <option value={userId}>Minhas faturas</option>
              {[...new Set(data.invoices.map((i) => i.ownerId).filter((id) => id && id !== userId))].map((id) => (
                <option key={id} value={id}>
                  {data.invoices.find((i) => i.ownerId === id)?.ownerName || personName(data, id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Situação
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Em aberto</option>
              <option value="all">Todas</option>
              {Object.entries(statuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Prazo
            <select value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="">Todos</option>
              <option value="late">Envio em atraso</option>
              <option value="missing">Sem vencimento</option>
              <option value="followup">Cobrança a retomar</option>
              <option value="return">Devolução a revisar</option>
              <option value="owner">Repasse por perda de acesso</option>
            </select>
          </label>
        </div>
        <div className="carteira-rows">
          {items.slice(index * 30, index * 30 + 30).map((i) => (
            <details key={i.id}>
              <summary>
                {invoiceName(data, i)} <span className="adm-tag">{statuses[i.status]}</span>
                <small>
                  {i.competence.slice(0, 7)} · {i.billingKey || 'principal'} · Envio previsto {day(i.sendBy)} ·{' '}
                  {i.ownerName || personName(data, i.ownerId)}
                </small>
              </summary>
              <InvoiceDetail invoice={i} {...props} />
            </details>
          ))}
          {!items.length && <p className="adm-empty">Nenhuma fatura para os filtros selecionados.</p>}
        </div>
        {items.length > 30 && (
          <div className="adm-toolbar">
            <button disabled={index === 0} onClick={() => setPage(index - 1)}>
              Anterior
            </button>
            <span>
              Página {index + 1} de {Math.ceil(items.length / 30)}
            </span>
            <button disabled={(index + 1) * 30 >= items.length} onClick={() => setPage(index + 1)}>
              Próxima
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
