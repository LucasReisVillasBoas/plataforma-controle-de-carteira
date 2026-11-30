import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { currentSupabaseUser } from './session';
import { captureInviteLink, clearInviteLink } from './inviteLink';
import type { AuthContext } from './useAuth';
import './access.css';

export function AuthBoundary() {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!configured);
  const [sessionError, setSessionError] = useState('');
  const [firstAccess, setFirstAccess] = useState(() =>
    pathname === '/primeiro-acesso' || /(?:^#|&)type=(invite|recovery)(?:&|$)/.test(window.location.hash)
  );

  useEffect(() => { captureInviteLink(search); }, [search]);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    let signedOut = false;
    const { data: { subscription } } = getSupabaseClient().auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT' && active) {
        signedOut = true;
        clearInviteLink();
        setUser(null);
        setFirstAccess(false);
      }
    });
    void currentSupabaseUser().then(current => {
      if (active && !signedOut) setUser(current);
    }).catch(() => {
      if (active) setSessionError('Não foi possível confirmar sua sessão. Tente entrar novamente.');
    }).finally(() => { if (active) setReady(true); });
    return () => { active = false; subscription.unsubscribe(); };
  }, [configured]);

  if (!ready) return <main className="access-main" role="status">Aguarde…</main>;
  if (!user && pathname !== '/') {
    const navigation = new URLSearchParams();
    if (pathname === '/plataforma') {
      const incoming = new URLSearchParams(search);
      for (const key of ['secao', 'grupo', 'aba', 'adicionar']) {
        const value = incoming.get(key);
        if (value && /^[a-z0-9-]{1,32}$/.test(value)) navigation.set(key, value);
      }
    }
    return <Navigate to="/" replace state={{ missingInvite: pathname === '/primeiro-acesso', navigation: navigation.toString() }} />;
  }
  if (user && firstAccess && pathname !== '/primeiro-acesso') return <Navigate to="/primeiro-acesso" replace />;
  if (user && pathname === '/') return <Navigate to={{ pathname: '/plataforma', search: state?.navigation ?? '' }} replace />;

  const context: AuthContext = {
    user, ready, configured,
    sessionError: sessionError || (state?.missingInvite ? 'Abra o link recebido por e-mail para definir sua senha.' : ''),
    onSignedIn(authenticated) {
      setFirstAccess(false);
      setSessionError('');
      setUser(authenticated);
    },
    onPasswordSaved() {
      setFirstAccess(false);
      navigate('/plataforma', { replace: true });
    },
  };
  return <Outlet context={context} />;
}
