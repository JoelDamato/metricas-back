begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Private evaluator key from Clave_MEG.docx. This helper is never called by
-- participant RPCs. Written answers remain manual references, not score inputs.
create function public.training_meg_grade(
  p_version text, p_questions jsonb, p_answers jsonb, p_detail boolean default false
) returns jsonb language plpgsql immutable set search_path = pg_catalog, public as $$
declare
  answer_key constant jsonb := '{
    "q1":{"correctOption":"b"},"q2":{"correctOption":"c"},"q3":{"correctOption":"a"},
    "q4":{"correctOption":"b"},"q5":{"correctOption":"c"},
    "q6":{"correctOption":"c","referenceText":"Necesita incorporar un sistema y registrar sus operaciones. Retomar en seis meses para evaluar los datos disponibles."},
    "q7":{"correctOption":"b","referenceText":"La facturación mensual del caso está por debajo del perfil trabajado, aunque tenga sistema y antigüedad."},
    "q8":{"correctOption":"a"},"q9":{"correctOption":"c"},"q10":{"correctOption":"b"},
    "q11":{"correctOption":"a"},"q12":{"correctOption":"c"},"q13":{"correctOption":"b"},
    "q14":{"correctOption":"a"},"q15":{"correctOption":"c"},
    "q16":{"correctOption":"d","referenceText":"Aclarar quién implementa, qué acompañamiento recibe y confirmar si esa modalidad le sirve antes de cobrar."},
    "q17":{"correctOption":"b"},"q18":{"correctOption":"a"},"q19":{"correctOption":"b"},
    "q20":{"correctOption":"d","referenceText":"Primero averiguar qué necesita pensar. Ejemplo: «Claro, ¿qué punto de lo que vimos te gustaría pensar un poco más?»"}
  }'::jsonb;
  q jsonb; question_id text; expected_options integer; correct boolean;
  correct_count integer := 0; question_results jsonb := '{}'::jsonb;
begin
  if p_version is distinct from 'meg-v1' or p_questions is null
    or jsonb_typeof(p_questions) <> 'array' or p_answers is null or jsonb_typeof(p_answers) <> 'object'
  then return null; end if;
  if jsonb_array_length(p_questions) <> 20
    or (select count(distinct value->>'id') from jsonb_array_elements(p_questions)) <> 20
  then return null; end if;
  for q in select value from jsonb_array_elements(p_questions) loop
    question_id := q->>'id';
    if question_id is null or not (answer_key ? question_id)
      or q->'options' is null or jsonb_typeof(q->'options') <> 'array'
    then return null; end if;
    expected_options := case when question_id in ('q7','q16','q19','q20') then 4 else 3 end;
    if jsonb_array_length(q->'options') <> expected_options
      or (select count(distinct value->>'id') from jsonb_array_elements(q->'options')) <> expected_options
      or exists(select 1 from jsonb_array_elements(q->'options') o
        where o->>'id' is null or not (o->>'id' = any(case when expected_options=4 then array['a','b','c','d'] else array['a','b','c'] end)))
    then return null; end if;
    correct := coalesce(p_answers->question_id->'option' = answer_key->question_id->'correctOption',false);
    if correct then correct_count := correct_count + 1; end if;
    if p_detail then
      question_results := question_results || jsonb_build_object(question_id,
        (answer_key->question_id) || jsonb_build_object('correct',correct));
    end if;
  end loop;
  return jsonb_build_object('percentage',correct_count*5,'correctCount',correct_count,'totalQuestions',20,
    'passed',correct_count*5 > 80,'threshold',80,'keyVersion','meg-v1-key-1')
    || case when p_detail then jsonb_build_object('questionResults',question_results) else '{}'::jsonb end;
end $$;

create or replace function public.training_meg_review(p_reviewer_id bigint, p_id uuid default null, p_offset integer default 0)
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
      'grade',public.training_meg_grade(a.content_version,a.questions,a.answers,true),
      'questionCount',jsonb_array_length(a.questions),'answeredCount',(select count(*) from jsonb_each(a.answers) v
        where coalesce(v.value->>'option','') <> '' or btrim(coalesce(v.value->>'text','')) <> '')));
  end if;
  -- Slice first, then grade at most 51 rows; no per-submission API calls or keys in this list.
  select coalesce(jsonb_agg(r order by r."submittedAt" desc,r."attemptId" desc),'[]'::jsonb) into result_rows from (
    select id as "attemptId",user_id::text as "userId",user_name as name,user_email as email,status,
      started_at as "startedAt",deadline_at as "deadlineAt",closed_at as "submittedAt",content_version as version,
      public.training_meg_grade(content_version,questions,answers,false) as grade,
      jsonb_array_length(questions) as "questionCount",(select count(*) from jsonb_each(answers) v
        where coalesce(v.value->>'option','') <> '' or btrim(coalesce(v.value->>'text','')) <> '') as "answeredCount"
    from (select * from public.training_meg_attempts where status <> 'in_progress'
      order by closed_at desc,id desc limit 51 offset p_offset) page
  ) r;
  return jsonb_build_object('ok',true,'rows',result_rows,'serverNow',clock_timestamp());
end $$;

revoke all on function public.training_meg_grade(text,jsonb,jsonb,boolean) from public, anon, authenticated, service_role;
revoke all on function public.training_meg_review(bigint,uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.training_meg_review(bigint,uuid,integer) to service_role;
notify pgrst, 'reload schema';
commit;
