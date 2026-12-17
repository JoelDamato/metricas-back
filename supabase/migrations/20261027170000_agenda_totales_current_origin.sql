begin;
set local lock_timeout='5s';
-- A single row per GHL ID prevents duplicate CRM records multiplying receipts.
-- Conflicting current origins are unassigned, never resolved using legacy Origen.
do $migration$
declare columns_sql text; view_name text; definition text;
begin
 if to_regclass('public.agenda_totales_current_origin') is not null then return; end if;
 -- Preserve the old calculations for closed months, including receipts whose
 -- payment and agenda months differ. These are live views, not copied data.
 execute 'create view public.agenda_totales_legacy_base_202609 as ' || pg_get_viewdef('public.agenda_totales_base'::regclass,true);
 execute 'create view public.agenda_totales_legacy_202609 as ' || replace(pg_get_viewdef('public.agenda_totales'::regclass,true),'agenda_totales_base','agenda_totales_legacy_base_202609');
 select string_agg(case when attname='origen' then 'CASE WHEN c.fecha_de_agendamiento < DATE ''2026-10-01'' THEN c.origen ELSE o.origen_actual END AS origen' else format('c.%I',attname) end,', ' order by attnum)
 into columns_sql from pg_attribute where attrelid='public.comprobantes_cash_metricas'::regclass and attnum>0 and not attisdropped;
 execute 'create or replace view public.agenda_comprobantes_origen_actual as select ' || columns_sql || '
 from public.comprobantes_cash_metricas c
 left join (
  select ghlid,case when count(distinct nullif(btrim(origen_actual),''''))=1
   then min(nullif(btrim(origen_actual),'''')) end as origen_actual
  from public.leads_raw where nullif(btrim(ghlid),'''') is not null group by ghlid
 ) o on o.ghlid=c.ghlid';
 foreach view_name in array array['agenda_totales_base','agenda_totales'] loop
  definition:=pg_get_viewdef(format('public.%I',view_name)::regclass,true);
  if definition !~ 'l\.origen\M' and position('l.origen_actual' in definition)=0 then
   raise exception 'Unexpected lead origin definition in %',view_name;
  end if;
  if position('comprobantes_cash_metricas c' in definition)=0 and position('agenda_comprobantes_origen_actual c' in definition)=0 then
   raise exception 'Unexpected receipts source in %',view_name;
  end if;
  if position('2026-10-01' in definition)=0 then
   definition:=regexp_replace(definition,'l\.origen\M','(CASE WHEN l.fecha_agenda < DATE ''2026-10-01'' THEN l.origen ELSE NULLIF(btrim(l.origen_actual), '''') END)','g');
  end if;
  definition:=replace(definition,'comprobantes_cash_metricas c','agenda_comprobantes_origen_actual c');
  if view_name='agenda_totales' then
   execute 'create view public.agenda_totales_current_origin as ' || definition;
  else
   execute format('create or replace view public.%I as %s',view_name,definition);
  end if;
 end loop;
 execute 'create or replace view public.agenda_totales as
  select * from public.agenda_totales_legacy_202609 where anio<2026 or (anio=2026 and mes<10)
  union all
  select * from public.agenda_totales_current_origin where anio>2026 or (anio=2026 and mes>=10)';
end;
$migration$;
revoke all on public.agenda_totales_legacy_base_202609,public.agenda_totales_legacy_202609,public.agenda_totales_current_origin,public.agenda_comprobantes_origen_actual from public,anon,authenticated;
grant select on public.agenda_totales_legacy_base_202609,public.agenda_totales_legacy_202609,public.agenda_totales_current_origin,public.agenda_comprobantes_origen_actual to service_role;
comment on view public.agenda_comprobantes_origen_actual is 'Receipt amounts unchanged. Agenda dates before 2026-10-01 use receipt legacy origin; from October use current lead origin by GHL ID. Missing/conflicting current origins stay unassigned.';
comment on view public.agenda_totales is 'Agendas Totales: before 2026-10-01 by agenda date use origen; from October 2026 use origen_actual. API column remains origen. Fixed historical cutoff.';
notify pgrst,'reload schema';
commit;
