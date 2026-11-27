# TUA Acessos

- Escopo atual: login G4 OS e preparação do domínio de acessos; nenhuma operação administrativa liberada até comprovar o backend nativo.
- Rotas: `src/App.tsx`. Login e tema: `src/pages/Index.tsx` e `src/pages/access.css`. Contrato OAuth do template: `src/lib/api.ts`.
- Gates, decisões, design, matriz e operação: `docs/TUA-ACESSOS.md`.
- Modelo de política: `src/lib/access-policy.ts`. Teste puro: `node --test src/lib/access-policy.test.ts`. Checagem: `npx tsc -p tsconfig.app.json --noEmit`. Usar Preview do App Builder.
- Nunca confundir sessão no navegador com acesso autorizado. Não usar e-mail, localStorage, demo ou SQLite do preview como fonte de privilégios. Não tocar em `data/`, migrações aplicadas ou plugins da plataforma.
- Não vincular titular real, conceder acessos ou publicar sem evidência de identidade e autorização nativas. O catálogo Moltrio e a Agenda D‑10 não estão nas rotas ativas.
