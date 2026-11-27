import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permits, type AccessContext } from './access-policy.ts';

const read = { workspaceId: 'test-workspace', moduleId: 'users', scopeId: 'test-portfolio', action: 'users.read' };
const context: AccessContext = { actor: { workspaceId: read.workspaceId, status: 'active' }, moduleActive: true, grants: [read] };

test('permite somente a ação no módulo e escopo concedidos', () => {
  assert.equal(permits(context, read), true);
  assert.equal(permits(context, { ...read, action: 'grants.assign' }), false);
  assert.equal(permits(context, { ...read, scopeId: 'other' }), false);
  assert.equal(permits(context, { ...read, moduleId: 'other' }), false);
  assert.equal(permits(context, { ...read, workspaceId: 'other' }), false);
});

test('nega por padrão, inclusive com concessão antiga', () => {
  assert.equal(permits({ ...context, grants: [] }, read), false);
  assert.equal(permits({ ...context, moduleActive: false }, read), false);
  assert.equal(permits({ ...context, actor: null }, read), false);
  for (const status of ['pending', 'suspended', 'revoked'] as const) {
    assert.equal(permits({ ...context, actor: { workspaceId: read.workspaceId, status } }, read), false);
  }
});
