export type Scope = { workspaceId: string; moduleId: string; scopeId: string };
export type Grant = Scope & { action: string };
export type AccessContext = {
  // Future server adapter must populate these from verified identity and storage.
  actor: { workspaceId: string; status: 'active' | 'pending' | 'suspended' | 'revoked' } | null;
  moduleActive: boolean;
  grants: readonly Grant[];
};

/** Reference model for acceptance tests, not a client-side authorization boundary. */
export function permits(context: AccessContext, request: Grant): boolean {
  return Boolean(context.actor?.status === 'active' && context.actor.workspaceId === request.workspaceId &&
    context.moduleActive && context.grants.some(grant => grant.workspaceId === request.workspaceId &&
      grant.moduleId === request.moduleId && grant.scopeId === request.scopeId && grant.action === request.action));
}
