import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agendaDates, projectAgenda } from './agenda-d10.ts';

const contract = (id: number, due_day: string | null) => ({ benefit_contract: { id, due_day, contract_number: 'FIXTURE', seq: String(id), stipulator_name: 'Cliente de teste', financial_data: 'não projetado' } });

test('calcula o dia-alvo civil em São Paulo, inclusive na virada do mês', () => {
  assert.deepEqual(agendaDates(new Date('2026-11-27T01:00:00Z')), { today: '2026-11-26', target: '2026-12-06' });
});

test('lista somente o dia exato e preserva subcontratos separados sem incluir dados extras', () => {
  const result = projectAgenda('2026-12-06', [1, 2, 2, 3].map(id => ({ id, body: contract(id, id === 3 ? '07' : '06') })));
  assert.deepEqual(result.rows.map(row => row.sequence), ['1', '2']);
  assert.equal(result.checked, 3);
  assert.equal(result.unresolved, 0);
  assert.ok(!JSON.stringify(result).includes('financial_data'));
});

test('não inventa data em mês curto nem aceita resposta de outro contrato', () => {
  const result = projectAgenda('2026-02-28', [{ id: 1, body: contract(1, '31') }, { id: 2, body: contract(3, '28') }, { id: 4, body: contract(4, null) }]);
  assert.deepEqual(result, { date: '2026-02-28', rows: [], checked: 0, unresolved: 3 });
});
