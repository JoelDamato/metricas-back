-- Ticket de bienvenida (reunión 23/12/2026): el avance de cada cliente en /bienvenida/<ID de GHL>
-- (formulario, contrato y bienvenida), una fila por venta. Sólo lo usa el servidor.
create table if not exists public.onboarding_clientes (
  token text primary key check (token ~ '^[A-Za-z0-9_-]{32}$'),
  ghlid text not null check (ghlid <> ''),
  nombre text not null default '',
  paso smallint not null default 0 check (paso between 0 and 3),
  sub smallint not null default 0 check (sub between 0 and 4),
  datos jsonb not null default '{}'::jsonb,
  formulario_at timestamptz,
  -- Tipo de contrato + datos con los que se generó: el mismo contrato nunca se genera dos veces.
  contrato_clave text,
  contrato_tipo text,
  contrato_id text,
  contrato_link text,
  contrato_enviado_at timestamptz,
  firmado_at timestamptz,
  bienvenida_at timestamptz,
  ultimo_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by_email text
);
-- Un solo ticket abierto por cliente; una venta nueva después de firmar puede tener el suyo.
create index if not exists onboarding_clientes_ghlid_idx on public.onboarding_clientes (ghlid, created_at desc);
create unique index if not exists onboarding_clientes_abierto_uk on public.onboarding_clientes (ghlid) where firmado_at is null;

alter table public.onboarding_clientes enable row level security;
revoke all on table public.onboarding_clientes from anon, authenticated;
