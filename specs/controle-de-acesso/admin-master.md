# Administração de usuários e permissões da TUA

## Resultado esperado e ponto de partida

**Atualização da implementação.** O teste hospedado da conta sem vínculo confirmou HTTP 403, seguido de exclusão da conta temporária. Consulte o documento de ativação para os arquivos implementados, a cobertura de testes e as operações pendentes de aprovação. [Revisão para ativação](ativacao-admin.md)

Ao abrir **Administração → Usuários**, o titular consegue convidar uma pessoa, acompanhar o primeiro acesso, definir o trabalho que ela pode fazer em cada carteira e suspender o acesso. Outra sessão da mesma pessoa recebe a nova decisão na próxima operação protegida. O histórico permite reconstruir quem concedeu ou retirou cada acesso.

O projeto Supabase da TUA já tem autenticação por e-mail e senha, vínculo por UUID, titular único, políticas de leitura do próprio vínculo ativo e a Edge Function `tua-access` v1. O frontend e a função aceitam hoje os papéis de entrada `owner` e `member`. A arquitetura abaixo mantém esse contrato e acrescenta perfis e capacidades separadamente. A validação remota feita até aqui cobriu a RLS com identificador sem vínculo e o HTTP 401 sem sessão. O teste HTTP 403 com uma conta real de teste segue pendente.

## Experiência dentro da plataforma

| Tela ou ação | Comportamento esperado |
|---|---|
| Usuários | Busca por nome/e-mail, filtros por situação e perfil, paginação por cursor e contagens restritas ao alcance do gestor. A lista distingue pessoas com vínculo de convites em aberto. |
| Adicionar usuário | Informar e-mail, escolher perfil, selecionar carteiras e ações, revisar um resumo legível e enviar convite. Exibir qual acesso passará a valer no aceite. |
| Convites | Mostrar aguardando envio, enviado, falha, aceito, vencido ou cancelado. Oferecer reenviar ou cancelar conforme o estado. Mostrar a última tentativa e o próximo passo em caso de erro. |
| Ficha da pessoa | Exibir identidade, estado do vínculo, perfis, concessões diretas e acesso efetivo por carteira. Cada permissão informa sua origem. Permitir editar, suspender, reativar e revogar conforme a autoridade do operador. |
| Perfis e permissões | O titular cria perfis reutilizáveis, como “Operação” e “Consulta”. Antes de salvar uma mudança, vê os usuários afetados e exemplos das ações que ganham ou perdem. Um perfil em uso pode ser arquivado para novas atribuições ou substituído após revisão de impacto. |
| Meu acesso e histórico | Cada pessoa vê o próprio acesso. O titular e auditores autorizados consultam eventos por período, pessoa ou operação, inclusive alterações em perfis com efeito em vários usuários. |

**Exemplo de aceite.** O titular convida uma analista para visualizar a carteira A e editar a B. Depois do aceite, ela pode abrir A, editar B e não vê C. Se a mesma leitura de A vier de duas concessões, retirar uma delas mantém a leitura e a tela mostra a origem restante. Ao suspender o vínculo, inclusive a sessão aberta deixa de consultar A e B.

## Regra de autorização

| Ator | Gestão permitida | Limite |
|---|---|---|
| Admin master | Gerir usuários, perfis, convites, mandatos de delegação, auditoria e transferência de titularidade. | A transferência exige aceite do sucessor. As ações de negócio sobre carteiras seguem as concessões explícitas. |
| Gestor delegado | Convidar e gerir membros abrangidos pelo mandato. Conceder apenas capacidades e carteiras que o titular marcou como delegáveis. | Não altera o próprio mandato, outros administradores, perfis compartilhados nem titularidade. Sem um conjunto de membros gerenciáveis definido, a operação é negada. |
| Auditor | Ler diretório, concessões e histórico nos limites atribuídos. | Sem mutações. Leitura da auditoria não concede acesso aos registros da carteira. |
| Membro | Consultar o próprio perfil e realizar as ações concedidas em carteiras específicas. | Sem acesso ao diretório geral ou aos vínculos de colegas. |

O backend deriva o ator de uma sessão verificada e recarrega seu vínculo ativo. Para uma operação de negócio, exige módulo habilitado, ação registrada, concessão efetiva e carteira à qual o registro realmente pertence. Acesso efetivo é a união dos perfis atribuídos naquele escopo com concessões diretas ativas. Ausência de concessão bloqueia. Suspensão, revogação e módulo desabilitado prevalecem sobre qualquer concessão. Listagem, busca, contagem e exportação seguem a mesma política. Exportar é uma capacidade própria e exige leitura das linhas exportadas. A edição que muda a carteira de um registro verifica origem e destino.

O catálogo de ações tem identificadores estáveis associados a operações implementadas. O cadastro de perfis, suas combinações e as atribuições são dinâmicos no Supabase. Uma ação nova entra no catálogo junto com a operação que a aplica no backend. Capacidades de sistema, como transferir a titularidade, ficam reservadas. A UI recebe as capacidades efetivas para apresentar os controles.

## Estrutura de dados proposta

| Entidade | Chaves, relações e invariantes |
|---|---|
| Identidade e vínculo | Manter `auth.users` para credenciais e `tua_memberships(organization,user_id)` para entrada. Preservar o índice de titular único e o recibo de provisionamento. Acrescentar versão e datas de alteração. O diretório usa projeção mínima de nome/e-mail, atualizada após mudança confirmada no Auth e visível apenas pela operação autorizada. |
| Catálogo e perfis | Módulos, ações por módulo, perfis da organização e relação perfil–ação. Identificadores únicos, versão do perfil e proteção dos perfis de sistema. O catálogo distingue gestão organizacional de ações por carteira. |
| Escopos e concessões | Carteira identificada por chave estável. Atribuição de perfil liga vínculo, perfil e escopo. Concessão direta liga vínculo, ação e escopo. Chaves compostas garantem organização consistente. Unicidade impede duplicações. Escopo organizacional é explícito e nunca equivale implicitamente a “todas as carteiras”. |
| Delegações | Mandato liga um gestor ativo ao conjunto de membros que pode gerir, capacidades delegáveis e carteiras permitidas. Editar um perfil ou mandato revalida o alcance dos operadores. Proposta inicial: só o titular edita perfis; redução de mandato bloqueia novas ações imediatamente e mostra as concessões anteriores para revisão. |
| Convites e envio | Convite registra e-mail normalizado, organização, emissor, expiração, geração, estado e concessões propostas. Unicidade para convite aberto do mesmo destinatário na organização. Uma fila transacional registra o envio, as tentativas e o identificador da operação. Guardar apenas o hash de um segredo de aceite quando necessário. |
| Auditoria e transferência | Evento imutável pelo aplicativo registra ator, alvo, ação, antes/depois mínimo, escopo, horário e correlação. Transferência pendente é única por organização, tem destinatário, prazo e aceite. A troca ocorre sob bloqueio transacional, preservando um titular ao final. |

Indexar os caminhos de leitura por organização e usuário, destinatário de convite, carteira/ação, perfil atribuído e data/ID de auditoria. A primeira migração é aditiva. Preencher o diretório a partir dos vínculos existentes, conferir contagens e manter o titular ativo. Enquanto clientes antigos estiverem em uso, `tua-access` continua retornando `owner` ou `member`; perfis adicionais chegam em campo compatível ou por consulta própria.

## Adicionar, alterar e retirar acesso

1. **Preparar o convite.** A função verifica o gestor, normaliza o e-mail e valida todas as concessões propostas. Na mesma transação grava convite, evento e solicitação de envio, com chave de idempotência. O retorno inclui o ID consultável pelo painel.
2. **Entregar e aceitar.** Para uma pessoa nova, usar convite do Supabase Auth e o fluxo de primeiro acesso. Para uma conta existente, orientar login e aceite na plataforma, preservando a senha e os outros vínculos. O painel só revela informações de diretório autorizadas. Após autenticar, comparar a identidade confirmada com o destinatário e exigir convite vigente. Revalidar perfil, escopo e autoridade de concessão no aceite. Consumir o convite, criar/ativar o vínculo e gravar concessões e auditoria atomicamente. Duplo clique produz um único resultado.
3. **Tratar falhas.** Falha de envio deixa o convite recuperável e aparece no painel. Reenvio substitui a geração anterior. Cancelamento ou expiração impedem ativação mesmo que um link antigo ainda autentique no Auth. Se o provedor não suportar idempotência de envio, reconciliar a tentativa de resultado incerto antes de tentar novamente. Incluir limites por operador e destinatário.
4. **Editar permissões.** Mostrar o efeito líquido antes do salvamento. A API compara a versão lida com a versão atual. Diante de edições concorrentes, devolve conflito e pede ao gestor que reveja as diferenças. Registrar alteração e evento juntos.
5. **Encerrar acesso.** Suspensão bloqueia o vínculo. Reativação exige revisão dos acessos. Revogação encerra atribuições e convites pendentes; um retorno passa por novo aceite. A conta de identidade e a trilha são preservadas. Recuperação de senha nunca reativa vínculo revogado.

## Contrato entre frontend e Supabase

Em React, manter sessão e senha em `features/auth`, acesso efetivo e guardas em `features/acessos`, telas e operações do diretório em `features/usuarios`. A navegação administrativa entra pela composição em `src/app`. O frontend usa o mesmo cliente Supabase e a chave pública.

| Operação proposta em Edge Functions | Entrada e retorno principais | Verificação do servidor |
|---|---|---|
| Listar usuários, obter ficha, obter meu acesso | Cursor estável, filtros e limite; retorna projeções paginadas ou capacidades efetivas. | Autenticar, resolver organização e aplicar filtro de alcance inclusive nas contagens. |
| Convidar, reenviar, cancelar, aceitar | Destinatário e proposta ou ID do convite; retorna ID, situação e versão. | Aceite pelo destinatário confirmado. Demais comandos pelo operador autorizado. Revalidar estado e geração a cada mutação. |
| Gerir perfil, atribuir ou retirar acesso, alterar estado | ID do alvo, versão esperada, chave de idempotência e alterações desejadas; retorna estado efetivo atualizado. | Recalcular o alcance do ator, impedir autoelevação, validar referências e exigir autoridade sobre todo o conjunto alterado. |
| Consultar auditoria, propor e aceitar transferência | Filtros de histórico ou IDs do titular e sucessor; retorna página ou estado da transferência. | Auditoria paginada. Transferência exige autenticação recente, confirmação do sucessor ativo e transação única. |

Usar JWT do usuário e RLS nas consultas de negócio. Para transações privilegiadas, encapsular a operação em uma função SQL com privilégios mínimos, identidade obtida no servidor, objetos qualificados, caminho de busca fixo e permissões de execução explícitas. Aplicar os mesmos controles se a RPC puder ser chamada diretamente via PostgREST. Evitar recursão de RLS na consulta de vínculos. A chave administrativa fica no backend apenas nas chamadas administrativas ao Auth que dela precisem. Nenhum RPC aceita papel, organização ou ID de ator enviados pelo navegador como prova de autoridade.

Sucesso retorna apenas os campos necessários. Padronizar 401 para sessão inválida, 403 para operação vedada, 404 para alvo fora da visibilidade em consultas de detalhe, 409 para conflito de versão/estado, 422 para dados inválidos e 429 para limite de envio. Falha na verificação de acesso bloqueia a ação e oferece nova tentativa. O frontend invalida consultas após mudanças e revalida ao retomar a aba; o banco decide novamente em toda leitura ou escrita protegida.

## Ordem de implementação e aceite

Os números abaixo detalham as entregas 2 a 8 do plano geral. Cada entrega inclui UI, função, migração ou política necessária, teste e evidência da mesma versão.

| Pacote | Depende de | Demonstração e critério de aceite |
|---|---|---|
| A. Diretório e Meu acesso | Etapa 1 | Titular vê vínculos reais paginados. Membro vê apenas a própria ficha. Busca e contagem obedecem à mesma regra. |
| B. Convite mínimo e aceite | A | Titular convida um membro sem permissões de carteira. Conta nova e conta existente aceitam. Convite vencido, cancelado, repetido ou aceito por outro destinatário não ativa vínculo. |
| C. Suspender, revogar e reativar | A | Sessão já aberta perde acesso na próxima operação. Ação sobre o último titular é recusada. Evento e alteração têm o mesmo resultado transacional. |
| D. Perfis e acesso por carteira | A e fonte de IDs de carteira definida | Titular cria perfil, atribui leitura em A e edição em B. Duas carteiras de teste demonstram isolamento em UI, Edge e API direta. Remoção recalcula a permissão líquida. |
| E. Adicionar usuário já com perfil e carteiras | B, D | Em um único fluxo o titular revisa, convida e acompanha o acesso planejado. Alteração de perfil entre envio e aceite força nova revisão caso amplie o que foi aprovado. |
| F. Delegar e auditar | C, D, E | Gestor convida apenas membros do seu alcance e distribui o que pode delegar. Auditor consulta histórico, sem poder alterá-lo. Alterações que falham não deixam concessões parciais. |
| G. Transferência e recuperação do titular | A, C | Titular propõe, sucessor aceita, mudança fica auditada. Concorrência, expiração e recusa preservam exatamente um titular. Procedimento de recuperação excepcional exercitado em homologação. |

**Primeiro marco operacional:** A + B + C. O titular passa a controlar quem entra, a acompanhar convites e a cortar acesso imediatamente. **Segundo marco:** D + E. A entrada já pode vir acompanhada das permissões precisas para trabalhar. F e G completam a delegação e continuidade da administração.

## Validação e ativação

- **Dados de homologação:** titular, gestor de alcance restrito, auditor, dois membros de carteiras distintas, uma identidade sem vínculo, convites válidos e vencidos. Para cada operação verificar ator permitido, ator negado e ausência de alteração após negação.
- **Banco e API:** exercitar RLS diretamente com JWT de usuário, permissões de tabela e RPC, filtro por carteira e transferência de registros entre carteiras. Verificar revogação com token anterior, edição concorrente e impossibilidade de remover o único titular.
- **Interface:** testar adição até o primeiro login em duas sessões, recuperação de senha, cancelamento, falha e retomada de envio, busca vazia, teclado, confirmação de mudanças sensíveis e a mensagem mostrada a um membro suspenso. Comparar “Meu acesso” com uma operação real permitida e outra negada.
- **Liberação por pacote:** especificar exemplos de entrada/saída e critérios numerados com os templates do kit. Validar primeiro em ambiente isolado. Mostrar a migração, RLS e função para aprovação específica antes da produção. Aplicar mudanças compatíveis no banco, publicar funções e ativar a tela depois dos testes. Em reversão, desabilitar a nova operação mantendo RLS e revogações. Monitorar falhas de convite, fila de envio, respostas de autorização e divergências de auditoria sem registrar tokens ou senhas.

## Decisões da TUA

| Decisão | Premissa de planejamento | Quando é necessária |
|---|---|---|
| Unidade de acesso e catálogo inicial | Carteira individual; leitura, edição e exportação independentes. Confirmar origem das carteiras e quais ações já existem. | Antes de D. A–C podem avançar. |
| Poderes do titular sobre a carteira | Gestão integral de usuários. Acesso aos dados concedido explicitamente. | Antes de D. |
| Limites de convite | Primeira versão por convite do titular. Validar remetente, endereços de retorno por ambiente, validade e limite de reenvio com a TUA. | Antes de enviar convites reais em B. |
| Delegação e auditoria | Somente o titular cria perfis compartilhados. Definir grupos de membros gerenciáveis, retenção do histórico, exigência de MFA e responsáveis pela recuperação. | Antes de F/G e da ativação das respectivas operações sensíveis. |
