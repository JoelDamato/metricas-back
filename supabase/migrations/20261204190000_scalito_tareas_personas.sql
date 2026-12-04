-- Scalito en la central (SOL-261204-24, cambio pedido por Nadia 04-12-2026): cada pedido guarda
-- los emails de la central de quienes lo pidieron o lo siguen, para mostrar por defecto «Mis pedidos».
alter table public.scalito_tareas add column if not exists personas text[] not null default '{}';
create index if not exists scalito_tareas_personas on public.scalito_tareas using gin (personas);
