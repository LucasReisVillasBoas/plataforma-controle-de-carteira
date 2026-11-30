-- DBA-only runbook, outside migrations. See docs/recuperacao-titular.md.
-- All settings are inputs scoped to a dedicated operator session.
begin;
do $recovery$
declare
  expected uuid := current_setting('tua.recovery_expected_owner')::uuid;
  successor uuid := current_setting('tua.recovery_successor')::uuid;
  mail text := lower(trim(current_setting('tua.recovery_email')));
  decision text := trim(current_setting('tua.recovery_reference'));
begin
  if expected=successor or length(decision) not between 3 and 250 or length(mail)=0 then
    raise exception 'Invalid recovery parameters';
  end if;
  perform pg_advisory_xact_lock(81470911);
  lock table public.tua_memberships in share row exclusive mode;
  if not exists(select from public.tua_memberships where organization='tua' and user_id=expected and management_role='owner') then
    raise exception 'Expected owner changed';
  end if;
  perform 1 from public.tua_memberships m join auth.users u on u.id=m.user_id
    where m.organization='tua' and m.user_id=successor and m.management_role='member' and m.status='active'
    and lower(u.email)=mail and u.email_confirmed_at is not null and u.deleted_at is null for share of u;
  if not found then raise exception 'Successor must be an active confirmed member'; end if;
  update tua_private.transfers set status='cancelled' where status='pending';
  update public.tua_memberships set management_role='member',status='suspended',updated_at=now(),version=version+1
    where user_id=expected;
  update public.tua_memberships set management_role='owner',updated_at=now(),version=version+1 where user_id=successor;
  delete from tua_private.mandates where user_id=successor;
  perform tua_private.remove_mandate_target(successor);
  insert into tua_private.events(actor_id,operation,user_id,details)
  values(null,'owner.recover',successor,jsonb_build_object('fromId',expected,'toId',successor,
    'operator',session_user,'decision',decision));
end;
$recovery$;
commit;

