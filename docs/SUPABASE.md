# Supabase · Tua Seguros

Esta integração está restrita ao projeto `ppnlkjsoxhjrhutzivng`. A entrada usa e-mail e senha pelo Supabase Auth, com uma chave pública da TUA no navegador. A sessão é conferida com `auth.getUser()` antes de abrir `/plataforma`. Não há cadastro público de usuários na interface.

O backend usa Edge Functions. A função `tua-health` verifica a disponibilidade do Auth e a `tua-access` exige vínculo ativo para entrar. O painel usa a `tua-admin` para convites, perfis, permissões por carteira, auditoria e titularidade. As três migrações foram aplicadas e a função foi publicada na versão 1 em 30/11/2026. O módulo operacional de Carteiras reutiliza os escopos desse catálogo e usa a função `tua-carteiras`, publicada na versão 1 em 30/11/2026. [Fluxos, permissões e ativação de Carteiras](../specs/carteiras/modulo.md) [Configuração, migrações e verificação da administração](../specs/controle-de-acesso/ativacao-admin.md)

## Configuração

1. No Supabase da TUA, obtenha a chave **publishable** (`sb_publishable_...`) ou a chave legada **anon public** do mesmo projeto em Project Settings → API Keys. Não envie a chave no chat.
2. Configure `VITE_SUPABASE_PUBLISHABLE_KEY` no `.env.local` deste projeto e no ambiente de build da publicação. O build rejeita outros tipos de chave.
3. Implante `tua-health` somente no projeto `ppnlkjsoxhjrhutzivng`. A função usa as variáveis que o Supabase fornece ao runtime; não requer credencial administrativa.
4. Reinicie o Vite após alterar `.env.local`. Entre com um usuário já cadastrado no Supabase Auth e teste `/plataforma`. O status exibido corresponde apenas à conexão da Edge Function, não a acesso aos dados.

Para o primeiro acesso por convite, autorize o endereço local `http://127.0.0.1:5173/primeiro-acesso` nos redirecionamentos do Supabase Auth. O destinatário abre o convite e define a própria senha.

## Limites de acesso

`verify_jwt = false` permite chamar esta função de saúde com chave publicável; o handler valida a chave pelo wrapper `withSupabase({ auth: 'publishable' })` e só executa um GET. Para operações de negócio futuras, exigir JWT de usuário válido e usar o cliente sujeito a RLS. O login da interface não concede acesso implícito a tabelas ou a outros usuários.
