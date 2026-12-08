import { useState } from 'react';
import { BriefcaseBusiness, CalendarDays, Link2, LogOut, Settings2 } from 'lucide-react';
import { Central } from '@/features/faturamento/Central';
import { Conexao } from '@/features/faturamento/Conexao';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { signOut, useAuth } from '@/features/auth';
import { Button } from '@/components/ui/button';
import type { EntryRole } from '@/features/acessos/PlatformEntry';
import { AccessSettings, SettingsHome } from '@/features/configuracoes/Settings';
import { accessUrl, isAccessTab } from '@/features/configuracoes/navigation';
import type { Catalog, Detail } from '@/features/usuarios/model';
import { useQuery } from '@/features/usuarios/operations';
import { Carteiras } from '@/features/carteiras/Carteiras';
import { Portfolios } from '@/features/usuarios/Portfolios';
import { QueryView } from '@/features/usuarios/shared';
import '@/features/usuarios/admin.css';
import '@/features/configuracoes/settings.css';

export function PlatformPage({ role }: { role: EntryRole }) {
  const { user } = useAuth();
  const [logoutError, setLogoutError] = useState('');
  const [params] = useSearchParams();
  const section = params.get('secao');
  const settings = section === 'configuracoes';
  const teams = settings && params.get('grupo') === 'equipes';
  const accesses = settings && params.get('grupo') === 'acessos';
  const me = useQuery<Detail>('me');
  const catalog = useQuery<Catalog>('catalog', {}, Boolean(me.data) && (teams || accesses), String(me.data?.version));

  if (isAccessTab(section)) {
    return <Navigate replace to={accessUrl(section, section === 'convites' && params.has('adicionar'))} />;
  }

  async function leave() {
    setLogoutError('');
    try { await signOut(); }
    catch { setLogoutError('Não foi possível encerrar a sessão. Tente novamente.'); }
  }

  return <div className="tua-platform">
    <aside className="tua-platform-sidebar" aria-label="Plataforma Tua">
      <div className="tua-platform-brand"><div className="access-brand">Tua Seguros</div></div>
      <nav className="adm-navigation" aria-label="Seções da plataforma">
        <Link to="?secao=faturamento" aria-current={!section || section==='faturamento' ? 'page' : undefined}><CalendarDays size={18} aria-hidden="true"/>Fila de vencimentos</Link>
        <Link to="?secao=galts" aria-current={section==='galts' ? 'page' : undefined}><Link2 size={18} aria-hidden="true"/>Conexão · Galts G4OS</Link>
        <Link to="?secao=carteiras" aria-current={section==='carteiras' ? 'page' : undefined}><BriefcaseBusiness size={18} aria-hidden="true"/>Gestão de carteiras</Link>
        <Link to="?secao=configuracoes" aria-current={settings ? 'page' : undefined}><Settings2 size={18} aria-hidden="true"/>Configurações</Link>
      </nav>
      <div className="tua-platform-account">
        <div className="account-identity">
          <span>{user.email}</span>
          <small>{(me.data?.role ?? role) === 'owner' ? 'Admin master' : 'Membro'}</small>
        </div>
        <Button className="tua-platform-exit" variant="ghost" onClick={() => void leave()}><LogOut size={16} aria-hidden="true"/> Sair da plataforma</Button>
        {logoutError && <p role="alert">{logoutError}</p>}
      </div>
    </aside>
    <main className="tua-platform-main adm-main" aria-label="Área principal">
      {!settings ? (section==='carteiras'? <Carteiras isMaster={(me.data?.role ?? role) === 'owner'}/> : section==='galts'? <Conexao master={(me.data?.role ?? role)==='owner'}/> : <Central/>) : !accesses && !teams ? <SettingsHome directory={me.data?.capabilities.directory}/> :
        <QueryView query={me}>{person => <QueryView query={catalog}>{records => accesses
          ? <AccessSettings person={person} catalog={records} refreshMe={me.refresh} refreshCatalog={catalog.refresh} />
          : <Portfolios me={person} catalog={records} refreshCatalog={catalog.refresh}/>
        }</QueryView>}</QueryView>
      }
    </main>
  </div>;
}
