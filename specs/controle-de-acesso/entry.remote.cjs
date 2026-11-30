// Opt-in live check authorized by the TUA operator. Uses one temporary, confirmed identity.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID, randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const origin = 'https://ppnlkjsoxhjrhutzivng.supabase.co';
const root = resolve(__dirname, '../..');

async function run() {
  assert(process.argv.includes('--create-and-delete-test-account'), 'Exige autorização explícita para criar e excluir a conta temporária.');
  const publicKey = readFileSync(resolve(root, '.env.local'), 'utf8').match(/^VITE_SUPABASE_PUBLISHABLE_KEY\s*=\s*["']?([^\s"'#]+)/m)?.[1];
  assert(publicKey, 'Chave publicável ausente.');
  const key = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve(root, 'tools/supabase-tua-mcp/read-key.ps1')], {encoding:'utf8', stdio:['ignore','pipe','ignore']}).trim();
  const admin = {apikey:key, authorization:'Bearer ' + key, 'content-type':'application/json'};
  const email = 'tua-access-check-' + randomUUID() + '@example.invalid';
  const password = randomBytes(32).toString('base64url');
  const call = (path, options) => fetch(origin + path, {...options, redirect:'error', signal:AbortSignal.timeout(15000)});
  const created = await call('/auth/v1/admin/users', {method:'POST', headers:admin, body:JSON.stringify({email,password,email_confirm:true})});
  if (!created.ok) throw new Error('Criação de teste HTTP ' + created.status);
  const user = await created.json();
  assert.equal(user.email,email);
  assert.match(user.id,/^[0-9a-f-]{36}$/i);
  const account = '/auth/v1/admin/users/' + user.id;
  try {
    const login = await call('/auth/v1/token?grant_type=password', {method:'POST', headers:{apikey:publicKey,'content-type':'application/json'}, body:JSON.stringify({email,password})});
    assert.equal(login.status,200,'Autenticação da identidade temporária');
    const session = await login.json();
    assert.equal(session.user.id,user.id);
    const entry = await call('/functions/v1/tua-access', {headers:{apikey:publicKey, authorization:'Bearer ' + session.access_token}});
    assert.equal(entry.status,403,'Entrada da conta sem vínculo');
    assert.equal((await entry.json()).error,'no_active_membership');
    console.log('TUA hospedada: login temporário 200, acesso sem vínculo 403.');
  } finally {
    const removed = await call(account,{method:'DELETE',headers:admin});
    if (!removed.ok) throw new Error('Limpeza pendente para ' + user.id + ', HTTP ' + removed.status);
    const verified = await call(account,{headers:admin});
    assert.equal(verified.status,404,'Confirmar exclusão');
    console.log('TUA hospedada: conta temporária excluída e ausência confirmada.');
  }
}
run().catch(error => {console.error(error.message); process.exitCode=1;});
