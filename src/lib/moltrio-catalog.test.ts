import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkMoltrioAvailability, parseCatalog, readMoltrioCatalog } from './moltrio-catalog.ts';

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

test('adapter consulta a ponte nativa com um único GET restrito e devolve somente o cadastro mínimo', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/g4/tool');
    assert.deepEqual(JSON.parse(String(init.body)), {
      name: 'mcp__moltrio-tua-seguros__api_moltrio-tua-seguros',
      arguments: { method: 'GET', path: '/insurers', params: { active: true, name: 'Porto Saúde', area: 'benefits', limit: 1 } },
    });
    return Response.json({ content: `HTTP 200\n${JSON.stringify({ insurers: [{ ...record, address: 'fixture' }], meta: { ignored: true } })}` });
  });
  assert.deepEqual(await readMoltrioCatalog(), [record]);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('checagem de conexão consulta apenas o índice da API, sem buscar contratos', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/g4/tool');
    assert.deepEqual(JSON.parse(String(init.body)).arguments, { method: 'GET', path: '/' });
    return Response.json({ content: 'HTTP 200\n{"links":{"benefit_contracts":"https://example.invalid/benefit_contracts"}}' });
  });
  assert.equal(await checkMoltrioAvailability(), undefined);
  assert.equal(fetchMock.mock.callCount(), 1);
});
