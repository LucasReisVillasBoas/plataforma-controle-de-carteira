import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billingToday, offset } from './prazos.ts';

test('o dia civil muda à meia-noite de São Paulo, não à meia-noite UTC', () => {
  assert.equal(billingToday(new Date('2026-12-01T02:59:59Z')), '2026-11-30');
  assert.equal(billingToday(new Date('2026-12-01T03:00:00Z')), '2026-12-01');
});

test('prazo em dias corridos respeita viradas de mês, ano e fevereiro bissexto', () => {
  assert.equal(offset('2027-01-05', -10), '2026-12-26');
  assert.equal(offset('2024-03-10', -10), '2024-02-29');
});
