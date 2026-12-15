# Central de tickets

La sección está disponible en `/views/tickets.html` desde el Dashboard y el menú lateral. Los usuarios con acceso pueden crear tickets y consultar las solicitudes del equipo y sus imágenes. El rol `total` puede actualizar el estado desde cada ticket (Abierto, En progreso, Resuelto o Cerrado).

El formulario registra cliente, área, asunto, detalle, solicitante y una imagen opcional (PNG, JPG o WebP de hasta 5 MB). El listado permite buscar y filtrar por cliente, área y estado. Incluye los tickets resueltos y cerrados para que se pueda consultar el historial.

Los tickets y sus imágenes se guardan en Supabase (`support_tickets`). La función `support_tickets_mutate` aplica los cambios en una transacción y el servidor reintenta los conflictos de escritura. El almacenamiento de archivos vía `TICKETS_DATA_DIR` sigue disponible para instalaciones con disco persistente y pruebas.

La sección muestra registros creados con el nuevo flujo (`source: 'central'`). Los registros históricos se conservan en su almacenamiento original y quedan fuera de la vista nueva.

Pruebas con `node --test test/tickets*.test.js`.
