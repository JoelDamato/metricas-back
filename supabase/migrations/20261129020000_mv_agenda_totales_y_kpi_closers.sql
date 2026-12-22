-- Copias materializadas de agenda_totales (~5,4 s en vivo, pantalla Agendas) y kpi_closers_mensual (KPI Closers).
-- Aditivo: las vistas originales y el cron refresh-mv-metricas (job 1) quedan intactos.
-- Aplicado en producción el 29-11-2026 con el dale de Joel (SOL-261128-15).
-- Para volver atrás: sacar las entradas agenda_totales y kpi_closers_mensual de MATERIALIZED_VIEWS
-- en supabase.service.js; después select cron.unschedule('refresh-mv-metricas-agendas');
-- drop materialized view public.mv_agenda_totales, public.mv_kpi_closers_mensual;
create materialized view if not exists public.mv_agenda_totales as select * from public.agenda_totales;
revoke all on public.mv_agenda_totales from anon, authenticated;
grant select on public.mv_agenda_totales to service_role;
create unique index if not exists mv_agenda_totales_uk on public.mv_agenda_totales (anio, mes, origen, estrategia_a) nulls not distinct;
create materialized view if not exists public.mv_kpi_closers_mensual as select * from public.kpi_closers_mensual;
revoke all on public.mv_kpi_closers_mensual from anon, authenticated;
grant select on public.mv_kpi_closers_mensual to service_role;
create unique index if not exists mv_kpi_closers_mensual_uk on public.mv_kpi_closers_mensual (anio, mes, closer) nulls not distinct;
select cron.schedule('refresh-mv-metricas-agendas', '10,25,40,55 * * * *',
  $$refresh materialized view concurrently public.mv_agenda_totales; refresh materialized view concurrently public.mv_kpi_closers_mensual;$$);
