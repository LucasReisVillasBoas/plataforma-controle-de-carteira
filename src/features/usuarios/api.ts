import { getSupabaseClient } from '@/lib/supabase/client';

const messages: Record<number, string> = {
  400: 'Confira os dados informados.',
  401: 'Entre novamente para continuar.',
  403: 'Você não tem permissão para esta operação.',
  404: 'O item não está disponível para esta conta.',
  409: 'O estado mudou. Atualize os dados e revise antes de tentar novamente.',
  413: 'A solicitação excede o limite de tamanho.',
  422: 'Revise os dados e o alcance selecionado.',
  429: 'Limite de tentativas atingido. Aguarde antes de tentar novamente.',
};

export class AdminError extends Error {
  constructor(readonly status: number, readonly code: string) {
    const details: Record<string, string> = {
      fresh_login_required: 'Saia e entre novamente para confirmar a transferência com uma sessão recente.',
      invite_exists: 'Já existe um convite em aberto para este e-mail. Consulte a seção Convites.',
      invite_review_required: 'As permissões do convite mudaram. Peça ao gestor que revise e emita um novo convite.',
      impact_changed: 'O impacto mudou desde a prévia. Volte à edição e revise o impacto novamente.',
    };
    super(details[code] ?? messages[status] ?? 'Não foi possível concluir a operação. Tente novamente.');
  }
}

export async function adminCall<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error, response } = await getSupabaseClient().functions.invoke('tua-admin', { body: { op, args } });
  if (error) {
    const status = response?.status ?? 503;
    const body = await response?.json().catch(() => null);
    if (status === 401 || status === 403) window.dispatchEvent(new Event('tua-access-recheck'));
    throw new AdminError(status, typeof body?.error === 'string' ? body.error : 'unavailable');
  }
  if (!data || !Object.prototype.hasOwnProperty.call(data, 'data')) throw new AdminError(503, 'invalid_response');
  return data.data as T;
}
