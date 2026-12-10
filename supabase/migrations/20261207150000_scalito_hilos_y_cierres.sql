-- Scalito en la central (SOL-261204-24, Jota 07-12-2026): un hilo por pedido y botón «dar por terminada».
-- tarea = id del pedido (SOL-…) del hilo; null = charla general.
alter table public.scalito_mensajes add column if not exists tarea text;
create index if not exists scalito_mensajes_conv_tarea_fecha on public.scalito_mensajes (conversacion, tarea, fecha desc);

-- Pedidos que alguien dio por terminados desde la página. El Scalito del servidor los registra en el
-- registro de pedidos de Scalo (aplicado) y el espejo de scalito_tareas los muestra terminados.
create table if not exists public.scalito_cierres (
  id uuid primary key default gen_random_uuid(),
  tarea text not null,
  email text not null,
  nombre text,
  estado_anterior text,
  fecha timestamptz not null default now(),
  aplicado timestamptz,
  error text
);
create index if not exists scalito_cierres_sin_aplicar on public.scalito_cierres (fecha) where aplicado is null;
alter table public.scalito_cierres enable row level security;
