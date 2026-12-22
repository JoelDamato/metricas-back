-- Scalito en la central (SOL-261204-24, Jota 04-12-2026): chat de texto con Scalo y
-- lista de pedidos del cliente. Sólo la usa el back con la service role (RLS sin políticas).

create table if not exists public.scalito_mensajes (
  id uuid primary key default gen_random_uuid(),
  conversacion text not null,            -- email del usuario de la central
  autor_email text,
  autor_nombre text,
  rol text not null check (rol in ('usuario', 'scalito', 'sistema')),
  texto text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'procesando', 'respondido', 'fallo', 'enviado')),
  respuesta_a uuid,
  fecha timestamptz not null default now()
);
create index if not exists scalito_mensajes_conv_fecha on public.scalito_mensajes (conversacion, fecha desc);
create index if not exists scalito_mensajes_pendientes on public.scalito_mensajes (estado) where rol = 'usuario' and estado in ('pendiente', 'procesando');
alter table public.scalito_mensajes enable row level security;

create table if not exists public.scalito_tareas (
  id text primary key,                   -- id del pedido en Scalo (SOL-…)
  titulo text not null,
  estado text not null,                  -- recibida | en_progreso | esperando_dato | para_probar | esperando_ok | activa | terminada | cancelada
  pidio text,
  creada timestamptz,
  actualizada timestamptz,
  sincronizada timestamptz not null default now()
);
create index if not exists scalito_tareas_actualizada on public.scalito_tareas (actualizada desc);
alter table public.scalito_tareas enable row level security;

-- Latido del proceso que contesta (para mostrar «Scalito está conectado» en la página).
create table if not exists public.scalito_estado (
  clave text primary key,
  valor jsonb,
  actualizado timestamptz not null default now()
);
alter table public.scalito_estado enable row level security;
