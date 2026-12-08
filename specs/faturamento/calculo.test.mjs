import { test } from "node:test";
import assert from "node:assert/strict";
import { rows, fixture } from "../../src/features/faturamento/model.ts";
import {
  lerDemonstrativo,
  comparar,
} from "../../src/features/faturamento/demonstrativos.ts";
import { collect } from "../../tools/faturamento/sincronizar.mjs";

test("janela atravessa o ano e cobre hoje e D+10", () => {
  const sample = fixture.itens[0],
    pendencias = ["2026-12-29", "2027-01-08", "2027-01-09"].map((data) => ({
      data,
      competencia: "teste",
    }));
  assert.deepEqual(
    rows([{ ...sample, pendencias }], "2026-12-29").map((x) => x.due),
    ["2026-12-29", "2027-01-08"],
  );
  assert.equal(
    rows(
      [{ ...sample, dia: null, pendencias: pendencias.slice(-1) }],
      "2026-12-29",
    ).length,
    0,
  );
});
test("dois totais iguais podem esconder inclusão e exclusão", () => {
  const parse = (s) => lerDemonstrativo("identificador;centavos\n" + s);
  const changes = comparar(parse("A;100\nB;200"), parse("A;100\nC;200"));
  assert.deepEqual(
    changes.map((r) => r.motivo),
    ["Exclusão", "Inclusão"],
  );
  assert.throws(() => parse("A;10\nA;20"));
});
test("paginação incompleta falha e apólice compartilhada não confirma outro contrato", async () => {
  const contracts = [
    { id: 1, apolice_id: 8 },
    { id: 2, apolice_id: 8 },
  ];
  const response = { contracts, meta: { total_entries: 2, total_pages: 1 } };
  await assert.rejects(
    collect(async () => ({
      ...response,
      meta: { total_entries: 3, total_pages: 1 },
    })),
  );
  let calls = 0;
  const items = await collect(async (path) =>
    path.startsWith("/benefit")
      ? response
      : (calls++,
        {
          policies: [{ id: 8, pending_invoices: [{ due_date: "07/12/2026" }] }],
        }),
  );
  assert.equal(calls, 1);
  assert.deepEqual(
    items.map((i) => i.pendencias),
    [[], []],
  );
});
