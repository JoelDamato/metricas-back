begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- A separate assessment: DISC's restart/delete rules do not apply to MEG.
create table public.training_meg_attempts (
  id uuid primary key default gen_random_uuid(),
  -- Identity survives account deletion; existing user administration can still delete accounts.
  -- RPC verifies the active account on every operation. A recreated account has a new id.
  user_id bigint not null unique,
  user_name text not null,
  user_email text not null,
  content_version text not null,
  title text not null,
  questions jsonb not null check (jsonb_typeof(questions) = 'array'),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  revision integer not null default 0 check (revision >= 0),
  status text not null default 'in_progress' check (status in ('in_progress','submitted','expired')),
  started_at timestamptz not null,
  deadline_at timestamptz not null,
  closed_at timestamptz,
  check (deadline_at = started_at + interval '30 minutes'),
  check ((status = 'in_progress' and closed_at is null) or (status <> 'in_progress' and closed_at is not null))
);
create index training_meg_expiry_idx on public.training_meg_attempts(deadline_at) where status = 'in_progress';
create index training_meg_closed_idx on public.training_meg_attempts(closed_at desc, id desc) where status <> 'in_progress';
alter table public.training_meg_attempts enable row level security;
revoke all on public.training_meg_attempts from public, anon, authenticated, service_role;

-- The service uses RPC only. There is deliberately no reset or delete operation.
create function public.training_meg_protect_attempt() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'DELETE' then raise exception 'MEG_ATTEMPT_IMMUTABLE'; end if;
  if old.status <> 'in_progress' then raise exception 'MEG_ATTEMPT_IMMUTABLE'; end if;
  if (new.id,new.user_id,new.user_name,new.user_email,new.content_version,new.title,new.questions,new.started_at,new.deadline_at)
     is distinct from
     (old.id,old.user_id,old.user_name,old.user_email,old.content_version,old.title,old.questions,old.started_at,old.deadline_at)
  then raise exception 'MEG_ATTEMPT_IMMUTABLE'; end if;
  if new.status = 'expired' and (new.answers is distinct from old.answers or new.revision <> old.revision or new.closed_at <> old.deadline_at)
  then raise exception 'MEG_EXPIRED_DRAFT_IMMUTABLE'; end if;
  if clock_timestamp() >= old.deadline_at and new.status <> 'expired' then raise exception 'MEG_DEADLINE_REACHED'; end if;
  return new;
end $$;
create trigger training_meg_protect before update or delete on public.training_meg_attempts
for each row execute function public.training_meg_protect_attempt();

create function public.training_meg_participant_payload(a public.training_meg_attempts)
returns jsonb language sql volatile set search_path = pg_catalog, public as $$
  select jsonb_build_object('ok',true,'status',a.status,'attemptId',a.id,'startedAt',a.started_at,
    'deadlineAt',a.deadline_at,'submittedAt',a.closed_at,'serverNow',clock_timestamp(),'revision',a.revision)
    || case when a.status = 'in_progress' then jsonb_build_object('answers',a.answers,'questions',a.questions,
      'version',a.content_version,'title',a.title) else '{}'::jsonb end;
$$;

-- Validates the stored question snapshot, never a schema supplied with a save.
create function public.training_meg_answers_valid(p_questions jsonb, p_answers jsonb, p_complete boolean)
returns boolean language plpgsql immutable set search_path = pg_catalog, public as $$
declare q jsonb; a jsonb; option_value jsonb; text_value jsonb;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or octet_length(p_answers::text) > 100000 then return false; end if;
  if exists(select 1 from jsonb_object_keys(p_answers) k where not exists(select 1 from jsonb_array_elements(p_questions) question_row where question_row->>'id'=k)) then return false; end if;
  for q in select value from jsonb_array_elements(p_questions) loop
    a := coalesce(p_answers->(q->>'id'),'{}'::jsonb);
    if jsonb_typeof(a) <> 'object' or exists(select 1 from jsonb_object_keys(a) k where k not in ('option','text')) then return false; end if;
    option_value := a->'option'; text_value := a->'text';
    if option_value is not null and option_value <> 'null'::jsonb then
      if jsonb_typeof(option_value) <> 'string' or not exists(select 1 from jsonb_array_elements(q->'options') o where o->>'id'=a->>'option') then return false; end if;
    elsif p_complete and coalesce((q->>'required')::boolean,true) and jsonb_array_length(q->'options') > 0 then return false;
    end if;
    if text_value is not null and text_value <> 'null'::jsonb then
      if jsonb_typeof(text_value) <> 'string' or char_length(a->>'text') > 4000 then return false; end if;
      if not coalesce((q->>'allowText')::boolean,false) and a->>'text' <> '' then return false; end if;
    end if;
    if p_complete and coalesce((q->>'textRequired')::boolean,false) and btrim(coalesce(a->>'text','')) = '' then return false; end if;
  end loop;
  return true;
end $$;

create function public.training_meg_attempt(
  p_user_id bigint, p_action text, p_questions jsonb default null, p_version text default null,
  p_title text default null, p_answers jsonb default null, p_revision integer default null
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare a public.training_meg_attempts%rowtype; u public.metricas_usuarios%rowtype; t timestamptz; same_retry boolean;
begin
  select * into u from public.metricas_usuarios where id=p_user_id and activo=true;
  if not found then return jsonb_build_object('ok',false,'code','UNAUTHORIZED'); end if;
  if p_action is null or p_action not in ('status','start','save','submit') then return jsonb_build_object('ok',false,'code','INVALID_ACTION'); end if;
  if p_action = 'start' then
    if p_questions is null or jsonb_typeof(p_questions) <> 'array' then return jsonb_build_object('ok',false,'code','INVALID_CATALOG'); end if;
    if jsonb_array_length(p_questions) not between 1 and 100 or nullif(p_version,'') is null or nullif(p_title,'') is null then return jsonb_build_object('ok',false,'code','INVALID_CATALOG'); end if;
    t := clock_timestamp();
    insert into public.training_meg_attempts(user_id,user_name,user_email,content_version,title,questions,started_at,deadline_at)
    values(u.id,coalesce(u.nombre,u.email),u.email,p_version,p_title,p_questions,t,t+interval '30 minutes')
    on conflict(user_id) do nothing;
  end if;
  select * into a from public.training_meg_attempts where user_id=p_user_id for update;
  if not found then
    return jsonb_build_object('ok',p_action='status','code',case when p_action='status' then null else 'NOT_STARTED' end,'status','not_started','serverNow',clock_timestamp());
  end if;
  -- Check wall time AFTER waiting for the row lock, not transaction-start now().
  t := clock_timestamp();
  if a.status='in_progress' and t >= a.deadline_at then
    update public.training_meg_attempts set status='expired',closed_at=deadline_at where id=a.id returning * into a;
  end if;
  if a.status <> 'in_progress' or p_action in ('status','start') then return public.training_meg_participant_payload(a); end if;
  if p_revision is null or p_revision < 0 or not public.training_meg_answers_valid(a.questions,p_answers,p_action='submit') then
    return jsonb_build_object('ok',false,'code','INVALID_ANSWERS');
  end if;
  same_retry := p_revision=a.revision-1 and p_answers=a.answers;
  if p_revision <> a.revision and not same_retry then
    return public.training_meg_participant_payload(a) || jsonb_build_object('ok',false,'code','REVISION_CONFLICT');
  end if;
  -- Validation can also straddle the deadline. Never accept those late changes.
  t := clock_timestamp();
  if t >= a.deadline_at then
    update public.training_meg_attempts set status='expired',closed_at=deadline_at where id=a.id returning * into a;
  elsif not same_retry or p_action='submit' then
    update public.training_meg_attempts set answers=p_answers,revision=revision+1,
      status=case when p_action='submit' then 'submitted' else 'in_progress' end,
      closed_at=case when p_action='submit' then t else null end
    where id=a.id returning * into a;
  end if;
  return public.training_meg_participant_payload(a);
end $$;

create function public.training_meg_review(p_reviewer_id bigint, p_id uuid default null, p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare a public.training_meg_attempts%rowtype; result_rows jsonb;
begin
  if not exists(select 1 from public.metricas_usuarios where id=p_reviewer_id and activo=true
    and lower(btrim(email)) in ('leonardoalaniz19@gmail.com','matirandazzo@gmail.com'))
  then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then return jsonb_build_object('ok',false,'code','INVALID_OFFSET'); end if;
  update public.training_meg_attempts set status='expired',closed_at=deadline_at
    where status='in_progress' and deadline_at <= clock_timestamp();
  if p_id is not null then
    select * into a from public.training_meg_attempts where id=p_id;
    if not found then return jsonb_build_object('ok',false,'code','NOT_FOUND'); end if;
    if a.status='in_progress' then return jsonb_build_object('ok',false,'code','IN_PROGRESS'); end if;
    return jsonb_build_object('ok',true,'row',jsonb_build_object('attemptId',a.id,'userId',a.user_id::text,
      'name',a.user_name,'email',a.user_email,'status',a.status,'startedAt',a.started_at,'deadlineAt',a.deadline_at,
      'submittedAt',a.closed_at,'version',a.content_version,'title',a.title,'questions',a.questions,'answers',a.answers,
      'questionCount',jsonb_array_length(a.questions),'answeredCount',(select count(*) from jsonb_each(a.answers) v
        where coalesce(v.value->>'option','') <> '' or btrim(coalesce(v.value->>'text','')) <> '')));
  end if;
  select coalesce(jsonb_agg(r),'[]'::jsonb) into result_rows from (
    select id as "attemptId",user_id::text as "userId",user_name as name,user_email as email,status,
      started_at as "startedAt",deadline_at as "deadlineAt",closed_at as "submittedAt",content_version as version,
      jsonb_array_length(questions) as "questionCount",(select count(*) from jsonb_each(answers) v
        where coalesce(v.value->>'option','') <> '' or btrim(coalesce(v.value->>'text','')) <> '') as "answeredCount"
    from public.training_meg_attempts where status <> 'in_progress' order by closed_at desc,id desc limit 51 offset p_offset
  ) r;
  return jsonb_build_object('ok',true,'rows',result_rows,'serverNow',clock_timestamp());
end $$;

revoke all on function public.training_meg_protect_attempt() from public, anon, authenticated, service_role;
revoke all on function public.training_meg_participant_payload(public.training_meg_attempts) from public, anon, authenticated, service_role;
revoke all on function public.training_meg_answers_valid(jsonb,jsonb,boolean) from public, anon, authenticated, service_role;
revoke all on function public.training_meg_attempt(bigint,text,jsonb,text,text,jsonb,integer) from public, anon, authenticated, service_role;
revoke all on function public.training_meg_review(bigint,uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.training_meg_attempt(bigint,text,jsonb,text,text,jsonb,integer) to service_role;
grant execute on function public.training_meg_review(bigint,uuid,integer) to service_role;
notify pgrst, 'reload schema';
commit;
