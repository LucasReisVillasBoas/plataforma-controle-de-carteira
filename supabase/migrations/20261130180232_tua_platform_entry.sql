begin;

create table public.tua_memberships (
  organization text not null check (organization = 'tua'),
  user_id uuid not null references auth.users(id) on delete restrict,
  management_role text not null check (management_role in ('owner', 'member')),
  status text not null check (status in ('pending', 'active', 'suspended', 'revoked')),
  primary key (organization, user_id)
);
create unique index tua_one_owner on public.tua_memberships (organization)
  where management_role = 'owner';

alter table public.tua_memberships enable row level security;
revoke all on public.tua_memberships from public, anon, authenticated;
grant select on public.tua_memberships to authenticated;
create policy own_active_tua_membership on public.tua_memberships
  for select to authenticated
  using (organization = 'tua' and user_id = (select auth.uid()) and status = 'active');

-- Durable receipt for the one-time bootstrap. Browser roles have no access.
create table public.tua_owner_bootstrap_event (
  organization text primary key check (organization = 'tua'),
  user_id uuid not null,
  recorded_at timestamptz not null default now(),
  executed_by name not null default current_user
);
alter table public.tua_owner_bootstrap_event enable row level security;
revoke all on public.tua_owner_bootstrap_event from public, anon, authenticated;

commit;
