-- Derive debt from receipts, never from the legacy monto_incobrable cache.
begin;
set local lock_timeout = '5s';

create or replace view public.ranking_saldo_venta with (security_invoker=true) as
with identities as (
  select c.*,
    coalesce('ghl:'||nullif(btrim(c.ghlid),''),
      'ghl:'||nullif(btrim(l.ghlid),''),
      'lead:'||nullif(c.cliente,''),'receipt:'||c.id) as client_key
  from public.comprobantes c
  left join public.leads_raw l on l.id=c.cliente
), client_sales as (
  select client_key,count(*) as sale_count,min(id) as only_sale
  from identities where lower(btrim(tipo))='venta' group by client_key
), movements as (
  select
    c.client_key,
    case when lower(btrim(c.tipo)) = 'venta' then c.id
      when linked.id is not null then linked.id
      when cs.sale_count=1 then cs.only_sale end as sale_id,
    case when lower(btrim(c.tipo)) in ('devolucion','devolución')
      then coalesce(c.facturacion,0) else 0 end as returned_invoice,
    case when lower(btrim(c.tipo)) in ('devolucion','devolución')
      then -coalesce(c.cash_collected,0) else coalesce(c.cash_collected,0) end as paid
  from identities c
  left join identities linked on linked.id=c.venta_relacionada and lower(btrim(linked.tipo))='venta'
  left join client_sales cs on cs.client_key=c.client_key
  where lower(btrim(coalesce(c.estado,''))) = 'conciliado'
    and lower(coalesce(c.rebotar_pago::text,'false')) not in ('true','1')
    and lower(btrim(c.tipo)) in ('venta','cobranza','devolucion','devolución')
    and (c.f_acreditacion is null or
      (c.f_acreditacion at time zone 'America/Argentina/Buenos_Aires')::date
        <= (now() at time zone 'America/Argentina/Buenos_Aires')::date)
), totals as (
  select sale_id, sum(returned_invoice) as returned_invoice, sum(paid) as paid
  from movements group by sale_id
), unresolved as (
  -- Never guess which sale/closer owns an unallocated historical movement.
  select distinct client_key from movements
  where sale_id is null and (paid<>0 or returned_invoice<>0)
)
select s.id,
  case when u.client_key is null then
    greatest(coalesce(s.facturacion,0)-coalesce(t.returned_invoice,0)-coalesce(t.paid,0),0)
  end as saldo,
  u.client_key is not null as requiere_revision
from identities s
left join totals t on t.sale_id=s.id
left join unresolved u on u.client_key=s.client_key
where lower(btrim(s.tipo))='venta';

do $$
declare cols text;
begin
  select string_agg(case when attname='monto_incobrable' then
    'case when lower(btrim(coalesce(c.tipo, ''''))) = ''venta''
      and p.last_payment is not null
      and (now() at time zone ''America/Argentina/Buenos_Aires'')::date
        - (p.last_payment at time zone ''America/Argentina/Buenos_Aires'')::date > 60
      then coalesce(b.saldo,0) else 0::numeric end as monto_incobrable'
    else format('c.%I',attname) end, ', ' order by attnum) into cols
  from pg_attribute
  where attrelid='public.comprobantes_cash_metricas'::regclass and attnum>0 and not attisdropped;
  execute 'create or replace view public.comprobantes_ranking_metricas with (security_invoker=true) as select '
    ||cols||' from public.comprobantes_cash_metricas c
    left join public.ranking_ultimo_pago_cliente p on p.id=c.id
    left join public.ranking_saldo_venta b on b.id=c.id';
end; $$;

revoke all on public.ranking_saldo_venta from public,anon,authenticated;
grant select on public.ranking_saldo_venta to service_role;
comment on view public.ranking_saldo_venta is
  'Saldo por venta desde comprobantes: facturación menos devoluciones conciliadas menos pagos brutos conciliados netos de reintegros. Excluye rebotes y acreditaciones futuras. Cobranzas sin vínculo se asignan sólo si el cliente tiene una venta única; con varias ventas requiere_revision=true y saldo nulo, sin inventar atribución.';
comment on view public.comprobantes_ranking_metricas is
  'Incobrable calculado al consultar: saldo real por venta cuando transcurrieron más de 60 días desde el último pago conciliado del cliente. Sin fecha verificable no clasifica automáticamente. Conserva atribución al mes y closer de la venta.';
notify pgrst,'reload schema';
commit;
