begin;

-- The public dispatcher takes a transaction-scoped lock for writes. This helper
-- has no authority of its own and receives the identity derived by the dispatcher.
create function tua_private.carteira_unit_ids(args jsonb)
returns uuid[] language plpgsql immutable set search_path = '' as $$
declare
  ids uuid[];
begin
  if jsonb_typeof(args->'unitIds') is distinct from 'array'
     or jsonb_array_length(args->'unitIds') not between 1 and 1000 then
    raise sqlstate 'PT422' using message='Selecione entre uma e mil unidades';
  end if;
  select array_agg(distinct value::uuid order by value::uuid) into ids
    from jsonb_array_elements_text(args->'unitIds');
  if array_position(ids,null) is not null or cardinality(ids) <> jsonb_array_length(args->'unitIds') then
    raise sqlstate 'PT422' using message='Unidades repetidas ou inválidas';
  end if;
  return ids;
end $$;

-- Calculate the prospective invoice holder at the handover date. In a
-- split group the last unanimous assignment is retained by the model's helper.
create function tua_private.carteira_distribution_invoices(
  ids uuid[], destination uuid, recipient uuid, starts date
) returns table(invoice_id uuid, version bigint, from_scope uuid, from_owner uuid,
                to_scope uuid, to_owner uuid, grouped boolean, partial_group boolean, status text)
language sql stable set search_path = '' as $$
  with affected as (
    select distinct l.invoice_id from tua_private.carteira_invoice_units l where l.unit_id=any(ids)
  )
  select i.id,i.version,previous.scope_id,previous.owner_id,
         case when i.status='open' and not i.executor_fixed and g.unanimous then destination else previous.scope_id end,
         case when i.status='open' and not i.executor_fixed and g.unanimous then recipient else previous.owner_id end,
         g.n>1, g.partial, i.status
    from affected x join tua_private.carteira_invoices i on i.id=x.invoice_id
    cross join lateral tua_private.carteira_invoice_assignment(i.id,starts) previous
    cross join lateral (
      select count(*) n, count(*) filter(where not (l.unit_id=any(ids)))>0 partial,
        bool_and(l.unit_id=any(ids) or
          (a.scope_id is not distinct from destination and a.owner_id is not distinct from recipient)) unanimous
        from tua_private.carteira_invoice_units l
        left join lateral tua_private.carteira_assignment(l.unit_id,greatest(starts,i.competence)) a on true
        where l.invoice_id=i.id
    ) g
    where i.status not in ('sent','cancelled')
$$;

-- Counts are calculated on the same effective date, independently for each
-- analyst and team. Missing lives are counted separately from zero lives.
create function tua_private.carteira_distribution_metrics(
  actor uuid, ids uuid[], destination uuid, recipient uuid, starts date, invoice_changes jsonb
) returns jsonb language sql stable set search_path='' as $$
  with selected_people as (
    select a.scope_id,a.owner_id from unnest(ids) as unit_id
      cross join lateral tua_private.carteira_assignment(unit_id,starts) a
    union select destination,recipient
  ), units_before as materialized (
    select u.*,a.scope_id,a.owner_id from tua_private.carteira_units u
      cross join lateral tua_private.carteira_assignment(u.id,starts) a
      where exists(select from selected_people p where p.scope_id=a.scope_id)
        and tua_private.business_allowed(actor,a.scope_id,'distribute')
  ), units as (
    select u.*,phase,
      case when phase='after' and u.id=any(ids) then destination else u.scope_id end team,
      case when phase='after' and u.id=any(ids) then recipient else u.owner_id end holder
      from units_before u cross join (values ('before'),('after')) t(phase)
  ), changes as (
    select * from jsonb_to_recordset(invoice_changes) as c(
      invoice_id uuid,to_scope uuid,to_owner uuid)
  ), invoices as (
    select i.due_date,i.status,phase,
      case when phase='after' then coalesce(c.to_scope,a.scope_id) else a.scope_id end team,
      case when phase='after' then coalesce(c.to_owner,a.owner_id) else a.owner_id end holder
      from tua_private.carteira_invoices i
      cross join lateral tua_private.carteira_invoice_assignment(i.id,starts) a
      left join changes c on c.invoice_id=i.id
      cross join (values ('before'),('after')) t(phase)
      where i.status not in ('sent','cancelled')
        and tua_private.business_allowed(actor,a.scope_id,'distribute')
  ), snapshots as (
    select p.scope_id,p.owner_id,k.phase,
      jsonb_build_object('companies',us.companies,'units',us.units,'lives',us.lives,
        'missingLives',us.missing,'zeroLives',us.zero_lives,'livesDates',us.snapshots,
        'branches',coalesce(br.mix,'{}'::jsonb),'insurers',coalesce(ins.mix,'{}'::jsonb),
        'openInvoices',fs.open_invoices,'dueInTenDays',fs.upcoming,'sendsInTenDays',fs.sends,'missingDueDate',fs.missing_due,
        'discrepancies',fs.discrepancies) summary
    from selected_people p cross join (values ('before'),('after')) k(phase)
    cross join lateral (select count(distinct u.cnpj) companies,count(*) units, sum(u.lives) lives,
        count(*) filter(where u.lives is null) missing,count(*) filter(where u.lives=0) zero_lives,
        coalesce(jsonb_agg(distinct u.lives_date order by u.lives_date) filter(where u.lives_date is not null),'[]') snapshots
        from units u where u.team=p.scope_id and u.holder is not distinct from p.owner_id and u.phase=k.phase) us
    cross join lateral (select jsonb_object_agg(t.branch,t.n) mix from (
        select u.branch,count(*) n from units u where u.team=p.scope_id and u.holder is not distinct from p.owner_id
          and u.phase=k.phase group by u.branch) t) br
    cross join lateral (select jsonb_object_agg(t.insurer,t.n) mix from (
        select u.insurer,count(*) n from units u where u.team=p.scope_id and u.holder is not distinct from p.owner_id
          and u.phase=k.phase group by u.insurer) t) ins
    cross join lateral (select count(*) open_invoices,count(*) filter(where i.due_date>=starts and i.due_date<starts+10) upcoming,
        count(*) filter(where i.due_date-10>=starts and i.due_date-10<starts+10) sends,
        count(*) filter(where i.due_date is null) missing_due,count(*) filter(where i.status='discrepancy') discrepancies
        from invoices i where i.team=p.scope_id and i.holder is not distinct from p.owner_id and i.phase=k.phase) fs
  )
  select coalesce(jsonb_agg(j order by j->>'scopeId',j->>'ownerId'),'[]') from (
    select jsonb_build_object('scopeId',scope_id,'ownerId',owner_id) || jsonb_object_agg(phase,summary) j
      from snapshots group by scope_id,owner_id
  ) result
$$;

create function tua_private.carteira_distribute(actor uuid, op text, args jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  ids uuid[] := tua_private.carteira_unit_ids(args);
  dst uuid := (args->>'scopeId')::uuid;
  recipient uuid := (args->>'ownerId')::uuid;
  starts date := (args->>'effectiveDate')::date;
  today date := tua_private.carteira_today();
  reason text := trim(args->>'reason');
  items jsonb; changes jsonb; preview jsonb; signature text;
  item jsonb;
begin
  if starts is null or not isfinite(starts) or starts<today or length(coalesce(reason,'')) not between 1 and 500 then
    raise sqlstate 'PT422' using message='Informe vigência atual ou futura e motivo';
  end if;
  if not tua_private.business_allowed(actor,dst,'distribute') or not tua_private.business_allowed(actor,dst,'read')
     or not tua_private.carteira_eligible(recipient,dst) then
    raise sqlstate 'PT403' using message='Equipe ou responsável indisponível';
  end if;

  -- Check the current team as well as the team whose future assignment would
  -- be superseded. An ID never gives authority over another team's contracts.
  if exists(select from unnest(ids) as x(id)
    left join lateral tua_private.carteira_assignment(x.id,today) current_a on true
    left join lateral tua_private.carteira_assignment(x.id,starts) source on true
    where source.scope_id is null or current_a.scope_id is null
      or not tua_private.business_allowed(actor,source.scope_id,'read')
      or not tua_private.business_allowed(actor,current_a.scope_id,'read')
      or not tua_private.business_allowed(actor,source.scope_id,'distribute')
      or not tua_private.business_allowed(actor,current_a.scope_id,'distribute')) then
    raise sqlstate 'PT403' using message='Unidade fora das equipes autorizadas';
  end if;
  if exists(select from tua_private.carteira_assignments a where a.unit_id=any(ids) and a.effective_date>starts) then
    raise sqlstate 'PT409' using message='Já existe vigência posterior para uma unidade';
  end if;
  -- A group with a later change on an unselected unit already has a decision
  -- for another date. Do not supersede that decision with a partial handover.
  if exists(select from tua_private.carteira_invoice_units chosen
    join tua_private.carteira_invoices i on i.id=chosen.invoice_id and i.status='open'
    join tua_private.carteira_invoice_units peers on peers.invoice_id=i.id
    join tua_private.carteira_assignments a on a.unit_id=peers.unit_id and a.effective_date>starts
    where chosen.unit_id=any(ids)) then
    raise sqlstate 'PT409' using message='Uma fatura unificada tem distribuição posterior já programada';
  end if;

  select jsonb_agg(jsonb_build_object('unitId',u.id,'fromScopeId',a.scope_id,'fromOwnerId',a.owner_id,
    'toScopeId',dst,'toOwnerId',recipient,'version',u.version) order by u.id) into items
    from tua_private.carteira_units u cross join lateral tua_private.carteira_assignment(u.id,starts) a
    where u.id=any(ids);
  if not exists(select from jsonb_array_elements(items) it
    where (it->>'fromOwnerId')::uuid is distinct from recipient or (it->>'fromScopeId')::uuid<>dst) then
    raise sqlstate 'PT422' using message='As unidades já pertencem à responsável e equipe escolhidas';
  end if;

  select coalesce(jsonb_agg(to_jsonb(c) order by c.invoice_id),'[]') into changes
    from tua_private.carteira_distribution_invoices(ids,dst,recipient,starts) c;
  -- If a group or an unfinished invoice belongs to a third team, never expose
  -- that team's queue. A group cannot move out of that team without authority.
  if exists(select from jsonb_array_elements(changes) c where c->>'status'='open' and
    (not tua_private.business_allowed(actor,(c->>'from_scope')::uuid,'distribute') or
     not tua_private.business_allowed(actor,(c->>'from_scope')::uuid,'read'))) then
    raise sqlstate 'PT403' using message='Fatura unificada fora das equipes autorizadas';
  end if;

  select jsonb_build_object('items',items,
    'moveInvoices',coalesce(jsonb_agg(c->'invoice_id' order by c->>'invoice_id')
      filter(where (c->'from_scope',c->'from_owner') is distinct from (c->'to_scope',c->'to_owner')),'[]'),
    'keepInvoices',coalesce(jsonb_agg(c->'invoice_id' order by c->>'invoice_id')
      filter(where (c->'from_scope',c->'from_owner') is not distinct from (c->'to_scope',c->'to_owner')),'[]'),
    'groupedInvoices',coalesce(jsonb_agg(c->'invoice_id' order by c->>'invoice_id') filter(where (c->>'grouped')::boolean),'[]'),
    'invoiceDetails',coalesce(jsonb_agg(jsonb_build_object('id',c->'invoice_id',
      'fromOwnerId',c->'from_owner','toOwnerId',c->'to_owner') order by c->>'invoice_id'),'[]'),
    'partialGroups',coalesce(jsonb_agg(c->'invoice_id' order by c->>'invoice_id') filter(where (c->>'partial_group')::boolean),'[]'),
    'metrics',tua_private.carteira_distribution_metrics(actor,ids,dst,recipient,starts,changes)
  ) into preview from jsonb_array_elements(changes) c
    where tua_private.business_allowed(actor,(c->>'from_scope')::uuid,'distribute')
      and tua_private.business_allowed(actor,(c->>'from_scope')::uuid,'read');

  signature := encode(sha256(convert_to(jsonb_build_array(actor,starts,reason,items,changes,preview)::text,'UTF8')),'hex');
  if op='distribution.preview' then return preview||jsonb_build_object('token',signature); end if;
  if args->>'token' is distinct from signature then
    raise sqlstate 'PT409' using message='A distribuição mudou. Simule novamente';
  end if;
  for item in select value from jsonb_array_elements(items)
    where (value->>'fromOwnerId')::uuid is distinct from recipient or (value->>'fromScopeId')::uuid<>dst loop
    insert into tua_private.carteira_assignments(unit_id,effective_date,scope_id,owner_id)
      values ((item->>'unitId')::uuid,starts,dst,recipient)
      on conflict(unit_id,effective_date) do update set scope_id=excluded.scope_id,owner_id=excluded.owner_id;
    update tua_private.carteira_units set version=version+1 where id=(item->>'unitId')::uuid;
    insert into tua_private.carteira_history(actor_id,operation,unit_id,from_scope_id,to_scope_id,from_owner_id,to_owner_id,reason,effective_date)
      values (actor,op,(item->>'unitId')::uuid,(item->>'fromScopeId')::uuid,dst,
        (item->>'fromOwnerId')::uuid,recipient,reason,starts);
  end loop;
  for item in select value from jsonb_array_elements(changes) where value->>'status'='open' and
    ((value->>'grouped')::boolean or
     (value->'from_scope',value->'from_owner') is distinct from (value->'to_scope',value->'to_owner')) loop
    update tua_private.carteira_invoices set version=version+1 where id=(item->>'invoice_id')::uuid;
    insert into tua_private.carteira_history(actor_id,operation,invoice_id,from_scope_id,to_scope_id,from_owner_id,to_owner_id,reason,effective_date)
      values(actor,case when (item->'from_scope',item->'from_owner') is not distinct from (item->'to_scope',item->'to_owner')
        then 'invoice.group_preserved' else 'invoice.distributed' end,(item->>'invoice_id')::uuid,(item->>'from_scope')::uuid,
        (item->>'to_scope')::uuid,(item->>'from_owner')::uuid,(item->>'to_owner')::uuid,
        reason,starts);
  end loop;
  return jsonb_build_object('count',jsonb_array_length(items));
end $$;

create function tua_private.carteira_open_invoice(actor uuid, args jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  ids uuid[] := tua_private.carteira_unit_ids(args);
  month_start date := (args->>'competence')::date;
  due_day date := (args->>'dueDate')::date;
  cutoff_day date := (args->>'cutoff')::date;
  ref_key text := lower(trim(coalesce(args->>'billingKey','principal')));
  today date := tua_private.carteira_today();
  at_open date;
  team uuid; holder uuid; invoice uuid;
begin
  if month_start is null or not isfinite(month_start) or extract(day from month_start)<>1
    or not isfinite(due_day) or not isfinite(cutoff_day) or length(ref_key) not between 1 and 80 then
    raise sqlstate 'PT422' using message='Competência, referência ou datas inválidas';
  end if;
  at_open := greatest(today,month_start);
  -- Check every unit, not just the group's anchor, at both ownership dates.
  if exists(select from unnest(ids) x(id) cross join (values(today),(at_open)) times(day)
    left join lateral tua_private.carteira_assignment(x.id,times.day) a on true
    where a.scope_id is null or not tua_private.carteira_eligible(actor,a.scope_id)
      or (a.owner_id is distinct from actor and not tua_private.business_allowed(actor,a.scope_id,'handoff'))) then
    raise sqlstate 'PT403' using message='Somente unidades autorizadas podem compor a fatura';
  end if;

  select a.scope_id,a.owner_id into team,holder from tua_private.carteira_assignment(ids[1],at_open) a;
  if not tua_private.carteira_eligible(holder,team) or exists(select from unnest(ids) x(id)
    cross join lateral tua_private.carteira_assignment(x.id,at_open) a
    where (a.scope_id,a.owner_id) is distinct from (team,holder)) then
    raise sqlstate 'PT422' using message='Confirme uma única equipe e responsável ativa para esta cobrança';
  end if;
  if exists(select from tua_private.carteira_invoice_units l where l.unit_id=any(ids)
    and l.competence=month_start and l.billing_key=ref_key) then
    raise sqlstate 'PT409' using message='Unidade já vinculada a esta cobrança e competência';
  end if;

  insert into tua_private.carteira_invoices(anchor_unit_id,scope_id,owner_id,competence,due_date,cutoff,billing_key)
    values(ids[1],team,holder,month_start,due_day,cutoff_day,ref_key) returning id into invoice;
  insert into tua_private.carteira_invoice_units(invoice_id,unit_id,competence,billing_key)
    select invoice,x.id,month_start,ref_key from unnest(ids) x(id);
  insert into tua_private.carteira_history(actor_id,operation,invoice_id,to_scope_id,to_owner_id,reason)
    values(actor,'invoice.create',invoice,team,holder,'Fatura aberta');
  return jsonb_build_object('id',invoice);
end $$;

create function tua_private.carteira_change_invoice(actor uuid, op text, args jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  bill tua_private.carteira_invoices%rowtype;
  today date := tua_private.carteira_today();
  team uuid; holder uuid; dst uuid; recipient uuid; reason text;
  back_on date; state text; last_contact_day date; due_day date; cutoff_day date;
  docs jsonb; doc jsonb; contact text; follow_on date; sent_time timestamptz;
  pending_text text; next_text text; evidence_text text;
begin
  select * into bill from tua_private.carteira_invoices i where i.id=(args->>'id')::uuid for update;
  select a.scope_id,a.owner_id into team,holder from tua_private.carteira_invoice_assignment(bill.id,today) a;
  if op='invoice.handoff' then
    dst := coalesce((args->>'scopeId')::uuid,team);
    recipient := (args->>'ownerId')::uuid;
    if not tua_private.business_allowed(actor,team,'read') or not tua_private.business_allowed(actor,dst,'read')
       or not tua_private.business_allowed(actor,team,'handoff') or not tua_private.business_allowed(actor,dst,'handoff')
       or not tua_private.carteira_eligible(recipient,dst)
       or (dst<>team and not exists(select from tua_private.carteira_invoice_units l
           cross join lateral tua_private.carteira_assignment(l.unit_id,today) a
           where l.invoice_id=bill.id and a.scope_id=dst)
         and not (bill.return_date is not null and dst=bill.return_scope_id and recipient=bill.return_owner_id)) then
      raise sqlstate 'PT403' using message='Repasse fora das equipes autorizadas';
    end if;
  elsif holder is distinct from actor or not tua_private.carteira_eligible(actor,team) then
    raise sqlstate 'PT403' using message='Somente a executora ativa pode operar esta fatura';
  end if;
  if bill.status in ('sent','cancelled') then
    raise sqlstate 'PT409' using message='Fatura encerrada';
  end if;
  if (args->>'version')::bigint is distinct from bill.version then
    raise sqlstate 'PT409' using message='Fatura atualizada. Recarregue a fila';
  end if;

  if op='invoice.handoff' then
    reason := trim(args->>'reason');
    back_on := (args->>'returnDate')::date;
    if length(coalesce(reason,'')) not between 1 and 500
       or (recipient,dst) is not distinct from (holder,team)
       or (back_on is not null and (not isfinite(back_on) or back_on<=today)) then
      raise sqlstate 'PT422' using message='Informe destino diferente, motivo e data de retorno futura';
    end if;
    -- Repasse explícito fixa a execução; a próxima distribuição de contratos
    -- não pode desfazer uma decisão de cobertura.
    update tua_private.carteira_invoices set owner_id=recipient,scope_id=dst,
      executor_fixed=true,
      return_date=back_on,return_owner_id=case when back_on is not null then coalesce(bill.return_owner_id,holder) end,
      return_scope_id=case when back_on is not null then coalesce(bill.return_scope_id,team) end,
      version=version+1 where id=bill.id;
    insert into tua_private.carteira_history(actor_id,operation,invoice_id,from_scope_id,to_scope_id,from_owner_id,to_owner_id,reason)
      values(actor,op,bill.id,team,dst,holder,recipient,reason);
    return jsonb_build_object('id',bill.id);
  end if;

  state := args->>'status';
  if coalesce(state,'') not in ('open','collecting','waiting','discrepancy','checking','checked','sent','cancelled')
    or (state='open' and bill.status<>'open') or (state='sent' and bill.status<>'checked')
    or (state='checked' and bill.status='open') then
    raise sqlstate 'PT422' using message='Transição de situação inválida';
  end if;
  pending_text := coalesce(trim(args->>'pending'),bill.pending);
  next_text := coalesce(trim(args->>'nextAction'),bill.next_action);
  evidence_text := coalesce(trim(args->>'evidence'),bill.evidence);
  if greatest(length(pending_text),length(next_text),length(evidence_text))>2000
    or (state in ('waiting','discrepancy') and (pending_text='' or next_text=''))
    or (state='cancelled' and pending_text='') or (state='sent' and evidence_text='') then
    raise sqlstate 'PT422' using message='Revise a pendência, próxima ação ou referência de envio';
  end if;
  docs := coalesce(args->'documents',bill.documents);
  if jsonb_typeof(docs) is distinct from 'array' then raise sqlstate 'PT422'; end if;
  if jsonb_array_length(docs)>30 then raise sqlstate 'PT422'; end if;
  for doc in select value from jsonb_array_elements(docs) loop
    if jsonb_typeof(doc) is distinct from 'object' or (doc-array['name','status','reference'])<>'{}'::jsonb
      or jsonb_typeof(doc->'name') is distinct from 'string' or length(trim(doc->>'name')) not between 1 and 160
      or coalesce(doc->>'status','') not in ('required','received','verified')
      or (doc ? 'reference' and (jsonb_typeof(doc->'reference') is distinct from 'string' or length(doc->>'reference')>500))
      or (state in ('checked','sent') and doc->>'status'='required') then raise sqlstate 'PT422' using message='Revise os documentos da fatura'; end if;
  end loop;
  contact := case when args ? 'contactName' then nullif(trim(args->>'contactName'),'') else bill.contact_name end;
  follow_on := case when args ? 'followUp' then (args->>'followUp')::date else bill.follow_up end;
  if length(contact)>160 or not isfinite(follow_on) then raise sqlstate 'PT422'; end if;
  if state='sent' then
    sent_time := coalesce((args->>'sentAt')::timestamptz,now());
    if not isfinite(sent_time) or sent_time>now() then raise sqlstate 'PT422' using message='Data de envio inválida'; end if;
  elsif nullif(args->>'sentAt','') is not null then raise sqlstate 'PT422'; end if;
  last_contact_day := case when args ? 'lastContact' then (args->>'lastContact')::date else bill.last_contact end;
  due_day := case when args ? 'dueDate' then (args->>'dueDate')::date else bill.due_date end;
  cutoff_day := case when args ? 'cutoff' then (args->>'cutoff')::date else bill.cutoff end;
  if not isfinite(last_contact_day) or last_contact_day>today or not isfinite(due_day) or not isfinite(cutoff_day) then
    raise sqlstate 'PT422' using message='Revise as datas da fatura';
  end if;
  if state='open' and (pending_text<>'' or next_text<>'' or evidence_text<>'' or last_contact_day is not null or jsonb_array_length(docs)>0 or contact is not null or follow_on is not null) then
    raise sqlstate 'PT422' using message='Selecione uma etapa de execução para registrar trabalho';
  end if;
  update tua_private.carteira_invoices set
    scope_id=team,owner_id=holder,status=state,pending=pending_text,next_action=next_text,evidence=evidence_text,
    last_contact=last_contact_day,due_date=due_day,cutoff=cutoff_day,
    sent_at=sent_time,documents=docs,contact_name=contact,follow_up=follow_on,
    return_date=case when state not in ('sent','cancelled') then return_date end,
    return_owner_id=case when state not in ('sent','cancelled') then return_owner_id end,
    return_scope_id=case when state not in ('sent','cancelled') then return_scope_id end,
    version=version+1 where id=bill.id;
  insert into tua_private.carteira_history(actor_id,operation,invoice_id,from_scope_id,to_scope_id,from_owner_id,to_owner_id,reason)
    values(actor,'invoice.'||state,bill.id,team,team,holder,holder,
      case when state='cancelled' then pending_text else '' end);
  return jsonb_build_object('id',bill.id);
end $$;

create function tua_private.carteira_flow(actor uuid,op text,args jsonb) returns jsonb
language plpgsql set search_path='' as $$
begin
  case op
    when 'distribution.preview','distribution.apply' then return tua_private.carteira_distribute(actor,op,args);
    when 'invoice.create' then return tua_private.carteira_open_invoice(actor,args);
    when 'invoice.update','invoice.handoff' then return tua_private.carteira_change_invoice(actor,op,args);
    else raise sqlstate 'PT422' using message='Operação de carteira desconhecida';
  end case;
end $$;
revoke all on all functions in schema tua_private from public,anon,authenticated;
commit;
