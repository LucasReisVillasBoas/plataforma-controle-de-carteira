# Conexão MCP local: Supabase TUA Plataforma

Esta conexão do Codex/ChatGPT Desktop usa apenas o projeto Supabase `ppnlkjsoxhjrhutzivng`. O servidor MCP é local e oferece, inicialmente, duas ferramentas somente de leitura: validação da credencial e listagem dos nomes de recursos REST expostos. Não altera dados, usuários, permissões, políticas ou estrutura do banco.

A `service_role` nunca entra no frontend, em variáveis `VITE_*`, no Git ou na configuração MCP. O script `set-key.ps1` recebe a chave em um prompt oculto, valida a role e o projeto e faz uma chamada administrativa de leitura. Depois a salva com DPAPI em `%USERPROFILE%\.codex\secrets\supabase-tua-plataforma.dpapi`, acessível apenas ao mesmo usuário do Windows. O servidor lê a chave desse arquivo durante as chamadas e não a devolve nas respostas.

Para configurar ou substituir a credencial, execute `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\set-key.ps1` neste diretório. Reinicie o Codex após registrar a conexão para que as ferramentas apareçam em novos chats.

O registro MCP do Codex é local à instalação. O destino e as ferramentas deste servidor ficam restritos à TUA, mas a entrada pode aparecer como ferramenta disponível em outros chats da mesma instalação. Se for necessário isolamento de disponibilidade por chat, selecione a conexão apenas no chat do projeto TUA.
