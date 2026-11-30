import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/features/auth';
import { call } from './api';
import { closed, localDay, type Workspace } from './model';
import { Units } from './Units';
import { Invoices } from './Invoices';
import { Distribution } from './Distribution';
import { ImportUnits } from './ImportUnits';
import { CarteiraRequests } from '@/features/solicitacoes-carteira/CarteiraRequests';
import './carteiras.css';
import { HistoryPanel } from './HistoryPanel';
import { Governance } from './Governance';

export function Carteiras({ isMaster }: { isMaster: boolean }) {
  const { user } = useAuth();
  const userId = user?.id || '';
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['tua-carteiras', userId],
    queryFn: ({ signal }) => call<Workspace>('workspace', {}, signal),
    enabled: Boolean(userId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });
  const data = query.data;
  if (query.error)
    return (
      <section className="adm-card">
        <h1>Carteiras</h1>
        <p className="adm-error" role="alert">
          {query.error.message}
        </p>
        <button onClick={() => void query.refetch()}>Tentar novamente</button>
      </section>
    );
  if (!data)
    return (
      <section>
        <h1>Carteiras</h1>
        <p role="status">Carregando carteira…</p>
      </section>
    );
  const any = (cap: string) => data.scopes.some((s) => s.actions.includes(cap));
  const tabs = [
    ['contratos', isMaster ? 'Carteiras da equipe' : 'Minha carteira'],
    ['fila', 'Fila de faturamento'],
    ['solicitacoes', 'Solicitações'],
    ...(data.scopes.some(s=>s.actions.includes('read') && s.actions.includes('distribute'))
      ? [
          ['distribuicao', 'Distribuição'],
          ['importacao', 'Importação'],
        ]
      : []),
    ...(any('audit_portfolio') || data.history.length ? [['historico', 'Histórico']] : []),
    ...(isMaster ? [['governanca', 'Governança']] : []),
  ];
  const active = tabs.find(([id]) => id === params.get('visao'))?.[0] || 'contratos';
  const props = {
    data,
    userId,
    changed: (message: string) => {
      setNotice(message);
      void query.refetch();
    },
  };
  const open = data.invoices.filter((i) => !closed(i));
  const today = localDay();
  return (
    <div className="carteira-page settings-access">
      <header className="adm-heading">
        <h1>Carteiras</h1>
        <div className="adm-toolbar">
          <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
            Atualizar
          </button>
        </div>
      </header>
      {notice && (
        <p className="adm-notice" role="status">
          {notice}
        </p>
      )}
      <dl className="carteira-metrics">
        {[
          ['Empresas', new Set(data.units.map((u) => u.cnpj)).size],
          ['Unidades de contrato', data.units.length],
          ['Faturas em aberto', open.length],
          ['Envios em atraso', open.filter((i) => i.sendBy && i.sendBy < today).length],
        ].map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      {!data.scopes.length && !data.invoices.length && (
        <p className="adm-notice">
          {isMaster
            ? 'Nenhuma equipe de Carteiras disponível para gestão. Consulte as equipes e o módulo em Configurações.'
            : 'Sua conta ainda não tem acesso operacional a uma carteira. Consulte a pessoa responsável pelos acessos.'}
        </p>
      )}
      <Tabs
        value={active}
        onValueChange={(id) => {
          const next = new URLSearchParams(params);
          next.set('secao', 'carteiras');
          next.set('visao', id);
          setParams(next);
          setNotice('');
        }}
      >
        <TabsList className="settings-tabs" aria-label="Módulo de carteiras">
          {tabs.map(([id, label]) => (
            <TabsTrigger key={id} value={id}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map(([id]) => (
          <TabsContent key={id} value={id} className="settings-panel">
            {id === active &&
              (id === 'contratos' ? (
                <Units {...props} isMaster={isMaster} />
              ) : id === 'fila' ? (
                <Invoices {...props} />
              ) : id === 'solicitacoes' ? (
                <CarteiraRequests {...props} />
              ) : id === 'distribuicao' ? (
                <Distribution {...props} />
              ) : id === 'importacao' ? (
                <ImportUnits {...props} />
              ) : id === 'governanca' ? (
                <Governance {...props} />
              ) : (
                <HistoryPanel {...props} />
              ))}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
