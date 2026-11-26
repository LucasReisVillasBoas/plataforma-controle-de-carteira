# TUA · Faturamento D‑10

**Escopo:** preview DEMO no projeto autorizado. Única exceção de leitura real: catálogo de referência em tela separada, manual e efêmera, pela fonte Moltrio em Ler. Nunca carregar dados reais de clientes/faturas na demo, habilitar API na nuvem, instalar fontes, publicar, disparar e-mails, fechar faturas ou ativar jobs neste incremento.

- Operação, decisões, gates, identidade e contrato Moltrio: [docs/TUA.md](docs/TUA.md).
- Plano de transição para dados reais, responsáveis e critérios de aceite: [docs/PLANO-SEM-MOCK.md](docs/PLANO-SEM-MOCK.md).
- Contrato de leitura para agenda D+10 sem integração financeira: [docs/MOLTRIO-D10.md](docs/MOLTRIO-D10.md).
- Regras e fixtures: `src/lib/faturamento.ts`. Testes: `node --test src/lib/faturamento.test.ts`. Tipos: `npx tsc -p tsconfig.app.json --noEmit`. Preview: abrir no App Builder, sem iniciar outro servidor.
- Persistência: `src/lib/demo-store.ts` usa `src/lib/db.ts` e a migração inicial. Não editar o plugin, o diretório `data/` ou arquivos internos da plataforma.
- Invariantes: contrato/competência/subfatura, nulo não é zero, só centavos inteiros, conferência manual com evidência, revisão invalidada por troca de anexo, bloqueio de permissão não é retentável. Não registrar dados pessoais, payload ou credenciais.
- Para retomar: abrir o preview em Fila D‑10, ler o plano em `docs/TUA.md`, executar os testes do próximo gate. Não promover fixture a dado de operação.
