# Recuperação excepcional do titular

Quando o titular tem acesso, use a transferência pelo painel. O titular propõe e o sucessor aceita, ambos com autenticação recente. O procedimento excepcional atende ao caso de perda de acesso do titular. Ele suspende o vínculo anterior, cancela a transferência pendente, promove o sucessor e registra a decisão com a identidade do operador do banco.

1. Obtenha aprovação específica da TUA para os dois UUIDs, o e-mail confirmado do sucessor e a suspensão do titular anterior. Registre a referência da decisão.
2. Abra uma sessão de administração PostgreSQL dedicada ao projeto `ppnlkjsoxhjrhutzivng`. Verifique o projeto no destino da conexão. Consulte o titular atual e confirme que o sucessor é membro ativo e que o e-mail da identidade Auth está confirmado.
3. Configure as quatro variáveis abaixo na mesma sessão. Substitua os marcadores por valores verificados. Execute o script com psql em sessão direta ou com afinidade de sessão, para que as variáveis acompanhem a operação.
4. Confirme o novo titular, o estado suspenso do anterior e o evento `owner.recover`. Peça ao sucessor que entre pelo login normal e confira **Meu acesso**. Encerre a conexão do operador.

```sql
\set ON_ERROR_STOP on
set tua.recovery_expected_owner = '<UUID do titular encontrado>';
set tua.recovery_successor = '<UUID do membro ativo>';
set tua.recovery_email = '<e-mail confirmado do sucessor>';
set tua.recovery_reference = '<referência da decisão aprovada>';
\i supabase/provisioning/recover-tua-owner.sql

select user_id, status from public.tua_memberships where management_role='owner';
select id, user_id, created_at, details from tua_private.events
where operation='owner.recover' order by id desc limit 1;
```

O script bloqueia mudanças concorrentes e aborta a transação caso o titular tenha mudado ou o sucessor não corresponda ao membro aprovado. O ensaio isolado em `specs/controle-de-acesso/admin.local.cjs` cobre e-mail divergente, execução autorizada, preservação de titular único, auditoria e recusa de repetição. Uma nova recuperação após o commit requer outra decisão para os UUIDs vigentes.

