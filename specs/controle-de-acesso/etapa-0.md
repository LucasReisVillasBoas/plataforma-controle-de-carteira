# Etapa 0 · Autenticação e rotas

Base local: 54dfbbf e as alterações de autenticação presentes no checkout. Um pacote cobre composição da aplicação, cliente público, sessão, formulários e consulta de saúde. O contrato público consiste nas URLs existentes e nos comportamentos abaixo.

| Critério | Verificação |
|---|---|
| AC-01 | Acesso direto a /plataforma sem sessão volta ao login. Credenciais inválidas mantêm o formulário com mensagem e limpam a senha. |
| AC-02 | Credenciais válidas e usuário confirmado por getUser abrem a área interna. Recarregar valida novamente o usuário. Sair encerra a sessão local. |
| AC-03 | Convite aceito leva à definição de senha. O envio bem-sucedido abre a plataforma. Primeiro acesso sem sessão volta ao login. |
| AC-04 | Configuração pública ausente desabilita o formulário. O build rejeita chaves administrativas. |
| AC-05 | O indicador de saúde tem estado próprio. Falha da função de saúde permite continuar na sessão válida. |

A automação usa Chromium em perfil descartável e intercepta chamadas ao Supabase com dados fictícios. A verificação real do serviço é separada e usa apenas a chave pública.

## Evidência local

- AC-01, AC-02, AC-03 e AC-05 passaram antes e depois da extração no teste `node specs/controle-de-acesso/auth.smoke.cjs`, usando Playwright com Chrome local.
- AC-04 passou antes e depois em uma segunda instância do Vite com a variável pública vazia, executando o mesmo teste com `--unconfigured` e `TEST_BASE_URL` apontando para essa instância. O build final também rejeitou uma chave privada sintética.
- O typecheck da aplicação, o build de produção, o lint dos módulos reestruturados e os dois testes do modelo de política passaram após a mudança.
- O servidor em 5173 entregou o cliente configurado. A API real de configurações do Supabase confirmou o provedor de e-mail ativo. Os fluxos de senha e convite foram exercitados com respostas simuladas.
