# Etapa 1 · Revisão antes de aplicar na TUA

**Estado em 30/11/2026.** O projeto TUA registrou a migração `20261130180232_tua_platform_entry`, o vínculo ativo de titular e um evento de provisionamento para a identidade confirmada abaixo. A função `tua-access` foi publicada e verificada como ACTIVE, versão 1.

Na API hospedada, uma requisição sem sessão recebeu 401. No PostgreSQL remoto, a execução com o papel `authenticated` e o identificador do titular leu um vínculo ativo de titular. Com um identificador sem vínculo, a mesma política não revelou nenhuma linha. Esses testes de RLS foram executados em transação revertida. Para verificar o fluxo completo da função com cada identidade, é necessária uma sessão autenticada real.

## Operações propostas, na ordem

1. **Aplicar a [migração de entrada](../../supabase/migrations/20261130180232_tua_platform_entry.sql)** no projeto `ppnlkjsoxhjrhutzivng`. Cria `public.tua_memberships`, com um vínculo por usuário na TUA e no máximo um titular, e `public.tua_owner_bootstrap_event`, que registra o provisionamento inicial. RLS limita usuários autenticados à leitura do próprio vínculo ativo. Nenhuma política permite escrita pelo aplicativo. O histórico fica inacessível aos papéis de navegador.
2. **Executar o [provisionamento do primeiro titular](../../supabase/provisioning/first-tua-owner.sql)** no mesmo projeto com operador administrativo. Confere o endereço e o UUID esperados, a confirmação do e-mail e se a conta continua ativa. Grava vínculo ativo com papel `owner` e evento na mesma transação. Repetição idêntica preserva o resultado. Conflito, suspensão posterior ou divergência interrompem a operação. Esse SQL está fora da pasta de migrações para que os dois passos sejam aprovados separadamente.
3. **Implantar a [Edge Function tua-access](../../supabase/functions/tua-access/handler.ts)** com a [configuração do projeto](../../supabase/config.toml). A função usa GET, valida o bearer na API Auth e consulta o PostgREST com a identidade do chamador e a chave anon do runtime. O gateway delega a verificação do JWT ao handler. O destino fica fixo na TUA. Erros de infraestrutura bloqueiam a entrada e permitem tentar novamente.
4. **Conferir o resultado remoto antes de publicar o frontend.** Verificar a existência de um único titular e um único evento e a resposta da função para a sessão do titular e para uma conta de teste previamente autorizada, autenticada e sem vínculo. Não usar a sessão administrativa como substituta desses testes. Enquanto o backend remoto estiver pendente, a nova versão local ligada à TUA exibirá a mensagem de falha de verificação ao acessar a área interna.

## Contrato e interface

**Verificação hospedada complementar em 30/11/2026.** O teste autorizado [entry.remote.cjs](entry.remote.cjs) criou uma identidade temporária confirmada sem enviar e-mail. A autenticação retornou HTTP 200 e a função hospedada `tua-access` retornou HTTP 403 com `no_active_membership`. A API confirmou a exclusão da identidade com HTTP 404. Nenhuma senha do titular foi usada.

- GET válido com vínculo ativo devolve 200 com `organization`, `userId` e `role`. A rota /plataforma renderiza a área interna apenas após receber identidade correspondente à sessão, organização TUA e papel reconhecido.
- Sessão ausente ou inválida devolve 401 na função. Identidade válida sem vínculo ativo devolve 403. A interface permite encerrar a sessão na tela bloqueada. Erro de dependência devolve 503.
- O titular vê **Admin master**. O papel representa a titularidade da plataforma. Novas operações administrativas e permissões sobre carteiras fazem parte das próximas entregas e precisarão autorizar cada operação no servidor.
- Primeiro acesso e definição de senha continuam disponíveis para concluir o fluxo de identidade antes da checagem de vínculo.

## Evidências locais

- [Integração do handler e RLS](entry.local.cjs). Node 24 e PGlite 0.6.1 executaram o SQL da entrega em memória. O transporte Auth/PostgREST foi adaptado a identidades fictícias. Cobertura de conta confirmada, repetição do provisionamento, suspensão, leitura direta sob RLS, negação de escrita, auditoria e respostas 200, 401, 403 e 503. Para repetir, disponibilizar `@electric-sql/pglite` em NODE_PATH e executar `node specs/controle-de-acesso/entry.local.cjs`.
- [Regressão de navegador](auth.smoke.cjs). Chrome em perfil descartável com respostas HTTP simuladas. A suíte normal confirmou rótulo do titular, sessão restaurada, saída e primeiro acesso. A variante `--unlinked` confirmou bloqueio após login, bloqueio após recarga, tratamento de indisponibilidade e saída da tela bloqueada.
- TypeScript, build de produção, lint dos módulos alterados e testes do modelo de política passaram. A integração com o gateway hospedado será verificada após aprovação do deploy.

Se a ativação falhar, manter a entrada bloqueada e corrigir o componente que falhou. Verificar a identidade e os registros antes de repetir o provisionamento. A reversão do frontend exige preservar a proteção de entrada; a versão anterior admitia qualquer sessão confirmada.
