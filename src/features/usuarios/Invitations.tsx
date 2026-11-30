import { useState } from 'react';
import { type Catalog, type Grant, displayDate, states } from './model';
import { AccessSummary, ErrorNotice, GrantsEditor, Pager, QueryView } from './shared';
import { useCommand, useQuery } from './operations';

type Invitation = {
  id: string;
  email: string;
  status: string;
  generation: number;
  expires_at: string;
  created_at: string;
  last_attempt_at?: string;
  last_error?: string;
  proposal: { grants: Grant[] };
};
type InvitePage = { items: Invitation[]; next_cursor?: string };
const openStates = ['queued', 'sending', 'sent', 'failed', 'uncertain'];
const allStates = [...openStates, 'accepted', 'expired', 'cancelled'];

function InviteForm({
  catalog,
  recipients,
  onClose,
  onSaved,
}: {
  catalog: Catalog;
  recipients?: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [email, setEmail] = useState('');
  const [grants, setGrants] = useState<Grant[]>([]);
  const [review, setReview] = useState(false);
  const { pending, error, run } = useCommand();
  return (
    <form
      className="adm-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (!review) {
          setReview(true);
          return;
        }
        void run('invite.create', { email: email.trim(), proposal: { grants } }, onSaved);
      }}
    >
      <h2>{review ? 'Revisar convite' : 'Adicionar usuário'}</h2>
      {review ? (
        <>
          <p>
            Ao aceitar o convite, <strong>{email.trim()}</strong> poderá entrar na plataforma com o acesso
            abaixo.
          </p>
          <AccessSummary grants={grants} catalog={catalog} />
        </>
      ) : (
        <>
          <label>
            E-mail do convidado
            {recipients ? (
              <select autoFocus required value={email} onChange={(e) => setEmail(e.target.value)}>
                <option value="">Selecione o destinatário autorizado</option>
                {recipients.map((address) => (
                  <option key={address}>{address}</option>
                ))}
              </select>
            ) : (
              <input
                type="email"
                autoFocus
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </label>
          <GrantsEditor catalog={catalog} value={grants} onChange={setGrants} />
        </>
      )}
      <ErrorNotice error={error} />
      <div className="adm-toolbar">
        <button type="submit" className="adm-primary" disabled={pending}>
          {pending ? 'Enviando…' : review ? 'Enviar convite' : 'Revisar convite'}
        </button>
        <button type="button" disabled={pending} onClick={review ? () => setReview(false) : onClose}>
          {review ? 'Voltar à edição' : 'Fechar'}
        </button>
      </div>
    </form>
  );
}

function InvitationItem({
  invite,
  catalog,
  refresh,
}: {
  invite: Invitation;
  catalog: Catalog;
  refresh: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [confirm, setConfirm] = useState('');
  const { run, pending, error } = useCommand();
  const canReconcile =
    invite.status === 'uncertain' ||
    (invite.status === 'sending' && Date.now() - Date.parse(invite.last_attempt_at || '') > 300000);
  async function apply() {
    const reconcile = confirm === 'sent' || confirm === 'failed';
    await run(
      reconcile ? 'invite.reconcile' : 'invite.' + confirm,
      { id: invite.id, generation: invite.generation, ...(reconcile ? { outcome: confirm } : {}) },
      () => {
        setConfirm('');
        refresh();
      },
    );
  }
  return (
    <article className="adm-card">
      <div className="adm-between">
        <div>
          <h3>{invite.email}</h3>
          <span className="adm-tag">{states[invite.status] || invite.status}</span>
        </div>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Fechar detalhes' : 'Ver convite'}
        </button>
      </div>
      {expanded && (
        <>
          <p className="adm-muted">
            Expiração {displayDate(invite.expires_at)} · Última tentativa{' '}
            {displayDate(invite.last_attempt_at)}
          </p>
          <AccessSummary grants={invite.proposal?.grants ?? []} catalog={catalog} />
          {invite.last_error && <p className="adm-notice">{invite.last_error}</p>}
          {canReconcile && (
            <p>Confira o envio no provedor e registre o resultado antes de tentar um novo envio.</p>
          )}
          <div className="adm-toolbar">
            {['queued', 'failed', 'sent', 'expired'].includes(invite.status) && (
              <button onClick={() => setConfirm('resend')}>Reenviar</button>
            )}
            {openStates.includes(invite.status) && (
              <button onClick={() => setConfirm('cancel')}>Cancelar convite</button>
            )}
            {canReconcile && (
              <>
                <button onClick={() => setConfirm('sent')}>Registrar envio confirmado</button>
                <button onClick={() => setConfirm('failed')}>Registrar falha confirmada</button>
              </>
            )}
          </div>
          {confirm && (
            <div className="adm-notice">
              <p>
                {
                  {
                    cancel: 'Cancelar o convite de ',
                    resend: 'Enviar um novo convite para ',
                    sent: 'Confirmar a entrega para ',
                    failed: 'Confirmar a falha de envio para ',
                  }[confirm]
                }
                {invite.email}?
              </p>
              <div className="adm-toolbar">
                <button disabled={pending} onClick={() => void apply()}>
                  Confirmar
                </button>
                <button disabled={pending} onClick={() => setConfirm('')}>
                  Voltar
                </button>
              </div>
            </div>
          )}
          <ErrorNotice error={error} />
        </>
      )}
    </article>
  );
}

export function Invitations({
  catalog,
  recipients,
  adding,
  setAdding,
}: {
  catalog: Catalog;
  recipients?: string[];
  adding: boolean;
  setAdding: (open: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [cursor, setCursor] = useState('');
  const [notice, setNotice] = useState('');
  const query = useQuery<InvitePage>('invite.list', {
    ...(search && { search }),
    ...(status && { status }),
    ...(cursor && { cursor }),
    limit: 20,
  });
  return (
    <>
      <div className="adm-heading">
        <h2>Convites</h2>
        {!adding && (
          <button
            className="adm-primary"
            onClick={() => {
              setNotice('');
              setAdding(true);
            }}
          >
            Adicionar usuário
          </button>
        )}
      </div>
      {notice && (
        <p role="status" className="adm-notice">
          {notice}
        </p>
      )}
      {adding && (
        <InviteForm
          catalog={catalog}
          recipients={recipients}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            setNotice('Convite registrado. Acompanhe a situação de envio abaixo.');
            setSearch('');
            setStatus('');
            setCursor('');
            query.refresh();
          }}
        />
      )}
      <div className="adm-toolbar">
        <label>
          Buscar convites
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCursor('');
            }}
          />
        </label>
        <label>
          Situação do convite
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setCursor('');
            }}
          >
            <option value="">Todas</option>
            {allStates.map((state) => (
              <option key={state} value={state}>
                {states[state]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <QueryView query={query}>
        {(data) => (
          <>
            {data.items.length ? (
              data.items.map((i) => (
                <InvitationItem
                  key={i.id + ':' + i.generation}
                  invite={i}
                  catalog={catalog}
                  refresh={query.refresh}
                />
              ))
            ) : (
              <p className="adm-empty">Nenhum convite encontrado.</p>
            )}
            <Pager cursor={cursor} next={data.next_cursor} change={setCursor} />
          </>
        )}
      </QueryView>
    </>
  );
}
