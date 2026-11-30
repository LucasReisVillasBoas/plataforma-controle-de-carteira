begin;

-- A single-tenant schema. All control-plane tables are private, even when new
-- tables are added to PostgREST's exposed schemas in the future.
create schema tua_private;
revoke all on schema tua_private from public, anon, authenticated;
alter default privileges in schema tua_private revoke execute on functions from public;
alter table public.tua_memberships
  add column version bigint not null default 1,
  add column updated_at timestamptz not null default now(),
  add unique (user_id);

create table tua_private.modules (
  code text primary key, enabled boolean not null default true
);
insert into tua_private.modules values ('portfolio',true);
create table tua_private.actions (
  code text primary key, module text not null references tua_private.modules
);
insert into tua_private.actions values ('read','portfolio'), ('edit','portfolio'), ('export','portfolio');

-- The registry can be listed for granting access without exposing portfolio contents.
create table tua_private.scopes (
  id uuid primary key default gen_random_uuid(),
  name text unique not null check(length(trim(name)) between 1 and 150)
);
create table public.tua_portfolios (
  id uuid primary key references tua_private.scopes,
  notes text not null default '' check(length(notes)<=10000),
  version bigint not null default 1
);
create table tua_private.profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check(length(trim(name)) between 1 and 120),
  archived boolean not null default false, version bigint not null default 1
);
create table tua_private.profile_actions (
  profile_id uuid not null references tua_private.profiles, action text not null references tua_private.actions,
  primary key(profile_id,action)
);
create table tua_private.direct_grants (
  user_id uuid not null references public.tua_memberships(user_id), scope_id uuid not null references tua_private.scopes,
  action text not null references tua_private.actions, primary key(user_id,scope_id,action)
);
create table tua_private.assignments (
  user_id uuid not null references public.tua_memberships(user_id), scope_id uuid not null references tua_private.scopes,
  profile_id uuid not null references tua_private.profiles, primary key(user_id,scope_id,profile_id)
);
create index tua_assignment_profile on tua_private.assignments(profile_id,user_id);
create table tua_private.mandates (
  user_id uuid primary key references public.tua_memberships(user_id),
  members uuid[] not null default '{}', emails text[] not null default '{}',
  scopes uuid[] not null default '{}', actions text[] not null default '{}',
  auditor boolean not null default false
);
create table tua_private.events (
  id bigint generated always as identity primary key, actor_id uuid, operation text not null,
  user_id uuid, details jsonb not null, created_at timestamptz not null default now(),
  request_id uuid, check (actor_id is not null or operation='owner.recover')
);
create index tua_events_target on tua_private.events(user_id,id desc);
create index tua_events_time on tua_private.events(created_at,id desc);
create table tua_private.transfers (
  id uuid primary key default gen_random_uuid(), from_id uuid not null, to_id uuid not null,
  expires_at timestamptz not null, status text not null check(status in ('pending','accepted','cancelled','expired'))
);
create unique index tua_pending_transfer on tua_private.transfers(status) where status='pending';
create table tua_private.requests (
  actor_id uuid not null, request_id uuid not null, operation text not null, args jsonb not null, result jsonb not null,
  primary key(actor_id,request_id)
);

create view tua_private.directory as
select m.user_id as id,u.email,coalesce(nullif(to_jsonb(u)->'raw_user_meta_data'->>'full_name',''),u.email) as name,
       m.management_role as role,m.status,m.version
from public.tua_memberships m join auth.users u on u.id=m.user_id where m.organization='tua';

create view tua_private.effective as
select g.user_id,g.scope_id,g.action,'direct'::text as source from tua_private.direct_grants g
union all select a.user_id,a.scope_id,p.action,a.profile_id::text from tua_private.assignments a
join tua_private.profile_actions p on p.profile_id=a.profile_id;

create function tua_private.is_owner(actor uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select from public.tua_memberships where user_id=actor and status='active' and management_role='owner')
$$;
create function tua_private.is_active(actor uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select from public.tua_memberships where user_id=actor and status='active')
$$;
create function tua_private.may_view(actor uuid,target uuid) returns boolean language sql stable set search_path='' as $$
  select tua_private.is_active(actor) and (actor=target or tua_private.is_owner(actor) or exists(
    select from tua_private.mandates where user_id=actor and target=any(members)))
$$;
create function tua_private.may_manage(actor uuid,target uuid) returns boolean language sql stable set search_path='' as $$
  select tua_private.is_owner(actor) or (tua_private.is_active(actor) and actor<>target and exists(
    select from tua_private.mandates m join public.tua_memberships t on t.user_id=target
    where m.user_id=actor and not m.auditor and target=any(m.members) and t.management_role='member'
      and not exists(select from tua_private.mandates where user_id=target)))
$$;
create function tua_private.invite_allowed(actor uuid,email text) returns boolean language sql stable set search_path='' as $$
  select tua_private.is_owner(actor) or (tua_private.is_active(actor) and exists(select from tua_private.mandates m
    where m.user_id=actor and not m.auditor and lower(trim($2))=any(m.emails)
    and not exists(select from tua_private.directory d where lower(d.email)=lower(trim($2))
                   and not tua_private.may_manage(actor,d.id))))
$$;
create function tua_private.invite_link(actor uuid,target uuid) returns void language sql set search_path='' as $$
  with changed as (update tua_private.mandates set members=array_append(members,target) where user_id=actor and not auditor
    and not tua_private.is_owner(actor) and not target=any(members) returning user_id)
  update public.tua_memberships set version=version+1,updated_at=now() where user_id in (select user_id from changed)
$$;
create function tua_private.remove_mandate_target(target uuid) returns void language sql set search_path='' as $$
  with changed as (update tua_private.mandates set members=array_remove(members,target) where target=any(members) returning user_id)
  update public.tua_memberships set version=version+1,updated_at=now() where user_id in (select user_id from changed)
$$;

create function tua_private.business_allowed(actor uuid,scope uuid,cap text) returns boolean language sql stable set search_path='' as $$
  select tua_private.is_active(actor) and exists(select from tua_private.effective e join tua_private.actions a on a.code=e.action
    join tua_private.modules m on m.code=a.module and m.enabled where e.user_id=actor and e.scope_id=scope and e.action=cap)
$$;
-- Authenticated browser roles get only this boolean for their own identity.
create function public.tua_can_read_portfolio(p_scope uuid) returns boolean language sql stable security definer set search_path='' as $$
  select tua_private.business_allowed((select auth.uid()),p_scope,'read')
$$;
revoke all on function public.tua_can_read_portfolio(uuid) from public,anon,authenticated;
grant execute on function public.tua_can_read_portfolio(uuid) to authenticated;
alter table public.tua_portfolios enable row level security;
revoke all on public.tua_portfolios from public,anon,authenticated;
grant select on public.tua_portfolios to authenticated;
create policy tua_portfolio_read on public.tua_portfolios for select to authenticated using (public.tua_can_read_portfolio(id));

create function tua_private.audit(actor uuid,op text,target uuid,details jsonb) returns void language sql set search_path='' as $$
  insert into tua_private.events(actor_id,operation,user_id,details,request_id)
  values(actor,op,target,details,nullif(current_setting('tua.request_id',true),'')::uuid)
$$;

create function tua_private.grants_for(target uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(g order by g::text),'[]') from (
    select jsonb_build_object('scopeId',scope_id,'action',action) g from tua_private.direct_grants where user_id=target
    union all select jsonb_build_object('scopeId',scope_id,'profileId',profile_id) from tua_private.assignments where user_id=target) t
$$;

-- The snapshot includes profile identity plus its exact actions to allow an invite
-- consumer to detect changed authority between issue and acceptance.
create function tua_private.check_grants(actor uuid,grants jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare g jsonb; scope uuid; profile uuid; caps text[]; cap text; result jsonb='[]'; own boolean=tua_private.is_owner(actor);
begin
  if not tua_private.is_active(actor) then raise sqlstate 'PT403' using message='Vínculo inativo'; end if;
  if jsonb_typeof(grants) is distinct from 'array' or jsonb_array_length(grants)>500 then
    raise sqlstate 'PT422' using message='Concessões inválidas'; end if;
  for g in select distinct value from jsonb_array_elements(grants) order by value loop
    scope=(g->>'scopeId')::uuid;
    if jsonb_typeof(g) is distinct from 'object' or (g-array['scopeId','profileId','action'])<>'{}'::jsonb
       or not exists(select from tua_private.scopes where id=scope)
       or (g ? 'profileId')=(g ? 'action') then raise sqlstate 'PT422' using message='Concessão inválida'; end if;
    if g ? 'profileId' then
      profile=(g->>'profileId')::uuid;
      if not exists(select from tua_private.profiles where id=profile and not archived) then
        raise sqlstate 'PT422' using message='Perfil indisponível'; end if;
      select coalesce(array_agg(action order by action),'{}') into caps from tua_private.profile_actions where profile_id=profile;
    else
      cap=g->>'action';
      if not exists(select from tua_private.actions where code=cap) then raise sqlstate 'PT422' using message='Ação inválida'; end if;
      caps=array[cap];
    end if;
    if not own and not exists(select from tua_private.mandates where user_id=actor and not auditor
        and scope=any(scopes) and caps<@actions) then raise sqlstate 'PT403' using message='Concessão fora do mandato'; end if;
    result=result||jsonb_build_array(g||jsonb_build_object('actions',caps));
  end loop;
  return result;
end $$;

create function tua_private.write_grants(target uuid,grants jsonb) returns void language plpgsql set search_path='' as $$
begin
  delete from tua_private.direct_grants where user_id=target;
  delete from tua_private.assignments where user_id=target;
  insert into tua_private.direct_grants select distinct target,(g->>'scopeId')::uuid,g->>'action'
    from jsonb_array_elements(grants) g where g ? 'action';
  insert into tua_private.assignments select distinct target,(g->>'scopeId')::uuid,(g->>'profileId')::uuid
    from jsonb_array_elements(grants) g where g ? 'profileId';
end $$;

create function tua_private.recent_login() returns boolean language sql stable set search_path='' as $$
  select exists(select from jsonb_array_elements(coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->'amr','[]')) method
    where method->>'method' in ('password','otp','totp','webauthn','sso/saml','oauth')
    and to_timestamp((method->>'timestamp')::double precision) between now()-interval '10 minutes' and now()+interval '30 seconds')
$$;
revoke all on all tables in schema tua_private from public,anon,authenticated;
revoke all on all functions in schema tua_private from public,anon,authenticated;
commit;

