import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCatalog } from './moltrio-catalog.ts';

const record = { id: 1, person_id: 2, name: 'Operadora sintética', abbr_name: 'DEMO', status: 'active' };
test('minimiza a resposta HTTP e distingue o ID da pessoa', () => {
  const response = JSON.stringify({ meta: { ignored: true }, insurers: [{ ...record, plans: ['fixture'] }] });
  assert.deepEqual(parseCatalog(`HTTP 200\r\n${response}`), [record]);
});
test('distingue vazio, bloqueio de permissão e formato inválido sem propagar payload', () => {
  assert.deepEqual(parseCatalog('HTTP 200\n{"insurers":[]}'), []);
  assert.throws(() => parseCatalog('HTTP 500\nAccessControl::Unauthorized'), /recusou o acesso/);
  assert.throws(() => parseCatalog('HTTP 503\ntexto interno'), /Não foi possível/);
  assert.throws(() => parseCatalog('HTTP 200\n{"insurers":[{}]}'), /formato inesperado/);
  assert.throws(() => parseCatalog(JSON.stringify({ insurers: [record, record] })), /formato inesperado/);
});
