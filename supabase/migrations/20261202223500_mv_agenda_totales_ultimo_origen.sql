begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
set local jit=off;

-- Keep the corrected date fallback fast, with the same refresh cadence as Totales.
create materialized view if not exists public.mv_agenda_totales_ultimo_origen as
  select * from public.agenda_totales_ultimo_origen;
revoke all on public.mv_agenda_totales_ultimo_origen from public,anon,authenticated;
grant select on public.mv_agenda_totales_ultimo_origen to service_role;
create unique index if not exists mv_agenda_totales_ultimo_origen_uk
  on public.mv_agenda_totales_ultimo_origen(anio,mes,origen,estrategia_a) nulls not distinct;

do $job$
declare existing record;
begin
  select * into strict existing from cron.job where jobname='refresh-mv-metricas-agendas';
  if position('mv_agenda_totales_ultimo_origen' in existing.command)=0 then
    perform cron.schedule(existing.jobname,existing.schedule,
      existing.command || ' refresh materialized view concurrently public.mv_agenda_totales_ultimo_origen;');
  end if;
end $job$;
notify pgrst,'reload schema';
commit;
