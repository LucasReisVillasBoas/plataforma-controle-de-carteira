# Controle de usuários e acessos da Plataforma TUA

A etapa 0 reorganizou a sessão e a etapa 1 implantou a entrada protegida. As próximas entregas estão detalhadas no [plano de administração de usuários e permissões](../specs/controle-de-acesso/admin-master.md), com telas, modelo de dados, operações, dependências e critérios de aceite.

## Ponto de partida

O frontend usa Supabase Auth para e-mail, senha, primeiro acesso e encerramento da sessão. A rota interna consulta a Edge Function `tua-access`, que exige vínculo ativo no banco com RLS. O modelo de permissões por módulo, ação e carteira ainda precisa ser integrado às operações de negócio. A carteira ainda não consulta registros reais.

O plano reaproveita os estados e papéis do [histórico de acessos da TUA](TUA-ACESSOS.md) e o fluxo de autenticação descrito em [Supabase](SUPABASE.md). O desenho abaixo é uma proposta de implementação, não um inventário de tabelas existentes em produção.

## Reestruturação para o AI Project Kit

Antes da etapa 0, as três rotas usavam a mesma página para confirmar a sessão, processar o convite e renderizar a área interna. A etapa 0 foi implementada no checkout local. As rotas agora compõem telas distintas e compartilham a confirmação de sessão. Os cenários exercitados estão no [registro da etapa 0](../specs/controle-de-acesso/etapa-0.md).

| Quando | Mudança proposta | Como verificar |
|---|---|---|
| Etapa 0 | Manter `src/App.tsx` como entrada e delegar a composição das rotas e dos providers a `src/app/`. Extrair login, definição de senha e confirmação da sessão para `src/features/auth/`. Concentrar a criação do cliente público em `src/lib/supabase/` e reutilizar a mesma instância. A consulta de saúde fica com o componente que exibe seu resultado. | Mapear os imports atuais, migrar os consumidores e remover os pontos de entrada antigos quando o último consumidor tiver migrado. Conferir o validador de chave usado pelo Vite, os links de convite e a restauração da sessão após recarregar. |
| Entregas 1, 2 e 3 | A verificação do vínculo e as capacidades efetivas ficam em `src/features/acessos/`. Diretório, convites e gestão de membros entram em `src/features/usuarios/` quando houver a primeira tela que os use. Cada módulo expõe as operações usadas pelos demais. Reaproveitar os formulários e controles existentes. | A página consome a interface da funcionalidade. Validar o mesmo contrato em uma tela permitida e em outra sem permissão. Manter os testes do modelo de política junto à lógica que exercitam. |
| Entregas com banco ou operação protegida | Usar migrações ordenadas em `supabase/migrations/`, handlers por operação em `supabase/functions/` e testes de políticas em `supabase/tests/database/`. A função de saúde já segue a organização por operação. Extrair para `_shared/` quando duas funções precisarem da mesma lógica. | Testar com usuários fictícios os resultados permitido e negado, tanto pela função quanto pelo banco. Gerar os tipos do cliente a partir do schema de desenvolvimento após cada mudança de contrato. |
| À medida que telas compartilhem comportamento | Reutilizar os componentes acessíveis de `src/components/ui/`. Levar tokens e componentes de apresentação a `src/design-system/` quando houver consumidores com a mesma necessidade. | Conferir teclado, foco e estados de erro no login e na nova tela consumidora. Os componentes compartilhados recebem dados e eventos por propriedades e independem do Supabase. |

Para cada entrega, usar o [modelo de especificação](../templates/spec.md) e o [modelo de pacote](../templates/pacote.md) em `specs/controle-de-acesso/`. Registrar o contrato e as dependências antes da implementação. Na revisão, ligar cada critério de aceite a um teste, ao resultado observado e à revisão do código. A [arquitetura do kit](arquitetura.md) orienta o destino dos arquivos. A reorganização acompanha as entregas que precisam dela.

## Quem pode fazer o quê

| Papel na TUA | Pessoas e convites | Concessões de acesso | Auditoria | Dados de carteiras |
|---|---|---|---|---|
| Titular (admin master) | Gerencia os membros e administradores | Define limites de delegação, atribui papéis e inicia transferência de titularidade | Consulta eventos da TUA | Conforme concessão de negócio |
| Administrador delegado | Convida e gerencia membros dentro do mandato recebido | Somente ações e escopos explicitamente delegáveis. Alterações no próprio acesso ou no de outro administrador ficam com o titular | Consulta os eventos de gestão dentro do seu mandato | Conforme concessão de negócio |
| Auditor | Consulta o diretório necessário à auditoria | Consulta concessões para auditoria | Consulta eventos da TUA | Conforme concessão de negócio |
| Membro | Consulta o próprio perfil e acesso | Consulta as próprias concessões | Sem acesso ao histórico de terceiros | Conforme concessão de negócio |

Proposta inicial de escopo de negócio: carteira individual. Leitura, edição e exportação são ações distintas. Por exemplo, quem recebe leitura da carteira A pode consultar os registros de A. Editar A, exportar A ou abrir B exige a concessão correspondente. O primeiro teste usa duas carteiras fictícias. A ligação com dados reais depende de identificar a chave de carteira de cada registro e as operações realmente disponíveis no módulo.

## Como uma decisão é tomada

1. O navegador usa a chave pública e a sessão do usuário. A Edge Function verifica o JWT de usuário e obtém seu identificador estável. A origem do convite ou o texto do e-mail não concede papel.
2. O servidor resolve o vínculo entre essa identidade e a TUA. Apenas um vínculo ativo entra na plataforma. Para dados de negócio, verifica também módulo habilitado, ação, escopo e pertencimento do registro. Uma falha na consulta de autorização bloqueia a ação e oferece nova tentativa.
3. As consultas ao banco usam o contexto do usuário e políticas RLS equivalentes, inclusive para acessos diretos à API. Nas escritas, validar tanto o registro atual quanto o destino de alterações. A consulta do diretório, contagens, busca e exportação respeitam os mesmos limites.
4. A interface recebe apenas as capacidades efetivas necessárias para montar o menu e a tela **Meu acesso**. O backend reavalia o vínculo e as permissões em cada operação protegida. Uma aba aberta com um token anterior perde acesso na próxima operação após a revogação.
5. Operações do Supabase Auth que exigem privilégio administrativo, como o envio de convite, passam por uma Edge Function que autoriza primeiro o ator. A credencial administrativa fica no ambiente seguro da função. Operações comuns de carteira usam a sessão do usuário.

### Dados e ciclo de vida propostos

- **Vínculo** identifica organização, usuário do Auth, papel de gestão e estado. Manter um vínculo por pessoa na organização. Identificadores de escopo e concessão também pertencem à organização.
- **Concessão** relaciona vínculo, módulo, ação e escopo. O mandato de delegação determina quais concessões um administrador pode distribuir. Ter acesso a uma carteira não dá automaticamente o direito de liberá-la para outra pessoa.
- **Convite** registra organização, destinatário, emissor, validade e situação. O aceite exige uma identidade confirmada correspondente ao destinatário. Convites cancelados, substituídos ou vencidos não ativam vínculo. Repetir uma requisição ou retomar após falha de envio não duplica vínculo nem concessão.
- **Estados do vínculo:** pendente → ativo após aceite válido. Ativo → suspenso para bloquear temporariamente. A reativação revisa os acessos. A revogação encerra o vínculo e invalida as concessões antigas. Um retorno exige nova autorização. Recuperar a senha não reativa o vínculo.
- **Evento de auditoria** registra ator, alvo, organização, ação, escopo, horário e identificador da operação. Mudança de privilégio e evento são gravados na mesma transação. O envio de e-mail, que é externo à transação, tem estado e tentativa registrados à parte. Senhas, tokens e links de convite ficam fora da trilha.

## Entregas e dependências

| Nº | Entrega demonstrável | Depende de | Critérios de aceite |
|---|---|---|---|
| 0 | **Separar autenticação e composição das rotas.** Registrar o comportamento atual e extrair o código conforme o mapa acima. | — | Comparar antes e depois, com contas de teste, o login válido e inválido em `/`, o convite em `/primeiro-acesso`, a sessão restaurada em `/plataforma` e o redirecionamento após sair ou abrir a URL sem sessão. Verificar também indisponibilidade da configuração pública, checagem de tipos, build e testes existentes de política. |
| 1 | **Entrada protegida e primeiro titular.** Propor migração, RLS, função de contexto de acesso e tratamento de sessão na interface. Vincular o titular pelo UUID confirmado no Auth, por procedimento administrativo de uso único. | 0 | Em homologação, o titular entra e vê seu papel. Outra identidade confirmada, sem vínculo, recebe negação na rota e na API. Sem sessão, o app pede login. Repetir o provisionamento não cria outro titular. |
| 2 | **Diretório e Meu acesso.** Exibir membros, estados e papéis para gestores autorizados. Mostrar ao membro o próprio acesso e a organização atual. | 1 | Buscar e paginar respeita o escopo. Um membro não lê a ficha de outra pessoa por URL ou API. Estado vazio e falha de carregamento têm respostas distintas. |
| 3 | **Convidar e concluir o primeiro acesso.** Convidar pelo diretório, acompanhar envio, cancelar, reenviar e definir senha. Incluir recuperação de senha para contas existentes. | 1, 2 | Pessoa nova e pessoa já cadastrada concluem o aceite apenas para o destinatário correto. Cancelamento, expiração, reenvio e falha após envio não liberam acesso indevido. Recuperação tem resposta genérica e mantém o papel anterior. |
| 4 | **Liberar ações por carteira.** Titular escolhe módulo, ações e carteiras, revisa o efeito e confirma. A tela Meu acesso e uma consulta de carteira demonstram o resultado. | 1, 2 | Com duas carteiras fictícias, leitura em A permite consultar A e bloqueia B, inclusive pela API direta. Trocar o identificador, editar, mover um registro para B ou exportar sem concessão é negado. Remover a concessão bloqueia a próxima leitura. |
| 5 | **Delegar a gestão de membros.** Titular nomeia administrador, define quais membros e concessões ele pode gerir e pode reduzir esse mandato. | 3, 4 | Delegado convida membro e atribui apenas concessões autorizadas. Tentativas de autoelevação, de promover outro administrador ou de delegar fora do escopo são negadas no servidor. |
| 6 | **Suspender, reativar e revogar.** Gestor confere o impacto antes de confirmar. O usuário afetado vê a mudança na próxima ação. | 2, 4 | Testar em duas sessões abertas, inclusive por chamada direta. Revogação prevalece sobre token antigo. Reativação revisa concessões. Nenhuma operação deixa a organização sem titular ativo. |
| 7 | **Transferir a titularidade.** Titular inicia a transferência para um membro ativo e o destinatário aceita. Exigir autenticação recente para a operação. | 1, 2 | Recusa ou expiração mantém o titular atual. Duas tentativas simultâneas resultam em uma única transferência. O antigo titular perde o papel na próxima operação. Definir recuperação assistida para perda da conta do titular. |
| 8 | **Consultar a auditoria.** Disponibilizar filtros por período, pessoa e operação e detalhes do que mudou. A gravação de eventos já faz parte de cada entrega que altera acesso. | 3 a 7 | Titular e auditor consultam a trilha permitida. Um membro não lê eventos de terceiros. Nenhum papel do app altera o histórico. Falha ao registrar alteração de privilégio desfaz a mudança. |

## Homologação e entrada em produção

Usar contas e carteiras de teste em ambiente separado. Executar os testes do modelo e repetir os cenários pela interface, pelas Edge Functions e pela API do banco com JWTs de usuário. Verificar recuperação de senha, expiração da sessão, links de convite, tentativa de acesso direto, isolamento entre escopos, revogação com aba aberta e concorrência de titularidade. No diretório e nos diálogos, testar navegação por teclado e uso em tela pequena.

Antes de ativar o bloqueio em produção, inventariar as contas atuais, identificar quem deve manter acesso, confirmar a conta titular e validar o procedimento de recuperação. Preparar as migrações, políticas, permissões e vínculos iniciais para aprovação específica da TUA. Ativar a exigência de vínculo depois de validar o acesso do titular. Em caso de reversão da interface, manter as restrições no servidor e as revogações já registradas.

## Decisões para revisão

1. Decisão concluída na etapa 1. O titular inicial foi provisionado pelo UUID confirmado na TUA.
2. Confirmar a unidade de liberação dos dados e a fonte dos identificadores de carteira. Se for por equipe, definir como entrada e saída de uma equipe afetam as carteiras herdadas.
3. Confirmar se o titular precisa de leitura automática de todas as carteiras e quem pode exportar dados. A proposta inicial separa administração de usuários e acesso de negócio.
4. Antes da produção, definir quem autoriza recuperação excepcional do titular, quais ações administrativas exigem MFA e por quanto tempo a TUA precisa guardar a auditoria.
