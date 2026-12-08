begin;
create table public.tua_pr03_state (
  id text primary key,
  value jsonb not null,
  expires_at timestamptz
);
create index tua_pr03_expiry on public.tua_pr03_state(expires_at) where expires_at is not null;
alter table public.tua_pr03_state enable row level security;
revoke all on public.tua_pr03_state from public, anon, authenticated;
grant select, insert, update, delete on public.tua_pr03_state to service_role;

create function public.tua_pr03_login_slot(bucket text) returns boolean
language plpgsql set search_path = '' as $$
declare attempts integer;
begin
  delete from public.tua_pr03_state where expires_at <= now();
  insert into public.tua_pr03_state as s (id,value,expires_at)
    values ('login:' || bucket, to_jsonb(1), now()+interval '1 minute')
    on conflict (id) do update set value=to_jsonb((s.value::text)::integer+1)
    returning (value::text)::integer into attempts;
  return attempts <= 12;
end $$;

create function public.tua_pr03_sync_start(ticket uuid) returns boolean
language sql set search_path = '' as $$
  with acquired as (
    insert into public.tua_pr03_state as s (id,value)
    values ('attempt',jsonb_build_object('ticket',ticket,'started',now(),'status','running'))
    on conflict (id) do update set value=excluded.value
      where s.value->>'status' <> 'running' or (s.value->>'started')::timestamptz < now()-interval '4 minutes'
    returning id
  ) select exists(select 1 from acquired)
$$;

create function public.tua_pr03_sync_finish(ticket uuid, snapshot jsonb) returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.tua_pr03_state set value=value || jsonb_build_object('status',case when snapshot is null then 'error' else 'ok' end)
    where id='attempt' and value->>'status'='running' and value->>'ticket'=ticket::text;
  if not found then return false; end if;
  if snapshot is not null then
    insert into public.tua_pr03_state(id,value) values ('snapshot',snapshot)
      on conflict (id) do update set value=excluded.value;
  end if;
  return true;
end $$;
revoke all on function public.tua_pr03_login_slot(text), public.tua_pr03_sync_start(uuid), public.tua_pr03_sync_finish(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.tua_pr03_login_slot(text), public.tua_pr03_sync_start(uuid), public.tua_pr03_sync_finish(uuid,jsonb) to service_role;
commit;
