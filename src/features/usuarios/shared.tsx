import { useState, type ReactNode } from 'react';
import type { useQuery } from './operations';
import { actionNames, grantName, scopeName, summarize, type Catalog, type Grant } from './model';

export function QueryView<T>({
  query,
  children,
}: {
  query: ReturnType<typeof useQuery<T>>;
  children: (data: T) => ReactNode;
}) {
  if (query.error)
    return (
      <div className="adm-notice" role="alert">
        {query.error}{' '}
        <button type="button" onClick={query.refresh}>
          Tentar novamente
        </button>
      </div>
    );
  if (!query.data)
    return (
      <p className="adm-muted" role="status">
        Carregando…
      </p>
    );
  return <>{children(query.data)}</>;
}

export function ErrorNotice({ error }: { error: string }) {
  return error ? (
    <div className="adm-error" role="alert">
      <p>{error}</p>
      <button type="button" onClick={() => window.location.reload()}>
        Descartar edição e recarregar
      </button>
    </div>
  ) : null;
}

export function Pager({
  cursor,
  next,
  change,
}: {
  cursor?: string;
  next?: string;
  change: (value: string) => void;
}) {
  if (!cursor && !next) return null;
  return (
    <div className="adm-toolbar adm-pagination">
      {cursor && <button onClick={() => change('')}>Primeira página</button>}
      {next && <button onClick={() => change(next)}>Próxima página</button>}
    </div>
  );
}

export function Checklist<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: { id: T; name: string }[];
  value: T[];
  onChange: (items: T[]) => void;
}) {
  return (
    <fieldset className="adm-choices">
      <legend>{legend}</legend>
      {options.length ? (
        options.map((option) => (
          <label key={option.id}>
            <input
              type="checkbox"
              checked={value.includes(option.id)}
              onChange={(e) =>
                onChange(e.target.checked ? [...value, option.id] : value.filter((id) => id !== option.id))
              }
            />
            {option.name}
          </label>
        ))
      ) : (
        <small>Nenhuma opção disponível.</small>
      )}
    </fieldset>
  );
}

export function GrantsEditor({
  value,
  onChange,
  catalog,
}: {
  value: Grant[];
  onChange: (next: Grant[]) => void;
  catalog: Catalog;
}) {
  const [scope, setScope] = useState('');
  const [choice, setChoice] = useState('');
  const profile = catalog.profiles.find((p) => p.id === choice);
  const action = catalog.actions.find((item) => item === choice);
  const duplicate = value.some(
    (item) => item.scopeId === scope && (item.action === choice || item.profileId === choice),
  );
  return (
    <section className="adm-section">
      <h3>Permissões por carteira</h3>
      {value.length > 0 && (
        <ul className="adm-rows">
          {value.map((grant, i) => (
            <li key={[grant.scopeId, grant.action || grant.profileId].join(':')}>
              <span>
                {scopeName(catalog, grant.scopeId)} · {grantName(catalog, grant)}
              </span>
              <button
                type="button"
                aria-label={
                  'Retirar ' + grantName(catalog, grant) + ' de ' + scopeName(catalog, grant.scopeId)
                }
                onClick={() => onChange(value.filter((_, idx) => idx !== i))}
              >
                Retirar
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="adm-toolbar">
        <label>
          Carteira
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">Selecione</option>
            {catalog.scopes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Perfil ou ação
          <select value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Selecione</option>
            <optgroup label="Perfis">
              {catalog.profiles
                .filter((p) => !p.archived)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Ações diretas">
              {catalog.actions.map((a) => (
                <option key={a} value={a}>
                  {actionNames[a]}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <button
          type="button"
          disabled={!scope || (!profile && !action) || duplicate}
          onClick={() =>
            onChange([
              ...value,
              profile ? { scopeId: scope, profileId: profile.id } : { scopeId: scope, action },
            ])
          }
        >
          Incluir permissão
        </button>
      </div>
    </section>
  );
}

export function AccessSummary({ grants, catalog }: { grants: Grant[]; catalog: Catalog }) {
  const entries = summarize(grants, catalog);
  return entries.length ? (
    <ul className="adm-summary">
      {entries.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  ) : (
    <p className="adm-muted">Sem permissões de carteira.</p>
  );
}
