# Agendas por closer: Webinar

Desde octubre de 2026 el reporte agrupa como Webinar los contactos con esa atribución en origen, origen actual, primer origen o un campo Setter/Setting Webinar informado. Requiere fecha comercial y closer comercial; no cuenta la mera inscripción. Usa fecha_agenda y, si está vacía, fecha_llamada. Sólo completa el indicador Agendó en la proyección si estaba vacío y existe fecha de llamada. No inventa respuesta, asistencia ni aplicabilidad.

La lectura utiliza vistas auxiliares, sin escribir campos CRM, comprobantes, asignaciones o comisiones. Excluye calendarios identificados como CSM, onboarding, cashflow o seguimiento para este fallback. Las fechas conflictivas por GHL ID no se resuelven arbitrariamente. Los comprobantes se vinculan una sola vez por GHL ID y conservan su fecha de agenda si ya la tienen. Club sigue excluido de ventas por las reglas existentes. Los resultados anteriores a octubre mantienen la vista anterior.

Verificación transaccional con rollback, 5/11/2026: octubre 34 agendas, 9 ventas, US$21.450 de facturación. Carlos: 10/3/10.500; Claudio: 8/2/3.000; Mauro: 7/0/0; Patricia: 9/4/7.950. Las nueve ventas indicadas por el usuario coinciden. No se equipara fecha de agenda con fecha de venta: Paula conserva su agenda del 23/10 y Mariano la del 25/10.

El filtro identifica atribución al webinar, no demuestra que todas las agendas se hayan creado en el calendario del lanzamiento: el calendario está vacío en estos nueve casos. No se suman formularios sin fecha.

## Revisión 29/11/2026 (SOL-261128-15)

Control contra la base de producción (sólo lecturas): octubre Webinar 39 agendas / 11 ventas (Patricia 4, Carlos 3, Claudio 3, Mauro 1); noviembre 77 agendas / 7 ventas (Carlos 4, Claudio 2, Mauro 1); 18 agendas ya tomadas para diciembre. Las 18 ventas de comprobantes no-Club coinciden una por una con las filas de la vista (mes de agenda, closer y facturación por agenda). Los productos Club quedan fuera, como siempre.

De las 77 de noviembre, 51 entraron por el calendario «Asesoría de rentabilidad | MEG» (65 con las 14 de diciembre, igual a la lista de 65 del 28/11); las otras 26 entran por la regla de atribución (origen actual, primer origen o campo Setter Webinar). El calendario de la agenda llega vacío en la central, por eso la exclusión de calendarios CSM/onboarding no se aplica a esos contactos.

Carga: la pantalla leía la vista en vivo mediante la función `closer_agendas_read` (3,6 s) en vez de su copia `mv_agenda_detalle_por_origen_closer` (0,4 s; se refresca cada 30 min, no cada 10). Ahora lee la copia y pide la tabla una sola vez (antes eran 2-4 lecturas). La función queda en la base como reserva.

Copias nuevas (29/11/2026, con el ok de Joel): `mv_agenda_totales` (pantalla Agendas Totales; la vista en vivo tardaba 5,4 s) y `mv_kpi_closers_mensual` (KPI Closers; la lectura completa daba timeout). Las refresca el cron `refresh-mv-metricas-agendas` a los 10, 25, 40 y 55 de cada hora, así que los números pueden tener hasta 15 min de demora. Las vistas originales y el cron `refresh-mv-metricas` siguen intactos. Medido en vivo: Agendas Totales 5,6 s → 0,2 s por lectura; KPI Closers completa de error a 0,2 s. Cómo volver atrás: ver el encabezado de `supabase/migrations/20261129020000_mv_agenda_totales_y_kpi_closers.sql`.
