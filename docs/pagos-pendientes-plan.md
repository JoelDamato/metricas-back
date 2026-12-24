# Seguimiento de pagos pendientes — plan e implementación

Preparado el 22/12/2026. Fuentes: «Proceso seguimiento de pagos pendientes.html» (17/12) y «Maqueta pagos pendientes.html». **Implementado en la rama `feat/pagos-pendientes`, sin publicar y sin aplicar la migración.**

## Objetivo
Que ningún cliente con deuda quede sin seguimiento, y que Administración y CSM vean su situación sin preguntarle al closer.

## Reglas
- **Entra al listado:** saldo pendiente y más de 35 días desde la última carga de comprobante (36 aparece, 20 no).
- **Carga que reinicia el plazo:** comprobante de venta o cobranza no rebotado, por fecha de carga (`fecha_creado`). Una devolución no reinicia.
- **Abonado y saldo (decidido):** cuenta todo comprobante no rebotado, aunque esté sin conciliar. Si después rebota, el saldo vuelve. Puede diferir de Estado del cliente, que solo cuenta conciliados.
- **Seguimiento:** Sin contactar (defecto), Contactado, Respondió, No respondió. Observaciones opcionales.
- **Ciclo:** el seguimiento vale para el último comprobante cargado. Si reaparece tras un pago parcial, vuelve a «Sin contactar».
- **Etiquetas Apurar / Deudor (decidido):** se ocultan en la app, sin escribir en GHL, si el saldo es cero o hay un comprobante de los últimos 35 días.
- **Listados:** filtro «No contactados» y orden por días sin pagar, de mayor a menor.

## Pantallas
| Lugar | Quién | Columnas | Acción |
|---|---|---|---|
| Alertas Operativas, bloque nuevo | Administración y Leo | Cliente + ID, GHL, closer, total, abonado, saldo, días, estado admin., seguimiento, observaciones | Consulta |
| Página nueva «Pagos pendientes», en el menú | Cada closer, solo sus clientes | Cliente + ID, GHL, saldo, días, estado admin., seguimiento, observaciones | Editar |
| Estado del cliente | Quien consulta la ficha | Seguimiento y observaciones | Consulta |

## Implementación
1. **Cálculo** (`modules/pagos-pendientes/`, función pura): agrupar comprobantes por `ghlid`, resolviendo los que solo tienen `venta_relacionada` o `cliente`. Reusar `totals()` y `openingBalance()` de `comprobantes-contacto.service.js`, tratando los no rebotados como conciliados. Ignorar saldos menores a USD 1.
2. **Datos:** migración con la tabla `pagos_pendientes_seguimiento` (clave del cliente, estado, observaciones, id del último comprobante, autor, fecha). Con RLS y acceso solo de `service_role`, como `csm_followup_notes`.
3. **API** (`/api/metricas/pagos-pendientes`): listado central, listado propio y guardado. Cada ruta valida el permiso, porque el middleware deja pasar las rutas que no conoce.
4. **Permisos:** central = `canAccessAdministrationForUser` más el mail de Leo. Closer = filtro en el servidor por asignado en GHL, y solo guarda sobre sus clientes.
5. **Frontend:** script compartido para la tabla, página nueva, bloque en Alertas Operativas, enlace en `auth-shell.js` y permiso de página en `access.js`.
6. **Estado del cliente** (`controllers/contactStatus.js` y `public/contacto-estado/app.js`): bloque de seguimiento y ocultado de etiquetas. Si falla la lectura del seguimiento, la ficha debe cargar igual.
7. **Tests:** los ocho casos de la guía, más rebote, devolución, saldo histórico y cobranza sin `ghlid`.

## Decisiones del 22/12
- **Closer del cliente:** el asignado en GHL (no el responsable de venta). Define el listado de cada closer, la columna «Closer» y quién puede guardar. Sale de `leads_raw.responsable` (o `responsable_id`) y se cruza por nombre con el usuario de la app. Falta verificar con datos reales que esté completo.
- **Clientes con saldo histórico y sin ningún comprobante:** quedan fuera, porque no hay fecha desde la cual contar.
- **Aviso «Revisar cobranza» (45 días):** lo reemplaza el bloque de seguimiento nuevo, con el plazo de 35 días.

## Fuera de alcance
- «Deudores y renovaciones» de CSM y el bloqueo de Consultoría siguen leyendo el estado de GHL tal cual.

## Entrega
Rama nueva desde `main` (el PR #25 ya está mergeado). La migración se aplica antes de publicar.
