import { useEffect, useState } from 'react';
import { ArrowRight, Fingerprint, KeyRound, Layers3, LockKeyhole, LogOut, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { beginG4SignIn, clearLocalG4Session, completeG4SignIn, hasLocalG4Session, isG4LoginConfigured } from '@/lib/api';
import './access.css';

const topics = [
  { icon: Fingerprint, title: 'Identidade', description: 'Uma única entrada com sua conta do G4 OS.' },
  { icon: Layers3, title: 'Acesso por módulo', description: 'Permissões previstas por papel e escopo.' },
  { icon: ShieldCheck, title: 'Rastreabilidade', description: 'Mudanças de acesso com trilha de auditoria.' },
];

export default function Index() {
  const configured = isG4LoginConfigured();
  const [session, setSession] = useState(false);
  const [busy, setBusy] = useState(() => window.location.pathname === '/oauth/callback');
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    if (!configured) { setBusy(false); return; }
    completeG4SignIn().then(() => {
      if (mounted) setSession(hasLocalG4Session());
    }).catch(() => {
      if (mounted) setError('O login não foi concluído. Volte a entrar pelo G4 OS.');
    }).finally(() => { if (mounted) setBusy(false); });
    return () => { mounted = false; };
  }, [configured]);

  async function signIn() {
    if (!configured || busy) return;
    setBusy(true);
    setError('');
    try { await beginG4SignIn(); }
    catch { setError('Não foi possível iniciar o login no G4 OS. Tente novamente.'); setBusy(false); }
  }

  return <div className="access-root">
    <section className="access-brand-panel" aria-label="TUA Acessos">
      <header className="access-brand"><span className="access-mark" aria-hidden="true">T</span><span>TUA <b>Acessos</b></span></header>
      <svg className="access-graphic" viewBox="0 0 640 540" aria-hidden="true" fill="none">
        <defs><linearGradient id="access-lines" x1="60" y1="20" x2="620" y2="510" gradientUnits="userSpaceOnUse"><stop stopColor="#61ce70" stopOpacity=".75"/><stop offset="1" stopColor="#61ce70" stopOpacity=".08"/></linearGradient></defs>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => <rect key={i} x={137 + i * 13} y={46 + i * 13} width={365 - i * 26} height={365 - i * 26} rx="32" transform="rotate(32 319.5 228.5)" stroke="url(#access-lines)"/>)}
        <circle cx="481" cy="327" r="5" fill="#93e3a0"/><circle cx="233" cy="82" r="4" fill="#93e3a0"/>
      </svg>
      <div className="access-intro"><span className="access-overline"><i/> CENTRAL DE PERMISSÕES</span><p className="access-display">Controle de acesso.<br/><em>Com clareza.</em></p><p>Um ponto de entrada para os ambientes internos da Tua Seguros.</p></div>
      <ul className="access-topics">{topics.map(({ icon: Icon, title, description }) => <li key={title}><Icon size={18} aria-hidden="true"/><div><strong>{title}</strong><small>{description}</small></div></li>)}</ul>
    </section>
    <main className="access-main">
      <div className="access-topline"><LockKeyhole size={14} aria-hidden="true"/> ÁREA INTERNA</div>
      <div className="access-content">
        <div className="access-login-icon"><KeyRound size={24} aria-hidden="true"/></div>
        <h1>{session ? 'Acesso em validação' : 'Entre no TUA Acessos'}</h1>
        <p>{session ? 'A sessão local do G4 OS não libera permissões de administração. O acesso a usuários e módulos ainda não foi habilitado.' : 'Use sua conta do G4 OS para acessar a central de permissões da Tua.'}</p>
        {error && <p className="access-feedback access-error" role="alert">{error}</p>}
        {session ? <Button variant="outline" onClick={() => { clearLocalG4Session(); setSession(false); setError(''); }}><LogOut size={16} aria-hidden="true"/> Sair deste app</Button> : <Button className="access-enter" disabled={!configured || busy} onClick={() => void signIn()}>{busy ? 'Aguarde…' : 'Entrar com G4 OS'}<ArrowRight size={17} aria-hidden="true"/></Button>}
        {!configured && <div className="access-feedback"><LockKeyhole size={16} aria-hidden="true"/><div><strong>Login não habilitado neste ambiente</strong><p>A prévia não conecta sua conta. A equipe de TI precisa validar a autenticação e as permissões no G4 OS.</p></div></div>}
      </div>
      <footer className="access-footer"><span>Tua Seguros</span><span>Identidade gerenciada pelo G4 OS</span></footer>
    </main>
  </div>;
}
