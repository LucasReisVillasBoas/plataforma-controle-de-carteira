begin;

-- Attach the historical action set to a profile assignment before it changes.
-- Snapshot consumers need not look at a newer version to authorize old events.
create function tua_private.snapshot_grants(grants jsonb) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(g||jsonb_build_object('actions',case when g ? 'action' then jsonb_build_array(g->'action')
    else (select coalesce(jsonb_agg(action order by action),'[]') from tua_private.profile_actions where profile_id=(g->>'profileId')::uuid)
    end) order by g),'[]') from jsonb_array_elements(grants) g
$$;

create function tua_private.grant_visible(actor uuid,target uuid,g jsonb) returns boolean language sql stable set search_path='' as $$
  select actor=target or tua_private.is_owner(actor) or exists(select from tua_private.mandates m
    where m.user_id=actor and target=any(m.members) and (g->>'scopeId')::uuid=any(m.scopes)
    and case when g ? 'action' then (g->>'action')=any(m.actions)
      when jsonb_typeof(g->'actions')='array' then array(select jsonb_array_elements_text(g->'actions'))<@m.actions else false end)
$$;

create function tua_private.visible_grants(actor uuid,target uuid,grants jsonb) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(g order by g),'[]') from jsonb_array_elements(grants) g
    where tua_private.grant_visible(actor,target,g)
$$;

create function tua_private.user_detail(actor uuid,target uuid) returns jsonb language sql stable set search_path='' as $$
  with scope_grants as (select tua_private.snapshot_grants(tua_private.grants_for(target)) as grants),
    visible as (select grants,tua_private.visible_grants(actor,target,grants) as permitted from scope_grants)
  select to_jsonb(d)||jsonb_build_object(
    'canManage',tua_private.may_manage(actor,target) and jsonb_array_length(v.grants)=jsonb_array_length(v.permitted),
    'capabilities',jsonb_build_object('owner',tua_private.is_owner(target),'directory',tua_private.is_owner(target) or m.user_id is not null,
       'audit',tua_private.is_owner(target) or coalesce(m.auditor,false),
       'invite',tua_private.is_owner(target) or coalesce(not m.auditor and cardinality(m.emails)>0,false)),
    'mandate',case when actor=target or tua_private.is_owner(actor) then jsonb_build_object(
       'members',coalesce(m.members,'{}'),'emails',coalesce(m.emails,'{}'),'scopes',coalesce(m.scopes,'{}'),
       'actions',coalesce(m.actions,'{}'),'auditor',coalesce(m.auditor,false)) else null end,
    'grants',(select coalesce(jsonb_agg(g-'actions' order by g),'[]') from jsonb_array_elements(v.permitted) g),
    'effective',(select coalesce(jsonb_agg(jsonb_build_object('scopeId',scope_id,'action',action,'source',
       case when e.source='direct' or exists(select from jsonb_array_elements(v.permitted) g
         where g->>'profileId'=e.source and (g->>'scopeId')::uuid=e.scope_id) then e.source else 'profile' end)
       order by scope_id,action,source),'[]') from tua_private.effective e where e.user_id=target
       and tua_private.grant_visible(actor,target,jsonb_build_object('scopeId',e.scope_id,'action',e.action))
       and tua_private.business_allowed(target,e.scope_id,e.action)),
    'transfer',(select jsonb_build_object('id',id,'fromId',from_id,'toId',to_id,'expiresAt',expires_at)
       from tua_private.transfers where actor=target and actor in (from_id,to_id) and status='pending' and expires_at>now()))
  from tua_private.directory d cross join visible v left join tua_private.mandates m on m.user_id=d.id
  where d.id=target and tua_private.may_view(actor,target)
$$;

create function tua_private.catalog(actor uuid) returns jsonb language sql stable set search_path='' as $$
  with visible_profiles as (
    select p.*,array(select action from tua_private.profile_actions where profile_id=p.id order by action) as actions
    from tua_private.profiles p
  )
  select jsonb_build_object('actions',(select coalesce(jsonb_agg(a.code order by a.code),'[]') from tua_private.actions a where
      tua_private.is_owner(actor) or exists(select from tua_private.mandates m where m.user_id=actor and a.code=any(m.actions))
      or exists(select from tua_private.effective e where e.user_id=actor and e.action=a.code)),
    'profiles',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name),'[]') from visible_profiles p where
       tua_private.is_owner(actor) or exists(select from tua_private.assignments a where a.profile_id=p.id and
         tua_private.grant_visible(actor,a.user_id,jsonb_build_object('scopeId',a.scope_id,'actions',p.actions)))
       or exists(select from tua_private.mandates m where m.user_id=actor and not m.auditor and cardinality(m.scopes)>0 and p.actions<@m.actions)),
    'scopes',(select coalesce(jsonb_agg(to_jsonb(s) order by s.name),'[]') from tua_private.scopes s where tua_private.is_owner(actor)
       or exists(select from tua_private.mandates where user_id=actor and s.id=any(scopes))
       or exists(select from tua_private.direct_grants g where g.scope_id=s.id and g.user_id=actor)
       or exists(select from tua_private.assignments g where g.scope_id=s.id and g.user_id=actor)))
$$;

create function tua_private.directory_page(actor uuid,args jsonb) returns jsonb language sql stable set search_path='' as $$
  with filtered as materialized (
    select d.* from tua_private.directory d where tua_private.may_view(actor,d.id)
      and (nullif(args->>'status','') is null or d.status=args->>'status')
      and (nullif(args->>'profileId','') is null or exists(select from tua_private.assignments a where user_id=d.id
        and profile_id=(args->>'profileId')::uuid and tua_private.grant_visible(actor,d.id,jsonb_build_object('scopeId',a.scope_id,
          'actions',array(select action from tua_private.profile_actions where profile_id=a.profile_id)))))
      and (nullif(trim(args->>'search'),'') is null or position(lower(trim(args->>'search')) in lower(d.name||' '||d.email))>0)
  ), page as (
    select * from filtered where nullif(args->>'cursor','') is null or id>(args->>'cursor')::uuid
    order by id limit greatest(1,least(100,coalesce((args->>'limit')::int,30)))
  )
  select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(page) order by id),'[]'),'total',(select count(*) from filtered),
    'nextCursor',(select last_id from (select id last_id from page order by id desc limit 1) t
        where exists(select from filtered where id>last_id))) from page
$$;

create function tua_private.audit_details(actor uuid,target uuid,op text,details jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare prev jsonb; following jsonb; allowed_actions text[]; allowed_scopes uuid[]; changes jsonb; grant_set jsonb;
begin
  if tua_private.is_owner(actor) then return details; end if;
  select m.actions,m.scopes into allowed_actions,allowed_scopes from tua_private.mandates m
    where m.user_id=actor and m.auditor and target=any(m.members);
  if not found then return null; end if;
  case op
    when 'user.mandate' then return jsonb_build_object('changed',true);
    when 'user.status' then
      return jsonb_build_object('before',details->'before','after',details->'after',
        'priorGrants',tua_private.visible_grants(actor,target,details->'priorGrants'));
    when 'user.grants' then
      prev=tua_private.visible_grants(actor,target,details->'before');
      following=tua_private.visible_grants(actor,target,details->'after');
      if prev=following then return null; end if;
      return jsonb_build_object('before',prev,'after',following);
    when 'profile.save' then
      select coalesce(jsonb_agg(jsonb_build_object('scopeId',v->'scopeId','added',added,'removed',removed) order by v->>'scopeId'),'[]')
        into changes from (select v,array(select jsonb_array_elements_text(v->'added') intersect select unnest(allowed_actions)) as added,
          array(select jsonb_array_elements_text(v->'removed') intersect select unnest(allowed_actions)) as removed
          from jsonb_array_elements(details->'changes') v where (v->>'scopeId')::uuid=any(allowed_scopes)) filtered
        where cardinality(added)+cardinality(removed)>0;
      if changes='[]'::jsonb then return null; end if;
      return jsonb_build_object('changes',changes);
    when 'invite.accept' then
      grant_set=tua_private.visible_grants(actor,target,details->'grants');
      return jsonb_build_object('grants',grant_set,'status',details->'status','generation',details->'generation');
    when 'invite.cancel' then return jsonb_build_object('status','cancelled');
    when 'transfer.propose' then return jsonb_build_object('status','pending');
    when 'transfer.cancel' then return jsonb_build_object('status','cancelled');
    when 'transfer.accept' then return jsonb_build_object('status','accepted');
    when 'owner.recover' then return jsonb_build_object('status','recovered');
    else return null;
  end case;
end $$;

create function tua_private.audit_page(actor uuid,args jsonb) returns jsonb language sql stable set search_path='' as $$
  with candidates as (
    select e.* from tua_private.events e where (tua_private.is_owner(actor) or exists(
      select from tua_private.mandates m where m.user_id=actor and m.auditor and e.user_id=any(m.members)))
      and (nullif(args->>'userId','') is null or e.user_id=(args->>'userId')::uuid)
      and (nullif(args->>'operation','') is null or e.operation=args->>'operation')
      and (nullif(args->>'from','') is null or e.created_at>=(args->>'from')::timestamptz)
      and (nullif(args->>'to','') is null or e.created_at<=(args->>'to')::timestamptz)
      and (nullif(args->>'cursor','') is null or e.id<(args->>'cursor')::bigint)
  ), redacted as materialized (
    select e.*,tua_private.audit_details(actor,e.user_id,e.operation,e.details) as projected from candidates e
  ), visible as (select * from redacted where projected is not null),
  page as (select * from visible order by id desc limit greatest(1,least(100,coalesce((args->>'limit')::int,30))))
  select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',id::text,
    'actorId',case when tua_private.is_owner(actor) or tua_private.may_view(actor,actor_id) then actor_id end,'userId',user_id,
    'operation',operation,'details',projected,
    'createdAt',created_at,'requestId',request_id) order by id desc),'[]'),
    'nextCursor',case when exists(select from visible where id<(select min(id) from page)) then min(id)::text end) from page
$$;

create function tua_private.change_member(actor uuid,op text,args jsonb) returns jsonb language plpgsql set search_path='' as $$
declare target uuid=(args->>'userId')::uuid; row public.tua_memberships%rowtype; oldgrants jsonb; wanted text=args->>'status';
  m jsonb=args->'mandate'; member_ids uuid[]; emails text[]; scopes uuid[]; actions text[]; audit_only boolean; details jsonb;
begin
  if not tua_private.may_manage(actor,target) then raise sqlstate 'PT403' using message='Gestão não permitida'; end if;
  select * into row from public.tua_memberships where user_id=target for update;
  if not found then raise sqlstate 'PT404' using message='Pessoa não encontrada'; end if;
  if row.version is distinct from (args->>'version')::bigint then raise sqlstate 'PT409' using message='Versão desatualizada'; end if;
  oldgrants=tua_private.grants_for(target);
  if not tua_private.is_owner(actor) and (exists(
    select from tua_private.effective e where e.user_id=target and not exists(
      select from tua_private.mandates m where m.user_id=actor and e.scope_id=any(m.scopes) and e.action=any(m.actions)))
    or exists(select from jsonb_array_elements(oldgrants) g where not exists(
      select from tua_private.mandates m where m.user_id=actor and (g->>'scopeId')::uuid=any(m.scopes))))
    then raise sqlstate 'PT403' using message='A pessoa possui concessões fora do mandato'; end if;
  if op='user.status' then
    if row.management_role='owner' or target=actor then raise sqlstate 'PT403' using message='Titular protegido'; end if;
    if not ((row.status='active' and wanted in ('suspended','revoked')) or (row.status in ('suspended','pending') and wanted='revoked')
      or (row.status='suspended' and wanted='active' and args->'reviewed'='true'::jsonb)) or wanted is null then
      raise sqlstate 'PT409' using message='Transição de estado inválida'; end if;
    -- Explicit boolean is required even when SQL three-valued logic sees a missing field.
    if wanted='active' and args->'reviewed' is distinct from 'true'::jsonb then raise sqlstate 'PT409' using message='Revisão obrigatória'; end if;
    if wanted='revoked' then
      perform tua_private.write_grants(target,'[]');
      delete from tua_private.mandates where user_id=target;
    end if;
    if wanted<>'active' then update tua_private.transfers set status='cancelled' where status='pending' and to_id=target; end if;
    update public.tua_memberships set status=wanted where user_id=target;
    -- The invite cancellation trigger checks the operator's mandate before its target is removed.
    if wanted='revoked' then perform tua_private.remove_mandate_target(target); end if;
    details=jsonb_build_object('before',row.status,'after',wanted,'priorGrants',tua_private.snapshot_grants(oldgrants));
  elsif op='user.grants' then
    if row.status not in ('active','suspended') then raise sqlstate 'PT409' using message='Vínculo indisponível'; end if;
    if jsonb_typeof(args->'grants') is distinct from 'array' or jsonb_array_length(args->'grants')>500 then
       raise sqlstate 'PT422' using message='Concessões inválidas'; end if;
    -- Existing archived assignments keep working and may be removed. New
    -- assignments of that profile still go through the ordinary rejection.
    perform tua_private.check_grants(actor,(select coalesce(jsonb_agg(g),'[]') from jsonb_array_elements(args->'grants') g
      where not (oldgrants @> jsonb_build_array(g) and exists(select from tua_private.profiles p
        where p.id=(g->>'profileId')::uuid and p.archived))));
    perform tua_private.write_grants(target,args->'grants');
    details=jsonb_build_object('before',tua_private.snapshot_grants(oldgrants),'after',tua_private.snapshot_grants(tua_private.grants_for(target)));
  elsif op='user.mandate' then
    if not tua_private.is_owner(actor) or actor=target or row.status<>'active' then
       raise sqlstate 'PT403' using message='Mandato exige titular e membro ativo'; end if;
    if jsonb_typeof(m) is distinct from 'object' or not (m ?& array['members','scopes','actions','emails','auditor'])
       or jsonb_typeof(m->'auditor') is distinct from 'boolean' then raise sqlstate 'PT422' using message='Mandato inválido'; end if;
    member_ids=array(select distinct value::uuid from jsonb_array_elements_text(m->'members'));
    scopes=array(select distinct value::uuid from jsonb_array_elements_text(m->'scopes'));
    actions=array(select distinct value from jsonb_array_elements_text(m->'actions'));
    emails=array(select distinct lower(trim(value)) from jsonb_array_elements_text(m->'emails'));
    audit_only=(m->>'auditor')::boolean;
    if exists(select from unnest(member_ids) x where x=target or not exists(select from public.tua_memberships where user_id=x and management_role='member'))
       or exists(select from unnest(scopes) x where not exists(select from tua_private.scopes where id=x))
       or exists(select from unnest(actions) x where not exists(select from tua_private.actions where code=x))
       or exists(select from unnest(emails) x where x is null or length(x)>254 or x!~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
       then raise sqlstate 'PT422' using message='Referência de mandato inválida'; end if;
    details=jsonb_build_object('before',(select to_jsonb(prior)-'user_id' from tua_private.mandates prior where user_id=target),'after',m);
    delete from tua_private.mandates where user_id=target;
    if audit_only or cardinality(member_ids)+cardinality(emails)+cardinality(scopes)+cardinality(actions)>0 then
      insert into tua_private.mandates values (target,member_ids,emails,scopes,actions,audit_only);
    end if;
  end if;
  update public.tua_memberships set version=version+1,updated_at=now() where user_id=target;
  perform tua_private.audit(actor,op,target,details);
  return jsonb_build_object('id',target);
end $$;

create function tua_private.change_profile(actor uuid,op text,args jsonb) returns jsonb language plpgsql set search_path='' as $$
declare pid uuid=(args->>'id')::uuid; replacement uuid=(args->>'replacementId')::uuid; old_p tua_private.profiles%rowtype;
  caps text[]; before_caps text[]; next_caps text[]; affected jsonb; impact jsonb; archived_flag boolean=coalesce((args->>'archived')::boolean,false);
  display_name text=trim(args->>'name');
begin
  if not tua_private.is_owner(actor) then raise sqlstate 'PT403' using message='Somente o titular pode gerir perfis'; end if;
  if display_name is null or length(display_name) not between 1 and 120 or jsonb_typeof(args->'actions') is distinct from 'array' then
    raise sqlstate 'PT422' using message='Nome e ações são obrigatórios'; end if;
  caps=array(select distinct value from jsonb_array_elements_text(args->'actions') order by value);
  if exists(select from unnest(caps) x where not exists(select from tua_private.actions where code=x)) then
    raise sqlstate 'PT422' using message='Ação inválida'; end if;
  if pid is not null then
    select * into old_p from tua_private.profiles where id=pid;
    if not found then raise sqlstate 'PT404' using message='Perfil não encontrado'; end if;
    if old_p.version is distinct from (args->>'version')::bigint then raise sqlstate 'PT409' using message='Perfil modificado'; end if;
  end if;
  before_caps=array(select action from tua_private.profile_actions where profile_id=pid);
  next_caps=caps;
  if replacement is not null then
    if not archived_flag or pid is null or replacement=pid or not exists(select from tua_private.profiles where id=replacement and not archived)
      then raise sqlstate 'PT422' using message='Perfil substituto inválido'; end if;
    next_caps=array(select action from tua_private.profile_actions where profile_id=replacement);
  end if;
  -- For each assignment, subtract access still supplied by another profile or
  -- direct grant. Editing a shared profile never removes those independent grants.
  with per_scope as (
    select a.user_id,a.scope_id,
      array(select e.action from tua_private.effective e where e.user_id=a.user_id and e.scope_id=a.scope_id
            and e.source<>pid::text) as other_caps,
      d.status='active' and exists(select from tua_private.modules where code='portfolio' and enabled) as enabled
    from tua_private.assignments a join tua_private.directory d on d.id=a.user_id where a.profile_id=pid
  ), delta as (
    select user_id,scope_id,
      array(select c from unnest(next_caps) c where enabled and c<>all(before_caps||other_caps) order by c) as added,
      array(select c from unnest(before_caps) c where enabled and c<>all(next_caps||other_caps) order by c) as removed
    from per_scope
  ), people as (
    select d.id,d.email,d.version,jsonb_agg(jsonb_build_object('scopeId',s.scope_id,'added',s.added,'removed',s.removed)
           order by s.scope_id) as changes
    from delta s join tua_private.directory d on d.id=s.user_id group by d.id,d.email,d.version
  ) select coalesce(jsonb_agg(to_jsonb(people) order by id),'[]') into affected from people;
  impact=jsonb_build_object('affected',affected,
    'added',array(select unnest(next_caps) except select unnest(before_caps)),
    'removed',array(select unnest(before_caps) except select unnest(next_caps)));
  impact=impact||jsonb_build_object('previewToken',md5(jsonb_build_array(
    pid,old_p.version,display_name,archived_flag,caps,replacement,
    (select version from tua_private.profiles where id=replacement),impact)::text));
  if op='profile.preview' then return impact; end if;
  if pid is not null and (args->>'previewToken') is distinct from (impact->>'previewToken') then
    raise sqlstate 'PT409' using message='O impacto mudou. Revise as pessoas e carteiras afetadas'; end if;
  if pid is null then insert into tua_private.profiles(name,archived) values(display_name,archived_flag) returning id into pid;
  else update tua_private.profiles set name=display_name,archived=archived_flag,version=version+1 where id=pid; end if;
  delete from tua_private.profile_actions where profile_id=pid;
  insert into tua_private.profile_actions select pid,unnest(caps);
  if replacement is not null then
    insert into tua_private.assignments select user_id,scope_id,replacement from tua_private.assignments where profile_id=pid on conflict do nothing;
    delete from tua_private.assignments where profile_id=pid;
  end if;
  update public.tua_memberships set version=version+1,updated_at=now() where user_id in (select (v->>'id')::uuid from jsonb_array_elements(affected) v);
  perform tua_private.audit(actor,op,null,jsonb_build_object('profileId',pid,'before',before_caps,'after',caps,'replacementId',replacement,'impact',impact));
  perform tua_private.audit(actor,op,(person->>'id')::uuid,jsonb_build_object('profileId',pid,'replacementId',replacement,
      'changes',person->'changes')) from jsonb_array_elements(affected) person;
  return jsonb_build_object('id',pid);
end $$;

-- RPC is also reachable through PostgREST, so all authorization lives below this boundary.
create function public.tua_admin(p_op text,p_args jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid=auth.uid(); target uuid; identifier uuid; req uuid; cached tua_private.requests%rowtype; result jsonb;
  tx tua_private.transfers%rowtype; mutating boolean;
begin
  if actor is null then raise sqlstate 'PT401' using message='Sessão obrigatória'; end if;
  if jsonb_typeof(p_args) is distinct from 'object' or length(p_args::text)>150000 then raise sqlstate 'PT422' using message='Parâmetros inválidos'; end if;
  mutating=p_op in ('user.status','user.grants','user.mandate','profile.save','scope.create','portfolio.edit','transfer.propose','transfer.accept','transfer.cancel');
  if mutating then perform pg_advisory_xact_lock(81470911); end if;
  if not tua_private.is_active(actor) then raise sqlstate 'PT403' using message='Acesso à TUA indisponível'; end if;
  if mutating then
    req=(p_args->>'requestId')::uuid;
    if req is null then raise sqlstate 'PT422' using message='Identificador de operação obrigatório'; end if;
    select * into cached from tua_private.requests where actor_id=actor and request_id=req;
    if found then
      if cached.operation<>p_op or cached.args<>p_args then raise sqlstate 'PT409' using message='Identificador já utilizado'; end if;
      return cached.result;
    end if;
    perform set_config('tua.request_id',req::text,true);
  end if;
  case
    when p_op in ('me','user.get') then
      target=case when p_op='me' then actor else (p_args->>'userId')::uuid end;
      result=tua_private.user_detail(actor,target);
      if result is null then raise sqlstate 'PT404' using message='Pessoa não encontrada'; end if;
    when p_op='catalog' then result=tua_private.catalog(actor);
    when p_op='users.list' then
      if not tua_private.is_owner(actor) and not exists(select from tua_private.mandates where user_id=actor) then
        raise sqlstate 'PT403' using message='Diretório restrito'; end if;
      result=tua_private.directory_page(actor,p_args);
    when p_op='audit.list' then
      if not tua_private.is_owner(actor) and not exists(select from tua_private.mandates where user_id=actor and auditor) then
        raise sqlstate 'PT403' using message='Histórico restrito'; end if;
      result=tua_private.audit_page(actor,p_args);
    when p_op in ('user.status','user.grants','user.mandate') then result=tua_private.change_member(actor,p_op,p_args);
    when p_op in ('profile.save','profile.preview') then result=tua_private.change_profile(actor,p_op,p_args);
    when p_op='scope.create' then
      if not tua_private.is_owner(actor) then raise sqlstate 'PT403' using message='Gestão de carteiras restrita'; end if;
      insert into tua_private.scopes(name) values(trim(p_args->>'name')) returning id into identifier;
      insert into public.tua_portfolios(id) values(identifier);
      perform tua_private.audit(actor,p_op,null,jsonb_build_object('scopeId',identifier));
      result=jsonb_build_object('id',identifier);
    when p_op in ('portfolio.list','portfolio.export') then
      select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'notes',p.notes,'version',p.version)
        order by s.name),'[]')) into result from public.tua_portfolios p join tua_private.scopes s on s.id=p.id
        where tua_private.business_allowed(actor,p.id,'read') and (p_op='portfolio.list' or tua_private.business_allowed(actor,p.id,'export'));
      if p_op='portfolio.list' then
        result=result||jsonb_build_object('editableOnly',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'version',p.version)
          order by s.name),'[]') from public.tua_portfolios p join tua_private.scopes s on s.id=p.id
          where tua_private.business_allowed(actor,p.id,'edit') and not tua_private.business_allowed(actor,p.id,'read')));
      end if;
    when p_op='portfolio.edit' then
      identifier=(p_args->>'id')::uuid;
      if not tua_private.business_allowed(actor,identifier,'edit') then raise sqlstate 'PT403' using message='Edição sem permissão'; end if;
      if jsonb_typeof(p_args->'notes') is distinct from 'string' then raise sqlstate 'PT422' using message='Anotação inválida'; end if;
      update public.tua_portfolios set notes=p_args->>'notes',version=version+1 where id=identifier and version=(p_args->>'version')::bigint;
      if not found then raise sqlstate 'PT409' using message='Carteira modificada'; end if;
      perform tua_private.audit(actor,p_op,null,jsonb_build_object('scopeId',identifier));
      result=jsonb_build_object('id',identifier);
    when p_op='transfer.propose' then
      if not tua_private.is_owner(actor) or not tua_private.recent_login() then raise sqlstate 'PT403' using message='Entre novamente como titular'; end if;
      target=(p_args->>'userId')::uuid;
      if target=actor or not tua_private.is_active(target) then raise sqlstate 'PT422' using message='Sucessor deve ser membro ativo'; end if;
      update tua_private.transfers set status='expired' where status='pending' and expires_at<=now();
      insert into tua_private.transfers(from_id,to_id,expires_at,status) values(actor,target,now()+interval '24 hours','pending') returning id into identifier;
      perform tua_private.audit(actor,p_op,target,jsonb_build_object('id',identifier));
      result=jsonb_build_object('id',identifier);
    when p_op in ('transfer.accept','transfer.cancel') then
      identifier=(p_args->>'id')::uuid;
      select * into tx from tua_private.transfers where id=identifier and actor in (from_id,to_id) for update;
      if not found then raise sqlstate 'PT404' using message='Transferência não encontrada'; end if;
      if tx.status<>'pending' or tx.expires_at<=now() then raise sqlstate 'PT409' using message='Transferência indisponível'; end if;
      if p_op='transfer.accept' then
        if actor<>tx.to_id or not tua_private.recent_login() or not tua_private.is_owner(tx.from_id) then
          raise sqlstate 'PT403' using message='Aceite recente do sucessor obrigatório'; end if;
        update public.tua_memberships set management_role='member',version=version+1,updated_at=now() where user_id=tx.from_id;
        update public.tua_memberships set management_role='owner',version=version+1,updated_at=now() where user_id=actor;
        delete from tua_private.mandates where user_id=actor;
        perform tua_private.remove_mandate_target(actor);
      end if;
      update tua_private.transfers set status=case when p_op='transfer.accept' then 'accepted' else 'cancelled' end where id=identifier;
      perform tua_private.audit(actor,p_op,tx.to_id,jsonb_build_object('id',identifier,'fromId',tx.from_id,'toId',tx.to_id));
      result=jsonb_build_object('id',identifier);
    else raise sqlstate 'PT422' using message='Operação desconhecida';
  end case;
  if mutating then insert into tua_private.requests values(actor,req,p_op,p_args,result); end if;
  return result;
exception when unique_violation then raise sqlstate 'PT409' using message='Registro já existe';
  when invalid_text_representation or check_violation or not_null_violation or invalid_parameter_value or datetime_field_overflow
     then raise sqlstate 'PT422' using message='Parâmetros inválidos';
end $$;

revoke all on all functions in schema tua_private from public,anon,authenticated;
revoke all on function public.tua_admin(text,jsonb) from public,anon,authenticated;
grant execute on function public.tua_admin(text,jsonb) to authenticated;
commit;

