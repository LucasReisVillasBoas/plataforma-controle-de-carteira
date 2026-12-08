# API de pedidos do Galt da Tua
A Central registra um pedido de conferência por contrato. O Galt lê a instrução e o contexto por HTTPS, consulta as fontes da Tua e devolve a resposta pela mesma API. O operador pode conversar com o Galt no computador ou habilitar as duas conexões em um ambiente de nuvem oferecido pelo G4OS. A consulta depende de uma execução do Galt. Publicar uma função na Vercel disponibiliza a API para essa execução.

## Publicação e configuração

1. Use um banco Supabase dedicado ou autorizado para o PR03. Aplique `galt-web/schema.sql` no banco escolhido. A tabela mantém a fila, o contexto e os resultados entre invocações. As políticas impedem o acesso de visitantes e usuários comuns pela Data API. O endpoint usa a credencial secreta do backend.
2. No projeto da Vercel, use `galt-web` como raiz de uma implantação da API. Para usar o mesmo domínio de uma aplicação existente, incorpore as duas Functions de `api/` e o módulo `lib/` à estrutura correspondente daquela aplicação. Preserve o framework e a configuração de build dela. A configuração independente deste diretório serve apenas a API.
3. Configure as variáveis privadas da Function. `TUA_SUPABASE_URL` e `TUA_SUPABASE_KEY` apontam para o projeto e a chave secreta do banco. Gere dois segredos aleatórios distintos com pelo menos 32 caracteres. `TUA_CENTRAL_TOKEN` autentica a aplicação e `TUA_GALT_TOKEN` autentica o Galt. Após a publicação, configure no backend da Central o domínio HTTPS em `TUA_GALT_BASE_URL` e a credencial `TUA_CENTRAL_TOKEN`. Reinicie ou reimplante o backend que recebeu as variáveis.
4. Em **Conexão → Galts G4OS**, use o domínio apresentado para cadastrar uma API no workspace autorizado da Tua. Informe o segredo do Galt pelo campo seguro de autenticação Bearer. Copie as instruções permanentes e a mensagem de teste do guia. A conexão Moltrio precisa estar acessível no mesmo ambiente em que o Galt executar.
5. Rode o teste autenticado e abra uma cobrança de piloto. Confira o identificador, a instrução recebida, a origem e a atualização no detalhe. A homologação exige um domínio publicado, o banco inicializado e o Galt conectado.

## Contrato HTTP

Todas as rotas exigem `Authorization: Bearer` com o segredo do chamador. O corpo de POST usa `application/json`.

| Chamador | Operação | Resultado |
| --- | --- | --- |
| Central | POST `/api/pedidos?contrato=M123` | Registra empresa, subestipulante, operadora, contrato e produto. Reaproveita pedido pendente do contrato. |
| Central | GET `/api/pedidos?contrato=M123` | Devolve o último pedido com seu resultado. |
| Galt | GET `/api/galt?teste=1` | Verifica credencial e conexão com a tabela. |
| Galt | GET `/api/galt` | Devolve o primeiro pedido pendente ou `{"pedido":null}`. A leitura não reserva o pedido. |
| Galt | GET `/api/galt?pedido=<uuid>` | Entrega a instrução, o contexto do contrato e os campos aceitos para o retorno. |
| Galt | POST `/api/galt?pedido=<uuid>` | Valida e grava o resultado. Repetir o mesmo retorno devolve o recibo original. Outro resultado para o pedido concluído recebe HTTP 409. |

Exemplo de retorno quando a fonte autorizada não forneceu o cadastro:

```json
{"situacao":"fonte_indisponivel","perfil":"nao_informado","url_login":"","usuario_cadastrado":"nao_verificado","senha_cadastrada":"nao_verificado","origem":"sem_evidencia"}
```

O banco da API guarda os pedidos criados após a conexão. O histórico da fila anterior continua no SQLite da Central original. A carteira, o login de demonstração e o agendador do protótipo também continuam locais. Para disponibilizar o painel completo com o computador desligado, eles precisam de implantação e autenticação de produção próprias. O campo de senha no retorno descreve somente sua disponibilidade.

[Guia de conexões do G4OS](https://github.com/Gestao-Quatro-Ponto-Zero/g4os-docs/blob/main/support/sources.mdx) · [Vercel Functions](https://vercel.com/docs/functions)
