begin;
set local lock_timeout = '5s';
set local statement_timeout = '90s';
set local jit = off;

-- Match the already-established closer report fallback. This is a reporting
-- projection: original appointments, receipts, commission attribution and cash
-- dates are never written. Keep each report's own origin/strategy attribution.
do $migration$
declare
  columns_sql text;
  definition text;
  target text;
begin
  select string_agg(case
    when attname = 'fecha_agenda' then
      'case when w.agenda_date >= DATE ''2026-10-01'' then coalesce(l.fecha_agenda,l.fecha_llamada::timestamp) else l.fecha_agenda end as fecha_agenda'
    when attname = 'agendo' then
      'case when w.agenda_date >= DATE ''2026-10-01'' and (l.fecha_agenda is null or l.fecha_agenda >= DATE ''2026-10-01'') and l.fecha_llamada is not null and nullif(btrim(l.agendo),'''') is null then ''Agendo'' else l.agendo end as agendo'
    else format('l.%I',attname) end, ', ' order by attnum)
  into columns_sql from pg_attribute
  where attrelid='public.leads_raw'::regclass and attnum>0 and not attisdropped;
  execute 'create or replace view public.agenda_metricas_leads as select ' || columns_sql || '
    from public.leads_raw l left join public.closer_webinar_contacts w on w.ghlid=l.ghlid
    and public.metricas_normalize_closer_name(l.closer) in (''Carlos Tu'',''Claudio Nicolini'',''Mauro Gaitan'',''Patricia Conti'',''Walter Alegre'',''Pablo Butera'')
    and coalesce(l.calendario_agendado,'''') !~* ''csm|onboarding|cashflow|seguimiento''';

  select string_agg(case when attname = 'fecha_de_agendamiento' then
      'case when w.agenda_date >= DATE ''2026-10-01'' then coalesce(c.fecha_de_agendamiento,w.agenda_date at time zone ''UTC'') else c.fecha_de_agendamiento end as fecha_de_agendamiento'
    else format('c.%I',attname) end, ', ' order by attnum)
  into columns_sql from pg_attribute
  where attrelid='public.comprobantes_cash_metricas'::regclass and attnum>0 and not attisdropped;
  execute 'create or replace view public.agenda_metricas_comprobantes as select ' || columns_sql || '
    from public.comprobantes_cash_metricas c left join public.closer_webinar_contacts w on w.ghlid=c.ghlid';

  foreach target in array array['agenda_comprobantes_origen_actual','agenda_totales_base','agenda_totales_current_origin','agenda_totales_ultimo_origen'] loop
    definition := pg_get_viewdef(('public.' || target)::regclass,true);
    if target in ('agenda_comprobantes_origen_actual','agenda_totales_ultimo_origen') then
      if definition !~ '\m(comprobantes_cash_metricas|agenda_metricas_comprobantes)\M' then
        raise exception 'Unexpected receipt source in %', target;
      end if;
      definition := regexp_replace(definition,'\mcomprobantes_cash_metricas\M','agenda_metricas_comprobantes','g');
    end if;
    if target <> 'agenda_comprobantes_origen_actual' then
      if definition !~ '\m(leads_raw|agenda_metricas_leads)\M' then
        raise exception 'Unexpected agenda source in %', target;
      end if;
      definition := regexp_replace(definition,'\mleads_raw\M','agenda_metricas_leads','g');
    end if;
    execute format('create or replace view public.%I as %s',target,definition);
  end loop;
end $migration$;

revoke all on public.agenda_metricas_leads,public.agenda_metricas_comprobantes from public,anon,authenticated;
grant select on public.agenda_metricas_leads,public.agenda_metricas_comprobantes to service_role;

-- Publish the corrected aggregate atomically with the new reporting views.
do $refresh$
begin
  if to_regclass('public.mv_agenda_totales') is not null then
    refresh materialized view concurrently public.mv_agenda_totales;
  end if;
end $refresh$;
notify pgrst,'reload schema';
commit;
