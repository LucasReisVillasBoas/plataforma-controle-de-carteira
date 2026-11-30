import { useState } from 'react';
import {
  actionNames,
  delegableCatalog,
  emptyMandate,
  grantName,
  scopeName,
  states,
  summarize,
  type Catalog,
  type Detail,
  type Grant,
  type Mandate,
  type Page,
  type Person,
} from './model';
import { AccessSummary, Checklist, ErrorNotice, GrantsEditor, Pager, QueryView,  } from './shared';
import { useCommand, useQuery } from './operations';

export function EffectiveAccess({ person, catalog }: { person: Detail; catalog: Catalog }) {
  return (
    <section className="adm-section">
      <h3>Acesso efetivo por carteira</h3>
      {person.effective.length ? (
        <ul className="adm-detail-list">
          {person.effective.map((item, i) => {
            const profile = catalog.profiles.find(
              (p) => p.id === item.source || 'profile:' + p.id === item.source,
            );
            return (
              <li key={i}>
                <strong>{scopeName(catalog, item.scopeId)}</strong> · {actionNames[item.action]}{' '}
                <small>
                  Origem: {profile?.name ?? (item.source === 'direct' ? 'Concessão direta' : 'Perfil atribuído')}
                </small>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="adm-muted">Nenhuma ação de carteira disponível.</p>
      )}
    </section>
  );
}

function GrantForm({ person, catalog, onSaved }: { person: Detail; catalog: Catalog; onSaved: () => void }) {
  const [grants, setGrants] = useState(person.grants);
  const [version] = useState(person.version);
  const [review, setReview] = useState(false);
  const { run, error, pending } = useCommand();
  const previous = summarize(person.grants, catalog);
  const next = summarize(grants, catalog);
  const changed = JSON.stringify(grants) !== JSON.stringify(person.grants);
  return (
    <section className="adm-card">
      <h2>Editar acesso</h2>
      {review ? (
        <>
          <h3>Alterações no acesso efetivo</h3>
          <p>Ganha: {next.filter((a) => !previous.includes(a)).join(', ') || 'nenhuma ação'}.</p>
          <p>Perde: {previous.filter((a) => !next.includes(a)).join(', ') || 'nenhuma ação'}.</p>
          <h3>Concessões após salvar</h3>
          <ul className="adm-summary">
            {grants.map((g, i) => (
              <li key={i}>
                {scopeName(catalog, g.scopeId)} · {grantName(catalog, g)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <GrantsEditor catalog={catalog} value={grants} onChange={setGrants} />
      )}
      <ErrorNotice error={error} />
      <div className="adm-toolbar">
        <button
          className="adm-primary"
          disabled={!changed || pending}
          onClick={
            review
              ? () => void run('user.grants', { userId: person.id, version, grants }, onSaved)
              : () => setReview(true)
          }
        >
          {review ? 'Salvar permissões' : 'Revisar permissões'}
        </button>
        {review && (
          <button disabled={pending} onClick={() => setReview(false)}>
            Voltar
          </button>
        )}
      </div>
    </section>
  );
}

function MandateForm({
  person,
  catalog,
  onSaved,
}: {
  person: Detail;
  catalog: Catalog;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Mandate>({ ...emptyMandate, ...person.mandate });
  const [version] = useState(person.version);
  const [emails, setEmails] = useState(draft.emails.join('\n'));
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState('');
  const [review, setReview] = useState(false);
  const members = useQuery<Page<Person>>('users.list', { search, ...(cursor && { cursor }), limit: 20 });
  const { run, error, pending } = useCommand();
  const addresses = [
    ...new Set(
      emails
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const valid = addresses.every((email) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email));
  return (
    <section className="adm-card">
      <h2>Delegação e auditoria</h2>
      <p>O mandato limita as pessoas, destinatários, carteiras e ações que este gestor pode administrar.</p>
      <label>
        Buscar membros para o mandato
        <input
          value={search}
          type="search"
          onChange={(e) => {
            setSearch(e.target.value);
            setCursor('');
            setReview(false);
          }}
        />
      </label>
      <QueryView query={members}>
        {(page) => (
          <>
            <Checklist
              legend="Membros gerenciáveis"
              options={page.items
                .filter((p) => p.id !== person.id && p.role !== 'owner')
                .map((p) => ({ id: p.id, name: p.email }))}
              value={draft.members}
              onChange={(ids) => {
                setDraft({ ...draft, members: ids });
                setReview(false);
              }}
            />
            <Pager cursor={cursor} next={page.nextCursor} change={setCursor} />
          </>
        )}
      </QueryView>
      <label>
        E-mails que o gestor pode convidar
        <textarea
          rows={3}
          value={emails}
          onChange={(e) => {
            setEmails(e.target.value);
            setReview(false);
          }}
          placeholder="Um endereço por linha"
        />
      </label>
      {!valid && <p className="adm-error">Confira os endereços de e-mail.</p>}
      <Checklist
        legend="Carteiras delegáveis"
        options={catalog.scopes}
        value={draft.scopes}
        onChange={(scopes) => {
          setDraft({ ...draft, scopes });
          setReview(false);
        }}
      />
      <Checklist
        legend="Ações delegáveis"
        options={catalog.actions.map((a) => ({ id: a, name: actionNames[a] }))}
        value={draft.actions}
        onChange={(actions) => {
          setDraft({ ...draft, actions });
          setReview(false);
        }}
      />
      <label className="adm-check">
        <input
          type="checkbox"
          checked={draft.auditor}
          onChange={(e) => {
            setDraft({ ...draft, auditor: e.target.checked });
            setReview(false);
          }}
        />
        Mandato de auditor, somente leitura de diretório e histórico dos membros selecionados
      </label>
      {review && (
        <div className="adm-notice">
          Aplicar a {person.email} um mandato com {draft.members.length} membro(s), {addresses.length}{' '}
          destinatário(s), {draft.scopes.length} carteira(s) e {draft.actions.length} ação(ões)? Auditoria{' '}
          {draft.auditor ? 'habilitada' : 'desabilitada'}.
        </div>
      )}
      <ErrorNotice error={error} />
      <button
        disabled={!valid || pending}
        onClick={
          review
            ? () =>
                void run(
                  'user.mandate',
                  { userId: person.id, version, mandate: { ...draft, emails: addresses } },
                  onSaved,
                )
            : () => setReview(true)
        }
      >
        {review ? 'Salvar mandato' : 'Revisar mandato'}
      </button>
    </section>
  );
}

function PersonDetail({
  id,
  me,
  catalog,
  refreshMe,
  onClose,
}: {
  id: string;
  me: Detail;
  catalog: Catalog;
  refreshMe: () => void;
  onClose: () => void;
}) {
  const query = useQuery<Detail>('user.get', { userId: id });
  const [panel, setPanel] = useState('');
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState<{ operation: string; version: number }>();
  const { run, error, pending } = useCommand();
  const updated = () => {
    setPanel('');
    setTarget(undefined);
    setNotice('Alteração registrada.');
    query.refresh();
    refreshMe();
  };
  return (
    <>
      <button className="adm-back" onClick={onClose}>
        ← Voltar aos usuários
      </button>
      <QueryView query={query}>
        {(person) => (
          <>
            <header className="adm-heading">
              <div>
                <h2>{person.name || 'Ficha da pessoa'}</h2>
                <p>{person.email}</p>
              </div>
              <span className="adm-tag">{states[person.status] || person.status}</span>
            </header>
            {notice && (
              <p role="status" className="adm-notice">
                {notice}
              </p>
            )}
            <section className="adm-card">
              <h2>Vínculo e permissões</h2>
              <p>{person.role === 'owner' ? 'Titular da TUA' : 'Membro da TUA'}</p>
              <h3>Concessões atribuídas</h3>
              {person.grants.length ? (
                <ul className="adm-summary">
                  {person.grants.map((g, i) => (
                    <li key={i}>
                      {scopeName(catalog, g.scopeId)} · {grantName(catalog, g)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="adm-muted">Sem concessões atribuídas.</p>
              )}
              <EffectiveAccess person={person} catalog={catalog} />
              <div className="adm-toolbar">
                {person.canManage && ['active','suspended'].includes(person.status) && (
                  <button
                    onClick={() => {
                      setTarget(undefined);
                      setPanel(panel === 'grants' ? '' : 'grants');
                    }}
                  >
                    Editar permissões
                  </button>
                )}
                {me.capabilities.owner && person.role !== 'owner' && person.status === 'active' && (
                  <button
                    onClick={() => {
                      setTarget(undefined);
                      setPanel(panel === 'mandate' ? '' : 'mandate');
                    }}
                  >
                    Editar mandato
                  </button>
                )}
                {person.canManage &&
                  person.role !== 'owner' &&
                  person.id !== me.id &&
                  person.status !== 'revoked' && (
                    <>
                      {['active', 'suspended'].includes(person.status) && <button
                        onClick={() => {
                          setPanel('');
                          setTarget({
                            operation: person.status === 'active' ? 'suspended' : 'active',
                            version: person.version,
                          });
                        }}
                      >
                        {person.status === 'active' ? 'Suspender acesso' : 'Reativar acesso'}
                      </button>}
                      <button
                        onClick={() => {
                          setPanel('');
                          setTarget({ operation: 'revoked', version: person.version });
                        }}
                      >
                        Revogar acesso
                      </button>
                    </>
                  )}
                {me.capabilities.owner && person.role !== 'owner' && person.status === 'active' && (
                  <button
                    onClick={() => {
                      setPanel('');
                      setTarget({ operation: 'transfer', version: person.version });
                    }}
                  >
                    Propor transferência de titularidade
                  </button>
                )}
              </div>
            </section>
            {panel === 'grants' && (
              <GrantForm person={person} catalog={delegableCatalog(catalog, me)} onSaved={updated} />
            )}
            {panel === 'mandate' && <MandateForm person={person} catalog={catalog} onSaved={updated} />}
            {target && (
              <section className="adm-card">
                <h2>
                  {
                    {
                      active: 'Revisar reativação',
                      revoked: 'Revogar vínculo',
                      suspended: 'Suspender vínculo',
                      transfer: 'Transferir titularidade',
                    }[target.operation]
                  }
                </h2>
                <p>
                  {
                    {
                      active: 'Ao reativar, a pessoa poderá usar estas permissões:',
                      suspended: 'A próxima operação protegida será bloqueada.',
                      revoked: 'A revogação encerra as concessões. Um retorno exigirá novo convite.',
                      transfer:
                        'O destinatário deverá aceitar a titularidade. A proposta e o aceite exigem login recente.',
                    }[target.operation]
                  }
                </p>
                {target.operation === 'active' && <AccessSummary catalog={catalog} grants={person.grants} />}
                <p>
                  <strong>{person.email}</strong>
                </p>
                <ErrorNotice error={error} />
                <div className="adm-toolbar">
                  <button
                    className="adm-primary"
                    disabled={pending}
                    onClick={() =>
                      void run(
                        target.operation === 'transfer' ? 'transfer.propose' : 'user.status',
                        target.operation === 'transfer'
                          ? { userId: id }
                          : { userId: id, version: target.version, status: target.operation, reviewed: true },
                        updated,
                      )
                    }
                  >
                    Confirmar
                  </button>
                  <button disabled={pending} onClick={() => setTarget(undefined)}>
                    Cancelar
                  </button>
                </div>
              </section>
            )}
          </>
        )}
      </QueryView>
    </>
  );
}

export function People({
  me,
  catalog,
  refreshMe,
  onInvite,
}: {
  me: Detail;
  catalog: Catalog;
  refreshMe: () => void;
  onInvite: () => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [profileId, setProfile] = useState('');
  const [cursor, setCursor] = useState('');
  const [selected, setSelected] = useState('');
  const query = useQuery<Page<Person>>(
    'users.list',
    {
      ...(search && { search }),
      ...(status && { status }),
      ...(profileId && { profileId }),
      ...(cursor && { cursor }),
      limit: 20,
    },
    !selected,
  );
  if (selected)
    return (
      <PersonDetail
        key={selected}
        id={selected}
        me={me}
        catalog={catalog}
        refreshMe={refreshMe}
        onClose={() => {
          setSelected('');
          query.refresh();
        }}
      />
    );
  return (
    <>
      <header className="adm-heading">
        <h2>Usuários</h2>
        {me.capabilities.invite && (
          <button className="adm-primary" onClick={onInvite}>
            Adicionar usuário
          </button>
        )}
      </header>
      <div className="adm-toolbar">
        <label>
          Buscar usuários
          <input
            type="search"
            placeholder="Nome ou e-mail"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCursor('');
            }}
          />
        </label>
        <label>
          Situação
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setCursor('');
            }}
          >
            <option value="">Todas</option>
            {['active', 'pending', 'suspended', 'revoked'].map((s) => (
              <option key={s} value={s}>
                {states[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Perfil
          <select
            value={profileId}
            onChange={(e) => {
              setProfile(e.target.value);
              setCursor('');
            }}
          >
            <option value="">Todos</option>
            {catalog.profiles.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <QueryView query={query}>
        {(page) => (
          <>
            <p className="adm-muted">{page.total} vínculo(s) encontrado(s)</p>
            {page.items.length ? (
              <ul className="adm-directory">
                {page.items.map((p) => (
                  <li key={p.id}>
                    <div>
                      <strong>{p.name || p.email}</strong>
                      {p.name && p.name !== p.email && <small>{p.email}</small>}
                    </div>
                    <span className="adm-tag">{states[p.status]}</span>
                    <button aria-label={'Abrir ficha de ' + p.email} onClick={() => setSelected(p.id)}>
                      Abrir ficha
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="adm-empty">Nenhum usuário encontrado.</p>
            )}
            <Pager cursor={cursor} next={page.nextCursor} change={setCursor} />
          </>
        )}
      </QueryView>
    </>
  );
}
