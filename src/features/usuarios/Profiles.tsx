import { useState } from 'react';
import { adminCall } from './api';
import { actionNames, scopeName, type Action, type Catalog, type Profile } from './model';
import { Checklist, ErrorNotice } from './shared';
import { useCommand } from './operations';

type Impact = {
  affected: {
    id: string;
    email: string;
    changes: { scopeId: string; added: Action[]; removed: Action[] }[];
  }[];
  added: Action[];
  removed: Action[];
  previewToken: string;
};
function ProfileForm({
  profile,
  catalog,
  onClose,
  onSaved,
}: {
  profile?: Profile;
  catalog: Catalog;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(profile?.name || '');
  const [actions, setActions] = useState<Action[]>(profile?.actions ?? []);
  const [archived, setArchived] = useState(Boolean(profile?.archived));
  const [replacementId, setReplacement] = useState('');
  const [impact, setImpact] = useState<Impact>();
  const [version] = useState(profile?.version);
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState('');
  const { pending, error, run } = useCommand();
  const args = {
    name: name.trim(),
    actions,
    archived,
    ...(profile && { id: profile.id, version }),
    ...(archived && replacementId && { replacementId }),
  };
  async function submit() {
    if (impact) {
      await run('profile.save', { ...args, previewToken: impact.previewToken }, onSaved);
      return;
    }
    setChecking(true);
    setFailure('');
    try {
      setImpact(await adminCall<Impact>('profile.preview', args));
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Falha ao calcular o impacto.');
    } finally {
      setChecking(false);
    }
  }
  return (
    <form
      className="adm-card"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2>{profile ? 'Editar perfil' : 'Novo perfil'}</h2>
      {impact ? (
        <>
          <p>
            <strong>{name.trim()}</strong>
            {archived ? ' · Arquivado para novas atribuições' : ''}
          </p>
          <p>Ações adicionadas: {impact.added.map((a) => actionNames[a]).join(', ') || 'nenhuma'}.</p>
          <p>Ações removidas: {impact.removed.map((a) => actionNames[a]).join(', ') || 'nenhuma'}.</p>
          <h3>Usuários afetados ({impact.affected.length})</h3>
          {impact.affected.length > 0 && (
            <ul className="adm-summary">
              {impact.affected.map((p) => (
                <li key={p.id}>
                  {p.email}
                  {p.changes.map((c) => (
                    <small key={c.scopeId}>
                      {scopeName(catalog, c.scopeId)} · Ganha:{' '}
                      {c.added.map((a) => actionNames[a]).join(', ') || 'nenhuma ação'} · Perde:{' '}
                      {c.removed.map((a) => actionNames[a]).join(', ') || 'nenhuma ação'}
                    </small>
                  ))}
                </li>
              ))}
            </ul>
          )}
          {replacementId && (
            <p>
              As atribuições atuais passam para {catalog.profiles.find((p) => p.id === replacementId)?.name}.
            </p>
          )}
        </>
      ) : (
        <fieldset className="adm-fields" disabled={checking}>
          <label>
            Nome do perfil
            <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <Checklist
            legend="Ações do perfil"
            value={actions}
            options={catalog.actions.map((id) => ({ id, name: actionNames[id] }))}
            onChange={setActions}
          />
          {profile && (
            <label className="adm-check">
              <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
              Arquivar para novas atribuições
            </label>
          )}
          {profile && archived && (
            <label>
              Substituição nas atribuições atuais
              <select value={replacementId} onChange={(e) => setReplacement(e.target.value)}>
                <option value="">Manter perfil atribuído</option>
                {catalog.profiles
                  .filter((p) => p.id !== profile.id && !p.archived)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </fieldset>
      )}
      <ErrorNotice error={error || failure} />
      <div className="adm-toolbar">
        <button className="adm-primary" disabled={checking || pending || !name.trim()} type="submit">
          {impact ? 'Salvar perfil' : 'Revisar impacto'}
        </button>
        <button
          disabled={pending || checking}
          type="button"
          onClick={impact ? () => setImpact(undefined) : onClose}
        >
          {impact ? 'Voltar à edição' : 'Cancelar'}
        </button>
      </div>
    </form>
  );
}

export function Profiles({ catalog, refresh }: { catalog: Catalog; refresh: () => void }) {
  const [editing, setEditing] = useState('');
  const [notice, setNotice] = useState('');
  return (
    <>
      <header className="adm-heading">
        <h2>Perfis e permissões</h2>
        <button
          className="adm-primary"
          onClick={() => {
            setNotice('');
            setEditing('new');
          }}
        >
          Criar perfil
        </button>
      </header>
      {notice && (
        <p role="status" className="adm-notice">
          {notice}
        </p>
      )}
      {editing && (
        <ProfileForm
          key={editing}
          profile={catalog.profiles.find((p) => p.id === editing)}
          catalog={catalog}
          onClose={() => setEditing('')}
          onSaved={() => {
            setEditing('');
            setNotice('Perfil salvo.');
            refresh();
          }}
        />
      )}
      {catalog.profiles.length ? (
        <ul className="adm-directory">
          {catalog.profiles.map((p) => (
            <li key={p.id}>
              <div>
                <strong>{p.name}</strong>
                <small>{p.actions.map((a) => actionNames[a]).join(' · ') || 'Sem ações'}</small>
              </div>
              <span className="adm-tag">{p.archived ? 'Arquivado' : 'Disponível'}</span>
              <button
                aria-label={'Editar perfil ' + p.name}
                onClick={() => {
                  setNotice('');
                  setEditing(p.id);
                }}
              >
                Editar
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-empty">Nenhum perfil cadastrado.</p>
      )}
    </>
  );
}
