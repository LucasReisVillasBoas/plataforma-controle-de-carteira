# Moltrio · identificar clientes com vencimento em D+10

## Evidência da conexão

`GET /docs.json` respondeu HTTP 200 pela conexão do G4 OS em **Ler**. Foi inspecionado o Swagger 2.0 de `/api/v1`, sem consultar um cliente, contrato, apólice ou fatura real. Swagger documenta campos; não comprova autorização, preenchimento, cobertura ou correspondência com a tela.

## Duas fontes, duas semânticas

| Objetivo | Recurso e campos | Limite |
|---|---|---|
| Agenda mensal contratual, sem consultar faturas | `GET /benefit_contracts/{id}` para IDs de contratos autorizados; ou `GET /benefit_contracts` recortado por `contract_number` e `seq` (adicionar `status=active` quando aplicável). Usar `id`, `contract_number`, `seq`, `due_day`, `policy_id`, `stipulator_id`/`stipulator_name` e `substipulator_id`/`substipulator_name`. | `due_day` é uma string com o dia mensal. Não é data efetiva nem confirma emissão. Não há filtro `due_day` documentado. `period_type` só contempla cadastro, protocolo ou vigência. O teste histórico de listagem filtrada retornou 500/TypeError; a rota de detalhe é candidata, não foi validada ao vivo. |
| Data de vencimento explícita, sem usar o relatório financeiro | `GET /policies/{id}` com o `policy_id` vindo do contrato. O Swagger declara `pending_invoices[].due_date` (data), `scope_month` (competência) e `still_pending`. Usar só data e contexto mínimo, se autorizado. | Trata de **faturas pendentes de emissão**, não de todo o universo. Ausência desse campo não prova ausência de vencimento. A resposta da apólice pode trazer também valores e metadados de anexos; não chamar essa rota se a restrição for não consultar nenhum dado de fatura, ou sem validar minimização e cobertura. Nenhuma chamada realizada. |

`closing_day` é dia de fechamento; `policy_end_of_term` e `term_end` são fim de vigência; `next_invoice_term` é intervalo de vigência, não vencimento. `parcels[].due_date` é vencimento de parcela de apólice e a documentação o associa geralmente a Auto/RE. Não usar nenhum deles como substituto do vencimento mensal de benefícios. Se a solicitação for renovação de contrato, validar `term_end` em outro fluxo.

## Regra candidata para agenda contratual

1. Obter apenas contratos autorizados para a carteira. Dar preferência a uma lista controlada de IDs autorizados, lidos por detalhe. A listagem documenta `meta.current_page`, `total_pages` e `total_entries`, mas não declara parâmetros de paginação nessa operação; confirmar com o fornecedor antes de considerar a cobertura completa. Não usar listagem ampla ou IDs aleatórios.
2. Calcular a data-alvo civil em `America/Sao_Paulo` (hoje + 10 dias corridos, se confirmado por Danielle). Exemplo: 26/11/2026 → 06/12/2026. Para uma agenda nominal, considerar o mês/ano da data-alvo e o `due_day` válido; aprovar como lidar com meses curtos, fins de semana, feriados e exceções. Sem regra confirmada, sinalizar lacuna; não inventar data. “Em 10 dias” é data exata; “nos próximos 10 dias” é uma janela, se desejada separadamente.
3. Relacionar o cliente pelos IDs de estipulante/subestipulante vindos do próprio contrato. Danielle confirma qual entidade é responsável pela cobrança. Não usar segurados nem deduplicar por nome. Conservar uma linha por contrato/subcontrato e data de referência, com agrupamento opcional por ID de cliente.
4. Exibir `Agenda contratual` e `Data prevista`, com fonte e atualização. Não chamar de vencimento confirmado. Se a fonte ou uma parte da carteira falhar, sinalizar a cobertura em vez de mostrar zero como se a lista estivesse completa.

**Próxima validação:** Danielle e TI indicam, por canal seguro, um contrato ativo autorizado (ID interno do contrato ou número e sequência) e o dia esperado na tela. Testar um GET de detalhe em **Ler**, comparar `due_day`, `seq`, `policy_id` e cliente vinculado; depois validar casos de mês curto e exceção e o isolamento de carteira antes de disponibilizar nomes reais no app. Se for indispensável confirmar a data efetiva sem ler dados de fatura, solicitar ao fornecedor uma rota de agenda que exponha um campo de data aprovado; se não existir, usar fonte operacional autorizada ou manter o rótulo de previsão.

**Preview:** a tela inicial Agenda D‑10 calcula e exibe a data-alvo e distingue carteira não consultada de recorte sem correspondências. A projeção e a tabela estão preparadas, mas não recebem nenhum resultado da conexão até o recorte autorizado ser validado. Não há entrada livre de IDs, consulta ampla, acesso financeiro ou persistência de clientes.

## Tentativa de descobrir um contrato pela API · 26/11/2026

`GET /benefit_contracts` em **Ler**, recortado por `status=active`, seguradora Porto Saúde (`insurer_id` usando o `person_id` do catálogo) e cadastro em 25/11/2026 (`period_type=created_at`, `start_date=end_date=2026-11-25`). O Moltrio devolveu HTTP 500, `TypeError: no implicit conversion of Fixnum into String`, com o filtro da seguradora tanto numérico quanto textual. A resposta não retornou IDs e não permite inferir lista vazia nem falta de permissão. Não ampliar a consulta, não repetir automaticamente e não trocar por rotas de faturamento. Encaminhar ao fornecedor a operação, os filtros e o erro; solicitar um formato suportado para listar contratos ativos por carteira ou o ID interno de um contrato autorizado para validar a rota de detalhe. A revisão de isolamento e publicação privada continua separada.
