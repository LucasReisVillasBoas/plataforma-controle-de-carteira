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

  await tab('Carteiras da equipe').click();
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

  await tab('Carteiras da equipe').focus();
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
  const email = 'revisao-carteira@example.invalid';
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [
    newUser,
    email,
  ]);
  await db.query(
    "insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',$1,'member','active')",
    [newUser],
  );
  const profile = randomUUID();
  await db.query("insert into tua_private.profiles(id,name) values($1,'Perfil sintético de leitura')", [profile]);
  await db.query("insert into tua_private.profile_actions values($1,'read')", [profile]);
  await db.query('insert into tua_private.assignments values($1,$2,$3)', [newUser, scope, profile]);
  const otherScope = (await db.query("select id from tua_private.scopes where name='Carteira B'")).rows[0].id;
  await db.query("insert into tua_private.direct_grants values($1,$2,'export')", [newUser, otherScope]);

  await tab('Governança').click();
  await master.getByLabel('Equipe de carteiras').selectOption(scope);
  await master.getByLabel('Buscar pessoa por nome ou e-mail').fill(email);
  await button('Revisar habilitação de ' + email).click();
  const eligible = async () =>
    (await db.query('select tua_private.carteira_eligible($1,$2) as allowed', [newUser, scope])).rows[0].allowed;
  assert.equal(await eligible(), false, 'somente revisar não deve conceder acesso');
  await db.transaction(async (tx) => {
    await tx.query("insert into tua_private.direct_grants values($1,$2,'audit_portfolio')", [newUser, otherScope]);
    await tx.query('update public.tua_memberships set version=version+1 where user_id=$1', [newUser]);
  });
  await button('Confirmar habilitação').click();
  await button('Atualizar permissões e revisar').waitFor();
  assert.equal(await eligible(), false, 'uma revisão desatualizada não deve conceder acesso');
  await button('Atualizar permissões e revisar').click();
  await button('Confirmar habilitação').click();
  await master.getByLabel('Responsáveis habilitados').getByText(email, { exact: true }).waitFor();
  assert.equal(await eligible(), true);
  assert.deepEqual(
    (await db.query('select scope_id,action from tua_private.direct_grants where user_id=$1 order by action', [newUser])).rows,
    [
      { scope_id: otherScope, action: 'audit_portfolio' },
      { scope_id: scope, action: 'edit' },
      { scope_id: otherScope, action: 'export' },
    ],
  );
  assert.deepEqual(
    (await db.query('select profile_id from tua_private.assignments where user_id=$1', [newUser])).rows,
    [{ profile_id: profile }],
  );
  await master.getByRole('link', { name: 'Ver contratos de ' + email }).click();
  await tab('Carteiras da equipe').waitFor();
  assert.equal(await master.getByRole('combobox', { name: 'Responsável', exact: true }).inputValue(), newUser);
  await master.getByText('Nenhuma unidade para os filtros selecionados.').waitFor();
  await master.getByRole('combobox', { name: 'Responsável', exact: true }).selectOption('');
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
  await tab('Carteiras da equipe').click();
  const contract = master.locator('.carteira-rows > details').filter({ hasText: 'DEMO01' });
  await contract.locator('summary').first().click();
  await contract.getByRole('button', { name: 'Alterar responsável', exact: true }).click();
  await contract.getByLabel('Nova responsável').selectOption(newUser);
  await contract.getByLabel('Motivo', { exact: true }).fill('Distribuição pela ficha do contrato');
  await contract.getByRole('button', { name: 'Simular distribuição' }).click();
  await contract.getByText(/Permanece com /).waitFor();
  await contract.getByRole('button', { name: 'Confirmar distribuição' }).click();
  await contract.locator('summary').first().getByText(email, { exact: false }).waitFor();
  assert.deepEqual(
    (await db.query(
      "select a.owner_id from tua_private.carteira_units u cross join lateral tua_private.carteira_assignment(u.id,tua_private.carteira_today()) a where u.number='DEMO01'",
    )).rows,
    [{ owner_id: newUser }],
  );
  assert.deepEqual(
    (await db.query(
      "select a.owner_id,i.status from tua_private.carteira_invoices i cross join lateral tua_private.carteira_invoice_assignment(i.id,tua_private.carteira_today()) a where i.billing_key='piloto'",
    )).rows,
    [{ owner_id: owner, status: 'checked' }],
  );
  assert.deepEqual(
    (await db.query(
      "select actor_id,from_owner_id,to_owner_id,reason from tua_private.carteira_history where operation='distribution.apply'",
    )).rows,
    [{ actor_id: owner, from_owner_id: owner, to_owner_id: newUser, reason: 'Distribuição pela ficha do contrato' }],
  );
  const unassigned = randomUUID();
  await db.transaction(async (tx) => {
    await tx.query(
      "insert into tua_private.carteira_units(id,cnpj,company,insurer,branch,number) values($1,'00000000000002','Empresa sem titular','Seguradora teste','Saúde','PEND01')",
      [unassigned],
    );
    await tx.query(
      'insert into tua_private.carteira_assignments(unit_id,effective_date,scope_id) values($1,tua_private.carteira_today(),$2)',
      [unassigned, scope],
    );
  });
  await button('Atualizar').click();
  await tab('Governança').click();
  await master.getByLabel('Equipe de carteiras').selectOption(scope);
  await master.getByRole('link', { name: /^1 contrato.*precisa.*responsável/ }).click();
  assert.equal(await master.getByRole('combobox', { name: 'Responsável', exact: true }).inputValue(), 'pendente');
  assert.equal(await contract.count(), 0, 'a fila de pendências não deve listar o contrato já atribuído');
  const pending = master.locator('.carteira-rows > details').filter({ hasText: 'PEND01' });
  await pending.locator('summary').first().click();
  await pending.getByRole('button', { name: 'Definir responsável', exact: true }).click();
  await pending.getByLabel('Nova responsável').selectOption(newUser);
  await pending.getByLabel('Motivo', { exact: true }).fill('Primeira atribuição do contrato');
  await pending.getByRole('button', { name: 'Simular distribuição' }).click();
  await pending.getByRole('heading', { name: 'Impacto da distribuição' }).waitFor();
  await pending.getByRole('button', { name: 'Confirmar distribuição' }).click();
  await master.getByText('Nenhuma unidade para os filtros selecionados.').waitFor();
  assert.deepEqual(
    (await db.query(
      "select from_owner_id,to_owner_id from tua_private.carteira_history where unit_id=$1 and operation='distribution.apply'",
      [unassigned],
    )).rows,
    [{ from_owner_id: null, to_owner_id: newUser }],
  );
  await tab('Histórico').click();
  await master.getByText('Fatura · Conferida', { exact: true }).waitFor();
  await tab('Solicitações').click();
  master.setDefaultTimeout(30000);
}
module.exports = { checkCarteirasBrowser };
