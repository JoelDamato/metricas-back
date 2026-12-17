begin;
-- Medios de pago (Central): cuentas, links, dudas y carteles de cambio viven en el mismo almacén de recursos de administración.
alter table public.administration_resources drop constraint if exists administration_resources_kind_check;
alter table public.administration_resources add constraint administration_resources_kind_check
  check (kind in ('team','tutorials','payment_item','payment_faq','payment_notice'));
notify pgrst, 'reload schema';
commit;
