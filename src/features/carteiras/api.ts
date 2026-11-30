import { useRef, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase/client';
const errors: Record<number, string> = {
  400: 'Confira os dados informados.',
  401: 'Entre novamente para continuar.',
  403: 'Sua conta não tem permissão para esta operação.',
  404: 'Este recurso está indisponível.',
  409: 'Os dados mudaram. Atualize a carteira e confira a prévia ou a fatura novamente.',
  413: 'O arquivo excede o tamanho aceito. Divida a importação em lotes menores.',
  422: 'Revise os campos, a responsável e as regras da operação.',
  429: 'Aguarde antes de tentar novamente.',
};
export async function call<T>(op: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  const { data, error, response } = await getSupabaseClient().functions.invoke('tua-carteiras', {
    body: { op, args },
    signal,
  });
  if (error) {
    const status = response?.status || 503;
    if ([401, 403].includes(status)) window.dispatchEvent(new Event('tua-access-recheck'));
    throw new Error(errors[status] || 'O serviço de carteiras está indisponível. Tente novamente.');
  }
  if (!data || !Object.prototype.hasOwnProperty.call(data, 'data'))
    throw new Error('Resposta de carteiras inválida.');
  return data.data as T;
}
export const problem = (error: unknown) =>
  error instanceof Error ? error.message : 'Não foi possível concluir a operação.';
export function useOperation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const retry = useRef<{ key: string; id: string } | null>(null);
  async function run<T>(op: string, args: Record<string, unknown>, done: (result: T) => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const readOnly = op.endsWith('.preview') || op === 'export';
      const key = JSON.stringify([op, args]);
      if (!readOnly && retry.current?.key !== key) retry.current = { key, id: crypto.randomUUID() };
      const result = await call<T>(op, readOnly ? args : { ...args, requestId: retry.current!.id });
      if (!readOnly) retry.current = null;
      done(result);
    } catch (e) {
      setError(problem(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
