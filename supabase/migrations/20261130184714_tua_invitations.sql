begin;

create table tua_private.invitations (
  id uuid primary key default gen_random_uuid(),
  organization text not null default 'tua' check (organization = 'tua'),
  email text not null check (email = lower(btrim(email))),
  issuer uuid not null references auth.users(id),
  recipient uuid, -- Bind an existing identity even if its Auth email later changes.
  proposal jsonb not null,
  grant_snapshot jsonb not null,
  status text not null check (status in ('queued','sending','sent','failed','uncertain','accepted','expired','cancelled')),
  generation integer not null default 1,
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  accepted_by uuid references auth.users(id),
  last_attempt_at timestamptz,
  last_error text
);
create unique index tua_invite_one_open on tua_private.invitations (organization,email)
  where status in ('queued','sending','sent','failed','uncertain');
create index tua_invite_recipient on tua_private.invitations(email,id);

create table tua_private.invite_jobs (
  invitation_id uuid not null references tua_private.invitations(id),
  generation integer not null,
  operator uuid not null,
  request_id uuid not null,
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  outcome text check (outcome in ('sent','failed','uncertain')),
  primary key (invitation_id,generation)
);
create index tua_invite_operator_rate on tua_private.invite_jobs(operator,queued_at);
create table tua_private.invite_receipts (
  actor uuid not null,
  request_id uuid not null,
  operation text not null,
  args jsonb not null,
  invitation_id uuid not null references tua_private.invitations(id),
  primary key(actor, request_id)
);
alter table tua_private.invitations enable row level security;
alter table tua_private.invite_jobs enable row level security;
alter table tua_private.invite_receipts enable row level security;
revoke all on tua_private.invitations,tua_private.invite_jobs,tua_private.invite_receipts from public,anon,authenticated;

create function tua_private.invite_item(i tua_private.invitations) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',i.id,'email',i.email,'generation',i.generation,
    'status',case when i.expires_at <= now() and i.status not in ('cancelled','accepted') then 'expired' else i.status end,
    'proposal',i.proposal,'created_at',i.created_at,'expires_at',i.expires_at,
    'last_attempt_at',i.last_attempt_at,'last_error',i.last_error)
$$;

-- A matching email alone never exposes another operator's proposed grants.
-- The owner can close stale proposals, including an archived or expanded profile.
create function tua_private.can_manage_invite(actor uuid,i tua_private.invitations) returns boolean
language plpgsql stable set search_path='' as $$
begin
  if tua_private.is_owner(actor) then return true; end if;
  if not coalesce(tua_private.invite_allowed(actor,i.email),false) then return false; end if;
  return tua_private.check_grants(actor,i.proposal->'grants') is not distinct from i.grant_snapshot;
exception when sqlstate 'PT403' or sqlstate 'PT422' then return false;
end $$;

create function tua_private.close_revoked_invites() returns trigger
language plpgsql security definer set search_path = '' as $$
declare closed uuid;
begin
  if new.status = 'revoked' and old.status <> 'revoked' then
    if auth.uid() is not null and not tua_private.is_owner(auth.uid()) and exists (
      select from tua_private.invitations i
      where (i.recipient=new.user_id or i.email=(select lower(btrim(u.email)) from auth.users u where u.id=new.user_id))
        and i.status in ('queued','sending','sent','failed','uncertain')
        and not tua_private.can_manage_invite(auth.uid(),i)
    ) then
      raise sqlstate 'PT403' using message='A revogação encerraria um convite fora do mandato';
    end if;
    for closed in update tua_private.invitations i set status='cancelled'
      where (i.recipient=new.user_id or i.email=(select lower(btrim(u.email)) from auth.users u where u.id=new.user_id))
        and i.status in ('queued','sending','sent','failed','uncertain') returning i.id
    loop
      -- Direct maintenance has no end-user JWT. Record the DB principal alongside
      -- the reserved system actor rather than attributing the event to a person.
      perform tua_private.audit(coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid),
        'invite.cancel',new.user_id,jsonb_build_object('invitationId',closed,'reason','member.revoked',
          'systemPrincipal',case when auth.uid() is null then session_user end));
    end loop;
  end if;
  return new;
end $$;
create trigger tua_close_revoked_invites after update of status on public.tua_memberships
for each row execute function tua_private.close_revoked_invites();

create function public.tua_invites(p_op text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  request_key uuid;
  mail text;
  prop jsonb;
  snap jsonb;
  rec tua_private.invitations;
  prior tua_private.invite_receipts;
  result jsonb;
  page_size integer;
  version_requested integer;
  new_status text;
  target uuid;
begin
  if actor is null then raise sqlstate 'PT401' using message='Sessão necessária.'; end if;
  if jsonb_typeof(p_args) is distinct from 'object' or length(p_args::text)>150000 then
    raise sqlstate 'PT422' using message='Comando inválido.'; end if;

  if p_op='invite.list' then
    if not (tua_private.is_owner(actor) or (tua_private.is_active(actor) and exists(
      select from tua_private.mandates m where m.user_id=actor and not m.auditor and cardinality(m.emails)>0))) then
      raise sqlstate 'PT403' using message='Gestão de convites não autorizada.'; end if;
    page_size := least(greatest(coalesce((p_args->>'limit')::integer,30),1),100);
    with found as materialized (
      select i.id,tua_private.invite_item(i) item from tua_private.invitations i
      where tua_private.can_manage_invite(actor,i)
        and (nullif(p_args->>'cursor','') is null or i.id > (p_args->>'cursor')::uuid)
        and (coalesce(p_args->>'search','')='' or strpos(i.email,lower(btrim(p_args->>'search')))>0)
        and (coalesce(p_args->>'status','')='' or tua_private.invite_item(i)->>'status'=p_args->>'status')
      order by i.id limit page_size+1
    ), page as (select * from found order by id limit page_size)
    select jsonb_build_object('items',coalesce(jsonb_agg(item order by id),'[]'::jsonb),
      'next_cursor',case when (select count(*) from found)>page_size then (array_agg(id order by id desc))[1] end)
    into result from page;
    return result;
  end if;

  if p_op='invite.mine' then
    select lower(btrim(email)) into mail from auth.users where id=actor and email_confirmed_at is not null and deleted_at is null;
    select jsonb_build_object('items',coalesce(jsonb_agg(tua_private.invite_item(i) || jsonb_build_object('access',(
      select coalesce(jsonb_agg(jsonb_build_object('scope',s.name,'actions',g->'actions') order by s.name),'[]'::jsonb)
      from jsonb_array_elements(i.grant_snapshot) g join tua_private.scopes s on s.id=(g->>'scopeId')::uuid
    ))),'[]'::jsonb)) into result
      from tua_private.invitations i where i.email=mail and (i.recipient is null or i.recipient=actor)
      and i.status='sent' and i.expires_at>now()
      and tua_private.invite_allowed(i.issuer,mail);
    return result;
  end if;

  if p_op is null or p_op not in ('invite.create','invite.resend','invite.cancel','invite.accept','invite.reconcile') then
    raise sqlstate 'PT422' using message='Comando de convite inválido.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(81470911);
  select lower(btrim(email)) into mail from auth.users where id=actor and email_confirmed_at is not null and deleted_at is null;
  if mail is null then raise sqlstate 'PT403' using message='E-mail confirmado necessário.'; end if;

  if p_op = 'invite.create' then
    mail := lower(btrim(p_args->>'email'));
    if mail is null or length(mail)>254 or mail !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      then raise sqlstate 'PT422' using message='Informe um e-mail válido.'; end if;
  else
    select * into rec from tua_private.invitations where id=(p_args->>'id')::uuid;
    if rec.id is null then raise sqlstate 'PT403' using message='Convite indisponível.'; end if;
    if p_op='invite.accept' and (mail<>rec.email or (rec.recipient is not null and rec.recipient<>actor)) then
      raise sqlstate 'PT403' using message='Convite indisponível.'; end if;
    mail := rec.email;
  end if;
  if p_op<>'invite.accept' and not coalesce(tua_private.invite_allowed(actor,mail),false) then
    raise sqlstate 'PT403' using message='Gestão deste convite não autorizada.'; end if;
  if p_op not in ('invite.create','invite.accept') and not tua_private.can_manage_invite(actor,rec) then
    raise sqlstate 'PT403' using message='Gestão deste convite não autorizada.'; end if;
  request_key := (p_args->>'request_id')::uuid;
  if request_key is null then raise sqlstate 'PT422' using message='Identificador da operação necessário.'; end if;
  perform set_config('tua.request_id',request_key::text,true);
  select r.* into prior from tua_private.invite_receipts r where (r.actor,r.request_id)=(auth.uid(),request_key);
  if prior.actor is not null then
    if prior.operation<>p_op or prior.args<>p_args then raise sqlstate 'PT409' using message='Identificador de operação já utilizado.'; end if;
    select * into rec from tua_private.invitations where id=prior.invitation_id;
    if p_op<>'invite.accept' and not tua_private.can_manage_invite(actor,rec) then
      raise sqlstate 'PT403' using message='Gestão deste convite não autorizada.'; end if;
    return tua_private.invite_item(rec);
  end if;
  if p_op <> 'invite.create' then
    version_requested := (p_args->>'generation')::integer;
    if version_requested is distinct from rec.generation then raise sqlstate 'PT409' using message='O convite foi substituído.'; end if;
  end if;
  if p_op in ('invite.create','invite.resend') then
    if (select count(*) from tua_private.invite_jobs j where j.operator=actor and j.queued_at>now()-interval '1 hour') >= 30
      or (select count(*) from tua_private.invite_jobs j join tua_private.invitations i on i.id=j.invitation_id
        where i.email=mail and j.queued_at>now()-interval '1 hour') >= 3 then
      raise sqlstate 'PT429' using message='Limite de convites atingido. Aguarde antes de tentar novamente.'; end if;
    if exists(select 1 from auth.users u join public.tua_memberships m on m.user_id=u.id and m.organization='tua'
      where lower(btrim(u.email))=mail and u.deleted_at is null and (m.status in ('active','suspended') or m.management_role='owner'))
      then raise sqlstate 'PT409' using message='Verifique o vínculo no diretório de usuários.'; end if;
    if p_op='invite.create' then
      prop := coalesce(p_args->'proposal','{"grants":[]}'::jsonb);
      if jsonb_typeof(prop) is distinct from 'object' or jsonb_typeof(prop->'grants') is distinct from 'array' or (prop-'grants') <> '{}'::jsonb
        then raise sqlstate 'PT422' using message='Proposta de acesso inválida.'; end if;
      if exists(select from jsonb_array_elements(prop->'grants') g where case when jsonb_typeof(g)='object'
          then g-array['scopeId','action','profileId'] <> '{}'::jsonb else true end) then
        raise sqlstate 'PT422' using message='Concessão inválida.'; end if;
      snap := tua_private.check_grants(actor,prop->'grants');
      update tua_private.invitations set status='expired' where email=mail and expires_at<=now()
        and status in ('queued','sent','failed','uncertain','sending');
      if exists(select 1 from tua_private.invitations where email=mail and status in ('queued','sent','failed','uncertain','sending'))
        then raise sqlstate 'PT409' using message='invite_exists'; end if;
      insert into tua_private.invitations(email,issuer,recipient,proposal,grant_snapshot,status)
        values(mail,actor,(select u.id from auth.users u where lower(btrim(u.email))=mail and u.deleted_at is null),
          prop,snap,'queued') returning * into rec;
    else
      if rec.status not in ('queued','sent','failed','expired') then raise sqlstate 'PT409' using message='Verifique o estado do envio antes de reenviar.'; end if;
      if exists(select 1 from tua_private.invitations where email=mail and id<>rec.id and status in ('queued','sent','failed','uncertain','sending'))
        then raise sqlstate 'PT409' using message='invite_exists'; end if;
      if rec.recipient is not null and not exists(select from auth.users u where u.id=rec.recipient
          and u.deleted_at is null and lower(btrim(u.email))=mail) then
        raise sqlstate 'PT409' using message='A identidade do destinatário mudou. Cancele e revise o convite.'; end if;
      snap := tua_private.check_grants(actor,rec.proposal->'grants');
      if snap is distinct from rec.grant_snapshot then raise sqlstate 'PT409' using message='invite_review_required'; end if;
      update tua_private.invitations set issuer=actor,generation=generation+1,status='queued',last_error=null,
        last_attempt_at=null,expires_at=now()+interval '7 days' where id=rec.id returning * into rec;
    end if;
    insert into tua_private.invite_jobs(invitation_id,generation,operator,request_id) values(rec.id,rec.generation,actor,request_key);
  elsif p_op='invite.cancel' then
    if rec.status in ('accepted','cancelled') then raise sqlstate 'PT409' using message='O convite já foi encerrado.'; end if;
    update tua_private.invitations set status='cancelled' where id=rec.id returning * into rec;
  elsif p_op='invite.reconcile' then
    new_status := p_args->>'outcome';
    if new_status is null or new_status not in ('sent','failed') then raise sqlstate 'PT422' using message='Informe o resultado confirmado no provedor.'; end if;
    if rec.status<>'uncertain' and (rec.status<>'sending' or rec.last_attempt_at>now()-interval '5 minutes') then
      raise sqlstate 'PT409' using message='Esta tentativa não está disponível para conferência.'; end if;
    update tua_private.invite_jobs set outcome=new_status where invitation_id=rec.id and generation=rec.generation;
    update tua_private.invitations set status=new_status,last_error=case when new_status='failed' then 'Falha confirmada. O convite pode ser reenviado.' end
      where id=rec.id returning * into rec;
  else
    if rec.status='accepted' and rec.accepted_by=actor then return tua_private.invite_item(rec); end if;
    if rec.status<>'sent' or rec.expires_at<=now() then raise sqlstate 'PT409' using message='Este convite não está disponível para aceite.'; end if;
    if not coalesce(tua_private.invite_allowed(rec.issuer,mail),false) then raise sqlstate 'PT403' using message='Convite sem autorização vigente.'; end if;
    snap := tua_private.check_grants(rec.issuer,rec.proposal->'grants');
    if snap is distinct from rec.grant_snapshot then raise sqlstate 'PT409' using message='invite_review_required'; end if;
    insert into public.tua_memberships(organization,user_id,management_role,status) values('tua',actor,'member','active')
      on conflict(organization,user_id) do update set status='active',version=tua_memberships.version+1
      where tua_memberships.status in ('revoked','pending') and tua_memberships.management_role='member' returning user_id into target;
    if target is null then raise sqlstate 'PT409' using message='O vínculo atual impede este aceite.'; end if;
    perform tua_private.write_grants(actor,rec.proposal->'grants');
    perform tua_private.invite_link(rec.issuer,actor);
    update tua_private.invitations set status='accepted',accepted_by=actor where id=rec.id returning * into rec;
  end if;
  insert into tua_private.invite_receipts values(actor,request_key,p_op,p_args,rec.id);
  perform tua_private.audit(actor,p_op,target,jsonb_build_object('invitationId',rec.id,'generation',rec.generation,'status',rec.status) ||
    case when p_op='invite.accept' then jsonb_build_object('issuer',rec.issuer,'grants',rec.grant_snapshot) else '{}'::jsonb end);
  return tua_private.invite_item(rec);
exception when invalid_text_representation or numeric_value_out_of_range then
  raise sqlstate 'PT422' using message='Parâmetros de convite inválidos.';
end $$;

create function public.tua_invite_delivery(p_action text,p_id uuid,p_generation integer,p_request_id uuid,p_outcome text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  rec tua_private.invitations;
  job tua_private.invite_jobs;
begin
  perform pg_catalog.pg_advisory_xact_lock(81470911);
  select * into rec from tua_private.invitations where id=p_id;
  select * into job from tua_private.invite_jobs where invitation_id=p_id and generation=p_generation and request_id=p_request_id;
  if rec.id is null then raise sqlstate 'PT403' using message='Tentativa de envio indisponível.'; end if;
  if p_action='claim' and job.invitation_id is null then return jsonb_build_object('claimed',false,'item',tua_private.invite_item(rec)); end if;
  if job.invitation_id is null then raise sqlstate 'PT403' using message='Tentativa de envio indisponível.'; end if;
  perform set_config('tua.request_id',p_request_id::text,true);
  if p_action='claim' then
    if rec.generation<>p_generation or rec.status<>'queued' or rec.expires_at<=now() or job.started_at is not null then
      return jsonb_build_object('claimed',false,'item',tua_private.invite_item(rec)); end if;
    if not coalesce(tua_private.invite_allowed(rec.issuer,rec.email),false) then raise sqlstate 'PT403' using message='Emissor sem autorização vigente.'; end if;
    if tua_private.check_grants(rec.issuer,rec.proposal->'grants') is distinct from rec.grant_snapshot then
      raise sqlstate 'PT409' using message='invite_review_required'; end if;
    update tua_private.invite_jobs set started_at=now() where invitation_id=p_id and generation=p_generation;
    update tua_private.invitations set status='sending',last_attempt_at=now() where id=p_id returning * into rec;
    return jsonb_build_object('claimed',true,'item',tua_private.invite_item(rec),'email',rec.email,
      'existing',exists(select 1 from auth.users u where lower(btrim(u.email))=rec.email and u.deleted_at is null and u.email_confirmed_at is not null));
  end if;
  if p_action is distinct from 'finish' or p_outcome is null or p_outcome not in ('sent','failed','uncertain') then
    raise sqlstate 'PT422' using message='Resultado de envio inválido.'; end if;
  if job.started_at is null or job.outcome is not null then return tua_private.invite_item(rec); end if;
  update tua_private.invite_jobs set outcome=p_outcome where invitation_id=p_id and generation=p_generation;
  if rec.generation=p_generation and rec.status='sending' then
    update tua_private.invitations set status=p_outcome,
      recipient=coalesce(rec.recipient,(select u.id from auth.users u where lower(btrim(u.email))=rec.email and u.deleted_at is null)),
      last_error=case p_outcome
      when 'failed' then 'O provedor recusou o envio. Verifique a configuração antes de reenviar.'
      when 'uncertain' then 'Confira o resultado no provedor antes de reenviar.' end where id=p_id returning * into rec;
  end if;
  perform tua_private.audit(job.operator,'invite.delivery',null,jsonb_build_object('invitationId',p_id,'generation',p_generation,'outcome',p_outcome));
  return tua_private.invite_item(rec);
end $$;

revoke all on function tua_private.invite_item(tua_private.invitations),tua_private.can_manage_invite(uuid,tua_private.invitations),
  tua_private.close_revoked_invites() from public,anon,authenticated;
revoke all on function public.tua_invites(text,jsonb),public.tua_invite_delivery(text,uuid,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.tua_invites(text,jsonb) to authenticated;
grant execute on function public.tua_invite_delivery(text,uuid,integer,uuid,text) to service_role;
commit;
