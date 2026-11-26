# Plano de transição para dados reais · TUA — Faturamento D‑10

**Resultado:** o PILOTO_INTERNO só exibe registros reais autorizados, inclusive quando a origem é uma carga controlada ou uma captura manual. Campo sem fonte aparece como “Não informado” com próxima ação; falha nunca injeta fixtures. DEMO continua isolado e não é migrado. Não inclui envio, escrita no Moltrio, robôs de portal ou jobs.

## Origem e aceite por área

| Informação | Fonte do piloto | Condição de aceite |
|---|---|---|
| Operadora | Catálogo Moltrio em Ler, ampliado apenas a recortes aprovados | Consulta ao vivo já comprovada para Porto Saúde; conferir identidade por ID e manter `id` e `person_id` distintos. Nome nunca é chave. |
| Cliente, contrato e subfatura | Referência Moltrio quando comprovada; antes disso, cadastro operacional autorizado com vínculo explícito | Comparar um contrato/subfatura com a tela. Não completar vínculos ambíguos por nome. |
| Carteira, responsável e papéis | Cadastro autorizado da Tua vinculado às identidades do G4 OS | Analista vê só seus casos; gestão opera a carteira autorizada; administração não recebe acesso financeiro amplo por padrão. Sem perfis fictícios. |
| Competência e vencimento efetivo | CSV operacional aprovado; substituir campo a campo por GET validado quando disponível | Conferir contra tela/documento. `due_day` contratual não é vencimento. D‑10 calculado em São Paulo com calendário validado por Danielle; incluir atrasados não concluídos. |
| Cobrado anterior, esperado atual e cobrado atual | Referência anterior fechada e comprovada; esperado pela regra contratual com evidência; cobrado pelo boleto/demonstrativo ou fatura API validada | Registrar origem, captura e versão. Centavos inteiros. Nulo não vira zero; comparar contra esperado e mês anterior separadamente. |
| Boleto, demonstrativo e coparticipação | Upload privado autorizado, versionado e vinculado ao caso/competência | Validar acesso direto, vínculo, tipo/tamanho, reenvio idêntico e retenção. Troca invalida revisão. `policy_documents` não é garantia de download. |
| Conferência, pendência, revisão, rascunho e auditoria | Ações reais de usuárias autenticadas | Evidência, responsável, prazo e próxima ação rastreáveis. Divergência ou documento obrigatório ausente impede revisão; sem envio externo. |
| Indicadores, saúde da fonte e data de atualização | Derivados de registros reais e execuções confirmadas | Fila inicia vazia se não houver carga; origem indisponível tem aviso, horário da última atualização válida e não sobrescreve com vazio. |

## Sequência e gates

1. **Comprovar infraestrutura privada — Lucas, Fernando e TI.** Confirmar workspace corporativo, acesso exclusivamente interno e capacidades nativas para persistência privada, ações no servidor e arquivos privados. Testar com duas carteiras o acesso direto a leitura, alteração e download. Se faltar um controle, manter DEMO e não carregar dados reais. A presença da fonte em Recursos não comprova esses controles.
2. **Validar contrato de dados — Danielle, Lucas/Fernando e TI.** Selecionar um contrato e uma competência autorizados em canal seguro. Usar somente GET pela conexão G4 OS em Ler. Registrar operação/filtro, campo, origem, semântica, periodicidade, vínculo e status de validação. Comparar o retorno com tela e documentos. Confirmar com fornecedor a rota de faturamento de benefícios, se necessário. A resposta histórica `500 AccessControl::Unauthorized` é bloqueio, não fila vazia; não retentar nem usar filtros amplos. Não habilitar a rota ou o campo sem aceite.
3. **Entregar piloto manual com dados reais — Engenharia e analistas.** Em armazenamento separado, iniciar fila vazia, configurar papéis e calendário, importar CSV com prévia e chave workspace + contrato + competência + subfatura, e ligar anexos privados, conferência, pendência e revisão. Reimportação não duplica nem sobrescreve revisão. Nenhuma fixture, relógio fixo, identidade fictícia ou erro simulado disponível no PILOTO_INTERNO. Priorizar esse fluxo sem esperar pelo endpoint financeiro, desde que os controles do passo 1 passem.
4. **Automatizar apenas leituras aprovadas — Lucas/Fernando e TI.** Atualização manual por caso/competência via G4 OS; catalogar e validar schema e identidade antes de aplicar. Ativar catálogo, contrato e financeiro separadamente. Reprocessamento idempotente; 200 vazio ou falha preserva a última versão válida com aviso. Sem retentativa de autorização ou schema, sem polling/jobs nesta etapa. Se um campo nunca for exposto, manter origem operacional real com rótulo explícito.
5. **Aceitar e liberar restritamente — Danielle, analistas e TI.** Rodar um PME e uma conta maior autorizados. Reconciliar campos de ponta a ponta, confirmar que faltantes/divergências bloqueiam avanço, reimportar sem duplicar, simular indisponibilidade em ambiente de teste e provar isolamento. Registrar tempo manual, intervenção e casos no prazo. Só liberar a quem estiver autorizado; não publicar automaticamente.

**Contingência:** desligar somente a leitura afetada, preservar dados e trilha, exibir última captura e seguir com CSV e captura manual autorizados. Não retornar ao DEMO como substituto dos dados reais. Reprocessar o caso depois da correção. O cartão de saúde deve distinguir “sem dados”, “sem permissão”, “dado desatualizado” e “formato inesperado”.

**Próxima decisão:** Danielle indica o caso de referência e confirma calendário/CSV; Lucas e Fernando apresentam os controles privados e o recorte GET em Ler. Com isso, engenharias podem fechar o aceite da primeira fila real sem depender de automação financeira.

## Execução inicial

**Interface ativa sem demos:** `/` usa apenas consultas explícitas à fonte Moltrio e indica indisponibilidade da fila financeira. Não há fallback para SQLite, perfis fictícios, importação sintética ou erro simulado na interface ativa. `src/pages/Demo.tsx` está preservada para QA, sem rota. Nenhuma tabela foi alterada ou apagada.

- `GET /` pela fonte vinculada em **Ler** respondeu HTTP 200. Foi consultado apenas o índice de rotas, sem buscar clientes ou faturas. O recorte histórico de catálogo da Porto Saúde segue sendo a única consulta de negócio comprovada neste app.
- O template oferece um cliente de API da plataforma (`src/lib/api.ts`), mas sua existência não comprova autorização no servidor por carteira, armazenamento de documentos nem implantação privada neste projeto. Não promover a base SQLite de demonstração, não ligar nuvem/publicação por inferência e não usar a filtragem da UI como controle de acesso.
- **Saúde das fontes → Liberação do piloto interno** mostra o bloqueio e quem precisa agir. Não há controle para liberar dados reais pela interface.
- `src/lib/prazos.ts` prepara a referência civil de São Paulo para futuras ações autorizadas; a fila DEMO conserva o relógio fixo. O calendário corrido continua provisório até aceite de Danielle.
