# Validar a Central de Faturamento da Tua

## Primeiro teste · prévia demonstrativa

1. Abra a prévia Vercel do pull request em `/demonstracao`. A faixa **Demonstração · dados fictícios** identifica o ambiente. A prévia pública funciona sem conta e suas ações de demonstração ficam no navegador.
2. Confira os três contratos fictícios. Filtre **Confirmados**, pesquise **Aurora** e abra **Aurora Design**. Confira contrato, competência e vencimento. Atualize a aba e volte à fila. O filtro e a busca devem permanecer.
3. Em **Solicitar consulta ao Galt**, o simulador retorna **Fonte indisponível**. Esse retorno exercita a tela. Um teste de integração real exige o ambiente privado abaixo.
4. No detalhe de Aurora, em **Comparar dois demonstrativos CSV**, baixe os dois exemplos e importe cada um no campo correspondente. A tabela deve mostrar EX001 com alteração de R$ 20,00, EX002 excluído e EX003 incluído. Preencha novembro e dezembro de 2026 e solicite a conferência. A diferença entre os totais é de 2.000 centavos. A tabela mantém a origem de cada diferença por linha. Os CSVs são processados no navegador; o Galt recebe referências, hashes e totais. O original precisa estar disponível na fonte documental privada do especialista.
5. Abra **Configuração dos Galts** e confira as instruções de cada especialista. Repita o percurso em celular. A tabela permite rolagem horizontal.

## Preparar a homologação privada

- Usar o backend Supabase autorizado para o ambiente. No banco de teste, aplicar as migrações existentes e a migração aditiva de faturamento. Publicar a Edge Function `tua-faturamento` ao lado das Edge Functions já usadas pelo aplicativo. A prévia Vercel pública é deliberadamente sintética; para testar login e carteira com usuários reais, usar uma instalação privada da aplicação com a configuração de autenticação aprovada para o ambiente. A versão atual de autenticação da plataforma usa o projeto da Tua definido em `docs/SUPABASE.md`.
- No backend Vercel, configurar `TUA_SUPABASE_URL`, `TUA_SUPABASE_KEY` e dois tokens aleatórios independentes de pelo menos 32 caracteres, `GALT_CADASTRO_TOKEN` e `GALT_CONFERENCIA_TOKEN`. Definir `GALT_CADASTRO_SCOPE` e `GALT_CONFERENCIA_SCOPE` com o UUID da equipe autorizada para cada especialista. A primeira versão aceita uma equipe por credencial. A chave administrativa do banco fica no servidor. Cada Galt recebe exclusivamente seu Bearer.
- No ambiente GitHub Actions **faturamento**, configurar secrets `MOLTRIO_API_TOKEN` e `TUA_SUPABASE_KEY` e variáveis `MOLTRIO_API_BASE` (URL HTTPS da instância Tua finalizando em `/api/v1`) e `TUA_SUPABASE_URL`. Para ativar no repositório da Tua após aceite, definir a variável de repositório `TUA_SYNC_ATIVA=true`. O workflow roda às 10:00 UTC, equivalentes a 07:00 em São Paulo em dezembro/2026. O disparo manual está em Actions → Atualizar vencimentos Moltrio. A última carga completa continua visível quando uma leitura falha. Uma reexecução no mesmo dia reaproveita apólices consultadas.
- Na plataforma autenticada, um admin master abre **Conexão · Galts G4OS → Consultar cadastros sem vínculo**. Selecionar um contrato Moltrio e a unidade correspondente, verificar número, empresa, filial, operadora e equipe, depois confirmar. Vínculos existentes são preservados. Unidades importadas continuam disponíveis em **Gestão de carteiras**. Sem vínculo explícito o contrato fica fora das filas das equipes.
- Conferir uma cobrança com apólice, outra com dia previsto e outra sem data. Repetir com usuários de equipes diferentes. Uma apólice compartilhada por mais de um contrato não comprova, sozinha, o vencimento individual. O primeiro ciclo e a política para boletos já pagos precisam de conferência da Tua.

## Criar os especialistas no G4OS

No workspace que contém a conexão **Moltrio da Tua**, cadastrar duas conexões API para o domínio HTTPS deste ambiente. Nomeá-las **Central Tua · Cadastro** e **Central Tua · Conferência** e cadastrar em cada campo seguro o Bearer correspondente. Testar cada uma com `GET /api/galt?teste=1`. O JSON deve indicar `ok: true` e a especialidade esperada. A página de conexão mostra o horário de teste para a equipe autorizada.

Em **Galts → Novo Galt**, criar **Faturamento Tua · Cadastro**. Habilitar a Moltrio para leitura e **Central Tua · Cadastro** para leitura e registro. Criar **Faturamento Tua · Conferência** com leitura da fonte documental privada e acesso a **Central Tua · Conferência**. Usar as instruções de **Conexão · Galts G4OS**. Verificar as permissões de execução da conta e onde a rotina trabalha.

Mensagem para o primeiro teste em cada Galt:

> Teste a API. Reserve um pedido desta especialidade com POST /api/galt?acao=reservar e corpo {}. Se vier um pedido, confira sua instrução e os campos aceitos. Trabalhe somente nesse contrato e envie o recibo na rota de retorno. Se a fila estiver vazia, encerre.

A leitura por `GET /api/galt?pedido=<uuid>` permite verificar um pedido conhecido. Para reservá-lo diretamente, incluir também `pedido=<uuid>` no POST de reserva. Para concluir, enviar JSON com as chaves `reserva` (UUID recebido) e `resultado`. O teste de cadastro com fonte indisponível usa o seguinte resultado:

```json
{"situacao":"fonte_indisponivel","perfil":"nao_informado","url_login":"","usuario_cadastrado":"nao_verificado","senha_cadastrada":"nao_verificado","origem":"sem_evidencia"}
```

No Galt de conferência, usar `situacao` igual a `conferido` ou `revisao`, `parecer` e `referencia` com documento e linha/página. Evidência inacessível exige revisão. Verificar que o retorno aparece no detalhe sem recarregar, que a repetição do mesmo recibo preserva a conclusão e que a aprovação exige uma analista autorizada. A reserva dura dez minutos. Após três reservas vencidas, a analista pode abrir nova tentativa no detalhe.

## Aceite e reversão

Registrar revisão publicada, equipe, identificadores dos pedidos, horários e resultado observado. Configurar a rotina do Galt na nuvem se a conta oferecer a opção. Criar um pedido, desligar a máquina do operador, aguardar a rotina e conferir o recibo ao retornar. O aceite financeiro exige comparar duas competências da mesma unidade com os originais privados e validar as linhas explicadas pela analista. A obtenção automática dos originais em uma seguradora específica depende da homologação daquele portal.

Antes de promover a produção, registrar o deployment vigente e o SHA, testar o login persistente, a primeira carga e a separação entre equipes. Em caso de falha, definir `TUA_SYNC_ATIVA=false`, pausar as rotinas dos dois Galts e promover novamente o deployment anterior. Preservar as migrações aditivas, vínculos e recibos. A aplicação anterior continua usando as tabelas originais.
