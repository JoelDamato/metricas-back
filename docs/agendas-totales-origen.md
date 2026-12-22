# Origen de Agendas Totales

La migración `20261027170000_agenda_totales_current_origin.sql` establece un corte fijo:

- Hasta septiembre de 2026 inclusive, los resultados mensuales usan la lógica histórica de `Origen`.
- Desde octubre de 2026, las agendas usan `leads_raw.origen_actual`. Vacíos quedan en `Sin origen`, sin recurrir al campo anterior.

La respuesta de la API conserva la columna `origen`, por lo que el filtro existente sigue funcionando. No cambia el requisito `agendo = 'Agendo'` ni el período definido por `fecha_agenda`.

Ventas y cobranzas de agendas nuevas se atribuyen por el Origen actual del contacto asociado por `ghlid`. La relación produce una fila por contacto; valores actuales contradictorios quedan sin asignar y no duplican importes. Las agendas anteriores al corte mantienen su atribución histórica. Además, la vista pública conserva íntegros los resultados mensuales previos a octubre, incluso si el mes de pago difiere del de la agenda. Las vistas históricas conservan la lógica, no son copias congeladas de los registros.

Las vistas auxiliares sólo admiten lectura de `service_role`; la vista pública conserva sus permisos existentes. El cambio no modifica contactos, comprobantes ni el envío de webhooks desde GHL.

Verificación: `node --test test/agenda-current-origin.test.js`. La prueba transaccional sobre producción (con rollback) preservó 3.193 agendas y las 266 filas de resultados previos a octubre, comparando todas sus columnas. La aplicación repite esas validaciones antes de confirmar.
