import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { advanceReview, classifySource, documentChange, fixtureEvidence, gap, isLate, isToday, key, monthly, offset, previewCsv, reviewBlock, sample, seed, target } from './faturamento.ts';

const pme = seed.cases.find(c => c.contract === 'DEMO-001')!;
const maior = seed.cases.find(c => c.contract === 'DEMO-002')!;

test('PME: variação é diferente de divergência; revisão e invalidação', () => {
  assert.equal(gap(pme), 0); assert.equal(monthly(pme), 6500); assert.equal(fixtureEvidence(pme)?.value, 6500);
  const reviewed = advanceReview(pme); assert.equal(reviewed.stage, 'reviewed'); assert.ok(reviewed.approved);
  const replaced = documentChange(reviewed, 'Demonstrativo', 'replace');
  assert.equal(replaced.docs.Demonstrativo, 2); assert.equal(replaced.approved, null);
  assert.equal(replaced.stage, 'checking'); assert.match(reviewBlock(replaced)!, /evidência/);
  assert.equal(documentChange(replaced, 'Demonstrativo', 'add'), replaced);
});

test('Conta maior: +550 não pode avançar, inclusive sem demonstrativo', () => {
  assert.equal(gap(maior), 55000); assert.ok(maior.issue?.owner && maior.issue.due && maior.issue.next);
  const withoutIssue = { ...maior, issue: null, stage: 'checking' as const };
  assert.match(reviewBlock(withoutIssue)!, /Divergência/); assert.equal(advanceReview(withoutIssue), withoutIssue);
  assert.match(reviewBlock(documentChange(withoutIssue, 'Demonstrativo', 'remove'))!, /Checklist/);
  assert.equal(gap({ ...maior, expected: null }), null);
});

test('CSV: reimportação, conflito, fórmula, identidade e datas', () => {
  const initial = previewCsv(sample, seed);
  assert.deepEqual(initial.map(r => r.kind), ['Novo', 'Novo']);
  const added = initial.map(r => r.item!);
  assert.equal(target(added[0]), '2026-11-26'); assert.ok(isToday(added[0])); assert.ok(isLate(added[0], '2026-11-27'));
  assert.ok(isLate(added[1]) && added[1].issue);
  let linked = documentChange(added[0], 'Boleto', 'add'); linked = documentChange(linked, 'Demonstrativo', 'add');
  assert.equal(gap(linked), 0); assert.equal(advanceReview({ ...linked, evidence: 1 }).stage, 'ready');
  const data = { ...seed, cases: [...seed.cases, ...added] };
  assert.deepEqual(previewCsv(sample, data).map(r => r.kind), ['Repetido', 'Repetido']);
  assert.equal(new Set(data.cases.map(key)).size, 10);
  assert.equal(previewCsv(sample.replace('2026-12-06', '2026-12-07'), data)[0].kind, 'Conflito');
  assert.equal(previewCsv(sample.replace('1830.00', '=1+1'), seed)[0].kind, 'Rejeitado');
  assert.equal(previewCsv(sample.replace('2026-12-06', '2026-02-30'), seed)[0].kind, 'Rejeitado');
  assert.equal(offset('2024-03-01', -1), '2024-02-29');
});

test('Fonte: autorização não é transitória; schema inválido é distinto', () => {
  for (const code of [401, 403]) assert.equal(classifySource(code), 'blocked');
  assert.equal(classifySource(500, 'AccessControl::Unauthorized'), 'blocked');
  assert.equal(classifySource(500), 'transient');
  assert.equal(classifySource(200, '', false), 'invalid');
  assert.equal(classifySource(200), 'ok');
});

test('SQLite nativo: migração, releitura do snapshot e proteção por revisão', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(readFileSync(new URL('../../db/migrations/0001_demo_state.sql', import.meta.url), 'utf8'));
    const init = db.prepare('INSERT OR IGNORE INTO tua_demo_state (id, revision, snapshot) VALUES (1, 1, ?)');
    init.run(JSON.stringify(seed));
    const read = db.prepare('SELECT revision, snapshot FROM tua_demo_state WHERE id = 1');
    const write = db.prepare('UPDATE tua_demo_state SET revision = revision + 1, snapshot = ? WHERE id = 1 AND revision = ? RETURNING revision, snapshot');
    const changed = { ...seed, blocked: true };
    assert.equal(write.get(JSON.stringify(changed), 1)?.revision, 2);
    assert.equal(write.get(JSON.stringify(seed), 1), undefined);
    init.run(JSON.stringify(seed));
    assert.deepEqual(JSON.parse(String(read.get()?.snapshot)), changed);
  } finally { db.close(); }
});
