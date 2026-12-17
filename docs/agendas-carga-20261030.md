# Recuperación de carga de Agendas Totales

## Causa observada

La pantalla de producción queda en “Cargando opciones de filtros…” cuando falla `initFilters()`: su rechazo no tenía manejo ni reintento. El navegador registró `socket hang up`; una lectura directa devolvió `canceling statement due to statement timeout`. El rol `authenticator` tiene `statement_timeout=8s`, mientras el plan de agendas tarda aproximadamente 8–10 segundos. El despliegue de Carta de Rumbo no modificó este módulo.

## Corrección preparada

- RPC `agenda_totales_read()` estable, SECURITY INVOKER, lectura de la vista actual y timeout de 30 segundos sólo para esta función. No cambia el límite global ni almacena copias de datos. Acceso sólo de `service_role`, que ya tiene SELECT sobre esa vista.
- El servicio usa la RPC conservando filtros, columnas, orden y paginación, con timeout HTTP de 35 segundos.
- La primera carga reutiliza los datos consultados al armar los filtros, evitando recalcular toda la vista.
- AOV anual y mensual provienen de una sola respuesta anual por origen en lugar de 13 consultas por origen. Para múltiples orígenes conserva el promedio ponderado por ventas en cada mes.
- Error visible y reintento de filtros; botón deshabilitado durante la carga para impedir solicitudes duplicadas.

## Validación

Pruebas de lectura actualizada, permisos de anon/authenticated/service_role, filtros/paginación del servicio, recuperación ante fallo inicial y AOV mensual ponderado. Consultas de diagnóstico y las variantes de optimización de vistas se ejecutaron con rollback; no se aplicaron dichas variantes.

## Estado

Pendiente aplicar `supabase/migrations/20261030193000_agenda_totales_read.sql`, publicar código y verificar el navegador de producción. La revisión automática rechazó crear la función y sus permisos sin autorización explícita de ese cambio de esquema. La evidencia de que service_role ya accede a la vista no levantó el bloqueo. No publicar el cambio del servicio antes de aplicar la función.

Referencia técnica: https://postgrest.org/en/stable/references/transactions.html#hoisted-function-settings

## Aplicación autorizada

El usuario autorizó explícitamente crear la función y publicar el arreglo. Migración aplicada con respuesta 201. Consulta real del servicio completada en 10.774 ms con 295 filas. Código publicado en main, commit `c9d2f84`. Suite completa previa: 535 pruebas aprobadas. Pendiente comprobación visual tras el despliegue automático.

Verificación final de producción: el JavaScript servido coincide con el commit publicado. Se recargó la pestaña del usuario y aparecieron los filtros, 181 filas de 2026, los KPIs y las tres tablas; estado sin error ni aviso de AOV no disponible. Captura: `tmp/agendas-produccion-corregida.png`.
