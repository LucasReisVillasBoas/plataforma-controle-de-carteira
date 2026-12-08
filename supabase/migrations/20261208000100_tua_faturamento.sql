begin;

create table tua_private.fat_sync (
  singleton boolean primary key default true check(singleton),
  captured timestamptz not null, contracts jsonb not null check(jsonb_typeof(contracts)='array')
);
-- Explicit cross-system identity. Only a verified mapping can expose a contract.
create table tua_private.fat_links (
  external_id bigint primary key, unit_id uuid not null unique references tua_private.carteira_units
);
create table tua_private.fat_jobs (
  id uuid primary key default gen_random_uuid(), unit_id uuid not null references tua_private.carteira_units,
  scope_id uuid not null references tua_private.scopes, external_id bigint not null,
  kind text not null check(kind in ('cadastro','conferencia')), context jsonb not null,
  creator uuid not null, created timestamptz not null default now(), attempts integer not null default 0,
  lease uuid, expires timestamptz, result jsonb, finished timestamptz,
  reviewed_by uuid, reviewed_at timestamptz
);
create table tua_private.fat_health(scope_id uuid references tua_private.scopes, kind text, checked timestamptz not null, primary key(scope_id,kind));
alter table tua_private.fat_health enable row level security;
revoke all on tua_private.fat_health from public,anon,authenticated;
create unique index fat_open on tua_private.fat_jobs(unit_id,scope_id,external_id,kind) where finished is null;
create index fat_next on tua_private.fat_jobs(scope_id,kind,created) where finished is null;
alter table tua_private.fat_sync enable row level security;
alter table tua_private.fat_links enable row level security;
alter table tua_private.fat_jobs enable row level security;
revoke all on tua_private.fat_sync,tua_private.fat_links,tua_private.fat_jobs from public,anon,authenticated;

create table tua_private.fat_policy_cache(day_key date,policy bigint,rows jsonb not null,primary key(day_key,policy));
alter table tua_private.fat_policy_cache enable row level security;
revoke all on tua_private.fat_policy_cache from public,anon,authenticated;
create function public.tua_fat_cache(day_key date,policy bigint default null,rows jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if policy is null then return coalesce((select jsonb_object_agg(c.policy,c.rows) from tua_private.fat_policy_cache c where c.day_key=$1),'{}'::jsonb); end if;
  delete from tua_private.fat_policy_cache c where c.day_key < $1-1;
  insert into tua_private.fat_policy_cache values($1,$2,$3) on conflict do nothing;
  return '{"ok":true}';
end $$;
revoke all on function public.tua_fat_cache(date,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.tua_fat_cache(date,bigint,jsonb) to service_role;

create function public.tua_fat_snapshot(captured_at timestamptz, items jsonb) returns jsonb
language sql security definer set search_path='' as $$
  insert into tua_private.fat_sync(singleton,captured,contracts) values(true,captured_at,items)
  on conflict(singleton) do update set captured=excluded.captured,contracts=excluded.contracts
  where excluded.captured>tua_private.fat_sync.captured returning '{"ok":true}'::jsonb
$$;
revoke all on function public.tua_fat_snapshot(timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.tua_fat_snapshot(timestamptz,jsonb) to service_role;

create function public.tua_faturamento(op text,args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid=auth.uid(); v jsonb; entry jsonb; j tua_private.fat_jobs;
  unit uuid; team uuid; v_kind text; ctx jsonb; evidence jsonb;
begin
  if not coalesce(tua_private.is_active(actor),false) then raise sqlstate 'PT403'; end if;
  if op in ('vinculos','vincular') then
    if not tua_private.is_owner(actor) then raise sqlstate 'PT403'; end if;
    if op='vinculos' then
      return jsonb_build_object('contratos',coalesce((select jsonb_agg(jsonb_build_object('id',c->'id','nome',concat_ws(' · ',c->>'numero',c->>'empresa',c->>'sub',c->>'operadora')))
        from tua_private.fat_sync s cross join jsonb_array_elements(s.contracts) c where not exists(select from tua_private.fat_links b where b.external_id=(c->>'id')::bigint)),'[]'::jsonb),
        'unidades',coalesce((select jsonb_agg(jsonb_build_object('id',u->'id','nome',concat_ws(' · ',u->>'number',u->>'company',u->>'subsidiary',u->>'insurer'),'equipe',u->'scopeId'))
        from tua_private.carteira_visible_units(actor,false) u where not exists(select from tua_private.fat_links b where b.unit_id=(u->>'id')::uuid)),'[]'::jsonb));
    end if;
    unit=(args->>'unidade')::uuid;
    if not exists(select from tua_private.carteira_visible_units(actor,false) u where u->>'id'=unit::text)
      or not exists(select from tua_private.fat_sync s cross join jsonb_array_elements(s.contracts) c where c->>'id'=args->>'contrato') then raise sqlstate 'PT404'; end if;
    insert into tua_private.fat_links(external_id,unit_id) values((args->>'contrato')::bigint,unit) on conflict do nothing;
    if not exists(select from tua_private.fat_links b where b.external_id=(args->>'contrato')::bigint and b.unit_id=unit) then raise sqlstate 'PT409'; end if;
    return '{"ok":true}';
  end if;
  if op='conexoes' then
    return (select jsonb_build_object('testado',max(h.checked),'recibo',(select max(job.finished) from tua_private.fat_jobs job where job.result->>'situacao'<>'expirado' and exists(select from tua_private.carteira_visible_units(actor,false) u where u->>'id'=job.unit_id::text and u->>'scopeId'=job.scope_id::text)))
      from tua_private.fat_health h where tua_private.carteira_allowed(actor,h.scope_id,'read'));
  end if;
  if op='fila' then
    with visible as (select h as u from tua_private.carteira_visible_units(actor,false) h),
    latest as (select distinct on (unit_id,scope_id,external_id,kind) unit_id,scope_id,external_id,kind,
      jsonb_build_object('id',id,'tipo',kind,'criado',created,'concluido',finished,'resultado',result,
      'evidencias',context->'evidencias','variacaoCentavos',context->'variacaoCentavos',
      'revisado',reviewed_at,'tentativas',attempts,'reservado',expires>now()) as job
      from tua_private.fat_jobs order by unit_id,scope_id,external_id,kind,created desc,id)
    select jsonb_build_object('atualizado',s.captured,'itens',coalesce((
      select jsonb_agg(c || jsonb_build_object('unidade',b.unit_id,'pedidos',coalesce((
        select jsonb_object_agg(l.kind,l.job) from latest l where l.unit_id=b.unit_id and l.external_id=b.external_id and l.scope_id=(u->>'scopeId')::uuid),'{}'::jsonb)))
      from jsonb_array_elements(s.contracts) c join tua_private.fat_links b on b.external_id=(c->>'id')::bigint
      join visible on b.unit_id=(u->>'id')::uuid),'[]'::jsonb)) into v from tua_private.fat_sync s;
    return coalesce(v,'{"atualizado":null,"itens":[]}');
  end if;
  unit=(args->>'unidade')::uuid; v_kind=args->>'tipo';
  select u into v from tua_private.carteira_visible_units(actor,false) u where (u->>'id')::uuid=unit;
  team=(v->>'scopeId')::uuid;
  if team is null or not (tua_private.carteira_allowed(actor,team,'edit') or tua_private.carteira_allowed(actor,team,'distribute')) then raise sqlstate 'PT403'; end if;
  if op='revisar' then
    update tua_private.fat_jobs q set reviewed_by=actor,reviewed_at=now() where id=(args->>'pedido')::uuid and unit_id=unit and scope_id=team and kind='conferencia' and finished is not null and result->>'situacao'='conferido' and reviewed_at is null
      and exists(select from tua_private.fat_links b where b.unit_id=q.unit_id and b.external_id=q.external_id);
    if not found then raise sqlstate 'PT409'; end if; return '{"ok":true}';
  end if;
  if op<>'solicitar' or v_kind is null or v_kind not in ('cadastro','conferencia') then raise sqlstate 'PT422'; end if;
  select c into entry from tua_private.fat_sync s cross join jsonb_array_elements(s.contracts) c
    join tua_private.fat_links b on b.external_id=(c->>'id')::bigint where b.unit_id=unit;
  if entry is null then raise sqlstate 'PT404'; end if;
  ctx=jsonb_build_object('empresa',entry->'empresa','contrato',entry->'numero','operadora',entry->'operadora','produto',entry->'produto','subestipulante',entry->'sub');
  if v_kind='conferencia' then
    evidence=args->'evidencias';
    if jsonb_typeof(evidence) is distinct from 'object' or not evidence ?& array['anterior','atual','mesAnterior','mesAtual','centavosAnterior','centavosAtual']
       or evidence-array['anterior','atual','mesAnterior','mesAtual','centavosAnterior','centavosAtual'] <> '{}'::jsonb
       or length(evidence->>'anterior') not between 1 and 200 or length(evidence->>'atual') not between 1 and 200
       or evidence->>'mesAnterior' !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or evidence->>'mesAtual' !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
       or evidence->>'mesAnterior'>=evidence->>'mesAtual' or evidence->>'centavosAnterior' !~ '^[0-9]{1,12}$' or evidence->>'centavosAtual' !~ '^[0-9]{1,12}$'
       or exists(select from jsonb_each(evidence) x where x.value='null'::jsonb)
       then raise sqlstate 'PT422'; end if;
    ctx=ctx||jsonb_build_object('evidencias',evidence,'variacaoCentavos',(evidence->>'centavosAtual')::bigint-(evidence->>'centavosAnterior')::bigint);
  end if;
  update tua_private.fat_jobs q set finished=now(),result='{"situacao":"expirado"}'
   where q.unit_id=unit and q.scope_id=team and q.kind=v_kind and q.external_id=(entry->>'id')::bigint
   and q.finished is null and q.attempts>=3 and q.expires<=now();
  insert into tua_private.fat_jobs(unit_id,scope_id,external_id,kind,context,creator)
    values(unit,team,(entry->>'id')::bigint,v_kind,ctx,actor)
    on conflict(unit_id,scope_id,external_id,kind) where finished is null do nothing returning * into j;
  if j.id is null then select * into j from tua_private.fat_jobs q where q.unit_id=unit and q.scope_id=team and q.external_id=(entry->>'id')::bigint and q.kind=v_kind and q.finished is null;
    if j.context is distinct from ctx then raise sqlstate 'PT409'; end if;
  end if;
  return jsonb_build_object('pedido',j.id);
end $$;
revoke all on function public.tua_faturamento(text,jsonb) from public,anon;
grant execute on function public.tua_faturamento(text,jsonb) to authenticated;

create function public.tua_fat_galt(operation text, team uuid, specialist text, job_id uuid default null,
 reservation uuid default null, payload jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j tua_private.fat_jobs; today date=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if operation='teste' then
    if not exists(select from tua_private.scopes where id=team) then raise sqlstate 'PT404'; end if;
    insert into tua_private.fat_health values(team,specialist,now()) on conflict(scope_id,kind) do update set checked=excluded.checked;
    return jsonb_build_object('ok',true,'especialidade',specialist);
  end if;
  if operation in ('consultar','reservar') then
    select q.* into j from tua_private.fat_jobs q
      join lateral tua_private.carteira_assignment(q.unit_id,today) a on a.scope_id=q.scope_id
      join tua_private.fat_links b on b.unit_id=q.unit_id and b.external_id=q.external_id
      where q.scope_id=team and q.kind=specialist and (job_id is null or q.id=job_id)
        and (job_id is not null and operation='consultar' or q.finished is null and q.attempts<3 and (q.expires is null or q.expires<=now()))
      order by q.created,q.id limit 1 for update of q skip locked;
    if j.id is null then return '{"pedido":null}'; end if;
    if operation='reservar' then
      update tua_private.fat_jobs set lease=gen_random_uuid(),expires=now()+interval '10 minutes',attempts=attempts+1 where id=j.id returning * into j;
    end if;
    return jsonb_build_object('pedido',j.id,'contexto',j.context,'resultado',j.result,'reserva',case when operation='reservar' then j.lease end);
  end if;
  if operation<>'concluir' then raise sqlstate 'PT422'; end if;
  select q.* into j from tua_private.fat_jobs q join lateral tua_private.carteira_assignment(q.unit_id,today) a on a.scope_id=q.scope_id
    join tua_private.fat_links b on b.unit_id=q.unit_id and b.external_id=q.external_id
    where q.id=job_id and q.scope_id=team and q.kind=specialist for update of q;
  if j.id is null then raise sqlstate 'PT404'; end if;
  if reservation is null or reservation is distinct from j.lease or (j.finished is null and j.expires<=now()) or (j.finished is not null and payload is distinct from j.result) then raise sqlstate 'PT409'; end if;
  if j.finished is null then update tua_private.fat_jobs set result=payload,finished=now() where id=j.id returning * into j; end if;
  return jsonb_build_object('pedido',j.id,'concluido',j.finished);
end $$;
revoke all on function public.tua_fat_galt(text,uuid,text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.tua_fat_galt(text,uuid,text,uuid,uuid,jsonb) to service_role;
commit;
