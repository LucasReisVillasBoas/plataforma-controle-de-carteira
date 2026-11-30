// Called by the two-session browser harness, using only its isolated PGlite database.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function checkCarteirasBrowser({ master, db, scope, owner }) {
  master.setDefaultTimeout(9000);
  const tab = (name) => master.getByRole('tab', { name, exact: true });
  const button = (name) => master.getByRole('button', { name, exact: true });
  await tab('Importação').click();
  await master.getByLabel('Equipe da carteira').selectOption(scope);
  let previewCalls = 0;
  const track = (request) => {
    if (request.url().endsWith('/tua-carteiras') && request.postDataJSON()?.op === 'import.preview')
      previewCalls++;
  };
  master.on('request', track);
  await master.getByLabel('Arquivo de unidades').setInputFiles({
    name: 'invalido.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'cnpj;company;insurer;branch;number;subsidiary;senha\n00000000000003;Teste;Seg;Saude;001;Matriz;campo-ficticio',
    ),
  });
  await master.getByText(/recusado antes do envio/).waitFor();
  assert.equal(previewCalls, 0);
  assert(await button('Conferir importação').isDisabled());
  master.off('request', track);

  await tab('Minha carteira').click();
  const filters = master.getByRole('tabpanel');
  await filters
    .getByRole('combobox', { name: /^Situação do contrato/ })
    .first()
    .selectOption('inactive');
  await master.getByText('Nenhuma unidade para os filtros selecionados.').waitFor();
  assert(await button('Exportar seleção em CSV').isDisabled());
  await filters
    .getByRole('combobox', { name: /^Situação do contrato/ })
    .first()
    .selectOption('active');
  const [download] = await Promise.all([
    master.waitForEvent('download'),
    button('Exportar seleção em CSV').click(),
  ]);
  assert.equal(download.suggestedFilename(), 'carteiras-tua.csv');

  await tab('Minha carteira').focus();
  await master.keyboard.press('ArrowRight');
  await tab('Fila de faturamento').waitFor();
  await master.waitForURL((url) => url.searchParams.get('visao') === 'fila');
  await master.getByText('Nova fatura', { exact: true }).click();
  await button('Selecionar 1 unidade(s) do filtro').click();
  await master.getByLabel('Referência da cobrança').fill('piloto');
  await master.getByLabel('Competência', { exact: true }).fill('2026-11');
  await button('Abrir fatura').click();
  await master.getByText('Fatura aberta.', { exact: true }).waitFor();
  const bill = master.locator('.carteira-rows > details').filter({ hasText: 'piloto' });
  await bill.locator('summary').first().click();
  await bill.getByText('Atualizar andamento', { exact: true }).click();
  const state = bill.getByLabel('Situação da fatura');
  await state.selectOption('checking');
  await bill.getByLabel('Quem foi contatado').fill('Responsável fictícia');
  await bill.getByLabel('Próxima cobrança').fill('2026-12-04');
  await bill.getByRole('button', { name: 'Adicionar documento' }).click();
  await bill.getByLabel('Documento 1', { exact: true }).fill('Demonstrativo');
  await bill.getByLabel('Situação do documento 1').selectOption('verified');
  await bill.getByLabel('Referência interna 1').fill('REF-FICTICIA');
  await bill.getByRole('button', { name: 'Salvar fatura' }).click();
  await bill.getByText('Demonstrativo · Conferido · REF-FICTICIA', { exact: true }).waitFor();
  assert.deepEqual(
    (
      await db.query(
        'select contact_name,follow_up::text from tua_private.carteira_invoices where billing_key=$1',
        ['piloto'],
      )
    ).rows[0],
    { contact_name: 'Responsável fictícia', follow_up: '2026-12-04' },
  );
  await state.selectOption('checked');
  await bill.getByRole('button', { name: 'Salvar fatura' }).click();
  await bill.locator('.adm-tag').filter({ hasText: 'Conferida' }).waitFor();
  const newUser = randomUUID();
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [
    newUser,
    'revisao-carteira@example.invalid',
  ]);
  await db.query(
    "insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','active')",
    [newUser],
  );
  await db.query(
    "insert into tua_private.direct_grants select $1,$2,code from tua_private.actions where code in ('read','edit')",
    [newUser, scope],
  );
  await button('Atualizar').click();
  await tab('Distribuição').click();
  await master.getByLabel('Equipe de destino').selectOption(scope);
  await master.getByLabel('Nova responsável').selectOption(newUser);
  await button('Selecionar 1 unidade(s) do filtro').click();
  await master.getByLabel('Motivo', { exact: true }).fill('Teste de conflito de vigência');
  await button('Simular distribuição').click();
  await master.getByRole('heading', { name: 'Impacto da distribuição' }).waitFor();
  await master.getByText(/Permanece com /).waitFor();
  await master.setViewportSize({ width: 375, height: 800 });
  assert(
    await master.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    'prévia transbordou em 375px',
  );
  await master.setViewportSize({ width: 1280, height: 800 });
  await db.query("update tua_private.carteira_units set version=version+1 where number='DEMO01'");
  await button('Confirmar distribuição').click();
  await master
    .getByRole('alert')
    .getByText(/Os dados mudaram/)
    .waitFor();
  const current = (
    await db.query(
      "select a.owner_id from tua_private.carteira_units u cross join lateral tua_private.carteira_assignment(u.id,tua_private.carteira_today()) a where u.number='DEMO01'",
    )
  ).rows[0].owner_id;
  assert.equal(current, owner);
  await tab('Histórico').click();
  await master.getByText('Fatura · Conferida', { exact: true }).waitFor();
  await tab('Solicitações').click();
  master.setDefaultTimeout(30000);
}
module.exports = { checkCarteirasBrowser };
