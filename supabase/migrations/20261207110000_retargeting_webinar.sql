-- Retargeting webinar (SOL-261207-10, Jota 07-12-2026): lista de 392 postulantes de MEG que no agendaron
-- (SOL-261204-33), repartida entre los setters del webinar. Cada setter anota si contactó, el resultado y fechas.
-- Sólo la usa el back con la service role (RLS sin políticas).
create table if not exists public.retargeting_leads (
  id uuid primary key default gen_random_uuid(),
  lista text not null default 'retargeting-2026-12-04',
  orden int not null,                    -- posición en la lista original (rubro por % de compra, WhatsApp, inversión...)
  ghlid text not null,
  nombre text,
  whatsapp text,
  tiene_whatsapp text,
  telefono text,
  mail text,
  instagram text,
  inversion text,
  facturacion text,
  rubro text,                            -- hoja del Excel
  rubros text,
  motivo_no_agendo text,
  decide_solo text,
  cuando_empezar text,
  finanzas text,
  vende_a text,
  origen text,
  fecha_alta text,
  ex_club text,
  setter text,                           -- nombre del usuario de la central a quien se le asignó
  contactado text not null default '' check (contactado in ('', 'si', 'no')),
  resultado text not null default '' check (resultado in ('', 'sin_respuesta', 'respondio', 'interesado', 'agendo', 'no_interesado', 'numero_incorrecto', 'compro')),
  fecha_contacto date,
  fecha_proximo date,                    -- próximo seguimiento
  notas text,
  actualizado_por text,
  actualizado timestamptz,
  creado timestamptz not null default now(),
  unique (lista, ghlid)
);
create index if not exists retargeting_leads_setter on public.retargeting_leads (lista, setter, orden);
alter table public.retargeting_leads enable row level security;
