begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Existing attempts keep their immutable deadlines and answers. Only the start
-- RPC below assigns the new 20-minute duration; historical 30-minute rows remain valid.
alter table public.training_meg_attempts
  drop constraint training_meg_attempts_check,
  add constraint training_meg_attempts_duration_check check (
    deadline_at = started_at + interval '20 minutes'
    or deadline_at = started_at + interval '30 minutes'
  );

create or replace function public.training_meg_attempt(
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
    values(u.id,coalesce(u.nombre,u.email),u.email,p_version,p_title,p_questions,t,t+interval '20 minutes')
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

revoke all on function public.training_meg_attempt(bigint,text,jsonb,text,text,jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.training_meg_attempt(bigint,text,jsonb,text,text,jsonb,integer) to service_role;
notify pgrst, 'reload schema';
commit;
