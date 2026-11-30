# Revisão independente do módulo Carteiras

Revisão do diff local sobre a base `65982aa`, por revisor distinto dos autores. Ambiente Windows, Node 24, PostgreSQL em PGlite e Chromium com identidades e serviços externos simulados.

| Critério | Verificação executada | Resultado |
| --- | --- | --- |
| AC1, visibilidade | Testes de modelo e fluxo com permissões distintas, novo titular com resumo, antiga executora com pendência, suspensão, consulta direta às tabelas e conta sem vínculo. | Passou |
| AC2, importação | Lote misto com campo extra, repetição e filial distinta para o mesmo CNPJ. Prévia e importação de um CSV fictício no navegador. | Passou |
| AC3, distribuição | Teste de permissão nas duas equipes, vigência, conflito entre prévia e aplicação, lote agrupado, solicitação obsoleta, confirmação repetida e rollback da solicitação em transação rejeitada. | Passou |
| AC4, faturamento | Separação entre competência e cobrança, estado iniciado preservado, repasse e devolução entre equipes, evidência e documentos para envio, prazo D−10 e encerramento terminal. | Passou |
| AC5, consulta e governança | Testes de exportação com escopo, histórico com acesso restrito, alteração cadastral com versão. Inspeção do catálogo de permissões, filtragem e proteção contra fórmula no CSV. | Passou |
| AC6, piloto técnico | Login, importação e pedido em Chrome, navegação com duas sessões, teclado, viewport móvel, permissões e suspensão. Planilhas e bases de produção permanecem fora do ensaio. | Passou localmente |

A suíte `pnpm run test:carteiras` passou, assim como os oito testes de `pnpm run test:access`, o typecheck do aplicativo e `pnpm run test:access:browser` com Vite em localhost e Auth simulado. O piloto operacional de uma competência com a Dani ainda requer dados conciliados e aprovação da TUA.

## Segurança e escala

A Edge valida a identidade com Supabase Auth e encaminha o JWT do usuário à RPC. A RPC deriva a identidade da sessão do banco e as consultas aplicam os alcances do catálogo. As tabelas privadas têm RLS e privilégios diretos revogados. Os testes verificaram 401/403, resposta sem conteúdo interno de erro e rejeição de argumentos fora de contrato. A revisão acompanhou referências documentais e campos específicos no faturamento.

Na massa fictícia de 702 contratos e 702 faturas abertas, a consulta da liderança retornou aproximadamente 780 KB de JSON. Em 20 repetições locais após aquecimento, o p95 foi de 242 ms para o workspace e 437 ms para uma prévia de redistribuição de 237 unidades. As medidas registram o custo local de uma competência. O workspace carrega as unidades e faturas visíveis da sessão. Retenção de múltiplos anos, rede do cliente e concorrência em produção precisam ser medidas no piloto.

## Achados tratados

- O cálculo do impacto passou a contar os envios previstos pela data D−10. A prévia discrimina faturas retidas, transferidas e grupos parcialmente selecionados.
- A cobertura que atravessou equipes pode voltar para a equipe de origem pela interface. A RPC valida a responsável original na devolução especial.
- Uma mudança de responsável ou encerramento de fatura supera uma solicitação aberta para o cenário anterior, liberando novo pedido da equipe atual. A operação aprovada junto com a solicitação é atômica.
- O histórico fornece um rótulo mínimo de contrato ou cobrança aos participantes do evento, inclusive depois de perderem acesso à unidade atual.

Decisão da revisão técnica: aprovada para homologação local. A ativação no projeto remoto e a retirada das planilhas dependem do piloto com a equipe.

## Verificação final de vigência e consulta da equipe

A suíte de Carteiras passou novamente após as alterações de vigência. Uma fatura futura criada antes do agendamento permanece com a executora atual até a data da transferência. A consulta na data de vigência passa a indicar a nova executora. Outra fatura aberta após o agendamento para a mesma competência já nasce com a titular prevista. A prévia retorna as responsáveis de origem e destino das faturas sujeitas ao mesmo filtro de escopo usado pelos contadores. A interface usa esse retorno para identificar cada destino.

O teste de modelo validou leitura da equipe com as concessões conjuntas de visualizar e consultar a equipe. A mesma conta teve importação e exportação negadas. A inspeção confirmou que a mudança não concede a ação de distribuir e que a lista para solicitar transferência só oferece unidades próprias ou administradas. Decisão técnica mantida.
