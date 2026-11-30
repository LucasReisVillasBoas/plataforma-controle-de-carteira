# TUA Acessos · histórico G4 OS

> O login G4 OS descrito abaixo foi substituído por e-mail e senha do Supabase Auth. Para a implementação ativa, consulte `docs/SUPABASE.md`.

## G0 — situação encontrada

- App Builder local no workspace `meu-workspace`; propriedade corporativa e publicação privada não comprovadas.
- `src/lib/api.ts` oferece OAuth com PKCE e operações da API nativa. Não foi encontrado contrato de identidade ou configuração de autorização específica deste app. Ter cliente OAuth/API não prova que o servidor valida associação, módulo, escopo, revogação ou CRUD genérico.
- Moltrio ainda consta em Recursos como **Ler**, apesar de não integrar a interface ativa. O operador deve desmarcar a fonte **neste app**, sem excluir a conexão do workspace.
- Nenhuma identidade, permissão, regra de publicação ou dados legados foram alterados. Não habilitar API no projeto com banco legado por tentativa: a operação pode migrar dados. Validar a configuração em ambiente de teste separado e aprovado.

## G1 — interface de entrada

Login da Plataforma Tua em `/`; callback do G4 OS em `/oauth/callback`; entrada em `/plataforma` após OAuth e autorização da API do app, com barra lateral e área principal vazia. Não há rota de faturamento ou administração. A saída limpa a sessão **do app**, não encerra a sessão global do provedor.

### Liberação para uma única conta

Contrato proposto, ainda não provisionado: a API nativa privada deve expor `platform_entry`, com o registro `id=1` e `purpose=platform_entry`. A regra nativa de leitura deve permitir unicamente a identidade estável e verificada da conta titular aprovada, neste workspace; nenhuma conta comum deve poder escrever no recurso ou receber acesso por compartilhamento amplo. Se a plataforma não oferecer essa proteção, não provisione o registro. O app não compara e-mail no navegador e falha fechado quando a configuração ou o registro protegido estiver ausente. Antes de liberar, testar a conta aprovada, uma segunda conta válida que deve receber negação pela API, e acesso direto a `/plataforma` sem sessão. O cadastro do titular e a publicação não foram executados.

Design: referência pública Tua Seguros; referências de organização visual [Carbon Data table](https://carbondesignsystem.com/components/data-table/usage/) e [Stripe Roles](https://docs.stripe.com/get-started/account/teams/roles) para diretório e papéis futuros. Marinho `#022259`, destaque claro, ação `#386d12`, superfícies neutras. Segoe UI/system-ui enquanto ativos Manrope/Inter não forem aprovados. Validar teclado, reflow, contraste e zoom no Preview; não considerar layout ou WCAG aceitos sem inspeção.

## G2/G3 — contrato para continuar

1. TI confirma workspace de destino e demonstra identidade estável da sessão no servidor, associação ativa, isolamento por workspace/registro, proteção de CRUD genérico e ações transacionais. Exercitar com duas personas de escopos diferentes e chamadas diretas autorizadas de teste. Se faltar capacidade, não configurar contas reais.
2. Provar negação por padrão, suspensão e revogação na próxima ação protegida, inclusive com aba aberta. O modelo em `src/lib/access-policy.ts` é especificação executável isolada, não enforcement.
3. Titular é vinculado uma vez, por administrador autorizado, à identidade verificada e ao workspace. E-mail é usado para localizar a conta aprovada no G4 OS, nunca como regra no bundle. Transferência exige aceite e atualização atômica, não remove o último titular.
4. Estados de associação: pendente, ativa, suspensa, revogada. Somente ativa pode receber acesso efetivo. Atribuição exige papel delegável e escopo; sem autoelevação. Papéis iniciais: titular, administrador delegado, auditor e membro. Nenhum dá acesso implícito a módulos de negócio. Convites pelo mecanismo nativo; se não disponível, TI cria a associação G4 OS antes de conceder permissões no app.
5. Construir diretório, permissões por módulo, resumo de impacto, Meu acesso e auditoria somente sobre operações comprovadas. Mudança de privilégio e trilha devem confirmar juntas. Auditoria minimizada, não editável pelo app.

## G4 — verificação e release

No ambiente autorizado, testar OAuth do início ao retorno, negar conta sem vínculo, revogar acesso em outra sessão, validar concorrência de titularidade, checar teclado e 375/768/1024/1440 px. Publicar privadamente só após aceite e autorização separados. Rollback de código não pode restaurar concessões revogadas, vincular fontes ou reativar rotas antigas.
