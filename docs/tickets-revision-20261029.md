# Revisión de tickets — 29/10/2026

Se consultaron 277 tickets abiertos de Matías Randazzo y Accelerator (258 pendientes, 12 para revisar, 5 en progreso, 2 bloqueando). La implementación de esta revisión se limita al repositorio metricas-back. No se publicaron cambios ni se cerraron tickets en Notion.

## Implementados localmente (12 tickets)

| Ticket | Cambio |
|---|---|
| [🟠 [Matías Randazzo] Agregar a la ficha del cliente de CCM el NPS por sesión o unidad y la puntuación promedio](https://app.notion.com/p/Mat-as-Randazzo-Agregar-a-la-ficha-del-cliente-de-CCM-el-NPS-por-sesi-n-o-unidad-y-la-puntuaci-n-pr-4065fdea62e781b4a53cce1a31ddd477) | NPS 1–10 y promedio; cero válido, vacíos excluidos. |
| [🟠 [Matías Randazzo] Darle más contraste al rojo que marca a los deudores en la ficha de CCM](https://app.notion.com/p/Mat-as-Randazzo-Darle-m-s-contraste-al-rojo-que-marca-a-los-deudores-en-la-ficha-de-CCM-4065fdea62e78122a5c7d0e4a63633c8) | Rojo sólido y textos claros en la ficha de deudores. |
| [🟠 [Matías Randazzo] Armar el pop-up de cumpleaños del equipo al loguear en el sistema de Matías](https://app.notion.com/p/Mat-as-Randazzo-Armar-el-pop-up-de-cumplea-os-del-equipo-al-loguear-en-el-sistema-de-Mat-as-4065fdea62e781cea779e0c95d7eb91b) | Aviso diario con globos; felicitación personal por email de sesión y aviso para compañeros. No publica edad, email ni fecha de nacimiento. |
| [🟠 [Matías Randazzo] Agregar totales (cantidad y monto) a la vista de facturación del Club](https://app.notion.com/p/Mat-as-Randazzo-Agregar-totales-cantidad-y-monto-a-la-vista-de-facturaci-n-del-Club-4065fdea62e781079f6ceac2acef6b56) | Cantidad e importe según filtros; todas las tandas y monedas separadas. |
| [🟠 [Matías Randazzo] Sacar «descuentos aplicados» y «agendas» del panel de comisiones de los closers.](https://app.notion.com/p/Mat-as-Randazzo-Sacar-descuentos-aplicados-y-agendas-del-panel-de-comisiones-de-los-closers-3f25fdea62e78106b2cbd9081b2d7e69) | Retiradas las agendas y descuentos del panel personal. |
| [🟠 [Matías Randazzo] agregar carpetas por área y fichas para terciarizados en el panel de empleados de la Central](https://app.notion.com/p/Mat-as-Randazzo-agregar-carpetas-por-rea-y-fichas-para-terciarizados-en-el-panel-de-empleados-de-l-4005fdea62e781cc9adbe901d61d31d9) | Clasificación Equipo/Tercerizado; mantiene agrupación por área y compatibilidad de legajos existentes. |
| [🟠 [Matías Randazzo] sacar «descuentos aplicados» y «cash neto ARS» del panel de comisiones de los closers y dejar «base total comisionable»](https://app.notion.com/p/Mat-as-Randazzo-sacar-descuentos-aplicados-y-cash-neto-ARS-del-panel-de-comisiones-de-los-close-4005fdea62e7818587bbc28558553da3) | Retirados cash neto ARS y descuentos del panel personal; conserva base y comisión. |
| [🟠 [Matías Randazzo] mostrar «apurar» en amarillo en el estado de contacto](https://app.notion.com/p/Mat-as-Randazzo-mostrar-apurar-en-amarillo-en-el-estado-de-contacto-4005fdea62e781fc94e6db596f2e5f14) | Estado de pago Apurar visible en amarillo, sin convertirlo en Deudor. |
| [🟠 [Matías Randazzo] Mostrar la cantidad de cuotas pactadas en los comprobantes de la ficha de contacto](https://app.notion.com/p/Mat-as-Randazzo-Mostrar-la-cantidad-de-cuotas-pactadas-en-los-comprobantes-de-la-ficha-de-contacto-3fb5fdea62e781f88ae7d68fa69204e9) | Cuotas pactadas en cada fila del historial de comprobantes. |
| [🟠 [Matías Randazzo] Agregar una alerta cuando el último comprobante tiene más de 45 días y el pago no está completo](https://app.notion.com/p/Mat-as-Randazzo-Agregar-una-alerta-cuando-el-ltimo-comprobante-tiene-m-s-de-45-d-as-y-el-pago-no-e-3fb5fdea62e78108b90ef630bfa71fce) | Aviso con saldo pendiente y más de 45 días desde el último comprobante; no cambia el estado de pago. |
| [🟠 [Matías Randazzo] Corregir el saludo de la central Matías Randazzo para que diga bienvenida cuando la usuaria es mujer](https://app.notion.com/p/Mat-as-Randazzo-Corregir-el-saludo-de-la-central-Mat-as-Randazzo-para-que-diga-bienvenida-cuando-la-3f95fdea62e78187aee5d15f7101d1ec) | Saludo escrito y hablado: Te damos la bienvenida, sin asumir género. |
| [🟠 [Matías Randazzo] Fijar la fila de encabezados de la tabla de comisiones para que baje junto con el scroll.](https://app.notion.com/p/Mat-as-Randazzo-Fijar-la-fila-de-encabezados-de-la-tabla-de-comisiones-para-que-baje-junto-con-el-s-3eb5fdea62e78134b812e1ecdb3a154f) | Quitada la excepción que desactivaba el encabezado fijo en el detalle de comisiones. |

## Implementación existente comprobada en código/pruebas

Esto no confirma por sí solo el despliegue o la corrección de todos los datos históricos.

| Ticket | Evidencia |
|---|---|
| [🟠 [Matías Randazzo] revisar por qué dejó de funcionar el filtro por tipo de factura (A, B, C) en Ventas Club](https://app.notion.com/p/Mat-as-Randazzo-revisar-por-qu-dej-de-funcionar-el-filtro-por-tipo-de-factura-A-B-C-en-Ventas-4005fdea62e78167bfc8d114dcebc2ac) | Clasificación fiscal y filtro: test/club-invoice-filter.test.js y club-fiscal-classification.test.js. |
| [🟠 [Matías Randazzo] armar el panel de cheques pendientes (desde hoy en adelante, que se puedan marcar como acreditados)](https://app.notion.com/p/Mat-as-Randazzo-armar-el-panel-de-cheques-pendientes-desde-hoy-en-adelante-que-se-puedan-marcar-c-4005fdea62e7811c865edf16f2eb9255) | Vista cheques, alcance y cambio de estado en conciliacion.page.js. |
| [🟠 [Matías Randazzo] Agregar el filtro por closer en el panel de ingresos por cliente del CSM](https://app.notion.com/p/Mat-as-Randazzo-Agregar-el-filtro-por-closer-en-el-panel-de-ingresos-por-cliente-del-CSM-3ff5fdea62e781838de1e229eda96d8c) | Filtro por closer en renderClientPanel de csm.page.js. |
| [🟠 [Matías Randazzo] Corregir el panel de clientes activos de la Central de Métricas para que cuente activos con soporte, con columna y filtro por closer, buscador y botón al estado de contacto, para e](https://app.notion.com/p/Mat-as-Randazzo-Corregir-el-panel-de-clientes-activos-de-la-Central-de-M-tricas-para-que-cuente-act-3ff5fdea62e781dba163cc2945f72813) | Soporte vigente, buscador, closer y enlace al contacto; pruebas csm-dashboard-audit. |
| [🟠 [Matías Randazzo] Excluir a los clientes del Club de las métricas del CSM y tomar el modelo de negocio de la pregunta del Form acceso Matías Randazzo](https://app.notion.com/p/Mat-as-Randazzo-Excluir-a-los-clientes-del-Club-de-las-m-tricas-del-CSM-y-tomar-el-modelo-de-negoci-3ff5fdea62e781309bced6fe3bcb6541) | Exclusión Club y metadatos de programa; pruebas csm-program-metadata y csm-dashboard-audit. |
| [🟠 [Matías Randazzo] Armar el panel de ingreso por MAIL con filtro por MAIL 1, MAIL 2, 2.1, renovación y personalizado](https://app.notion.com/p/Mat-as-Randazzo-Armar-el-panel-de-ingreso-por-MAIL-con-filtro-por-MAIL-1-MAIL-2-2-1-renovaci-n-y-3ff5fdea62e7811ea4d2fd4f2b107f1f) | Selector MEG 1/2/2.1, renovación y personalizado en panel de clientes CSM. |
| [🟠 [Matías Randazzo] Revisar por qué no llegan los NPS de octubre a la Central de Métricas desde que se sacó Nouzon y corregir los promedios por unidad](https://app.notion.com/p/Mat-as-Randazzo-Revisar-por-qu-no-llegan-los-NPS-de-octubre-a-la-Central-de-M-tricas-desde-que-se--3ff5fdea62e781328f65d8a3f4e8707a) | Mapeo GHL de NPS, promedios por fin de módulo y respuesta cero; pruebas csm-ghl-mapper y csm-dashboard-audit. No se auditó cada respuesta real de octubre. |
| [🟠 [Matías Randazzo] Implementar el gráfico unificado de diagnósticos que armó Valeria, con rojo fuera de los 7 días y verde dentro](https://app.notion.com/p/Mat-as-Randazzo-Implementar-el-gr-fico-unificado-de-diagn-sticos-que-arm-Valeria-con-rojo-fuera-d-3ff5fdea62e781e1aa98f6776a7da835) | Comparación de fechas y semáforo diagnóstico en csm-dashboard-audit. |
| [🟠 [Matías Randazzo] Agregar en diagnósticos una columna con el nombre de la CSM que lo hizo](https://app.notion.com/p/Mat-as-Randazzo-Agregar-en-diagn-sticos-una-columna-con-el-nombre-de-la-CSM-que-lo-hizo-3fb5fdea62e78152a4b3e96b489585e4) | CSM visible y buscable en lista de diagnósticos, responsable por checkpoint. |
| [🟠 [Matías Randazzo] Verificar que el saldo negativo de un closer en la liquidación (retiro mayor a lo comisionado) se arrastre al mes siguiente](https://app.notion.com/p/Mat-as-Randazzo-Verificar-que-el-saldo-negativo-de-un-closer-en-la-liquidaci-n-retiro-mayor-a-lo-c-3f95fdea62e7814c8372e9d4f04d207a) | Arrastre de saldos negativos probado en commission-movements. |
| [🟠 [Matías Randazzo] Habilitar en el panel de Nadia la carga manual de bonos a cualquier closer](https://app.notion.com/p/Mat-as-Randazzo-Habilitar-en-el-panel-de-Nadia-la-carga-manual-de-bonos-a-cualquier-closer-3f95fdea62e78129868cd6338131a59a) | Carga manual de bonos con permiso Nadia/Mati y auditoría probada. |

## Pendientes y límites de esta revisión

- Conciliación: no se reprodujo un fallo del botón. El código conecta el cambio de estado con el guardado; faltan el comprobante o el error concreto del caso reportado. No se conciliaron importes reales.
- Panel de Nahuel: falta confirmar cómo separar «agendas/upsells» de setter MEG con las reglas vigentes. No se modificaron porcentajes de comisión.
- Rentabilidad por closer: requiere resolver la atribución de pauta por closer y definir el universo de ventas por fecha de agenda.
- Migraciones, notificaciones, calendarios, campañas y workflows de GHL/Send: requieren revisar cada sistema externo y el contexto de su ticket; no se ejecutaron en esta revisión del repositorio.
- Reuniones, instructivos, materiales, solicitudes de accesos, comunicaciones y decisiones comerciales: siguen pendientes; no se enviaron mensajes a terceros.
- Pedidos propios de Accelerator y de la app MEG corresponden a otros repositorios.
- Cumpleaños: depende de que Administración cargue fecha y email correctos en el legajo; los archivados no aparecen.

## Verificación

- Suite completa: 524/524 antes del ajuste visual final del cumpleaños.
- Ajuste del cumpleaños: 13/13 pruebas dirigidas, incluyendo identidad por email, datos mínimos y los dos mensajes.
- Navegador local con datos ficticios: ficha (NPS, cuotas, Apurar, saldo vencido), panel personal sin columnas retiradas y facturación con 45 registros / 40 por tanda.
- Navegador local: verificadas ambas variantes del cumpleaños con globos, felicitación personal y aviso para compañeros.
- No se escribieron comprobantes, facturas, comisiones ni movimientos reales durante esta revisión.
- Conservados los cambios previos del usuario en grabaciones, assistant y migraciones.

## Ampliación — 30/10/2026: carta de rumbo

- Ticket 3ff5fdea-62e7-811d-b481-f1600721b1f8: corregida la distribución de cifras en la comparativa pública y de edición. Las tarjetas ya no comprimen tres etapas en columnas angostas; las cifras no se parten y en móvil las etapas se apilan. La ruta de lectura pública ya existía; no se ampliaron permisos de edición.
- Ticket 4015fdea-62e7-81fc-902a-c364851c8c13: agregado porcentaje de rentabilidad en inicial, medio y final, reutilizando el cálculo existente. Conserva cero y resultados negativos; sin ventas o datos suficientes muestra «—».
- Verificación: 14 pruebas de diagnóstico aprobadas; comparativa comprobada en navegador con importes de hasta 635.000.000, sin desbordamiento horizontal en las tarjetas.
- Cambios locales, sin publicar. Total acumulado: 14 tickets implementados localmente.

## Segunda revisión — 30 de octubre de 2026

Dos tickets adicionales implementados localmente (16 en total junto a los anteriores). No publicados ni marcados como cerrados en Notion.

| Ticket | Cambio | Validación |
| --- | --- | --- |
| [Clientes que aumentaron el margen](https://www.notion.so/4015fdea62e781e3821fd4dbd4fb15cb) | Comparación inicial/intermedia/final, filtro de mejora positiva, orden por puntos porcentuales, top 10 y exportación CSV del resultado filtrado. Incluye rentabilidad neta calculada. El listado carga páginas sucesivas para no limitar la comparación a 500 cartas. | Pruebas de datos faltantes, cero real, descenso, empate, no mutación y CSV; paginación de 501 cartas; navegador local con 12 cartas ficticias y top 10. |
| [Sesiones por tipo y mes](https://www.notion.so/4005fdea62e781b3a489efdd197aa598) | Barras mensuales apiladas por tipo, total y porcentaje en tooltip. Conserva conteo por fecha real y año seleccionado. | Pruebas cruzando meses/años y conciliación con cashflow; navegador con fechas de septiembre/octubre y dos tipos apilados en octubre. |

El ticket [desglose de cashflow por persona](https://www.notion.so/3d85fdea62e781ca85e5d90fcca691c0) ya tiene implementación: al abrir la métrica aparecen cliente, fecha, soporte y enlace GHL. Se agregó verificación de que sólo incluya personas del período; no se cuenta como arreglo nuevo.

Validación general: `npm test`, **531 pruebas aprobadas**, 0 fallos. La primera ejecución limitada por sandbox no pudo abrir un servidor local; la ejecución con permiso de red local completó correctamente. `git diff --check` sin errores.

Limitación de verificación: el contenido CSV está probado automáticamente, pero la espera de descarga mediante la herramienta de navegador se bloqueó y no se confirmó el archivo descargado. Capturas locales con datos ficticios: `tmp/comparacion-margenes.png`, `tmp/sesiones-por-tipo.png`. No se usaron registros reales en las vistas previas.

El ticket del check “¿Ya tiene factura?” fue revisado, pero no modificado en esta tanda: requiere revisar persistencia y ambos flujos de conciliación (incluidos cheques).
