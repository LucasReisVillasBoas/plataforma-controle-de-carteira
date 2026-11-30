begin;

-- Receipts contain a fingerprint and a mutation acknowledgement. Operational
-- rows and spreadsheets never need to be duplicated in a retry log.
create table tua_private.carteira_receipts (
  actor_id uuid not null references public.tua_memberships(user_id),
  request_id uuid not null,
  fingerprint bytea not null,
  receipt jsonb not null,
  primary key (actor_id,request_id)
);
alter table tua_private.carteira_receipts enable row level security;
revoke all on tua_private.carteira_receipts from public, anon, authenticated;

create table tua_private.carteira_cases (
  id uuid primary key default gen_random_uuid(),
  scope_id uuid not null references tua_private.scopes,
  unit_id uuid references tua_private.carteira_units,
  invoice_id uuid references tua_private.carteira_invoices,
  assignee_id uuid references public.tua_memberships(user_id),
  author_id uuid not null references public.tua_memberships(user_id),
  reason text not null check (length(trim(reason)) between 1 and 1000),
  status text not null default 'open' check(status in ('open','fulfilled','withdrawn','declined','superseded')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.tua_memberships(user_id),
  resolution text check (length(resolution)<=1000),
  check(num_nonnulls(unit_id,invoice_id)=1)
);
create unique index carteira_case_unit_open on tua_private.carteira_cases(unit_id) where status='open';
create unique index carteira_case_invoice_open on tua_private.carteira_cases(invoice_id) where status='open';
create index carteira_case_inbox on tua_private.carteira_cases(scope_id,status,created_at desc);
alter table tua_private.carteira_cases enable row level security;
revoke all on tua_private.carteira_cases from public,anon,authenticated;

-- Scheduled assignments become effective at the local date boundary, including
-- when nobody has reopened the portal. The same predicate drives reads and the
-- release of the unique open slot when a new request arrives.
create function tua_private.carteira_case_obsolete(r tua_private.carteira_cases) returns boolean
language sql stable set search_path='' as $$
  select case when r.unit_id is not null then exists(
    select from tua_private.carteira_assignment(r.unit_id,tua_private.carteira_today()) a
    where (a.scope_id,a.owner_id) is distinct from (r.scope_id,r.assignee_id))
  else exists(
    select from tua_private.carteira_invoices i
    cross join lateral tua_private.carteira_invoice_assignment(i.id,tua_private.carteira_today()) a
    where i.id=r.invoice_id and (i.status in ('sent','cancelled')
      or (a.scope_id,a.owner_id) is distinct from (r.scope_id,r.assignee_id))) end
$$;
revoke all on function tua_private.carteira_case_obsolete(tua_private.carteira_cases) from public,anon,authenticated;

create function tua_private.carteira_case(actor uuid,op text,args jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  today date := tua_private.carteira_today();
  row tua_private.carteira_cases%rowtype;
  scope uuid;
  assignee uuid;
  cap text;
  explanation text := nullif(trim(args->>'reason'),'');
  unit uuid := (args->>'unitId')::uuid;
  inv uuid := (args->>'invoiceId')::uuid;
begin
  if op='request.list' then
    return (select coalesce(jsonb_agg(item order by at desc),'[]') from (
      select r.created_at at,jsonb_build_object('id',r.id,'unitId',r.unit_id,'invoiceId',r.invoice_id,
        'scopeId',r.scope_id,'status',case when r.status='open' and tua_private.carteira_case_obsolete(r) then 'superseded' else r.status end,'reason',r.reason,'resolution',r.resolution,
        'createdAt',r.created_at,'closedAt',r.closed_at,'mine',r.author_id=actor,'author',a.name,'reviewer',d.name,
        'canReview',tua_private.business_allowed(actor,r.scope_id,case when r.unit_id is null then 'handoff' else 'distribute' end)) item
      from tua_private.carteira_cases r
      join tua_private.directory a on a.id=r.author_id
      left join tua_private.directory d on d.id=r.closed_by
      where tua_private.business_allowed(actor,r.scope_id,'read') and
        (r.author_id=actor or tua_private.business_allowed(actor,r.scope_id,case when r.unit_id is null then 'handoff' else 'distribute' end))
        and (r.status='open' or r.closed_at>=now()-interval '90 days')
    ) visible);
  end if;
  if op='request.create' then
    if num_nonnulls(unit,inv)<>1 or explanation is null or length(explanation)>1000 then
      raise sqlstate 'PT422' using message='Informe um item e um motivo'; end if;
    if unit is not null then
      select a.scope_id,a.owner_id into scope,assignee from tua_private.carteira_assignment(unit,today) a;
      cap := 'distribute';
    else
      select a.scope_id,a.owner_id into scope,assignee from tua_private.carteira_invoice_assignment(inv,today) a
        join tua_private.carteira_invoices i on i.id=inv and i.status not in ('sent','cancelled');
      cap := 'handoff';
    end if;
    if scope is null or not tua_private.business_allowed(actor,scope,'read') or
      (assignee is distinct from actor and not tua_private.business_allowed(actor,scope,cap)) then
      raise sqlstate 'PT403' using message='Item indisponível'; end if;
    update tua_private.carteira_cases r set status='superseded',closed_at=now(),resolution='Responsabilidade ou situação da fatura alterada.'
      where r.status='open' and (r.unit_id=unit or r.invoice_id=inv) and tua_private.carteira_case_obsolete(r);
    insert into tua_private.carteira_cases(scope_id,unit_id,invoice_id,assignee_id,author_id,reason)
    values(scope,unit,inv,assignee,actor,explanation) returning * into row;
  else
    select * into row from tua_private.carteira_cases where id=(args->>'caseId')::uuid for update;
    if not found or not tua_private.business_allowed(actor,row.scope_id,'read') then
      raise sqlstate 'PT403' using message='Solicitação indisponível'; end if;
    cap := case when row.unit_id is not null then 'distribute' else 'handoff' end;
    if not tua_private.business_allowed(actor,row.scope_id,cap)
       and not (op='request.close' and row.author_id=actor) then raise sqlstate 'PT403'; end if;
    if row.status<>'open' or tua_private.carteira_case_obsolete(row) then raise sqlstate 'PT409' using message='Solicitação já encerrada'; end if;
    if op='request.close' then
      if explanation is null or length(explanation)>1000 then raise sqlstate 'PT422'; end if;
      row.status := case when row.author_id=actor then 'withdrawn' else 'declined' end;
    elsif (op='invoice.handoff' and row.invoice_id=(args->>'id')::uuid)
       or (op='distribution.apply' and jsonb_build_array(row.unit_id)=args->'unitIds') then
      row.status := 'fulfilled';
    else raise sqlstate 'PT422' using message='O item da solicitação mudou'; end if;
    update tua_private.carteira_cases set status=row.status,closed_at=now(),closed_by=actor,
      resolution=left(explanation,1000) where id=row.id;
  end if;
  return jsonb_build_object('id',row.id);
end $$;
revoke all on function tua_private.carteira_case(uuid,text,jsonb) from public,anon,authenticated;

create function public.tua_carteiras(p_op text,p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  allowed text[];
  mutation boolean;
  command_id uuid;
  fingerprint bytea;
  previous tua_private.carteira_receipts%rowtype;
  result jsonb;
begin
  if actor is null or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    then raise sqlstate 'PT401' using message='Sessão obrigatória'; end if;
  if jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>1310720
    then raise sqlstate 'PT422' using message='Parâmetros inválidos'; end if;
  case p_op
    when 'history.list' then allowed := array['beforeId','unitId','invoiceId','limit'];
    when 'unit.update' then allowed := array['id','version','reason','contractStatus','lives','livesDate'];
    when 'request.create' then allowed := array['unitId','invoiceId','reason'];
    when 'request.close' then allowed := array['caseId','reason'];
    when 'workspace','export','request.list' then allowed := '{}'::text[];
    when 'import.preview','import.apply' then allowed := array['scopeId','rows','token'];
    when 'distribution.preview','distribution.apply' then allowed := array['scopeId','unitIds','ownerId','effectiveDate','reason','token'];
    when 'invoice.create' then allowed := array['unitIds','competence','dueDate','cutoff','billingKey'];
    when 'invoice.update' then allowed := array['id','version','status','pending','nextAction','lastContact','evidence','cutoff','dueDate','documents','contactName','followUp','sentAt'];
    when 'invoice.handoff' then allowed := array['id','version','ownerId','reason','returnDate','scopeId'];
    else raise sqlstate 'PT422' using message='Operação desconhecida';
  end case;
  if p_op in ('distribution.apply','invoice.handoff') then allowed := array_append(allowed,'caseId'); end if;
  mutation := p_op in ('unit.update','request.create','request.close','import.apply','distribution.apply','invoice.create','invoice.update','invoice.handoff');
  if mutation then
    allowed := array_append(allowed,'requestId');
    -- Same transaction lock as changes to membership, profiles and scopes.
    perform pg_advisory_xact_lock(81470911);
  end if;
  if not tua_private.is_active(actor) then raise sqlstate 'PT403' using message='Vínculo inativo'; end if;
  if (p_args - allowed) <> '{}'::jsonb then raise sqlstate 'PT422' using message='Campo desconhecido'; end if;
  if mutation then
    command_id := (p_args->>'requestId')::uuid;
    if command_id is null then raise sqlstate 'PT422' using message='Identificador obrigatório'; end if;
    fingerprint := sha256(convert_to(jsonb_build_array(p_op,p_args)::text,'UTF8'));
    select r.* into previous from tua_private.carteira_receipts r
      where r.actor_id=actor and r.request_id=command_id;
    if found then
      if previous.fingerprint<>fingerprint then raise sqlstate 'PT409' using message='Identificador em uso'; end if;
      return previous.receipt;
    end if;
  end if;
  if p_op in ('distribution.apply','invoice.handoff') and p_args ? 'caseId' then
    perform tua_private.carteira_case(actor,p_op,p_args);
  end if;
  if p_op in ('request.create','request.close','request.list') then
    result := tua_private.carteira_case(actor,p_op,p_args);
  elsif p_op in ('unit.update','history.list','workspace','export','import.preview','import.apply') then
    result := tua_private.carteira_read(actor,p_op,p_args);
  else
    result := tua_private.carteira_flow(actor,p_op,p_args - 'caseId');
    if p_op in ('invoice.update','invoice.handoff','distribution.apply') then
      update tua_private.carteira_cases r set status='superseded',closed_at=now(),closed_by=actor,
        resolution='Responsabilidade ou situação da fatura alterada.'
        where r.status='open' and (
          (p_op<>'distribution.apply' and r.invoice_id=(p_args->>'id')::uuid) or
          (p_op='distribution.apply' and (p_args->'unitIds' ? r.unit_id::text or exists(
            select from tua_private.carteira_invoice_units l where l.invoice_id=r.invoice_id and p_args->'unitIds' ? l.unit_id::text))))
          and tua_private.carteira_case_obsolete(r);
    end if;
  end if;
  if mutation then
    -- A retry acknowledges the existing command, even after a scoped grant
    -- changes. Return no snapshot that could expose data after revocation.
    result := jsonb_strip_nulls(jsonb_build_object('ok',true,'id',result->'id','count',result->'count'));
    insert into tua_private.carteira_receipts values(actor,command_id,fingerprint,result);
  end if;
  return result;
end $$;
revoke all on function public.tua_carteiras(text,jsonb) from public,anon,authenticated;
grant execute on function public.tua_carteiras(text,jsonb) to authenticated;
commit;
