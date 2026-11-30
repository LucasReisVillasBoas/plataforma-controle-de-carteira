import { useState } from 'react';
import { displayDate, type Page, type Person } from './model';
import { Pager, QueryView } from './shared';
import { useQuery } from './operations';

type Event = {
  id: string;
  actorId: string;
  userId?: string;
  operation: string;
  details: unknown;
  createdAt: string;
};
const operations: Record<string, string> = {
  'invite.create': 'Convite criado',
  'invite.resend': 'Reenvio de convite',
  'invite.cancel': 'Convite cancelado',
  'invite.accept': 'Convite aceito',
  'invite.reconcile': 'Conferência de entrega',
  'user.status': 'Situação do vínculo',
  'user.grants': 'Permissões alteradas',
  'user.mandate': 'Mandato alterado',
  'profile.save': 'Perfil salvo',
  'transfer.propose': 'Titularidade proposta',
  'transfer.accept': 'Titularidade aceita',
  'transfer.cancel': 'Transferência cancelada',
  'scope.create': 'Carteira criada',
  'portfolio.edit': 'Carteira editada',
  'portfolio.export': 'Carteiras exportadas',
};
const labels: Record<string, string> = {
  before: 'Antes',
  after: 'Depois',
  status: 'Situação',
  version: 'Versão',
  userId: 'Usuário',
  scopeId: 'Carteira',
  profileId: 'Perfil',
  action: 'Ação',
  name: 'Nome',
  affected: 'Usuários afetados',
  grants: 'Concessões',
  actions: 'Ações',
  scopes: 'Carteiras',
  members: 'Membros',
  email: 'E-mail',
  auditor: 'Auditoria',
  added: 'Adicionados',
  removed: 'Removidos',
};
function Values({ value }: { value: unknown }) {
  if (value == null) return <>—</>;
  if (Array.isArray(value))
    return value.length ? (
      <ul>
        {value.map((v, i) => (
          <li key={i}>
            <Values value={v} />
          </li>
        ))}
      </ul>
    ) : (
      <>Nenhum</>
    );
  if (typeof value === 'object')
    return (
      <dl className="adm-values">
        {Object.entries(value).map(([k, v]) => (
          <div key={k}>
            <dt>{labels[k] || k}</dt>
            <dd>
              <Values value={v} />
            </dd>
          </div>
        ))}
      </dl>
    );
  return <>{typeof value === 'boolean' ? (value ? 'Sim' : 'Não') : String(value)}</>;
}
function boundary(value: string, end: boolean) {
  if (!value) return undefined;
  return new Date(value + (end ? 'T23:59:59.999' : 'T00:00:00')).toISOString();
}
export function Audit() {
  const [personSearch, setPersonSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [operation, setOperation] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cursor, setCursor] = useState('');
  const members = useQuery<Page<Person>>('users.list', { search: personSearch, limit: 50 });
  const valid = !from || !to || from <= to;
  const query = useQuery<Page<Event>>(
    'audit.list',
    {
      ...(userId && { userId }),
      ...(operation && { operation }),
      from: boundary(from, false),
      to: boundary(to, true),
      ...(cursor && { cursor }),
      limit: 25,
    },
    valid,
  );
  function identity(id?: string) {
    const person = members.data?.items.find((p) => p.id === id);
    return person?.email || id || '—';
  }
  return (
    <>
      <header className="adm-heading">
        <h2>Histórico de acesso</h2>
      </header>
      <div className="adm-toolbar">
        <label>
          Buscar pessoa
          <input
            type="search"
            value={personSearch}
            onChange={(e) => {
              setPersonSearch(e.target.value);
              setUserId('');
              setCursor('');
            }}
          />
        </label>
        <label>
          Pessoa
          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setCursor('');
            }}
          >
            <option value="">Todas no meu alcance</option>
            {members.data?.items.map((m) => (
              <option key={m.id} value={m.id}>
                {m.email}
              </option>
            ))}
          </select>
        </label>
        <label>
          Operação
          <select
            value={operation}
            onChange={(e) => {
              setOperation(e.target.value);
              setCursor('');
            }}
          >
            <option value="">Todas</option>
            {Object.entries(operations).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Início
          <input
            type="date"
            max={to || undefined}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setCursor('');
            }}
          />
        </label>
        <label>
          Fim
          <input
            type="date"
            min={from || undefined}
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setCursor('');
            }}
          />
        </label>
      </div>
      {members.error && (
        <p className="adm-notice" role="status">
          Não foi possível carregar as pessoas. <button onClick={members.refresh}>Recarregar pessoas</button>
        </p>
      )}
      {!valid ? (
        <p className="adm-error" role="alert">
          O fim deve ser igual ou posterior ao início.
        </p>
      ) : (
        <QueryView query={query}>
          {(page) => (
            <>
              {page.items.length ? (
                page.items.map((event) => (
                  <details key={event.id} className="adm-card">
                    <summary>
                      {operations[event.operation] || event.operation} · {displayDate(event.createdAt)}
                    </summary>
                    <p>Responsável: {identity(event.actorId)}</p>
                    {event.userId && <p>Pessoa: {identity(event.userId)}</p>}
                    <Values value={event.details} />
                  </details>
                ))
              ) : (
                <p className="adm-empty">Nenhum evento encontrado.</p>
              )}
              <Pager cursor={cursor} next={page.nextCursor} change={setCursor} />
            </>
          )}
        </QueryView>
      )}
    </>
  );
}
