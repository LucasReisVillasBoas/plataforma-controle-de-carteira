import { useState } from 'react';
import { displayDate, type Catalog, type Detail } from './model';
import { EffectiveAccess } from './People';
import { ErrorNotice } from './shared';
import { useCommand } from './operations';

export function MyAccess({ me, catalog, refresh }: { me: Detail; catalog: Catalog; refresh: () => void }) {
  const [confirm, setConfirm] = useState('');
  const { pending, error, run } = useCommand();
  const proposal = me.transfer;
  return (
    <>
      <section className="adm-card">
        <h2>Permissões na TUA</h2>
        <ul className="adm-summary">
          <li>Consultar meu vínculo e minhas carteiras</li>
          {me.capabilities.directory && <li>Consultar o diretório de usuários no meu alcance</li>}
          {me.capabilities.invite && <li>Convidar usuários autorizados</li>}
          {me.capabilities.audit && <li>Consultar o histórico no meu alcance</li>}
          {me.capabilities.owner && <li>Administrar perfis, delegações e titularidade</li>}
        </ul>
        <EffectiveAccess person={me} catalog={catalog} />
      </section>
      {proposal && (me.id === proposal.toId || me.id === proposal.fromId) && (
        <section className="adm-card">
          <h2>Transferência de titularidade</h2>
          <p>
            {me.id === proposal.toId
              ? 'Você foi indicado para assumir a administração master da TUA.'
              : 'Sua proposta aguarda o aceite do destinatário.'}{' '}
            Prazo: {displayDate(proposal.expiresAt)}.
          </p>
          {!confirm ? (
            <div className="adm-toolbar">
              {me.id === proposal.toId && (
                <button onClick={() => setConfirm('accept')}>Aceitar titularidade</button>
              )}
              <button onClick={() => setConfirm('cancel')}>
                {me.id === proposal.toId ? 'Recusar titularidade' : 'Cancelar proposta'}
              </button>
            </div>
          ) : (
            <div className="adm-notice">
              <p>
                {confirm === 'accept'
                  ? 'Ao aceitar, você assume a gestão de todos os usuários e o titular atual passa a membro.'
                  : 'A proposta será encerrada e o titular atual será mantido.'}
              </p>
              <div className="adm-toolbar">
                <button
                  disabled={pending}
                  onClick={() =>
                    void run('transfer.' + confirm, { id: proposal.id }, () => {
                      setConfirm('');
                      refresh();
                    })
                  }
                >
                  Confirmar decisão
                </button>
                <button disabled={pending} onClick={() => setConfirm('')}>
                  Voltar
                </button>
              </div>
            </div>
          )}
          <ErrorNotice error={error} />
        </section>
      )}
    </>
  );
}
