begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Interpret the four original written fields using the corrected rule without
-- rewriting frozen question snapshots, drafts, deadlines, or completed attempts.
create function public.training_meg_effective_questions(p_questions jsonb)
returns jsonb language sql immutable set search_path = pg_catalog, public as $$
  select coalesce(jsonb_agg(
    case when q->>'id' in ('q6','q7','q16','q20')
      and q->'allowText' = 'true'::jsonb and q->'textRequired' = 'true'::jsonb
      and not (q ? 'textRequiredOptions')
    then q || jsonb_build_object('textRequired',false,'textRequiredOptions',
      (select coalesce(jsonb_agg(o->'id' order by option_position),'[]'::jsonb)
       from jsonb_array_elements(q->'options') with ordinality as options(o,option_position)
       where lower(btrim(o->>'label',' .')) = 'ninguna de las anteriores'))
    else q end order by question_position), '[]'::jsonb)
  from jsonb_array_elements(p_questions) with ordinality as questions(q,question_position);
$$;

create or replace function public.training_meg_participant_payload(a public.training_meg_attempts)
returns jsonb language sql volatile set search_path = pg_catalog, public as $$
  select jsonb_build_object('ok',true,'status',a.status,'attemptId',a.id,'startedAt',a.started_at,
    'deadlineAt',a.deadline_at,'submittedAt',a.closed_at,'serverNow',clock_timestamp(),'revision',a.revision)
    || case when a.status = 'in_progress' then jsonb_build_object('answers',a.answers,
      'questions',public.training_meg_effective_questions(a.questions),
      'version',a.content_version,'title',a.title) else '{}'::jsonb end;
$$;

-- Both old and new attempts use the same conditional rule. An explicit array,
-- including [], takes precedence over the old unconditional textRequired flag.
create or replace function public.training_meg_answers_valid(p_questions jsonb, p_answers jsonb, p_complete boolean)
returns boolean language plpgsql immutable set search_path = pg_catalog, public as $$
declare q jsonb; a jsonb; option_value jsonb; text_value jsonb; needs_text boolean;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or octet_length(p_answers::text) > 100000 then return false; end if;
  if exists(select 1 from jsonb_object_keys(p_answers) k where not exists(select 1 from jsonb_array_elements(p_questions) question_row where question_row->>'id'=k)) then return false; end if;
  for q in select value from jsonb_array_elements(public.training_meg_effective_questions(p_questions)) loop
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
    needs_text := case when q ? 'textRequiredOptions'
      then coalesce((q->'textRequiredOptions') ? (a->>'option'),false)
      else coalesce((q->>'textRequired')::boolean,false) end;
    -- Same whitespace set as JavaScript String.trim(), including pasted NBSP/BOM.
    if p_complete and needs_text and btrim(coalesce(a->>'text',''),
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') = ''
    then return false; end if;
  end loop;
  return true;
end $$;

revoke all on function public.training_meg_effective_questions(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.training_meg_participant_payload(public.training_meg_attempts) from public, anon, authenticated, service_role;
revoke all on function public.training_meg_answers_valid(jsonb,jsonb,boolean) from public, anon, authenticated, service_role;
notify pgrst, 'reload schema';
commit;
