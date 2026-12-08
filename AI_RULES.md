# Desenvolvimento da Central de Faturamento

Siga o [contrato dos agentes](AGENTS.md). O ponto de entrada da aplicação é `execucao/prototipo-faturamento/servidor.cjs`, iniciado com `npm start`. A interface usa os arquivos HTML, JavaScript e CSS servidos por esse processo.

O servidor gerencia o estado local em SQLite. Use dados de ensaio para validar as mudanças. Preserve as migrações aplicadas, os plugins de plataforma e as regras de autorização das integrações. Mantenha credenciais e dados de execução fora do Git.
