-- SOL-261118-38: rol CCM (quien vende renovaciones, p. ej. Vale Calmet) en los responsables
-- de comprobantes. Sólo amplía el check; no cambia filas existentes.
alter table public.comprobantes_responsables_config
  drop constraint if exists comprobantes_responsables_role_check;

alter table public.comprobantes_responsables_config
  add constraint comprobantes_responsables_role_check
  check (role in ('Closer', 'Setter', 'Ambos', 'CCM'));
