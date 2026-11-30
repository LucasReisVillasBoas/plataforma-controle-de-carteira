// Local-only integration check. Requires @electric-sql/pglite on NODE_PATH and Node 24+.
const { PGlite } = require('@electric-sql/pglite');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const { accessContext } = require('../../supabase/functions/tua-access/handler.ts');
const read = file => readFileSync(resolve(__dirname, '../../supabase', file), 'utf8');
const owner = '4f1c6493-5086-400e-a96c-bac275901451';
const outsider = 'aaaaaaaa-bbbb-4ccc-8ddd-000000000002';
const url = 'https://ppnlkjsoxhjrhutzivng.supabase.co';
const bootstrap = read('provisioning/first-tua-owner.sql');

async function run() {
  const db = await PGlite.create();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, deleted_at timestamptz);`);
    await db.exec(read('migrations/20261130180232_tua_platform_entry.sql'));
    await db.query('insert into auth.users values ($1, $2, null, null), ($3, $4, now(), null)', [owner, 'lucas.reis@g4educacao.com', outsider, 'fixture@example.invalid']);
    await assert.rejects(db.exec(bootstrap), /confirmed TUA identity/);
    await db.exec('rollback');
    await db.query('update auth.users set email_confirmed_at = now() where id = $1', [owner]);
    await db.exec(bootstrap);
    await db.exec(bootstrap);
    assert.equal((await db.query('select count(*)::int as n from public.tua_owner_bootstrap_event')).rows[0].n, 1);

    async function asUser(id, operation) {
      return db.transaction(async tx => {
        await tx.exec('set local role authenticated');
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
        return operation(tx);
      });
    }

    // Adapt the Auth and PostgREST HTTP boundaries to fixture identities and real SQL/RLS.
    const transport = async (endpoint, options) => {
      const id = { 'Bearer fixture-owner': owner, 'Bearer fixture-other': outsider }[options.headers.authorization];
      if (!id) return Response.json({}, { status: 401 });
      const path = new URL(endpoint);
      if (path.pathname === '/auth/v1/user') return Response.json({ id });
      assert.equal(path.pathname, '/rest/v1/tua_memberships');
      const params = path.searchParams;
      assert.equal(params.get('select'), 'management_role');
      assert.equal(params.get('user_id'), 'eq.' + id);
      assert.equal(params.get('organization'), 'eq.tua');
      assert.equal(params.get('status'), 'eq.active');
      const data = await asUser(id, tx => tx.query("select management_role from public.tua_memberships where organization='tua' and status='active' and user_id=$1", [id]));
      return Response.json(data.rows);
    };
    const call = (token, send = transport) => accessContext(new Request('http://localhost/access', { headers: token ? { authorization: 'Bearer ' + token } : {} }), url, 'fixture-public', send);
    const ok = await call('fixture-owner');
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { organization: 'tua', userId: owner, role: 'owner' });
    assert.equal((await call('fixture-other')).status, 403);
    assert.equal((await call()).status, 401);
    assert.equal((await call('invalid')).status, 401);
    assert.equal((await call('fixture-owner', async () => Response.json({}, { status: 503 }))).status, 503);
    assert.equal((await asUser(outsider, tx => tx.query('select * from public.tua_memberships'))).rows.length, 0);
    await assert.rejects(asUser(outsider, tx => tx.query("insert into public.tua_memberships values ('tua',$1,'member','active')", [outsider])), /permission denied/);
    await assert.rejects(asUser(owner, tx => tx.query('select * from public.tua_owner_bootstrap_event')), /permission denied/);
    await db.query("update public.tua_memberships set status='suspended' where user_id=$1", [owner]);
    assert.equal((await call('fixture-owner')).status, 403);
    await assert.rejects(db.exec(bootstrap), /Bootstrap already consumed/);
    await db.exec('rollback');
    console.log('OK: migration, guarded and idempotent bootstrap, unique audit record, 200/401/403/503, RLS isolation, write denial, suspension');
  } finally { await db.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
