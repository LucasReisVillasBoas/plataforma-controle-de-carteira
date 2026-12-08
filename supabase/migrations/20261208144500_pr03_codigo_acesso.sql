begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Use a instalação de pgcrypto já existente no projeto, inclusive em bases antigas.
select pg_catalog.set_config('search_path', format('pg_catalog, %I', n.nspname), true)
  from pg_catalog.pg_extension e
  join pg_catalog.pg_namespace n on n.oid = e.extnamespace
 where e.extname = 'pgcrypto';

create table public.tua_pr03_acesso (
  id smallint primary key check (id = 1),
  codigo text check (codigo is null),
  codigo_hash text
);
alter table public.tua_pr03_acesso enable row level security;
revoke all on public.tua_pr03_acesso from public, anon, authenticated, service_role;

create function public.tua_pr03_salvar_codigo() returns trigger
language plpgsql set search_path from current as $$
begin
  if new.codigo is not null then
    if new.codigo !~ '^[0-9]{6}$' then
      raise exception 'Informe exatamente seis dígitos.' using errcode = '22023';
    end if;
    new.codigo_hash := crypt(new.codigo, gen_salt('bf', 10));
    new.codigo := null;
  elsif tg_op = 'INSERT' then
    new.codigo_hash := null;
  else
    new.codigo_hash := old.codigo_hash;
  end if;
  return new;
end $$;
revoke all on function public.tua_pr03_salvar_codigo() from public, anon, authenticated, service_role;
create trigger salvar_codigo before insert or update on public.tua_pr03_acesso
  for each row execute function public.tua_pr03_salvar_codigo();
insert into public.tua_pr03_acesso (id) values (1);

-- Retorna NULL enquanto o operador ainda não configurou o registro.
create function public.tua_pr03_validar_codigo(candidato text) returns boolean
language sql stable security definer set search_path from current as $$
  select case
    when codigo_hash is null then null
    when candidato is null or candidato !~ '^[0-9]{6}$' then false
    else crypt(candidato, codigo_hash) = codigo_hash
  end
  from public.tua_pr03_acesso where id = 1
$$;
revoke all on function public.tua_pr03_validar_codigo(text) from public, anon, authenticated;
grant execute on function public.tua_pr03_validar_codigo(text) to service_role;

commit;
