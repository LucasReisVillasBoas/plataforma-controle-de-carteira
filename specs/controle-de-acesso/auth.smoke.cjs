// Run with Playwright available on the Node module path and the local Vite server running.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5173';
assert.equal(new URL(base).hostname, '127.0.0.1');
const unlinked = process.argv.includes('--unlinked');
const recovery = process.argv.includes('--recovery');
const inviteId = 'fbbbbbbb-bbbb-4ccc-8ddd-000000000003';
const email = unlinked ? 'sem-vinculo@example.invalid' : 'teste@example.invalid';
const password = 'synthetic-test-password';
const user = { id: unlinked ? 'aaaaaaaa-bbbb-4ccc-8ddd-000000000002' : 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001', email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const now = Math.floor(Date.now() / 1000);
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: user.id, exp: now + 3600, iat: now, aud: user.aud, role: user.role }), encode('fixture')].join('.');
const session = { user, access_token: token, refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer' };

async function run() {
  const browser = await chromium.launch({ headless: true, channel: process.env.TEST_BROWSER_CHANNEL });
  try {
    const page = await browser.newPage();
    let checks = 0, updates = 0, entryChecks = 0, recoveries = 0;
    await page.route('https://**/*', async route => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const reply = (status, body) => route.fulfill({ status, json: body });
      if (path === '/auth/v1/token') return req.postDataJSON().password === password ? reply(200, session) : reply(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      if (path === '/auth/v1/recover') {
        assert.equal(req.postDataJSON().email, email);
        assert.equal(new URL(req.url()).searchParams.get('redirect_to'), base + '/primeiro-acesso');
        recoveries++;
        return reply(200, {});
      }
      if (path === '/functions/v1/tua-admin' && req.postDataJSON().op === 'invite.mine') {
        return reply(200, { data: { items: recovery ? [{ id: inviteId, generation: 2, email, access: [], expires_at: new Date(Date.now() + 60000).toISOString() }] : [] } });
      }
      if (path === '/auth/v1/user') {
        if (req.headers().authorization !== 'Bearer ' + token) return reply(401, {});
        if (req.method() === 'PUT') { assert.equal(req.postDataJSON().password, password); updates++; }
        else checks++;
        return reply(200, user);
      }
      if (path === '/auth/v1/logout') return route.fulfill({ status: 204 });
      if (path === '/functions/v1/tua-access') {
        assert.equal(req.headers().authorization, 'Bearer ' + token);
        entryChecks++;
        if (recovery) return reply(403, { error: 'no_active_membership' });
        if (unlinked) return entryChecks < 3 ? reply(403, { error: 'no_active_membership' }) : reply(503, {});
        return reply(200, { organization: 'tua', userId: user.id, role: 'owner' });
      }
      if (path === '/functions/v1/tua-health') return reply(503, {});
      return route.abort();
    });
    await page.goto(base + '/plataforma');
    await page.waitForURL(base + '/');
    if (process.argv.includes('--unconfigured')) {
      await page.getByText('Login indisponível nesta prévia').waitFor();
      assert(await page.getByRole('button', { name: 'Entrar' }).isDisabled());
      console.log('OK: unconfigured');
      return;
    }
    if (recovery) {
      await page.getByRole('button', {name:'Esqueci minha senha'}).click();
      await page.getByLabel('E-mail').fill(email);
      await page.getByRole('button', {name:'Enviar instruções'}).click();
      await page.getByText('Se este e-mail estiver cadastrado', {exact:false}).waitFor();
      assert.equal(recoveries,1);
      const callback = new URLSearchParams({access_token:token,refresh_token:'fixture',token_type:'bearer',expires_in:'3600',type:'recovery'});
      await page.goto(base + '/primeiro-acesso#' + callback);
      await page.getByLabel('Nova senha', {exact:false}).fill(password);
      await page.getByRole('button', {name:'Salvar senha e entrar'}).click();
      await page.getByRole('heading', {name:'Acesso não liberado'}).waitFor();
      assert.equal(updates,1);
      assert.equal(await page.getByLabel('Área principal').count(),0);
      await page.goto(base + '/plataforma?convite=' + inviteId + '&geracao=1');
      await page.getByText('Este link de convite venceu', {exact:false}).waitFor();
      assert.equal(await page.getByRole('button', {name:'Aceitar convite e entrar'}).count(),0);
      await page.getByRole('button', {name:'Consultar convites atuais'}).click();
      await page.getByRole('button', {name:'Aceitar convite e entrar'}).waitFor();
      console.log('OK: recuperação, callback, nova senha, bloqueio sem vínculo e geração de convite substituída.');
      return;
    }
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha', { exact: true }).fill('invalid-fixture');
    const submit = page.getByRole('button', { name: 'Entrar' });
    await submit.click();
    await page.getByRole('alert').filter({ hasText: 'Não foi possível entrar' }).waitFor();
    assert.equal(await page.getByLabel('Senha', { exact: true }).inputValue(), '');
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await submit.click();
    await page.waitForURL(base + '/plataforma');
    if (unlinked) {
      await page.getByRole('heading', { name: 'Acesso não liberado' }).waitFor();
      assert.equal(await page.getByLabel('Área principal').count(), 0);
      await page.reload();
      await page.getByRole('heading', { name: 'Acesso não liberado' }).waitFor();
      await page.getByRole('button', { name: 'Verificar novamente' }).click();
      await page.getByRole('heading', { name: 'Não foi possível verificar seu acesso' }).waitFor();
      assert.equal(await page.getByLabel('Área principal').count(), 0);
      await page.getByRole('button', { name: 'Sair da conta' }).click();
      await page.waitForURL(base + '/');
      console.log('OK: unlinked account denied after login and reload, service outage fails closed');
      return;
    }
    await page.getByText('Admin master', { exact: true }).waitFor();
    await page.getByText(email, { exact: true }).waitFor();
    assert(checks > 0);
    const beforeReload = checks;
    await page.reload();
    await page.getByRole('link', { name: 'Configurações' }).click();
    await page.getByText('Status da conexão', { exact: true }).click();
    await page.getByText('Conexão indisponível', { exact: true }).waitFor();
    assert(checks > beforeReload);
    await page.getByRole('button', { name: 'Sair da plataforma' }).click();
    await page.waitForURL(base + '/');
    await page.goto(base + '/primeiro-acesso');
    await page.waitForURL(base + '/');
    const callback = new URLSearchParams({ access_token: token, refresh_token: 'fixture', token_type: 'bearer', expires_in: '3600', type: 'invite' });
    await page.goto(base + '/primeiro-acesso#' + callback);
    await page.getByLabel('Nova senha', { exact: false }).fill(password);
    await page.getByRole('button', { name: 'Salvar senha e entrar' }).click();
    await page.waitForURL(base + '/plataforma');
    await page.getByText(email, { exact: true }).waitFor();
    assert.equal(updates, 1);
    console.log('OK: anonymous redirect, rejected and accepted password, verified session, reload, health failure, logout and invite');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error.name + ': ' + error.message.replace(/access_token=[^\s]*/g, 'callback')); process.exitCode = 1; });
