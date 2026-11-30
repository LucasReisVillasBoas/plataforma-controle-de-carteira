import { ArrowRight, ChevronRight, ShieldCheck, Users } from 'lucide-react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SupabaseStatus } from '@/components/SupabaseStatus';
import { Audit } from '@/features/usuarios/Audit';
import { Invitations } from '@/features/usuarios/Invitations';
import { MyAccess } from '@/features/usuarios/MyAccess';
import { People } from '@/features/usuarios/People';
import { Profiles } from '@/features/usuarios/Profiles';
import { delegableCatalog, type Catalog, type Detail } from '@/features/usuarios/model';
import { accessUrl, isAccessTab, type AccessTab } from './navigation';

export function SettingsHome({ directory }: { directory?: boolean }) {
  return <div className="settings-home">
    <h1>Configurações</h1>
    <Link className="settings-module" to={accessUrl()} aria-label="Acessos">
      <span className="settings-symbol"><ShieldCheck aria-hidden="true"/></span>
      <div><h2>Acessos</h2><p>{directory ? 'Consulte a equipe e as permissões de acesso à plataforma.' : 'Consulte seu vínculo e suas permissões na plataforma.'}</p></div>
      <ArrowRight size={19} aria-hidden="true"/>
    </Link>
    <Link className="settings-module" to="?secao=configuracoes&grupo=equipes" aria-label="Equipes e observações">
      <span className="settings-symbol"><Users aria-hidden="true"/></span>
      <div><h2>Equipes e observações</h2><p>Consulte as carteiras que delimitam o acesso de cada equipe.</p></div>
      <ArrowRight size={19} aria-hidden="true"/>
    </Link>
    <details className="settings-connection"><summary>Status da conexão</summary><SupabaseStatus/></details>
  </div>;
}

type Props = { person: Detail; catalog: Catalog; refreshMe: () => void; refreshCatalog: () => void };

export function AccessSettings({ person, catalog, refreshMe, refreshCatalog }: Props) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { capabilities } = person;
  const tabs: {id: AccessTab; label: string; visible: boolean}[] = [
    { id: 'usuarios', label: 'Usuários', visible: capabilities.directory },
    { id: 'convites', label: 'Convites', visible: capabilities.invite },
    { id: 'perfis', label: 'Perfis', visible: capabilities.owner },
    { id: 'historico', label: 'Histórico', visible: capabilities.audit },
    { id: 'meu-acesso', label: 'Meu acesso', visible: true },
  ];
  const available = tabs.filter(tab => tab.visible);
  const requested = params.get('aba');
  const active = available.find(tab => tab.id === requested) ?? available[0];
  if (requested && requested !== active.id) return <Navigate replace to={accessUrl(active.id)} />;

  const openInvite = (adding: boolean) => navigate(accessUrl('convites', adding));
  function panel(tab: AccessTab) {
    switch (tab) {
      case 'usuarios': return <People me={person} catalog={catalog} refreshMe={refreshMe} onInvite={() => openInvite(true)}/>;
      case 'convites': return <Invitations catalog={delegableCatalog(catalog, person)}
        recipients={capabilities.owner ? undefined : person.mandate?.emails ?? []}
        adding={params.has('adicionar')} setAdding={openInvite}/>;
      case 'perfis': return <Profiles catalog={catalog} refresh={refreshCatalog}/>;
      case 'historico': return <Audit/>;
      case 'meu-acesso': return <MyAccess me={person} catalog={catalog} refresh={refreshMe}/>;
    }
  }

  return <div className="settings-access">
    <nav className="settings-crumb" aria-label="Caminho da página">
      <Link to="?secao=configuracoes">Configurações</Link><ChevronRight size={14} aria-hidden="true"/><span aria-current="page">Acessos</span>
    </nav>
    <h1>Acessos</h1>
    <Tabs value={active.id} onValueChange={id => { if (isAccessTab(id)) navigate(accessUrl(id)); }}>
      <TabsList className="settings-tabs" aria-label="Acessos">
        {available.map(tab => <TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>)}
      </TabsList>
      {available.map(tab => <TabsContent key={tab.id} value={tab.id} className="settings-panel">
        {tab.id === active.id && panel(tab.id)}
      </TabsContent>)}
    </Tabs>
  </div>;
}
