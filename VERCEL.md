# Publicar a Central na Vercel

Use o repositório na raiz. O arquivo `vercel.json` escolhe o preset Other, Node 24.x pelo `package.json`, instalação com `npm ci`, build com `npm run build` e saída `dist/central`. O build copia os três arquivos públicos do protótipo. Uma Function atende as rotas `/api/*`.

## Banco e credenciais

No Supabase escolhido para o ambiente, aplique a migração `supabase/migrations/20261208140000_pr03_central.sql` uma vez. Ela cria a tabela privada da Central e as funções para limitar tentativas de login e sincronizar a carteira. Para usar o Galt no mesmo domínio, aplique também `execucao/prototipo-faturamento/galt-web/schema.sql`.

Configure as variáveis pelo campo seguro do projeto Vercel em **Settings → Environment Variables**. Use um banco de ensaio e credenciais próprias em Preview. Use o banco da Tua em Production.

| Variável privada | Finalidade |
|---|---|
| TUA_SUPABASE_URL | URL HTTPS do projeto Supabase do ambiente. |
| TUA_SUPABASE_KEY | Chave de backend secret ou service_role desse projeto. |
| TUA_MOLTRIO_BASIC | Credencial Basic da API Moltrio da Tua, como aceita pelo conector local. |
| CRON_SECRET | Segredo aleatório de pelo menos 32 caracteres para o agendador. |
| TUA_CENTRAL_TOKEN e TUA_GALT_TOKEN | Dois segredos distintos de pelo menos 32 caracteres para habilitar o Galt. |
| TUA_GALT_BASE_URL | Opcional quando a API do Galt usa outro domínio. |

Faça um novo deployment após configurar as variáveis. A sincronização ocorre às 10:00 UTC (07:00 de São Paulo) e também pelo botão **Atualizar**. Uma carga incompleta preserva a última carteira. A Central guarda sessões, documentos demonstrativos, conclusões e verificações de apólice no banco. Em nuvem, a coleta demonstrativa usa os mesmos arquivos fictícios do portal local. O modo Windows continua exercitando o portal com Playwright.

## Definir ou trocar o código de acesso

Aplique uma vez a migração `supabase/migrations/20261208144500_pr03_codigo_acesso.sql` pelo SQL Editor do Supabase do ambiente. Ela cria um único registro em `public.tua_pr03_acesso`, inicialmente sem código.

No **Table Editor**, abra **tua_pr03_acesso**, localize a linha **id = 1**, digite os seis dígitos na célula **codigo** e salve. Zeros à esquerda fazem parte do código. Após salvar, a célula volta a mostrar `NULL` e o banco guarda um hash em `codigo_hash`.

Para trocar o código, edite a mesma célula. Após a publicação desta versão, a troca vale no próximo login, sem redeploy. As sessões abertas continuam válidas até o logout ou o vencimento. A conexão do backend com o banco ainda requer `TUA_SUPABASE_URL` e `TUA_SUPABASE_KEY`.

## Validar

1. Abra a URL de Preview, entre com o código daquele ambiente e recarregue a página do contrato.
2. Em **Demonstração**, abra Aurora Design, colete os três documentos, confira o de-para e salve a revisão. Saia e entre novamente para conferir a persistência.
3. Com a credencial Moltrio configurada no ambiente autorizado, abra **Moltrio → Atualizar**. Confira a data da última leitura e um contrato da janela. O ambiente de Preview deve usar somente dados autorizados para ensaio.
4. Em **Conexão → Galts G4OS**, confira a URL e siga as instruções da Central. A API do Galt tem autenticação Bearer independente do login do navegador.

Para reverter a publicação, selecione o deployment anterior na Vercel. As tabelas preservam as informações já gravadas.
