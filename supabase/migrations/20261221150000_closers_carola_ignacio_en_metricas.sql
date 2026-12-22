begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';
set local jit = off;

-- Carola Damato e Ignacio Joaquín Irusta pasaron a ser closers (commit 2cd7c11) pero
-- las vistas de métricas siguen con la lista vieja de 6 closers. Proyección de lectura:
-- no reescribe agendas, comprobantes, orígenes ni comisiones. Idempotente.

-- 1) Un solo nombre canónico para sus variantes (sin tildes, "Irusta" corto, mayúsculas).
create or replace function public.metricas_normalize_closer_name(value text)
returns text
language sql
immutable
as $$
  select case
    when lower(translate(btrim(coalesce(nullif(btrim(value), ''), 'Sin closer')), 'ÍíÁáÉéÓóÚú', 'IiAaEeOoUu'))
         in ('pablo butera', 'pablo butera vie') then 'Pablo Butera'
    when lower(btrim(coalesce(nullif(btrim(value), ''), 'Sin closer'))) = 'nahuel iasci' then 'Nahuel Iasci'
    when lower(translate(btrim(coalesce(nullif(btrim(value), ''), 'Sin closer')), 'ÍíÁáÉéÓóÚú', 'IiAaEeOoUu'))
         = 'carola damato' then 'Carola Damato'
    when lower(translate(btrim(coalesce(nullif(btrim(value), ''), 'Sin closer')), 'ÍíÁáÉéÓóÚú', 'IiAaEeOoUu'))
         in ('ignacio irusta', 'ignacio joaquin irusta') then 'Ignacio Joaquín Irusta'
    else coalesce(nullif(btrim(value), ''), 'Sin closer')
  end;
$$;

-- 2) Sumarlos a la lista de closers comerciales de las vistas de agenda por webinar.
do $migration$
declare
  target text;
  definition text;
  patched text;
  touched int := 0;
  old_tail constant text := '''Pablo Butera''::text]';
  new_tail constant text := '''Pablo Butera''::text, ''Carola Damato''::text, ''Ignacio Joaquín Irusta''::text]';
begin
  foreach target in array array['closer_webinar_contacts','closer_webinar_leads','agenda_metricas_leads'] loop
    if to_regclass('public.' || target) is null then continue; end if;
    definition := pg_get_viewdef(('public.' || target)::regclass, true);
    if position('Ignacio Joaquín Irusta' in definition) > 0 then continue; end if;
    if position(old_tail in definition) = 0 then continue; end if;
    patched := replace(definition, old_tail, new_tail);
    execute format('create or replace view public.%I as %s', target, rtrim(patched, '; '));
    touched := touched + 1;
  end loop;
  raise notice 'closers: % vistas actualizadas', touched;
end $migration$;

-- 3) Publicar el resultado: refrescar los agregados que dependen de estas vistas.
do $refresh$
declare mv text;
begin
  foreach mv in array array['mv_agenda_totales','mv_agenda_totales_ultimo_origen','mv_agenda_detalle_por_origen_closer','mv_kpi_closers_mensual','mv_ranking_closers_mensual'] loop
    if to_regclass('public.' || mv) is not null then
      execute format('refresh materialized view public.%I', mv);
    end if;
  end loop;
end $refresh$;

notify pgrst, 'reload schema';
commit;
