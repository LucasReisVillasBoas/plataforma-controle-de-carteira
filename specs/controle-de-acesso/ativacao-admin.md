# Administração da TUA · ativação e validação

Projeto de destino exclusivo `ppnlkjsoxhjrhutzivng`. A entrada por e-mail e senha e a função `tua-access` já estão implantadas. Esta entrega acrescenta o painel de administração. O vínculo atual do titular é preservado na atualização.

## Publicação no Supabase da TUA em 30/11/2026

O conector de gerenciamento confirmou as três migrações no histórico e a função `tua-admin` ativa na versão 1. A conta confirmada `lucas.reis@g4educacao.com` possui vínculo ativo de titular. Em transação de leitura usando o papel `authenticated` e o identificador desse usuário, `me` retornou `owner` e as capacidades de titularidade, diretório, convites e auditoria. As consultas ao catálogo, aos usuários, ao histórico e aos convites responderam. No endpoint hospedado, solicitações sem sessão ou com sessão inválida receberam HTTP 401. A verificação da autorização no banco é independente da confirmação interativa do login pelo titular.

As etapas 1 a 4 abaixo foram concluídas. A etapa 5 descreve a configuração para ativar o envio de e-mail e publicar o frontend em domínio próprio.

| Ordem | Operação | Efeito |
|---|---|---|
| 1 | [Modelo](../../supabase/migrations/20261130184658_tua_admin_model.sql) | Acrescenta versão e data ao vínculo, cria o esquema privado de autorização, os perfis, o catálogo de ações, os mandatos e a auditoria. Cria um registro por carteira e aplica RLS às leituras diretas. |
| 2 | [Comandos](../../supabase/migrations/20261130184706_tua_admin_commands.sql) | Instala a RPC de administração e as consultas com alcance por pessoa, carteira e ação. Os comandos verificam o vínculo vigente e registram as mudanças no banco. A transferência exige duas identidades e autenticação recente. |
| 3 | [Convites](../../supabase/migrations/20261130184714_tua_invitations.sql) | Cria convites, histórico de tentativas e recibos de idempotência. Concede ao papel autenticado as operações públicas com verificação interna de autorização. Reserva o processamento da entrega ao backend. |
| 4 | [Função tua-admin](../../supabase/functions/tua-admin/index.ts) e [configuração](../../supabase/config.toml) | Publica o backend do painel e dos convites. A função valida a sessão no Auth antes de despachar as consultas. As operações de negócio usam o JWT do usuário. |
| 5 | Configurar o retorno do Auth e liberar o frontend | Definir o domínio oficial da plataforma e autorizar as rotas de retorno no Auth. Testar a restauração de sessão e a entrega com destinatário aprovado antes de abrir os convites reais. |

As três migrações são aditivas sobre a etapa 1. Nenhuma importa uma carteira comercial ou promove um usuário durante sua aplicação. O arquivo de recuperação excepcional fica fora das migrações e exige uma decisão separada por incidente. [Procedimento de recuperação](../../docs/recuperacao-titular.md)

## Configuração por ambiente

- **Navegador** — `VITE_SUPABASE_PUBLISHABLE_KEY` da TUA. A URL do projeto já está fixada no cliente.
- **Edge Function** — `SUPABASE_URL`, `SUPABASE_ANON_KEY` e a credencial administrativa fornecida pelo runtime. O backend a utiliza exclusivamente no fluxo de entrega de convites. Configurar segredos no ambiente da função.
- **Retorno de convites** — `TUA_AUTH_REDIRECT_URL=https://<domínio-da-plataforma>/primeiro-acesso`. A recuperação de senha também usa o caminho `/primeiro-acesso`. O fluxo da conta existente retorna em `/plataforma`. Permitir os dois caminhos da origem oficial no Auth, incluindo os parâmetros de referência dos convites. No desenvolvimento local, a origem usada é `http://127.0.0.1:5173`.
- **Envio** — confirmar remetente e SMTP do projeto antes de convidar usuários reais. Validade inicial de sete dias, limite de 30 tentativas por operador e três por destinatário a cada hora. Uma entrega incerta precisa de conferência no provedor antes de ser reenviada.
- **Titularidade** — proposta com validade de 24 horas e autenticação dos participantes nos últimos dez minutos. O aceite troca os papéis na mesma transação. O titular também precisa de concessão explícita para acessar o conteúdo de uma carteira.

## Usar o painel

No menu principal, o titular abre **Configurações → Acessos → Usuários → Adicionar usuário**, escolhe o e-mail e as permissões por carteira, revisa e envia. Na aba **Convites**, acompanha a entrega e o aceite. O destinatário confirma a identidade e aceita na plataforma. Na ficha em **Usuários**, o titular pode suspender, revisar para reativação, revogar, delegar e iniciar a transferência. **Perfis** mostra o impacto antes de salvar. **Histórico** reúne as decisões de acesso e **Meu acesso** mostra as permissões da própria conta. As carteiras ficam no menu principal.

O catálogo inicia vazio em uma instalação nova. O titular pode cadastrar carteiras com identificador estável. As observações e a exportação trabalham com essas carteiras. A importação da carteira histórica de seguros depende de uma fonte de negócio validada e de um mapeamento dos identificadores.

## Verificações repetíveis

Node 24 e dependências de desenvolvimento instaladas pelo lockfile. Os testes locais usam identidades fictícias.

| Abrangência | Execução |
|---|---|
| Entrada, RLS, matriz de administração, convite, recuperação excepcional e fronteira HTTP | `pnpm test:access` |
| Novo convite, aceite, permissões em três carteiras e suspensão em sessões distintas | Iniciar Vite em 127.0.0.1:5173, configurar `TEST_BROWSER_CHANNEL=chrome` se usar Chrome instalado, executar `pnpm test:access:browser`. O navegador usa os handlers reais e o PostgreSQL em memória. Auth e entrega de e-mail usam transporte de teste. |
| Senha, primeiro acesso, conta sem vínculo e recuperação | Executar `node specs/controle-de-acesso/auth.smoke.cjs` e repetir com `--unlinked` e `--recovery`. |
| Tipos, empacotamento e função | `pnpm exec tsc -p tsconfig.app.json --noEmit`, `pnpm run build` e `deno check supabase/functions/tua-admin/index.ts`. |
| Concorrência e ACLs | [Ensaio nativo](admin.concurrent.cjs). Disponibilizar `embedded-postgres` 17.12.0-beta.19 no caminho de módulos do Node e executar o arquivo. O teste inicia e encerra um PostgreSQL em diretório temporário e porta local próprios. |
| Evidência hospedada da etapa 1 | Em 30/11/2026, a conta de teste autorizada autenticou com HTTP 200. A função `tua-access` respondeu 403 e o Auth confirmou a exclusão da conta com 404. A repetição deste teste cria uma identidade temporária e exige autorização específica. |

## Resultados locais em 30/11/2026

Os oito testes agregados de `pnpm test:access` passaram. Em duas sessões de Chrome, o titular criou três carteiras e um perfil, convidou uma analista e acompanhou o aceite. A analista leu A, substituiu uma observação em B sem receber o conteúdo anterior, não viu C e perdeu a entrada após suspensão pelo titular. Os testes de login, primeiro acesso e recuperação também passaram. A suíte em PostgreSQL 17.12 confirmou o conflito em operações concorrentes, o replay sem duplicação e as permissões efetivas dos papéis de navegador em um banco descartável.

A revisão independente verificou a projeção de permissões no mandato, a edição sem leitura, a auditoria por pessoa e a revogação de vínculos pendentes. Um teste de regressão confirmou que uma revogação delegada que encerraria um convite fora do mandato falha integralmente e preserva ambos os registros. O transporte de e-mail foi simulado.

## Após a publicação

Confirmar os números de versão das migrações e a presença de um único titular ativo. Validar o login do titular, uma sessão sem vínculo, o convite de um destinatário autorizado e o corte de acesso em sessão aberta. Conferir a trilha por pessoa e operação. Se houver falha, interromper novos envios e retirar a interface administrativa de publicação, preservando RLS, revogações, histórico e a entrada protegida.
