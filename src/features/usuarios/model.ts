export type Action = 'read' | 'edit' | 'export' | 'distribute' | 'handoff' | 'audit_portfolio' | 'read_team';
export type Grant = { scopeId: string; action?: Action; profileId?: string };
export type Profile = { id: string; name: string; actions: Action[]; version: number; archived: boolean };
export type Catalog = { profiles: Profile[]; scopes: { id: string; name: string }[]; actions: Action[] };
export type Person = {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  version: number;
};
export type Mandate = {
  members: string[];
  emails: string[];
  scopes: string[];
  actions: Action[];
  auditor: boolean;
};
export type Detail = Person & {
  capabilities: { owner: boolean; directory: boolean; audit: boolean; invite: boolean };
  canManage: boolean;
  grants: Grant[];
  effective: { scopeId: string; action: Action; source: string }[];
  mandate: Mandate;
  transfer: { id: string; fromId: string; toId: string; expiresAt: string } | null;
};
export type Page<T> = { items: T[]; nextCursor?: string; total?: number };
export const emptyMandate: Mandate = { members: [], emails: [], scopes: [], actions: [], auditor: false };
export const actionNames: Record<Action, string> = {
  read: 'Visualizar',
  edit: 'Editar',
  export: 'Exportar',
  read_team: 'Consultar toda a equipe',
  distribute: 'Distribuir contratos',
  handoff: 'Repassar faturas',
  audit_portfolio: 'Auditar carteiras',
};
export const states: Record<string, string> = {
  active: 'Ativo',
  pending: 'Pendente',
  suspended: 'Suspenso',
  revoked: 'Revogado',
  queued: 'Aguardando envio',
  sending: 'Em envio',
  sent: 'Enviado',
  failed: 'Falha no envio',
  uncertain: 'Entrega incerta',
  accepted: 'Aceito',
  expired: 'Vencido',
  cancelled: 'Cancelado',
};
export const displayDate = (value?: string) =>
  value
    ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
    : '—';
export const scopeName = (catalog: Catalog, id: string) =>
  catalog.scopes.find((item) => item.id === id)?.name ?? id;
export const grantName = (catalog: Catalog, grant: Grant) =>
  grant.action
    ? actionNames[grant.action]
    : (catalog.profiles.find((p) => p.id === grant.profileId)?.name ?? 'Perfil indisponível');

export function delegableCatalog(catalog: Catalog, me: Detail): Catalog {
  if (me.capabilities.owner) return catalog;
  const mandate = me.mandate ?? emptyMandate;
  return {
    actions: catalog.actions.filter((action) => mandate.actions.includes(action)),
    profiles: catalog.profiles.filter((profile) =>
      profile.actions.every((action) => mandate.actions.includes(action)),
    ),
    scopes: catalog.scopes.filter((scope) => mandate.scopes.includes(scope.id)),
  };
}

export function summarize(grants: Grant[], catalog: Catalog) {
  const result = new Set<string>();
  for (const grant of grants) {
    const actions = grant.action
      ? [grant.action]
      : (catalog.profiles.find((p) => p.id === grant.profileId)?.actions ?? []);
    for (const action of actions) result.add(scopeName(catalog, grant.scopeId) + ' · ' + actionNames[action]);
  }
  return [...result].sort();
}
