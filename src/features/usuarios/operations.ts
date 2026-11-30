import { useCallback, useEffect, useRef, useState } from 'react';
import { adminCall } from './api';

export function useQuery<T>(op: string, args: Record<string, unknown> = {}, enabled = true, context = '') {
  const [revision, bump] = useState(0);
  const serialized = JSON.stringify(args);
  const key = [op, serialized, enabled, context].join('|');
  const [result, set] = useState<{ key: string; data?: T; error?: string }>();
  const refresh = useCallback(() => bump((value) => value + 1), []);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    adminCall<T>(op, JSON.parse(serialized))
      .then((data) => {
        if (active) set({ data, key });
      })
      .catch((error) => {
        if (active) set({ error: message(error), key });
      });
    return () => {
      active = false;
    };
  }, [op, serialized, key, enabled, revision]);
  return {
    data: enabled && result?.key === key ? result.data : undefined,
    error: enabled && result?.key === key ? result.error : undefined,
    refresh,
  };
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível concluir. Tente novamente.';
}

export function useCommand() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const busy = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  async function run<T = unknown>(op: string, args: Record<string, unknown>, onSuccess: (data: T) => void) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    const key = JSON.stringify([op, args]);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    const idField = op.startsWith('invite.') ? 'request_id' : 'requestId';
    try {
      const result = await adminCall<T>(op, { ...args, [idField]: attempt.current.id });
      attempt.current = undefined;
      if (mounted.current) onSuccess(result);
    } catch (error) {
      if (mounted.current) setError(message(error));
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return { pending, error, run };
}
