-- Consultorías (SOL-261216-38): cada sesión tiene un slug (/consultoria/<slug>) y el link de Meet
-- al que se manda a los clientes activos. Las crea y edita Nadia desde /consultoria/panel.
create table if not exists public.consultoria_sesiones (
  slug text primary key check (slug ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$' and slug not in ('panel','api','admin','login')),
  nombre text not null,
  meet_url text not null check (meet_url like 'https://%'),
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_email text
);

alter table public.consultoria_sesiones enable row level security;
