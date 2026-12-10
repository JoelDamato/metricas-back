begin;
create table public.commission_webinar_nahuel_rates (
 campaign_date date primary key check(campaign_date between date '2000-01-01' and date '2099-12-31'),
 pct numeric(8,6) not null check(pct between 0 and 1),
 revision integer not null check(revision>0),
 updated_by text not null,
 updated_at timestamptz not null default now()
);
alter table public.commission_webinar_nahuel_rates enable row level security;
revoke all on public.commission_webinar_nahuel_rates from public,anon,authenticated,service_role;
grant select on public.commission_webinar_nahuel_rates to service_role;
create table public.commission_webinar_nahuel_rate_audit (
 id bigint generated always as identity primary key,
 campaign_date date not null references public.commission_webinar_nahuel_rates(campaign_date),
 actor text not null,
 at timestamptz not null default now(),
 before_row jsonb,
 after_row jsonb not null
);
alter table public.commission_webinar_nahuel_rate_audit enable row level security;
revoke all on public.commission_webinar_nahuel_rate_audit from public,anon,authenticated,service_role;

create function public.commission_webinar_nahuel_rate_write(p_campaign date,p_pct numeric,p_revision integer,p_month text,p_actor text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare previous commission_webinar_nahuel_rates%rowtype; saved commission_webinar_nahuel_rates%rowtype; locked boolean;
begin
 p_actor:=lower(btrim(p_actor));
 if coalesce(p_actor,'') not in ('nadia.cavallini@gmail.com','matirandazzo@gmail.com','nahuerandazzo@gmail.com') then raise exception 'Sin permiso para configurar comisiones';end if;
 if p_campaign is null or p_campaign not between date '2000-01-01' and date '2099-12-31'
  or p_pct is null or p_pct<0 or p_pct>1 or p_revision is null or p_revision<0
  or p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception 'Webinar, porcentaje o revisión inválidos';end if;
 select s.locked into locked from commission_month_snapshots s where s.month_key=p_month for share;
 if locked then raise exception 'El mes está cerrado';end if;
 perform pg_advisory_xact_lock(hashtextextended('webinar-nahuel-rate:'||p_campaign::text,0));
 select * into previous from commission_webinar_nahuel_rates where campaign_date=p_campaign;
 if coalesce(previous.revision,0)<>p_revision then
  if previous.revision=p_revision+1 and previous.pct=p_pct then return to_jsonb(previous);end if;
  raise exception 'El porcentaje cambió. Actualizá antes de guardar';
 end if;
 insert into commission_webinar_nahuel_rates(campaign_date,pct,revision,updated_by)
 values(p_campaign,p_pct,p_revision+1,p_actor)
 on conflict(campaign_date) do update set pct=excluded.pct,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=now()
 returning * into saved;
 insert into commission_webinar_nahuel_rate_audit(campaign_date,actor,before_row,after_row)
 values(p_campaign,p_actor,case when previous.revision is null then null else to_jsonb(previous) end,to_jsonb(saved));
 return to_jsonb(saved);
end $$;
revoke all on function public.commission_webinar_nahuel_rate_write(date,numeric,integer,text,text) from public,anon,authenticated;
grant execute on function public.commission_webinar_nahuel_rate_write(date,numeric,integer,text,text) to service_role;
notify pgrst,'reload schema';
commit;
