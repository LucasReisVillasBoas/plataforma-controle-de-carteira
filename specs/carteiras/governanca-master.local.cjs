const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('Master governa equipes novas sem virar executora e sem alterar a RLS das notas', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`create role authenticated; create role anon; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz);`);
    const dir = join(__dirname, '../../supabase/migrations');
    for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(join(dir, file), 'utf8'));
    }

    const [master, first, second, nextMaster, teamA, teamB] = Array.from({ length: 6 }, () => randomUUID());
    for (const id of [master, first, second, nextMaster]) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id, id + '@example.invalid']);
      await db.query("insert into public.tua_memberships(organization,user_id,status,management_role) values('tua',$1,'active',$2)",
        [id, id === master ? 'owner' : 'member']);
    }
    const as = (id, fn) => db.transaction(async tx => {
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
      return fn(tx);
    });
    const call = (id, op, args = {}) => as(id, async tx =>
      (await tx.query('select public.tua_carteiras($1,$2) as data', [op,args])).rows[0].data);
    const write = (id, op, args) => call(id, op, { ...args, requestId: randomUUID() });
    const denied = promise => assert.rejects(promise, error => error.code === 'PT403');
    const team = (id, name) => db.query('insert into tua_private.scopes(id,name) values($1,$2)', [id,name]);
    await team(teamA, 'A');
    assert.equal((await call(master, 'workspace')).scopes.length, 1);
    await team(teamB, 'B');
    await db.query("insert into public.tua_portfolios(id,notes) values($1,'fixture')", [teamB]);
    await db.query("insert into tua_private.direct_grants values($1,$2,'read'),($1,$2,'edit'),($3,$4,'read'),($3,$4,'edit')",
      [first, teamA, second, teamB]);
    // An explicit edit grant alone must not combine with the inherited master read to qualify as an analyst.
    await db.query("insert into tua_private.direct_grants values($1,$2,'edit')", [master, teamA]);
    const workspace = await call(master, 'workspace');
    assert.deepEqual(workspace.scopes.find(s => s.id === teamB).actions, ['audit_portfolio','distribute','handoff','read']);
    assert.deepEqual(new Set(workspace.people.map(p => p.id)), new Set([first, second]));
    assert.equal((await as(master, tx => tx.query('select id from public.tua_portfolios'))).rows.length, 0);
    await denied(call(master, 'export'));

    const { today, month } = (await db.query(`select d::text today,date_trunc('month',d)::date::text as "month"
      from (select tua_private.carteira_today() d) days`)).rows[0];
    const batch = {scopeId: teamA, rows: [{cnpj:'00000000000191',company:'Empresa fictícia',insurer:'Operadora',
      branch:'Saúde',number:'A-0001',contractStatus:'active',ownerId:first}]};
    const checked = await call(master, 'import.preview', batch);
    assert.deepEqual(checked.issues, []);
    await write(master, 'import.apply', { ...batch, token: checked.token });
    const unit = (await call(master, 'workspace')).units[0];
    const bill = await write(first, 'invoice.create', { unitIds:[unit.id],competence:month,dueDate:today });
    await write(first, 'invoice.update', { id:bill.id,version:1,status:'checking' });
    const transfer = { unitIds:[unit.id],effectiveDate:today,scopeId:teamB,ownerId:second,reason:'Redistribuição da carteira' };
    await denied(call(nextMaster, 'distribution.preview', transfer));
    await denied(call(master, 'distribution.preview', { ...transfer, ownerId:first }));
    await denied(call(master, 'distribution.preview', { ...transfer, scopeId:teamA, ownerId:master }));
    const preview = await call(master, 'distribution.preview', transfer);
    assert.deepEqual(preview.keepInvoices, [bill.id]);
    await write(master, 'distribution.apply', { ...transfer, token:preview.token });
    let after = await call(master, 'workspace');
    assert.equal(after.units[0].ownerId, second);
    assert.equal(after.invoices[0].ownerId, first);
    assert.ok(after.history.some(h => h.actorId === master && h.reason === transfer.reason));
    assert.equal((await call(first, 'workspace')).units.length, 0);
    await write(master, 'invoice.handoff', { id:bill.id,version:after.invoices[0].version,
      scopeId:teamB,ownerId:second,reason:'Repasse da fatura em andamento' });
    after = await call(master, 'workspace');
    assert.equal(after.invoices[0].ownerId, second);

    await db.query("update public.tua_memberships set status='suspended' where user_id=$1", [second]);
    assert.ok(!(await call(master, 'workspace')).people.some(p => p.id === second));
    await denied(call(master, 'distribution.preview', transfer));
    await db.exec("update tua_private.modules set enabled=false where code='portfolio'");
    assert.deepEqual((await call(master, 'workspace')).scopes, []);
    await denied(call(master, 'distribution.preview', transfer));
    await db.exec("update tua_private.modules set enabled=true where code='portfolio'");
    await db.query("update public.tua_memberships set status='suspended' where user_id=$1", [master]);
    await denied(call(master, 'workspace'));
    await db.query("update public.tua_memberships set status='active', management_role='member' where user_id=$1", [master]);
    await db.query("update public.tua_memberships set management_role='owner' where user_id=$1", [nextMaster]);
    assert.equal((await call(master, 'workspace')).units.length, 0);
    assert.equal((await call(nextMaster, 'workspace')).units[0].id, unit.id);
    await denied(call(master, 'distribution.preview', { ...transfer, scopeId:teamA,ownerId:first }));
  } finally {
    await db.close();
  }
});
