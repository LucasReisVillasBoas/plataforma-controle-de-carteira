import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { signOut, useAuth } from '@/features/auth';
import { PendingInvites } from '@/features/auth/PendingInvites';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { ReactNode } from 'react';

export type EntryRole = 'owner' | 'member';
type State = EntryRole | 'checking' | 'denied' | 'unavailable';

async function checkEntry(userId: string, signal: AbortSignal): Promise<State> {
  const { data, error, response } = await getSupabaseClient().functions.invoke('tua-access', { method: 'GET', signal });
  if (error) return response?.status === 403 ? 'denied' : 'unavailable';
  if (data?.organization !== 'tua' || data.userId !== userId) return 'unavailable';
  return data.role === 'owner' || data.role === 'member' ? data.role : 'unavailable';
}

export function PlatformEntry({ children }: { children: (role: EntryRole) => ReactNode }) {
  const { user } = useAuth();
  return <VerifiedEntry key={user.id} userId={user.id}>{children}</VerifiedEntry>;
}

function VerifiedEntry({ userId, children }: { userId: string; children: (role: EntryRole) => ReactNode }) {
  const [state, setState] = useState<State>('checking');
  const [attempt, setAttempt] = useState(0);
  const [logoutError, setLogoutError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void checkEntry(userId, controller.signal).catch((): State => 'unavailable').then(next => {
      if (!controller.signal.aborted) setState(next);
    });
    return () => controller.abort();
  }, [attempt, userId]);

  useEffect(() => {
    const refresh = () => setAttempt(value => value + 1);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', refresh);
    window.addEventListener('tua-access-recheck', refresh);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', refresh);
      window.removeEventListener('tua-access-recheck', refresh);
    };
  }, []);

  if (state === 'owner' || state === 'member') return <>{children(state)}</>;
  if (state === 'checking') return <main className="access-main" role="status">Verificando seu acesso…</main>;
  return <main className="access-main"><section className="access-content">
    <h1>{state === 'denied' ? 'Acesso não liberado' : 'Não foi possível verificar seu acesso'}</h1>
    <p>{state === 'denied' ? 'Sua conta não tem um vínculo ativo com a TUA.' : 'Tente novamente em instantes.'}</p>
    {state === 'denied' && <PendingInvites onAccepted={() => setAttempt(value => value + 1)} />}
    <Button onClick={() => setAttempt(value => value + 1)}>Verificar novamente</Button>
    <Button variant="ghost" onClick={() => void signOut().catch(() => setLogoutError(true))}>Sair da conta</Button>
    {logoutError && <p role="alert">Não foi possível sair. Tente novamente.</p>}
  </section></main>;
}
