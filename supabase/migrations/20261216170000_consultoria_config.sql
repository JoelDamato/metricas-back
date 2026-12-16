-- Página pública /consultoria (SOL-261216-38): el link de la reunión (Meet) al que se redirige
-- a los clientes activos. Lo edita Nadia desde la propia página, con sesión de la central.
create table if not exists public.consultoria_config (
  id integer primary key check (id = 1),
  meet_url text,
  updated_at timestamptz not null default now(),
  updated_by_email text
);

insert into public.consultoria_config (id) values (1) on conflict (id) do nothing;

alter table public.consultoria_config enable row level security;
