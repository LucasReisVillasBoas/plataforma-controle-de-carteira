begin;

-- Derived authority follows both the current master and the live team registry.
-- Operational eligibility and the legacy portfolio-notes RLS still depend
-- exclusively on the original explicit grants and profiles.
create view tua_private.carteira_permissions as
  select e.user_id, e.scope_id, e.action
  from tua_private.effective e
  join tua_private.actions a on a.code = e.action
  join tua_private.modules m on m.code = a.module and m.enabled
  where m.code = 'portfolio' and tua_private.is_active(e.user_id)
  union all
  select u.user_id, s.id, a.code
  from public.tua_memberships u
  cross join tua_private.scopes s
  cross join tua_private.actions a
  join tua_private.modules m on m.code = a.module and m.enabled
  where u.organization = 'tua' and u.status = 'active' and u.management_role = 'owner'
    and m.code = 'portfolio' and a.code in ('read', 'distribute', 'handoff', 'audit_portfolio');

revoke all on tua_private.carteira_permissions from public, anon, authenticated;

create function tua_private.carteira_allowed(actor uuid, scope uuid, cap text)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from tua_private.carteira_permissions p
    where p.user_id = actor and p.scope_id = scope and p.action = cap
  )
$$;

revoke all on function tua_private.carteira_allowed(uuid, uuid, text) from public, anon, authenticated;

create or replace function tua_private.carteira_scopes(actor uuid)
returns table(id uuid, name text, actions text[]) language sql stable set search_path = '' as $$
  select s.id, s.name, array_agg(distinct p.action order by p.action)
  from tua_private.scopes s join tua_private.carteira_permissions p on p.scope_id = s.id
  where p.user_id = actor
  group by s.id
$$;

-- Rebind only the authorization calls in these already-versioned routines.
-- Keeping their bodies avoids duplicating the distribution, billing and audit
-- algorithms. The fixed list deliberately excludes carteira_eligible.
do $migration$
declare
  routine regprocedure;
  definition text;
begin
  foreach routine in array array[
    'tua_private.carteira_visible_units(uuid,boolean)'::regprocedure,
    'tua_private.carteira_import(uuid,text,jsonb)'::regprocedure,
    'tua_private.carteira_update_unit(uuid,jsonb)'::regprocedure,
    'tua_private.carteira_distribution_metrics(uuid,uuid[],uuid,uuid,date,jsonb)'::regprocedure,
    'tua_private.carteira_distribute(uuid,text,jsonb)'::regprocedure,
    'tua_private.carteira_open_invoice(uuid,jsonb)'::regprocedure,
    'tua_private.carteira_change_invoice(uuid,text,jsonb)'::regprocedure,
    'tua_private.carteira_case(uuid,text,jsonb)'::regprocedure
  ] loop
    definition := pg_catalog.pg_get_functiondef(routine);
    if strpos(definition, 'tua_private.business_allowed(') = 0 then
      raise exception 'Unexpected function definition for %', routine;
    end if;
    execute replace(definition, 'tua_private.business_allowed(', 'tua_private.carteira_allowed(');
  end loop;
end
$migration$;

commit;
