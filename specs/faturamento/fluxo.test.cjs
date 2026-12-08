const { test } = require("node:test");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
test("fila, separação por equipe e especialidade, reservas, recibo e recuperação", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role authenticated; create role anon; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz,deleted_at timestamptz);`);
    const dir = join(__dirname, "../../supabase/migrations");
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      await db.exec(readFileSync(join(dir, name), "utf8"));
    }

    const [actor, other, unit, team, teamB] = Array.from(
      { length: 5 },
      randomUUID,
    );
    for (const id of [actor, other]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        id,
        id + "@example.invalid",
      ]);
      await db.query(
        "insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','active')",
        [id],
      );
    }
    await db.query("insert into tua_private.scopes values($1,'A'),($2,'B')", [
      team,
      teamB,
    ]);
    for (const [person, scope] of [
      [actor, team],
      [other, teamB],
    ])
      for (const cap of ["read", "edit"])
        await db.query(
          "insert into tua_private.direct_grants values($1,$2,$3)",
          [person, scope, cap],
        );
    await db.query(
      "insert into tua_private.carteira_units(id,cnpj,company,insurer,branch,number) values($1,'00000000000000','Empresa','Operadora','Saúde','01')",
      [unit],
    );
    await db.query(
      "insert into tua_private.carteira_assignments values($1,current_date-1,$2,$3)",
      [unit, team, actor],
    );
    await db.query("insert into tua_private.fat_links values(1,$1)", [unit]);
    await db.query("select public.tua_fat_snapshot(now(),$1)", [
      JSON.stringify([
        {
          id: 1,
          empresa: "Empresa",
          numero: "01",
          operadora: "Exemplo",
          pendencias: [],
        },
      ]),
    ]);
    const user = (id, op, args = {}) =>
      db.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
          id,
        ]);
        return (
          await tx.query("select public.tua_faturamento($1,$2) as d", [
            op,
            JSON.stringify(args),
          ])
        ).rows[0].d;
      });
    const galt = async (
      op,
      scope,
      kind,
      id = null,
      lease = null,
      result = null,
    ) =>
      (
        await db.query("select public.tua_fat_galt($1,$2,$3,$4,$5,$6) as d", [
          op,
          scope,
          kind,
          id,
          lease,
          result && JSON.stringify(result),
        ])
      ).rows[0].d;
    assert.equal((await user(actor, "fila")).itens.length, 1);
    assert.equal((await user(other, "fila")).itens.length, 0);
    const input = { unidade: unit, tipo: "cadastro" };
    await assert.rejects(
      user(other, "solicitar", input),
      (e) => e.code === "PT403",
    );
    const job = (await user(actor, "solicitar", input)).pedido;
    assert.equal((await user(actor, "solicitar", input)).pedido, job);
    assert.equal((await galt("reservar", teamB, "cadastro")).pedido, null);
    assert.equal((await galt("reservar", team, "conferencia")).pedido, null);
    assert.equal((await galt("teste", team, "cadastro")).ok, true);
    assert.ok((await user(actor, "conexoes")).testado);
    const reserved = await galt("reservar", team, "cadastro");
    assert.equal(reserved.pedido, job);
    const result = { situacao: "fonte_indisponivel" };
    const receipt = await galt(
      "concluir",
      team,
      "cadastro",
      job,
      reserved.reserva,
      result,
    );
    assert.deepEqual(
      await galt("concluir", team, "cadastro", job, reserved.reserva, result),
      receipt,
    );
    await assert.rejects(
      galt("concluir", team, "cadastro", job, reserved.reserva, {
        situacao: "ambiguo",
      }),
      (e) => e.code === "PT409",
    );
    const second = (await user(actor, "solicitar", input)).pedido;
    await db.query(
      "update tua_private.fat_jobs set attempts=3,expires=now()-interval '1 day' where id=$1",
      [second],
    );
    assert.notEqual((await user(actor, "solicitar", input)).pedido, second);
    const evidencias = {
      anterior: "Ref 1 linha 2",
      atual: "Ref 2 linha 2",
      mesAnterior: "2026-11",
      mesAtual: "2026-12",
      centavosAnterior: "110",
      centavosAtual: "150",
    };
    const conf = (
      await user(actor, "solicitar", {
        unidade: unit,
        tipo: "conferencia",
        evidencias,
      })
    ).pedido;
    const claimed = await galt("reservar", team, "conferencia", conf);
    assert.equal(claimed.contexto.variacaoCentavos, 40);
    await galt("concluir", team, "conferencia", conf, claimed.reserva, {
      situacao: "conferido",
      referencia: "Ref 2 linha 2",
    });
    await user(actor, "revisar", { unidade: unit, pedido: conf });
    assert.ok(
      (await user(actor, "fila")).itens[0].pedidos.conferencia.revisado,
    );
  } finally {
    await db.close();
  }
});
