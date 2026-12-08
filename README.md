# Central de Faturamento da Tua Seguros

A aplicação principal é o protótipo da fila de faturamento até dez dias antes do vencimento. O servidor Node.js entrega a interface, mantém o estado em SQLite e coordena os pedidos ao Galt.

## Abrir a Central

Na raiz do repositório, com Node.js 24.x:

```sh
npm ci
npm start
```

Abra [a Central local](http://127.0.0.1:8764/). No Windows, também é possível usar [Abrir Central.cmd](execucao/prototipo-faturamento/Abrir%20Central.cmd). A integração local com o Moltrio usa Windows PowerShell e o perfil criptografado `.env.moltrio` da raiz. Os dados locais ficam em `secrets/prototipo-pr03/` ou na pasta indicada por `PR03_DATA`.

O [código da aplicação](execucao/prototipo-faturamento/) mantém a estrutura do protótipo. O [contrato HTTP do Galt](execucao/prototipo-faturamento/API_GALT.md) descreve a integração opcional.

## Verificação

`npm test` executa o teste original de sessão e pedido ao Galt com dados de ensaio. O teste usa Edge ou Chrome instalado no Windows. Para usar Chromium distribuído com Playwright, execute `npx playwright-core install chromium` após `npm ci`.

`python tools/check.py` verifica as oito skills e os adaptadores. Consulte o [contrato dos agentes](AGENTS.md) e o [guia do kit](docs/operacao.md).

O workflow da Central testa e empacota o servidor e a interface em um artefato do GitHub Actions. Na Vercel, o backend usa Functions e Supabase. Consulte o [guia de configuração e validação](VERCEL.md).
