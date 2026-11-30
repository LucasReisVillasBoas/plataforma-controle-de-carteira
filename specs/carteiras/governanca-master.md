# Governança de Carteiras

- AC1. O master ativo visualiza contratos de todas as equipes de Carteiras e pode distribuir e repassar faturas. Equipes novas seguem a mesma regra. Os demais usuários continuam sujeitos às permissões da sua equipe.
- AC2. Cada contrato mostra sua titular e permite ao gestor autorizado definir ou alterar a responsável dentro do escopo permitido. A simulação apresenta vigência e impacto antes da confirmação auditada. Faturas em andamento mantêm sua executora até um repasse explícito.
- AC3. Em Governança o master pode consultar responsáveis habilitadas por equipe e habilitar uma pessoa ativa da TUA mediante confirmação. O comando preserva concessões e perfis existentes e verifica a versão dos acessos.
- AC4. A autoridade de master por si só não torna alguém elegível para receber trabalho. A escolha usa a elegibilidade calculada no backend para a equipe de destino. Módulo desligado e vínculo inativo continuam bloqueados.

Os contratos de distribuição e repasse são os de `tua-carteiras`. A gestão de elegibilidade usa o catálogo de usuários e comandos existentes de `tua-admin`. A validação usa equipes, contratos e usuários fictícios.

## Evidências da revisão

| Critério | Evidência local |
| --- | --- |
| AC1 | O teste `governanca-master.local.cjs` cria duas equipes, consulta seus contratos com o master e efetiva uma transferência entre elas sem concessão manual de gestão. Após a troca do master, a autoridade acompanha o novo titular. |
| AC2 | O cenário `carteiras.browser.cjs` simula a mudança pela ficha, confirma a nova titular no banco e confere o motivo e o autor no histórico. A fatura conferida mantém sua executora. O teste SQL também exercita o repasse explícito em uma operação posterior. |
| AC3 | O cenário de navegador confirma que abrir a revisão mantém os acessos intactos. Uma edição concorrente exige nova revisão. O comando final mantém a leitura por perfil e as concessões de outra equipe e acrescenta somente a edição necessária. |
| AC4 | O teste SQL exercita pessoa suspensa, pessoa de outra equipe, master sem habilitação operacional e módulo desligado. A RLS das observações de equipes mantém os limites originais. |

A revisão independente conferiu o diff da interface, as permissões no banco, os cenários do navegador e executou novamente o teste SQL de governança em PGlite.
