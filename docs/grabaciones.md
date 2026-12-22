# Grabaciones

Página local `/views/grabaciones.html`; acceso para roles total, comercial y CSM según los permisos de la página.

Lee los archivos de GHL de Comercial (`leads_ghl_contacts`) y CSM (`csm_ghl_contacts`) mediante la tabla compacta `recording_area_sources`, sincronizada por triggers, sin consultar Notion. Normaliza tanto los valores escalares de CSM como los objetos `{value,label,type}` de Comercial. Extrae enlaces HTTP/HTTPS, los deduplica por cliente y permite buscar por nombre. La biblioteca se actualiza con una caché de lectura de 60 segundos; la interfaz pagina 20 enlaces.

Cada enlace tiene un identificador estable por GHL ID y URL. Sus comentarios se guardan en `recording_comments`, son visibles al equipo y sólo el autor puede editar o borrar los propios. La API obtiene la identidad de la sesión y exige revisión para editar/borrar, evitando pisar cambios concurrentes. RLS habilitado sin permisos públicos; acceso por servicio autenticado del backend.

Migraciones: `20261008120000_recording_comments.sql`, `20261008121000_recording_sources.sql`, `20261009153000_recording_call_metadata.sql` y `20261027150000_recording_areas.sql`. Aplicar la última migración antes de desplegar la nueva API. No modifica el webhook CSM ni los datos de contactos. Si GHL cambia la URL, se considera otra grabación y los comentarios anteriores se conservan en la base.

Verificación: `node --test test/recordings.test.js`. El cambio de aplicación queda en local; requiere despliegue para habilitar la página en producción.

## Top

Solapas Todas y Top. La selección es compartida y persiste en `recording_top` (migración `20261008123000_recording_top.sql`). Sólo `leonardoalaniz19@gmail.com` y `matirandazzo@gmail.com` pueden agregar o quitar, validado en servidor. Todos los usuarios con acceso a Grabaciones pueden consultar Top y sus comentarios, que siguen vinculados al mismo enlace. Agregar una grabación ya seleccionada no reemplaza su autor original.

La biblioteca muestra `Closer` y `Fecha de llamada` de GHL, ordena primero las fechas recientes y permite combinar cliente, closer y rango de fechas (ambos extremos incluidos). Los filtros también aplican a Top. Las fechas ausentes o inválidas aparecen como “Sin fecha informada” y no entran en un rango seleccionado. La fecha corresponde al contacto en GHL; si contiene varios enlaces no se infieren fechas individuales para cada video. Los IDs de grabación permanecen iguales para conservar comentarios y Top.

## Áreas

El filtro Área ofrece Todas las áreas, Closers, CSM y Capacitación. Cada tarjeta indica el área y el campo de origen. Closers usa `Grabacion de llamadas`, el responsable de `Closer` y `Fecha de llamada`, aunque el contacto sólo exista en Comercial. CSM usa `Grabacion Diagnostico` (fecha `F. diagnostico`), `Grabacion Onboarding`/`Grabacion onboarding` (fecha `F. Onboarding`) y `Grabaciones actividades` (sin inferir una fecha). El catálogo actual llama `Grabacion Diagnostico` al campo cuya clave GHL es `contact.grabacion_onboarding`. Se incluyen sólo valores que contienen enlaces HTTP/HTTPS; las notas de citas no forman parte de este archivo de campos.

Al elegir CSM se limpia y oculta el filtro Closer: el closer comercial no es el responsable de una sesión de CSM. Los filtros de cliente, fechas y Top siguen disponibles. Capacitación mantiene el catálogo seleccionado y las restricciones de acceso para juniors.

La migración carga las grabaciones existentes y mantiene las modificaciones y eliminaciones posteriores por fuente. Si un contacto está en ambos archivos, se deduplica por contacto y enlace, manteniendo los IDs de comentarios y Top. Para enlaces compartidos entre áreas se conservan ambas etiquetas. La copia comercial tiene prioridad para los metadatos disponibles; borrar una copia no elimina la otra.

### Auditoría completa de Closers (27/10/2026)

Se consultaron todas las páginas de GHL filtrando por existencia del campo `Grabacion de llamadas`: 1.044 contactos, 1.014 con URLs HTTP/HTTPS extraíbles y 1.179 enlaces únicos por contacto. Patricia Conti tiene 50 enlaces; la biblioteca anterior contenía 20. Se detectaron 912 enlaces faltantes en total. Los valores sin URL no se convierten en grabaciones.

La migración de áreas también conserva la importación completa desde `recording_sources` con origen `ghl`, para incluir contactos históricos ausentes de ambos archivos. Los triggers de Comercial y CSM siguen incorporando sus novedades; esta importación es una foto de GHL y no constituye una sincronización periódica de contactos que nunca envían eventos a Central.
