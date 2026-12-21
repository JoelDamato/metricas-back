-- Registro de ingresos a las consultorías (SOL-261221-16): una fila por cada intento en /consultoria/<slug>,
-- tenga o no acceso. Lo escribe el servidor con la service key; el panel /consultoria/panel/ingresos lo lee.
create table if not exists public.consultoria_ingresos (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  email text not null,
  slug text not null,
  sesion_nombre text not null,
  estado_cliente text not null check (estado_cliente in ('Activo','Moroso','Deudor','Inactivo','No registrado')),
  resultado text not null check (resultado in ('Accedió','Sin acceso'))
);
create index if not exists consultoria_ingresos_created_idx on public.consultoria_ingresos (created_at desc);
create index if not exists consultoria_ingresos_slug_idx on public.consultoria_ingresos (slug, created_at desc);
alter table public.consultoria_ingresos enable row level security;
