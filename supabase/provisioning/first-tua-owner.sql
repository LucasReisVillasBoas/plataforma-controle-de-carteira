-- Manual operation, outside migrations. Run only on the approved TUA project.
begin;
do $bootstrap$
declare
  target constant uuid := '4f1c6493-5086-400e-a96c-bac275901451';
begin
  lock table public.tua_memberships in share row exclusive mode;
  perform 1 from auth.users
    where id = target and lower(email) = 'lucas.reis@g4educacao.com'
      and email_confirmed_at is not null and deleted_at is null
    for share;
  if not found then
    raise exception 'Expected confirmed TUA identity was not found';
  end if;

  if exists (select 1 from public.tua_owner_bootstrap_event where organization = 'tua') then
    if exists (select 1 from public.tua_owner_bootstrap_event e
      join public.tua_memberships m using (organization, user_id)
      where e.organization = 'tua' and e.user_id = target
        and m.status = 'active' and m.management_role = 'owner') then
      return;
    end if;
    raise exception 'Bootstrap already consumed; review the existing ownership';
  end if;

  -- Conflicts with any prior owner or membership abort the whole operation.
  insert into public.tua_memberships (organization, user_id, management_role, status)
    values ('tua', target, 'owner', 'active');
  insert into public.tua_owner_bootstrap_event (organization, user_id)
    values ('tua', target);
end;
$bootstrap$;
commit;
