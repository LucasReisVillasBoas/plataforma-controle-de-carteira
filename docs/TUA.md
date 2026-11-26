# Produto, arquitetura e plano ativo

**G0:** autorização para construir DEMO neste workspace, sem afirmar que é corporativo ou que tenha acesso privado por carteira. SQLite do template disponível; permissões de negócio são client-side nesta demo. Conexão: catálogo do App Builder informou que nenhuma fonte está selecionada. Autenticação de negócio, upload privado, ações autorizadas por papel, teste de download, publicação privada e agendamento não demonstrados. Job requer comprovar, separadamente, identidade/autorização da ação, alteração idempotente da fila e execução sem operador. Todos os flags reais desligados.

**ADR-01:** UI (`Index`, `CasePanel`) usa funções de domínio, e persistência usa adapter do SQLite do template. Um snapshot sintético e uma revisão monotônica permitem atualização atômica com comparação de versão; não constituem autorização nem modelo de dados de produção. O servidor valida a revisão via SQL; as regras de negócio desta demo não são validadas em backend autorizado. Piloto precisa de ações de domínio server-side, registro auditável e isolamento de workspace e carteira em leitura, alteração e download. Admin configura sem acesso econômico padrão. Resolver retenção com TI e privacidade antes de anexar qualquer arquivo autorizado. IA desligada, nenhum PDF executado/renderizado.

**ADR-02:** relógio fixo na demo (26/11/2026), cálculo de datas civis, configuração v1. Calendário corrido provisório. Alterações conflitantes de vencimento aparecem com ambas as datas-alvo na prévia e não sobrescrevem nada. Rascunho é visível só depois de revisão interna; não existe ação externa.

**Design system:** marinho `#022259`, assinatura `#478603`, ação branca sobre `#387000`, fundo `#f5f7fa`, tinta `#102443`, foco `#245cbe`; Helvetica/sistema. Fila: status rotulado, data-alvo ordenável e cartões-filtro. Conferência: documento/evidência em colunas que empilham no móvel; diálogo com restauração do foco. Importação: etapas, prévia por linha e contadores. Sem ativos ou fontes externas. Ainda não constitui evidência WCAG: validar combinações, teclado, zoom e reflow a 375/768/1024/1440 px no preview.

**Revisão visual:** a folha pública de `https://www.tuaseguros.com.br/` confirmou os tokens do tema `#478603`, `#022259`, `#61CE70`, `#96948F` e Helvetica. São referência pública, não um manual interno aprovado. O cinza da marca não é usado como texto sobre branco; o nome é texto e não uma recriação do logotipo. A fila agora tem recorte de próximos 7 dias e ligação para Saúde das fontes na faixa DEMO. Não mudar a faixa para PILOTO enquanto Recursos não oferecer uma fonte autorizada e as permissões do piloto não forem demonstradas.

## Matriz Moltrio · somente GET, pista histórica, não verificada no workspace atual

**Atualização:** a fonte `moltrio-tua-seguros` foi selecionada em **Ler**. `GET /insurers` retornou HTTP 200 e um cadastro em recorte ativo de Porto Saúde. No preview, **Catálogo Moltrio → Consultar Moltrio** repete apenas esse GET pela ponte nativa. A resposta é reduzida a `id`, `person_id`, `name`, `abbr_name`, `status` em memória, sem gravar no SQLite nem misturar com a fila. Sem retentativa automática. O restante da matriz permanece histórico, sem consulta financeira nesta etapa.

| Campo/recurso | Origem provisória e vínculo | Estado para integração |
|---|---|---|
| Operadora · `/insurers` | Catálogo auxiliar proposto, por identificador; usar `person_id` no filtro `insurer_id` de contratos, não `id`. Mínimo: identificador, nome, abreviação e status. | 200 histórico recortado. Desligado. |
| Contrato/subfatura · `/benefit_contracts` | Vínculo por ID externo com origem e subfatura; atualmente catálogo DEMO. `due_day` contratual não é vencimento. | 500/TypeError histórico. Validar filtro autorizado e relação com Danielle/TI. |
| Competência, vencimento e cobrado · `/issued_insurance_invoices` | Carga manual por contrato/subfatura/competência; confirmar vencimento efetivo e cobertura de benefícios. `invoice_delivery_date` não é D‑10. `total_premium` não é esperado. | 500/Unauthorized histórico; bloqueio, sem retentativa. |
| Referência anterior e esperado | CSV/manual com origem e evidência por competência. Fechamento em tela não é exposição na API. | Rota e semântica não verificadas. |
| Movimentações · `/insurance_transactions` | Só suporte à conferência após validar vínculo/competência; não é fatura. | 200 histórico recortado. Não usar em produção até validar minimização. |
| Documentos · `/policy_documents` | Vínculo manual por caso, competência e versão; não pressupõe download. | 500/ArgumentError histórico; upload real bloqueado. |

Lucas, Fernando e TI: configurar fonte G4 em leitura no workspace autorizado, sem token em conversa. Selecionar com Danielle **um contrato e uma competência**, perguntar ao fornecedor o filtro mínimo e comparar campos com a tela. Registrar operação, origem, semântica, periodicidade efetiva (a validar), vínculo e estado. 200 vazio não apaga dados; schema inesperado não retenta; transiente só admite retentativa limitada, backoff e circuit breaker após aprovação. Nada de logs com dados brutos. Catálogo pode ser liberado separadamente, nunca habilita faturamento por implicação.

## Roteiro de aceite em preview

1. Fila: confira Hoje e Atrasadas; abra Clínica Horizonte. Valores: esperado e cobrado R$ 1.830,00; anterior R$ 1.765,00; diferença R$ 0 e variação explicada R$ 65. Revise, recarregue, abra de novo e confira o rascunho. Troque demonstrativo, confirme que fica em conferência e rascunho desaparece.
2. Grupo Aurora: +R$ 550,00 e pendência com dono, prazo e próxima ação; remova demonstrativo e confirme que não avança. Na Studio Vereda, vincule documentos e teste resolução da pendência. Não simule uma resolução financeira sem evidência.
3. Importação → Carregar modelo → Mapear → Prévia → Preparar → Aplicar. Retorne ao modelo e gere prévia: dois repetidos. Veja as datas no filtro competência 12/2026.
4. Saúde das fontes → Simular acesso negado → reabrir a fila e confirmar os registros. “Manter somente modo manual” limpa o aviso da simulação. Reprocessar somente na conferência do caso.
5. Testar teclado, foco retornando ao acionador, ordenação anunciada, zoom e scroll contido da tabela. Abrir duas sessões: a segunda alteração a partir de revisão antiga deve pedir releitura, não sobrescrever. Testar isolamento de carteira apenas com infraestrutura autorizada: DEMO não tem papéis nem rota de download.

**Próximos gates:** Danielle e analistas aceitam calendário e fluxos PME/maior; Lucas/Fernando/TI demonstram isolamento e autorizam canal/retentividade de documentos. G3 mede tempo manual, intervenção e percentual no prazo com amostras autorizadas. G4 é separado e fora do P0. Nenhuma skill externa instalada neste incremento.
