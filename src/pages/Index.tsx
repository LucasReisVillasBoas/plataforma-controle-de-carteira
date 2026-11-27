import { useEffect, useState } from 'react';
import { ArrowRight, KeyRound, LockKeyhole, LogOut } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { beginG4SignIn, clearLocalG4Session, completeG4SignIn, hasLocalG4Session, isG4LoginConfigured } from '@/lib/api';
import './access.css';

export default function Index() {
  const configured = isG4LoginConfigured();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState(false);
  const [busy, setBusy] = useState(configured);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    if (!configured) {
      if (pathname !== '/') navigate('/', { replace: true });
      setBusy(false);
      return;
    }
    completeG4SignIn().then(() => {
      if (!mounted) return;
      const signedIn = hasLocalG4Session();
      setSession(signedIn);
      const destination = signedIn ? '/plataforma' : '/';
      if (pathname !== destination) navigate(destination, { replace: true });
    }).catch(() => {
      if (!mounted) return;
      clearLocalG4Session();
      setSession(false);
      setError('O login não foi concluído. Tente entrar novamente pelo G4 OS.');
      if (pathname !== '/') navigate('/', { replace: true });
    }).finally(() => { if (mounted) setBusy(false); });
    return () => { mounted = false; };
  }, [configured, navigate, pathname]);

  useEffect(() => {
    if (!session) return;
    function checkSession() {
      if (hasLocalG4Session()) return;
      clearLocalG4Session();
      setSession(false);
      setError('Sua sessão expirou. Entre novamente pelo G4 OS.');
      navigate('/', { replace: true });
    }
    const timer = window.setInterval(checkSession, 30_000);
    window.addEventListener('focus', checkSession);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', checkSession); };
  }, [navigate, session]);

  async function signIn() {
    if (!configured || busy) return;
    setBusy(true);
    setError('');
    try { await beginG4SignIn(); }
    catch { setError('Não foi possível iniciar o login no G4 OS. Tente novamente.'); setBusy(false); }
  }

  if (configured && pathname === '/plataforma' && session) return <div className="tua-platform">
    <aside className="tua-platform-sidebar" aria-label="Plataforma Tua">
      <div className="access-brand">Tua Seguros</div>
      <Button className="tua-platform-exit" variant="ghost" onClick={() => {
        clearLocalG4Session();
        setSession(false);
        setError('');
        navigate('/', { replace: true });
      }}><LogOut size={17} aria-hidden="true"/> Sair da plataforma</Button>
    </aside>
    <main className="tua-platform-main" aria-label="Área principal"/>
  </div>;

  return <div className="access-root">
    <section className="access-brand-panel" aria-label="Tua Seguros">
      <header className="access-brand">Tua Seguros</header>
      <svg className="access-graphic" viewBox="0 0 640 540" aria-hidden="true" fill="none">
        <defs><linearGradient id="access-lines" x1="60" y1="20" x2="620" y2="510" gradientUnits="userSpaceOnUse"><stop stopColor="#61ce70" stopOpacity=".75"/><stop offset="1" stopColor="#61ce70" stopOpacity=".08"/></linearGradient></defs>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => <rect key={i} x={137 + i * 13} y={46 + i * 13} width={365 - i * 26} height={365 - i * 26} rx="32" transform="rotate(32 319.5 228.5)" stroke="url(#access-lines)"/>)}
        <circle cx="481" cy="327" r="5" fill="#93e3a0"/><circle cx="233" cy="82" r="4" fill="#93e3a0"/>
      </svg>
      <div className="access-intro my-auto"><p className="access-display">Plataforma<br/><em>Tua</em></p></div>
    </section>
    <main className="access-main">
      <div className="access-topline"><LockKeyhole size={14} aria-hidden="true"/> ÁREA INTERNA</div>
      <div className="access-content">
        <div className="access-login-icon"><KeyRound size={24} aria-hidden="true"/></div>
        <h1>Entre na Plataforma Tua</h1>
        <p>Use sua conta do G4 OS para continuar.</p>
        {error && <p className="access-feedback access-error" role="alert">{error}</p>}
        <Button className="access-enter" disabled={!configured || busy} onClick={() => void signIn()}>{busy ? 'Aguarde…' : 'Entrar com G4 OS'}<ArrowRight size={17} aria-hidden="true"/></Button>
        {!configured && <div className="access-feedback"><LockKeyhole size={16} aria-hidden="true"/><div><strong>Login indisponível nesta prévia</strong><p>A autenticação precisa estar habilitada no G4 OS.</p></div></div>}
      </div>
      <footer className="access-footer"><span>Tua Seguros</span><span>Identidade gerenciada pelo G4 OS</span></footer>
    </main>
  </div>;
}
