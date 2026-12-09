# Publicar a Central na Vercel

Use o repositório na raiz. O arquivo `vercel.json` escolhe o preset Other e o build publica os arquivos do protótipo em `dist/central`. A Function da Vercel encaminha as rotas `/api/*` para a Supabase Edge Function `pr03-central` e mantém os cookies no domínio da Central.

O proxy da Vercel emite o cookie `__Host-tua-pr03` no host da Central e encaminha o identificador de sessão à Edge Function. Ao alterar esse fluxo, teste no navegador se o login abre a fila e se a sessão permanece após recarregar a página.

## Banco e credenciais

No Supabase escolhido para o ambiente, aplique a migração `supabase/migrations/20261208140000_pr03_central.sql` uma vez. Ela cria a tabela privada da Central e as funções para limitar tentativas de login e sincronizar a carteira. Para usar o Galt no mesmo domínio, aplique também `execucao/prototipo-faturamento/galt-web/schema.sql`.

Na Vercel, configure `TUA_SUPABASE_URL` com a URL HTTPS do projeto correspondente ao ambiente. A Edge Function usa `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` fornecidas pelo próprio Supabase. Use um projeto de ensaio para Preview.

## Publicar a Edge Function

Com a CLI autenticada na organização da Tua, gere o bundle e publique-o:

```sh
npm ci
npm run build:edge
supabase functions deploy pr03-central --project-ref ppnlkjsoxhjrhutzivng --workdir dist/supabase --no-verify-jwt --use-api
```

No Dashboard, crie a função **pr03-central** em **Edge Functions** usando o arquivo único `dist/supabase/supabase/functions/pr03-central/index.ts`. Ele também está no artefato **pr03-central-edge** do GitHub Actions em `functions/pr03-central/index.ts`. Desative **Verify JWT** para essa função. Ela aplica o código de acesso e o cookie de sessão nas rotas da Central e exige os tokens de cada integração.

Configure as integrações em **Edge Functions → Secrets** no Supabase:

| Variável privada | Finalidade |
|---|---|
| TUA_MOLTRIO_BASIC | Credencial Basic da API Moltrio da Tua, como aceita pelo conector local. |
| CRON_SECRET | Segredo aleatório de pelo menos 32 caracteres para o agendador. |
| TUA_CENTRAL_TOKEN e TUA_GALT_TOKEN | Dois segredos distintos de pelo menos 32 caracteres para habilitar o Galt. |
| TUA_GALT_BASE_URL | Opcional quando a API do Galt usa outro domínio. |
| TUA_CENTRAL_DOMAIN | Domínio da Central, sem `https://`, para exibir a URL de configuração do Galt local. |

Cadastre o mesmo `CRON_SECRET` na Vercel quando ativar o agendamento. O cron envia esse token à Edge Function às 10:00 UTC (07:00 de São Paulo). O botão **Atualizar** também sincroniza a carteira. Uma carga incompleta preserva a última carteira. A Central guarda sessões, documentos demonstrativos, conclusões e verificações de apólice no banco. Em nuvem, a coleta demonstrativa usa os arquivos fictícios do portal local. O modo Windows exercita o portal com Playwright.

## Definir ou trocar o código de acesso

Aplique uma vez a migração `supabase/migrations/20261208144500_pr03_codigo_acesso.sql` pelo SQL Editor do Supabase do ambiente. Ela cria um único registro em `public.tua_pr03_acesso`, inicialmente sem código.

No **Table Editor**, abra **tua_pr03_acesso**, localize a linha **id = 1**, digite os seis dígitos na célula **codigo** e salve. Zeros à esquerda fazem parte do código. Após salvar, a célula volta a mostrar `NULL` e o banco guarda um hash em `codigo_hash`.

Para trocar o código, edite a mesma célula. Após a publicação desta versão, a troca vale no próximo login, sem redeploy. As sessões abertas continuam válidas até o logout ou o vencimento. A Edge Function aceita até 12 solicitações de login por minuto no total.

## Validar

### Rastrear uma sincronização

Ao receber um erro em **Moltrio → Atualizar** ou **Consultar apólice**, use a referência exibida pela Central. Procure esse valor em `request_id` no painel de logs da Vercel e nos logs da função `pr03-central` no Supabase. O mesmo identificador liga a resposta da Vercel às etapas de consulta, paginação e gravação no banco. Os eventos contêm somente operação, etapa, status, duração e contagens.

`moltrio_secret_missing` indica que `TUA_MOLTRIO_BASIC` está ausente na Edge Function. `moltrio_auth_rejected` indica HTTP 401 ou 403 do Moltrio. `moltrio_incomplete_pagination` indica que a quantidade ou a identidade dos contratos divergiu entre páginas. A última leitura só é substituída depois que a consulta completa é validada e gravada.

1. Abra a URL de Preview, entre com o código daquele ambiente e recarregue a página do contrato.
2. Em **Demonstração**, abra Aurora Design, colete os três documentos, confira o de-para e salve a revisão. Saia e entre novamente para conferir a persistência.
3. Com a credencial Moltrio configurada no ambiente autorizado, abra **Moltrio → Atualizar**. Confira a data da última leitura e um contrato da janela. O ambiente de Preview deve usar somente dados autorizados para ensaio.
4. Em **Conexão → Galts G4OS**, confira a URL e siga as instruções da Central. A API do Galt tem autenticação Bearer independente do login do navegador.

Para reverter a publicação, selecione o deployment anterior na Vercel. As tabelas preservam as informações já gravadas.
