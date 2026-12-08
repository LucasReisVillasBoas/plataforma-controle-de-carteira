create table if not exists public.tua_galt_pedidos (
  id uuid primary key default gen_random_uuid(),
  contrato text not null,
  contexto jsonb not null,
  criado timestamptz not null default now(),
  resultado jsonb,
  concluido timestamptz
);
create unique index if not exists tua_galt_aberto on public.tua_galt_pedidos(contrato) where resultado is null;
create index if not exists tua_galt_contrato on public.tua_galt_pedidos(contrato, criado desc);
alter table public.tua_galt_pedidos enable row level security;
revoke all on public.tua_galt_pedidos from public, anon, authenticated;
grant select, insert, update on public.tua_galt_pedidos to service_role;
