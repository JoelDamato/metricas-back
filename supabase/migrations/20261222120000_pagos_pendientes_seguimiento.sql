begin;
create table if not exists public.pagos_pendientes_seguimiento (
 ghlid text primary key check(length(ghlid) between 1 and 100),
 estado text not null check(estado in ('Sin contactar','Contactado','Respondió','No respondió')),
 observaciones text not null default '' check(length(observaciones)<=1000),
 last_receipt_id text not null,
 updated_by text not null,
 updated_at timestamptz not null default now()
);
alter table public.pagos_pendientes_seguimiento enable row level security;
revoke all on public.pagos_pendientes_seguimiento from public,anon,authenticated;
grant select,insert,update on public.pagos_pendientes_seguimiento to service_role;
notify pgrst,'reload schema';
commit;
