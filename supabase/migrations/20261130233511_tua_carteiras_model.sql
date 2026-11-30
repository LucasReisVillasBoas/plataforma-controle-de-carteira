begin;

-- Business data remains in the existing TUA-private schema. The only external
-- boundary is the JWT-bound RPC. Browser/database client roles get no table ACLs.
insert into tua_private.actions(code, module)
values ('read_team','portfolio'), ('distribute','portfolio'), ('handoff','portfolio'), ('audit_portfolio','portfolio');

create table tua_private.carteira_units (
  id uuid primary key default gen_random_uuid(),
  cnpj text not null check (cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  company text not null check (length(company) between 1 and 160),
  insurer text not null check (length(insurer) between 1 and 100),
  branch text not null check (length(branch) between 1 and 100),
  number text not null check (length(number) between 1 and 80),
  subsidiary text not null default '' check (length(subsidiary) <= 80),
  contract_status text not null default 'unconfirmed' check (contract_status in ('active','inactive','unconfirmed')),
  lives integer check (lives >= 0), lives_date date,
  version bigint not null default 1,
  check ((lives is null) = (lives_date is null))
);
create unique index carteira_unit_identity on tua_private.carteira_units
(cnpj, lower(insurer), lower(branch), lower(number), lower(subsidiary));

-- Each boundary starts an interval ending at the next boundary for that unit.
create table tua_private.carteira_assignments (
  unit_id uuid not null references tua_private.carteira_units,
  effective_date date not null,
  scope_id uuid not null references tua_private.scopes,
  owner_id uuid references public.tua_memberships(user_id),
  primary key(unit_id,effective_date)
);
create index carteira_assignment_scope on tua_private.carteira_assignments(scope_id,owner_id,effective_date);

create table tua_private.carteira_invoices (
  id uuid primary key default gen_random_uuid(),
  anchor_unit_id uuid not null references tua_private.carteira_units,
  scope_id uuid not null references tua_private.scopes,
  owner_id uuid not null references public.tua_memberships(user_id),
  competence date not null check(extract(day from competence)=1), due_date date, cutoff date,
  billing_key text not null default 'principal' check (billing_key=lower(trim(billing_key)) and length(billing_key) between 1 and 80),
  status text not null default 'open' check(status in
    ('open','collecting','waiting','discrepancy','checking','checked','sent','cancelled')),
  pending text not null default '' check(length(pending)<=2000),
  next_action text not null default '' check(length(next_action)<=2000),
  evidence text not null default '' check(length(evidence)<=2000),
  documents jsonb not null default '[]', contact_name text, follow_up date,
  executor_fixed boolean not null default false,
  last_contact date, sent_at timestamptz, return_date date,
  return_owner_id uuid references public.tua_memberships(user_id),
  return_scope_id uuid references tua_private.scopes,
  created_at timestamptz not null default now(),
  version bigint not null default 1,
  unique(id,competence,billing_key),
  check((sent_at is not null) = (status='sent')),
  check((return_date is null) = (return_owner_id is null)),
  check((return_date is null) = (return_scope_id is null))
);
create index carteira_invoice_queue on tua_private.carteira_invoices(scope_id,status,due_date);
create table tua_private.carteira_invoice_units (
  invoice_id uuid not null,
  unit_id uuid not null references tua_private.carteira_units,
  competence date not null,
  billing_key text not null default 'principal',
  primary key(invoice_id,unit_id), unique(unit_id,competence,billing_key),
  foreign key(invoice_id,competence,billing_key) references tua_private.carteira_invoices(id,competence,billing_key)
);
create table tua_private.carteira_history (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  actor_id uuid not null references public.tua_memberships(user_id), operation text not null,
  unit_id uuid references tua_private.carteira_units, invoice_id uuid references tua_private.carteira_invoices,
  from_scope_id uuid references tua_private.scopes, to_scope_id uuid references tua_private.scopes,
  from_owner_id uuid references public.tua_memberships(user_id), to_owner_id uuid references public.tua_memberships(user_id),
  reason text not null default '' check(length(reason)<=2000),
  changes jsonb,
  effective_date date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  check(num_nonnulls(unit_id,invoice_id)>0)
);
create index carteira_history_unit on tua_private.carteira_history(unit_id,id desc);
create index carteira_history_invoice on tua_private.carteira_history(invoice_id,id desc);
create index carteira_history_from on tua_private.carteira_history(from_scope_id,id desc);
create index carteira_history_to on tua_private.carteira_history(to_scope_id,id desc);

alter table tua_private.carteira_units enable row level security;
alter table tua_private.carteira_assignments enable row level security;
alter table tua_private.carteira_invoices enable row level security;
alter table tua_private.carteira_invoice_units enable row level security;
alter table tua_private.carteira_history enable row level security;
revoke all on tua_private.carteira_units,tua_private.carteira_assignments,tua_private.carteira_invoices,
  tua_private.carteira_invoice_units,tua_private.carteira_history from public,anon,authenticated;

create function tua_private.carteira_today() returns date language sql stable set search_path='' as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
create function tua_private.carteira_assignment(p_unit uuid,p_date date)
returns setof tua_private.carteira_assignments language sql stable set search_path='' as $$
  select a.* from tua_private.carteira_assignments a where a.unit_id=p_unit and a.effective_date<=p_date
  order by a.effective_date desc limit 1
$$;
create function tua_private.carteira_eligible(person uuid,scope uuid) returns boolean
language sql stable set search_path='' as $$
  select tua_private.business_allowed(person,scope,'read') and tua_private.business_allowed(person,scope,'edit')
$$;
create function tua_private.carteira_invoice_assignment(p_invoice uuid,p_date date)
returns table(scope_id uuid,owner_id uuid) language sql stable set search_path='' as $$
  select coalesce(latest.scope_id,i.scope_id),coalesce(latest.owner_id,i.owner_id)
  from tua_private.carteira_invoices i
  left join lateral (
    -- A single transfer of part of a grouped bill must never reassign the sender.
    -- Search the boundaries since opening, taking the most recent unanimous team/owner.
    select candidate.scope_id,candidate.owner_id from (
    select dates.day,1 as consensus,0::bigint event_id,
      (array_agg(a.scope_id))[1] scope_id,(array_agg(a.owner_id))[1] owner_id
    from (
      -- Opening already chose a holder using the competence date. Later
      -- schedules affect an existing invoice only when their date arrives.
      select h.effective_date as day from tua_private.carteira_invoice_units link
      join tua_private.carteira_assignments h on h.unit_id=link.unit_id
      where link.invoice_id=i.id and h.effective_date > greatest((i.created_at at time zone 'America/Sao_Paulo')::date,i.competence)
    ) dates
    join tua_private.carteira_invoice_units l on l.invoice_id=i.id
    left join lateral tua_private.carteira_assignment(l.unit_id,dates.day) a on true
    where i.status='open' and not i.executor_fixed and dates.day<=p_date
    group by dates.day
    having count(a.owner_id)=count(*) and count(distinct (a.scope_id,a.owner_id))=1
    union all
    -- Record the last agreed sender if multiple split decisions occur on the
    -- same effective date and the daily contractual boundary is superseded.
    select h.effective_date,0,h.id,h.to_scope_id,h.to_owner_id
      from tua_private.carteira_history h where i.status='open' and not i.executor_fixed and h.invoice_id=i.id
      and h.operation in ('invoice.distributed','invoice.group_preserved')
      and h.effective_date<=p_date and h.to_scope_id is not null and h.to_owner_id is not null
    ) candidate
    order by candidate.day desc,candidate.consensus,candidate.event_id desc limit 1
  ) latest on true
  where i.id=p_invoice
$$;

-- Multiple effective sources (profile and direct grant) collapse into one scope.
create function tua_private.carteira_scopes(actor uuid) returns table(id uuid,name text,actions text[])
language sql stable set search_path='' as $$
  select s.id,s.name,array_agg(distinct e.action order by e.action)
  from tua_private.scopes s join tua_private.effective e on e.scope_id=s.id
  join tua_private.actions a on a.code=e.action join tua_private.modules m on m.code=a.module and m.enabled
  where e.user_id=actor and m.code='portfolio' and tua_private.is_active(actor)
  group by s.id
$$;

create function tua_private.carteira_visible_units(actor uuid,for_export boolean)
returns setof jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',u.id,'scopeId',s.id,'ownerId',a.owner_id,'ownerName',d.name,
    'cnpj',u.cnpj,'company',u.company,'insurer',u.insurer,'branch',u.branch,'number',u.number,
    'subsidiary',u.subsidiary,'contractStatus',u.contract_status,'lives',u.lives,'livesDate',u.lives_date,'version',u.version,
    'needsOwner',not tua_private.carteira_eligible(a.owner_id,s.id),
    'scheduled',coalesce((select jsonb_agg(jsonb_build_object('effectiveDate',h.effective_date,
        'ownerId',case when h.scope_id=s.id or tua_private.business_allowed(actor,h.scope_id,'distribute') then h.owner_id end,
        'scopeId',case when h.scope_id=s.id or tua_private.business_allowed(actor,h.scope_id,'distribute') then h.scope_id end)
        order by h.effective_date) from tua_private.carteira_assignments h
        where h.unit_id=u.id and h.effective_date>tua_private.carteira_today()),'[]'))
  from tua_private.carteira_units u
  cross join lateral tua_private.carteira_assignment(u.id,tua_private.carteira_today()) a
  join tua_private.carteira_scopes(actor) s on s.id=a.scope_id
  left join tua_private.directory d on d.id=a.owner_id
  where 'read'=any(s.actions) and (a.owner_id=actor or s.actions && array['distribute','read_team'])
    and (not for_export or 'export'=any(s.actions))
  order by u.company,u.number,u.subsidiary,u.id
$$;


create function tua_private.carteira_visible_invoices(actor uuid)
returns setof jsonb language sql stable set search_path='' as $$
  with seats as materialized (select * from tua_private.carteira_scopes(actor)),
  visible as (
    select i.*,e.owner_id as executor,e.scope_id as team,
      coalesce('read'=any(s.actions) and
        (e.owner_id=actor or s.actions && array['distribute','handoff','read_team']),false) as full_access
    from tua_private.carteira_invoices i
    cross join lateral tua_private.carteira_invoice_assignment(i.id,tua_private.carteira_today()) e
    left join seats s on s.id=e.scope_id
  )
  select jsonb_build_object(
    'id',i.id,'unitIds',refs.ids,'references',refs.items,'ownerId',i.executor,'ownerName',d.name,
    'scopeId',case when i.full_access then i.team else refs.visible_scope end,
    'competence',i.competence,'billingKey',i.billing_key,'status',i.status,'dueDate',i.due_date,'sendBy',i.due_date-10,
    'summaryOnly',not i.full_access,
    'needsOwner',i.full_access and not tua_private.carteira_eligible(i.executor,i.team),
    'cutoff',case when i.full_access then i.cutoff end,
    'pending',case when i.full_access then i.pending end,
    'nextAction',case when i.full_access then i.next_action end,
    'evidence',case when i.full_access then i.evidence end,
    'documents',case when i.full_access then i.documents end,
    'contactName',case when i.full_access then i.contact_name end,'followUp',case when i.full_access then i.follow_up end,
    'lastContact',case when i.full_access then i.last_contact end,'sentAt',i.sent_at,
    'version',i.version,'returnDate',case when i.full_access then i.return_date end,
    'returnOwnerId',case when i.full_access then i.return_owner_id end,
    'returnScopeId',case when i.full_access then i.return_scope_id end)
  from visible i left join tua_private.directory d on d.id=i.executor
  cross join lateral (
    select jsonb_agg(u.id order by u.id) ids,
      jsonb_agg(jsonb_build_object('id',u.id,'company',u.company,'number',u.number,'subsidiary',u.subsidiary)
        order by u.company,u.number,u.subsidiary,u.id) items,
      (array_agg(a.scope_id order by a.scope_id))[1] visible_scope
    from tua_private.carteira_invoice_units l join tua_private.carteira_units u on u.id=l.unit_id
    cross join lateral tua_private.carteira_assignment(u.id,tua_private.carteira_today()) a
    left join seats s on s.id=a.scope_id
    where l.invoice_id=i.id and (i.full_access or
      ('read'=any(s.actions) and (actor=a.owner_id or s.actions && array['distribute','read_team'])))
  ) refs
  where refs.ids is not null
  order by i.due_date nulls last,i.competence,i.id
$$;

create function tua_private.carteira_events(actor uuid,before_id bigint,p_unit uuid,p_invoice uuid,page_size int)
returns setof jsonb
language sql stable set search_path='' as $$
  with scopes as materialized (select * from tua_private.carteira_scopes(actor)),
  events as (
    select h.*,('audit_portfolio'=any(fs.actions)) from_audit,
      ('audit_portfolio'=any(ts.actions)) to_audit
    from tua_private.carteira_history h
    left join scopes fs on fs.id=h.from_scope_id left join scopes ts on ts.id=h.to_scope_id
    where (before_id is null or h.id<before_id) and (p_unit is null or h.unit_id=p_unit)
      and (p_invoice is null or h.invoice_id=p_invoice) and
      ('audit_portfolio'=any(fs.actions) or 'audit_portfolio'=any(ts.actions)
       or (actor=h.from_owner_id and 'read'=any(fs.actions))
       or (actor=h.to_owner_id and 'read'=any(ts.actions)))
    order by h.id desc limit page_size
  )
  select jsonb_build_object('id',h.id,'at',h.at,'operation',h.operation,
        'reason',case when (h.from_scope_id is null or h.from_audit) and
          (h.to_scope_id is null or h.to_audit) then h.reason else '' end,'unitId',h.unit_id,'invoiceId',h.invoice_id,
        'itemLabel',coalesce((select concat_ws(' · ',u.company,u.number,nullif(u.subsidiary,'')) from tua_private.carteira_units u where u.id=h.unit_id),
          (select concat_ws(' · ',to_char(i.competence,'MM/YYYY'),i.billing_key) from tua_private.carteira_invoices i where i.id=h.invoice_id)),
        'effectiveDate',h.effective_date,
        'changes',case when (h.from_scope_id is null or h.from_audit) and
          (h.to_scope_id is null or h.to_audit) then h.changes end,
        'actorId',case when h.from_audit or h.to_audit then h.actor_id end,
        'actorName',case when h.from_audit or h.to_audit then who.name end,
        'fromScopeId',case when h.from_audit or actor=h.from_owner_id then h.from_scope_id end,
        'toScopeId',case when h.to_audit or actor=h.to_owner_id then h.to_scope_id end,
        'fromOwnerName',case when h.from_audit or actor=h.from_owner_id then orig.name end,
        'toOwnerName',case when h.to_audit or actor=h.to_owner_id then dest.name end,
        'fromOwnerId',case when h.from_audit or actor=h.from_owner_id then h.from_owner_id end,
        'toOwnerId',case when h.to_audit or actor=h.to_owner_id then h.to_owner_id end)
       from events h
       left join tua_private.directory who on who.id=h.actor_id
       left join tua_private.directory orig on orig.id=h.from_owner_id
       left join tua_private.directory dest on dest.id=h.to_owner_id order by h.id desc
$$;

create function tua_private.carteira_workspace(actor uuid) returns jsonb
language sql stable set search_path='' as $$
  with scopes as materialized (select * from tua_private.carteira_scopes(actor))
  select jsonb_build_object(
    'units',coalesce((select jsonb_agg(row) from tua_private.carteira_visible_units(actor,false) row),'[]'),
    'invoices',coalesce((select jsonb_agg(row) from tua_private.carteira_visible_invoices(actor) row),'[]'),
    'scopes',coalesce((select jsonb_agg(to_jsonb(s) order by s.name,s.id) from scopes s),'[]'),
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'scopeId',s.id)
        order by d.name,d.id,s.id)
      from scopes s join tua_private.directory d on
        (('read'=any(s.actions) and s.actions && array['distribute','handoff']) or d.id=actor)
        and tua_private.carteira_eligible(d.id,s.id)),'[]'),
    'history',coalesce((select jsonb_agg(row order by (row->>'id')::bigint desc)
      from tua_private.carteira_events(actor,null,null,null,500) row),'[]'))
$$;


-- The import accepts a small, explicit register of normalized business fields.
-- No workbook, original row, user-supplied column name or portal credential is kept.
create function tua_private.carteira_import(actor uuid,op text,args jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  scope uuid=(args->>'scopeId')::uuid;
  row_data jsonb; rows jsonb=args->'rows'; ready jsonb='[]'; issues jsonb='[]';
  seen text[]='{}'; key text; label text; problem text;
  row_number integer=0; unit_id uuid; person uuid; lives_value integer; snapshot date;
  tax_id text; company_name text; carrier text; line text; contract_ref text; sub_ref text;
  token text; today date=tua_private.carteira_today();
begin
  if not tua_private.business_allowed(actor,scope,'read') or not tua_private.business_allowed(actor,scope,'distribute') then
    raise sqlstate 'PT403' using message='Distribuição não autorizada nesta equipe'; end if;
  if (args - array['scopeId','rows','requestId','token'])<>'{}'::jsonb or
    jsonb_typeof(rows) is distinct from 'array' then
    raise sqlstate 'PT422' using message='Lote inválido'; end if;
  if jsonb_array_length(rows) not between 1 and 1000 then
    raise sqlstate 'PT422' using message='Envie entre 1 e 1.000 unidades por lote'; end if;

  for row_data in select value from jsonb_array_elements(rows) loop
    row_number=row_number+1;
    label='Linha '||row_number||': ';
    if jsonb_typeof(row_data)<>'object' or
      (row_data-array['cnpj','company','insurer','branch','number','subsidiary','ownerId','lives','livesDate','contractStatus'])<>'{}'::jsonb then
      issues=issues||to_jsonb(label||'use apenas as colunas do modelo.'); continue; end if;
    tax_id=upper(regexp_replace(trim(row_data->>'cnpj'),'[./ -]','','g'));
    company_name=regexp_replace(trim(row_data->>'company'),'[[:space:]]+',' ','g');
    carrier=regexp_replace(trim(row_data->>'insurer'),'[[:space:]]+',' ','g');
    line=regexp_replace(trim(row_data->>'branch'),'[[:space:]]+',' ','g');
    contract_ref=trim(row_data->>'number');
    sub_ref=coalesce(trim(row_data->>'subsidiary'),'');
    person=null; lives_value=null; snapshot=null; problem=null;

    if exists(select from jsonb_each(row_data) e where e.key in
        ('cnpj','company','insurer','branch','number','subsidiary') and jsonb_typeof(e.value) not in ('string','null'))
      or coalesce(tax_id,'') !~ '^[A-Z0-9]{12}[0-9]{2}$' then
      problem='confira a identificação textual e o CNPJ completo.';
    elsif length(coalesce(company_name,'')) not between 1 and 160
      or length(coalesce(carrier,'')) not between 1 and 100 or length(coalesce(line,'')) not between 1 and 100
      or length(coalesce(contract_ref,'')) not between 1 and 80 or length(sub_ref)>80
      or concat(contract_ref,sub_ref) ~ '[[:cntrl:]]' then
      problem='confira empresa, seguradora, ramo, contrato e filial.';
    elsif coalesce(nullif(row_data->>'contractStatus',''),'unconfirmed') not in ('active','inactive','unconfirmed') then
      problem='situação do contrato desconhecida.';
    elsif nullif(row_data->>'ownerId','') is not null then
      if row_data->>'ownerId' !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
        problem='responsável inválida.';
      else
        person=(row_data->>'ownerId')::uuid;
        if not tua_private.carteira_eligible(person,scope) then
          problem='responsável sem permissão ativa para operar nesta equipe.'; end if;
      end if;
    end if;
    if problem is null and (nullif(row_data->>'lives','') is not null or nullif(row_data->>'livesDate','') is not null) then
      if coalesce(row_data->>'lives','') !~ '^[0-9]{1,9}$' or coalesce(row_data->>'livesDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        problem='informe vidas e data da fotografia juntas.';
      else
        begin
          lives_value=(row_data->>'lives')::integer; snapshot=(row_data->>'livesDate')::date;
          if snapshot>today then problem='a fotografia de vidas precisa ter ocorrido.'; end if;
        exception when datetime_field_overflow or invalid_datetime_format then
          problem='data da fotografia inválida.';
        end;
      end if;
    end if;
    if problem is null then
      key=jsonb_build_array(tax_id,lower(carrier),lower(line),lower(contract_ref),lower(sub_ref))::text;
      if key=any(seen) or exists(select from tua_private.carteira_units u where
        u.cnpj=tax_id and lower(u.insurer)=lower(carrier) and lower(u.branch)=lower(line)
        and lower(u.number)=lower(contract_ref) and lower(u.subsidiary)=lower(sub_ref)) then
        problem='identidade da unidade já utilizada. Revise contrato e filial.';
      else seen=array_append(seen,key); end if;
    end if;
    if problem is not null then issues=issues||to_jsonb(label||problem); continue; end if;
    ready=ready||jsonb_build_array(jsonb_build_object('cnpj',tax_id,'company',company_name,'insurer',carrier,
      'branch',line,'number',contract_ref,'subsidiary',sub_ref,'ownerId',person,'lives',lives_value,'livesDate',snapshot,
      'contractStatus',coalesce(nullif(row_data->>'contractStatus',''),'unconfirmed')));
  end loop;
  token=encode(sha256(convert_to(jsonb_build_array(actor,scope,today,ready,issues)::text,'UTF8')),'hex');
  if op='import.preview' then
    return jsonb_build_object('count',jsonb_array_length(ready),'issues',issues,'token',token); end if;
  if args->>'token' is distinct from token or jsonb_array_length(issues)>0 then
    raise sqlstate 'PT409' using message='Revise a prévia e resolva todas as pendências'; end if;
  for row_data in select value from jsonb_array_elements(ready) loop
    insert into tua_private.carteira_units(cnpj,company,insurer,branch,number,subsidiary,lives,lives_date,contract_status)
      values(row_data->>'cnpj',row_data->>'company',row_data->>'insurer',row_data->>'branch',row_data->>'number',
        row_data->>'subsidiary',(row_data->>'lives')::integer,(row_data->>'livesDate')::date,
        row_data->>'contractStatus') returning id into unit_id;
    person=(row_data->>'ownerId')::uuid;
    insert into tua_private.carteira_assignments(unit_id,effective_date,scope_id,owner_id)
      values(unit_id,today,scope,person);
    insert into tua_private.carteira_history(actor_id,operation,unit_id,to_scope_id,to_owner_id,reason)
      values(actor,'import.apply',unit_id,scope,person,'Cadastro de unidade conferido na importação.');
  end loop;
  return jsonb_build_object('count',jsonb_array_length(ready),'issues','[]'::jsonb,'token',token);
end
$$;

-- Administrative corrections are versioned. The original imported and later
-- values remain recoverable in the event trail, including a genuine zero lives.
create function tua_private.carteira_update_unit(actor uuid,args jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  unit uuid=(args->>'id')::uuid;
  rec tua_private.carteira_units%rowtype; team uuid; holder uuid;
  old_values jsonb; new_values jsonb; status_value text;
  lives_value integer; snapshot date; explanation text=trim(args->>'reason');
begin
  select a.scope_id,a.owner_id into team,holder
    from tua_private.carteira_assignment(unit,tua_private.carteira_today()) a;
  if not tua_private.business_allowed(actor,team,'read') or
    not tua_private.business_allowed(actor,team,'distribute') then
    raise sqlstate 'PT403' using message='Alteração cadastral fora da equipe'; end if;
  select * into strict rec from tua_private.carteira_units u where u.id=unit for update;
  if rec.version is distinct from (args->>'version')::bigint then
    raise sqlstate 'PT409' using message='Unidade alterada; confira o cadastro atual'; end if;
  if not (args ?| array['contractStatus','lives','livesDate']) or length(coalesce(explanation,'')) not between 1 and 500
    or (args ? 'lives')<>(args ? 'livesDate') then
    raise sqlstate 'PT422' using message='Informe alteração, motivo e fotografia completa'; end if;
  status_value=case when args ? 'contractStatus' then args->>'contractStatus' else rec.contract_status end;
  if status_value is null or status_value not in ('active','inactive','unconfirmed') then
    raise sqlstate 'PT422' using message='Situação inválida'; end if;
  lives_value=rec.lives; snapshot=rec.lives_date;
  if args ? 'lives' then
    if ((args->>'lives') is null)<>((args->>'livesDate') is null) or
      (args->>'lives') !~ '^[0-9]{1,9}$' or (args->>'livesDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise sqlstate 'PT422' using message='Vidas e data da fotografia inválidas'; end if;
    lives_value=(args->>'lives')::integer; snapshot=(args->>'livesDate')::date;
    if snapshot>tua_private.carteira_today() then
      raise sqlstate 'PT422' using message='A fotografia de vidas precisa ter ocorrido'; end if;
  end if;
  old_values=jsonb_build_object('contractStatus',rec.contract_status,'lives',rec.lives,'livesDate',rec.lives_date);
  new_values=jsonb_build_object('contractStatus',status_value,'lives',lives_value,'livesDate',snapshot);
  if old_values=new_values then raise sqlstate 'PT422' using message='Cadastro sem alteração'; end if;
  update tua_private.carteira_units set contract_status=status_value,lives=lives_value,lives_date=snapshot,
    version=version+1 where id=unit;
  insert into tua_private.carteira_history(actor_id,operation,unit_id,from_scope_id,to_scope_id,
    from_owner_id,to_owner_id,reason,changes)
    values(actor,'unit.update',unit,team,team,holder,holder,explanation,
      jsonb_build_object('before',old_values,'after',new_values));
  return jsonb_build_object('id',unit);
end
$$;

create function tua_private.carteira_read(actor uuid,op text,args jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare page_size int; history jsonb;
begin
  if not tua_private.is_active(actor) then raise sqlstate 'PT403' using message='Vínculo inativo'; end if;
  if op='workspace' then return tua_private.carteira_workspace(actor); end if;
  if op='unit.update' then return tua_private.carteira_update_unit(actor,args); end if;
  if op='history.list' then
    page_size=coalesce((args->>'limit')::int,50);
    if page_size not between 1 and 100 or coalesce((args->>'beforeId')::bigint,1)<1 then
      raise sqlstate 'PT422' using message='Página inválida'; end if;
    select coalesce(jsonb_agg(e order by (e->>'id')::bigint desc),'[]') into history
      from tua_private.carteira_events(actor,(args->>'beforeId')::bigint,
        (args->>'unitId')::uuid,(args->>'invoiceId')::uuid,page_size+1) e;
    if jsonb_array_length(history)>page_size then
      return jsonb_build_object('items',history-page_size,'nextCursor',history->(page_size-1)->'id'); end if;
    return jsonb_build_object('items',history,'nextCursor',null);
  end if;
  if op='export' then
    if not exists(select from tua_private.carteira_scopes(actor) s where s.actions @> array['read','export']) then
      raise sqlstate 'PT403' using message='Exportação não autorizada'; end if;
    return coalesce((select jsonb_agg(row) from tua_private.carteira_visible_units(actor,true) row),'[]');
  end if;
  if op in ('import.preview','import.apply') then return tua_private.carteira_import(actor,op,args); end if;
  raise sqlstate 'PT422' using message='Operação inválida';
end
$$;

revoke all on function
  tua_private.carteira_today(), tua_private.carteira_assignment(uuid,date),
  tua_private.carteira_eligible(uuid,uuid), tua_private.carteira_invoice_assignment(uuid,date),
  tua_private.carteira_scopes(uuid), tua_private.carteira_visible_units(uuid,boolean),
  tua_private.carteira_visible_invoices(uuid), tua_private.carteira_events(uuid,bigint,uuid,uuid,integer),
  tua_private.carteira_workspace(uuid),
  tua_private.carteira_import(uuid,text,jsonb), tua_private.carteira_update_unit(uuid,jsonb),
  tua_private.carteira_read(uuid,text,jsonb)
  from public, anon, authenticated;
commit;
