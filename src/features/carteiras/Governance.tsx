import { useState } from 'react';
import { Link } from 'react-router-dom';
import { accessUrl } from '@/features/configuracoes/navigation';
import { actionNames, type Detail, type Page, type Person } from '@/features/usuarios/model';
import { useCommand, useQuery } from '@/features/usuarios/operations';
import { Pager, QueryView } from '@/features/usuarios/shared';
import { type PanelProps, type Scope } from './model';

type Props = Pick<PanelProps, 'data' | 'changed'>;

export function Governance({ data, changed }: Props) {
  const scopes = data.scopes.filter((scope) => scope.actions.includes('read') && scope.actions.includes('distribute'));
  const [scopeId, setScopeId] = useState('');
  const scope = scopes.find((item) => item.id === scopeId) ?? scopes[0];
  const [selected, setSelected] = useState('');
  const people = data.people.filter((person) => person.scopeId === scope?.id);
  const peopleIds = new Set(people.map((person) => person.id));
  const counts = new Map<string, number>();
  let needsOwner = 0;
  for (const unit of data.units) {
    if (unit.scopeId !== scope?.id) continue;
    if (!unit.ownerId || unit.needsOwner) needsOwner++;
    if (unit.ownerId) counts.set(unit.ownerId, (counts.get(unit.ownerId) ?? 0) + 1);
  }
  const contractsUrl = '?secao=carteiras&visao=contratos&equipe=' + (scope?.id ?? '');

  return (
    <div className="carteira-stack">
      <section className="adm-card">
        <header className="adm-heading">
          <h2>Responsáveis por equipe</h2>
          <Link to="?secao=configuracoes&grupo=equipes">Gerenciar equipes</Link>
        </header>
        {scope ? (
          <>
            <label>
              Equipe de carteiras
              <select value={scope.id} disabled={Boolean(selected)} onChange={(event) => setScopeId(event.target.value)}>
                {scopes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <p><Link to={contractsUrl + '&responsavel=pendente'}>
              {needsOwner} {needsOwner === 1 ? 'contrato precisa' : 'contratos precisam'} de responsável
            </Link></p>
            {people.length ? (
              <ul className="adm-directory" aria-label="Responsáveis habilitados">
                {people.map((person) => (
                  <li key={person.id}>
                    <strong>{person.name}</strong>
                    <Link to={contractsUrl + '&responsavel=' + person.id}
                      aria-label={'Ver contratos de ' + person.name}>{counts.get(person.id) ?? 0} {counts.get(person.id) === 1 ? 'contrato' : 'contratos'}</Link>
                  </li>
                ))}
              </ul>
            ) : <p className="adm-empty">Nenhuma pessoa habilitada a receber contratos desta equipe.</p>}
          </>
        ) : <p className="adm-empty">Nenhuma equipe disponível para distribuição.</p>}
      </section>
      {scope && (
        <section className="adm-card">
          <header className="adm-heading">
            <h2>Habilitar responsável</h2>
            <Link to={accessUrl('convites', true)}>Convidar nova pessoa</Link>
          </header>
          {selected ? (
            <Review key={scope.id + selected} scope={scope} personId={selected}
              cancel={() => setSelected('')} saved={(message) => { setSelected(''); changed(message); }} />
          ) : (
            <MemberSearch key={scope.id} enabledIds={peopleIds} select={setSelected} />
          )}
        </section>
      )}
      <Link to={accessUrl('usuarios')}>Gerenciar permissões de usuários</Link>
    </div>
  );
}

function MemberSearch({ enabledIds, select }: { enabledIds: Set<string>; select: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState('');
  const members = useQuery<Page<Person>>('users.list', { search, status: 'active', ...(cursor && { cursor }), limit: 20 });
  return (
    <>
      <label>
        Buscar pessoa por nome ou e-mail
        <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setCursor(''); }} />
      </label>
      <QueryView query={members}>{(page) => (
        <>
          {page.items.length ? (
            <ul className="adm-directory" aria-label="Pessoas com vínculo ativo">
              {page.items.map((person) => (
                <li key={person.id}>
                  <div><strong>{person.name || person.email}</strong>{person.name !== person.email && <small>{person.email}</small>}</div>
                  {enabledIds.has(person.id) ? <span className="adm-tag">Habilitada</span> : (
                    <button type="button" aria-label={'Revisar habilitação de ' + person.email}
                      onClick={() => select(person.id)}>Revisar habilitação</button>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="adm-empty">Nenhuma pessoa ativa encontrada.</p>}
          <Pager cursor={cursor} next={page.nextCursor} change={setCursor} />
        </>
      )}</QueryView>
    </>
  );
}

function Review({ scope, personId, cancel, saved }: {
  scope: Scope; personId: string; cancel: () => void; saved: (message: string) => void;
}) {
  const [revision, setRevision] = useState(0);
  const query = useQuery<Detail>('user.get', { userId: personId }, true, String(revision));
  return (
    <>
      <QueryView query={query}>{(person) => (
        <Confirmation key={revision} person={person} scope={scope} cancel={cancel} saved={saved}
          reload={() => setRevision((current) => current + 1)} />
      )}</QueryView>
      {!query.data && <button type="button" onClick={cancel}>Voltar à busca</button>}
    </>
  );
}

function Confirmation({ person, scope, cancel, saved, reload }: {
  person: Detail; scope: Scope; cancel: () => void; saved: (message: string) => void; reload: () => void;
}) {
  const { pending, error, run } = useCommand();
  const required = ['read', 'edit'] as const;
  const missing = required.filter((action) => !person.effective.some(
    (item) => item.scopeId === scope.id && item.action === action && item.source !== 'master',
  ));
  const eligible = person.canManage && person.status === 'active';
  return (
    <>
      <h3>{person.email}</h3>
      <p>Equipe: <strong>{scope.name}</strong></p>
      {!eligible ? <p>O vínculo desta pessoa não permite a habilitação.</p> :
        !missing.length ? <p>Esta pessoa já pode receber contratos da equipe.</p> : (
          <p>Para receber contratos desta equipe, a pessoa ganhará as permissões de {missing.map((action) => actionNames[action].toLowerCase()).join(' e ')}.</p>
        )}
      {error && <p role="alert" className="adm-error">{error}</p>}
      <div className="adm-toolbar">
        {error ? <button type="button" onClick={reload}>Atualizar permissões e revisar</button> :
          eligible && missing.length > 0 && (
            <button type="button" className="adm-primary" disabled={pending} onClick={() => void run(
              'user.grants', {
                userId: person.id, version: person.version,
                grants: [...person.grants, ...missing.map((action) => ({ scopeId: scope.id, action }))],
              },
              () => saved(person.email + ' pode receber contratos da equipe ' + scope.name + '.'),
            )}>{pending ? 'Habilitando…' : 'Confirmar habilitação'}</button>
          )}
        <button type="button" disabled={pending} onClick={cancel}>Voltar à busca</button>
      </div>
    </>
  );
}
