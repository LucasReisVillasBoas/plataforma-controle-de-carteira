# Carteiras e faturamento da TUA

## Operação

A titular atende uma unidade identificada por CNPJ, seguradora, ramo, contrato e filial. Cada fatura registra uma competência, uma referência de cobrança e uma executora. Várias unidades podem fazer parte da mesma fatura. Mensalidade e coparticipação podem ter referências distintas na mesma competência. A referência padrão é `principal`. A combinação unidade, competência e referência só pode participar de uma cobrança.

No menu **Carteiras**, a analista consulta os contratos e a fila. Em **Solicitações**, ela pode pedir ajuda em uma fatura ou a transferência de um contrato. A liderança simula uma redistribuição por unidade ou lote e informa a substituta, a vigência e o motivo. A troca entre equipes exige que a gestora tenha autorização nas duas.

| Na data da troca | Resultado |
|---|---|
| Fatura aberta, trabalho por iniciar | Acompanha a titularidade. Uma cobrança agrupada mantém uma única executora caso apenas parte das unidades mude. |
| Coleta, pendência, divergência, conferência ou aguardando envio | A executora atual continua com a fatura. A nova titular consulta o resumo. |
| Repasse explícito, inclusive cobertura de férias | A substituta recebe prazos, documentos, referência da evidência, contato e próxima ação. A data de retorno sinaliza revisão da devolução pela liderança. |
| Enviada ou cancelada | O registro permanece encerrado. O histórico distingue quem conferiu, quem registrou o envio e quando o envio ocorreu. |
| Executora suspensa | O acesso é bloqueado. A liderança vê a exceção e pode designar substituta habilitada. |

## Permissões

Em **Configurações → Equipes e observações**, o admin master cadastra os escopos. Em **Configurações → Acessos**, concede as ações diretamente ou por perfil. Os mandatos existentes continuam delimitando o que cada administrador delegado pode conceder.

| Função operacional | Concessões por equipe |
|---|---|
| Analista | Visualizar e Editar. A titularidade e a execução determinam quais registros ela pode operar. |
| Líder | Visualizar e Distribuir contratos. Acrescentar Repassar faturas para coberturas. |
| Gestora | Ações de liderança em cada equipe sob sua responsabilidade. |
| Consulta de equipe | Visualizar e Consultar toda a equipe. Permite consultar contratos e faturas da equipe sem autorizar mudanças. |
| Auditoria | Auditar carteiras no escopo desejado. Exportar exige Visualizar e Exportar e respeita a visibilidade das unidades. |

As novas ações entram no catálogo sem concessões automáticas a pessoas ou perfis. Uma concessão administrativa permite configurar acessos. A leitura dos dados exige as ações de negócio.

## Contrato e critérios de aceite

A Edge Function `tua-carteiras` recebe `POST {op,args}` e devolve `{data}`. Confere a sessão com o Auth da TUA e encaminha o JWT do usuário à RPC pública. O banco revalida o vínculo, a ação, o escopo e o recurso. As tabelas privadas têm RLS e acesso direto fechado. As escritas usam `requestId`; repetir a mesma carga devolve o recibo da operação. Reutilizar a chave para outra carga produz conflito.

| Critério | Operações | Comportamento verificável |
|---|---|---|
| AC1. Consulta | `workspace` | Entrega unidades, faturas, equipes, pessoas habilitadas e histórico visíveis. Acesso fora da TUA é bloqueado. |
| AC2. Cadastro conciliado | `import.preview`, `import.apply`, `unit.update` | Lote de até mil linhas normalizadas. Chave repetida ou coluna desconhecida bloqueia o lote. A liderança pode corrigir situação e fotografia das vidas com versão e motivo. |
| AC3. Distribuição | `distribution.preview`, `distribution.apply` | A prévia relaciona itens e faturas e compara cargas por pessoa e equipe. A confirmação exige o mesmo token, destino elegível e autoridade em origem e destino. Uma alteração concorrente exige nova simulação. |
| AC4. Execução e cobertura | `invoice.create`, `invoice.update`, `invoice.handoff` | Uma executora por fatura. Prazo previsto em D−10 corrido. Referências documentais e pendências acompanham a cobrança. O envio exige conferência, evidência e documentos obrigatórios recebidos. |
| AC5. Governança | `request.create`, `request.list`, `request.close`, `export`, `history.list` | Pedido identifica uma unidade ou uma fatura. Aprovação acompanha a operação concreta na mesma transação via `caseId`. Exportação e histórico obedecem ao escopo. A auditoria oferece paginação. |
| AC6. Piloto | Importação, exportação e testes de navegador e banco | Conciliar titulares, cobranças e prazos por uma competência antes de encerrar o uso operacional das planilhas. |

### Ativação e homologação

1. Em desenvolvimento, executar `pnpm run test:carteiras`, `pnpm run test:access`, a checagem TypeScript, o build e o teste do navegador. O teste usa identidades e transporte Auth fictícios e executa os handlers e migrações locais.
2. Em 30/11/2026, a TUA recebeu as migrações `20261130233511` (modelo), `20261130233521` (fluxos) e `20261130233528` (solicitações e RPC). A Edge Function `tua-carteiras` foi publicada na versão 1. A validação inicial encontrou zero unidades e zero faturas. A função usa as variáveis padrão `SUPABASE_URL` e `SUPABASE_ANON_KEY`. O frontend continua usando `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Com a Dani, conferir a situação ativa na Moltrio, o significado de “OK”, uma empresa com CNPJ compartilhado, um faturamento unificado e as datas das trocas. A planilha geral fornece candidatas à distribuição. As individuais documentam o andamento por competência. Preparar a cópia CSV pelo modelo disponível na tela. Separar colunas e abas com credenciais antes de preparar a carga.
4. Conciliar as 702 linhas da geral, os 505 CNPJs e as 237 diferenças de responsável. Registrar exclusões, agrupamentos e a origem da fotografia de vidas. A primeira atribuição importada registra a data da carga. Registrar mudanças futuras pela distribuição. Datas históricas sem comprovação ficam na conciliação.
5. Acompanhar uma competência com as analistas. Conferir as filas de documentos faltantes, atrasos D−10, devoluções e contratos sem responsável. Validar ausência de cobranças duplicadas, trocas silenciosas ou faturas que sumiram das filas. A Dani decide o encerramento do controle paralelo.
6. Em caso de divergência no piloto, pausar novos lotes e preservar os recibos e o histórico. Corrigir situação e vidas pelo cadastro; corrigir titularidade por uma distribuição rastreável. Manter a exportação conciliada e o controle anterior disponíveis até a validação do ciclo. Reverter uma versão da interface preserva os dados já registrados.

O módulo registra o envio realizado pela equipe. A conciliação com a Moltrio, a entrega de e-mail e o armazenamento dos arquivos originais usam os canais operacionais da TUA. Na fatura ficam a lista de documentos e as referências de protocolo ou de evidência.

### Verificação local

Os cenários de isolamento e volume estão em [model.local.cjs](model.local.cjs), o ciclo de faturamento em [fluxo.local.cjs](fluxo.local.cjs), o contrato HTTP em [edge.test.cjs](edge.test.cjs) e a navegação em [admin.browser.cjs](../controle-de-acesso/admin.browser.cjs).
