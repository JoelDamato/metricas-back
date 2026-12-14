# Plan: cambios a la presentación comercial MEG (docx del 10/12)

Pedido literal: `pedido-literal.md`. Rama de trabajo: `feat/presentacion-meg-cambios` (desde `origin/main`, nunca push sin OK 2).

## Contexto real (corrige el borrador anterior)
La presentación **sí está en el repo**, solo en `origin/main` (la rama local iba 14 commits atrás):
- `public/metricas-v2/views/presentacion.html` (5,4 MB: imágenes embebidas en base64, **líneas larguísimas**: editar con cambios puntuales, nunca reescribir ni reformatear el archivo, y no leerlo entero). Slides armados en JS por `render()`: `inicio, diagnostico, matias, pilares, costos, economia, finanzas, metodo, caso, garantia, inversion (iframe a propuesta-meg.html), bono, cierre`. Rubros en `const sectors={…}` (gastronomía, servicios, comercio, distribución, fabricación, importación, estética, logística, otro).
- `public/metricas-v2/views/propuesta-meg.html`: pantalla de inversión. Pestañas `.nav-app` ocultas por defecto, atajos Alt/Option + 0..3 (`irAPaso`), doble clic en el título las muestra.
- `public/metricas-v2/js/views/presentation-closing.js`: reenvía los atajos al iframe.
- Permisos ya registrados en `modules/auth/access.js`. No hay tests de estas vistas.
- Respetar el estilo existente y los saltos de línea del archivo (LF/CRLF).

## Tareas (P = prioridad A/B/C · D = dificultad 1-3)

| # | Tarea | P | D | Dueño | Archivo |
|---|---|---|---|---|---|
| T1 | Pago: abrir en pago único; cuotas y reserva/seña solo por atajo; ninguna etiqueta de cuotas/seña visible al inicio (también en `presentacion.html`: menú, ajustes, sidebar) | A | 2 | Claude | propuesta-meg.html, presentation-closing.js |
| T2 | Placa «¿En qué creés que este programa te podría beneficiar?» justo antes de `inversion`; garantía antes de inversión; bono después de la negociación | A | 2 | Codex (run B) | presentacion.html |
| T3 | Tres pilares, «Tu negocio hoy» + «¿Dónde está parada tu empresa hoy?», «¿Cuánto gana realmente tu empresa?» en Resultado económico | B | 2 | Codex (run A) | presentacion.html |
| T4 | Quitar el simulador de peso (los números editables de `scenario`/`data-amount`); métricas como puntos a revisar, sin cálculo en vivo | B | 3 | Codex (run A) | presentacion.html |
| T5 | Vocabulario por rubro: fabricación (lote de producción; costos de producción, variables, estructura; «¿Qué contrato aporta mejor margen?»), importación (despachante, costo de nacionalización) | B | 3 | Codex (run A) | presentacion.html |
| T6 | Recorrido visual en lugar de «Método de trabajo» (varias placas): diagnóstico 1 a 1 → capacitación / sesiones prácticas / consultorías 1 a 1 → próximo paso y cuándo | B | 3 | Codex (run B) | presentacion.html |
| T7 | «De A a B» visual (duración, horarios de consultoría, sesiones, diagnósticos, grupos); condiciones como `PENDIENTE` | B | 2 | Codex (run B) | presentacion.html |
| T8 | Casos de éxito: testimonio ligado al rubro, mostrar/ocultar, video que se reproduce y cierra en la misma página | B | 2 | Codex (run C) | presentacion.html |
| T9 | Portada: logo oficial, promesa reforzada, mensaje alineado al enlace del lead | B | 1 | Codex (run C) | presentacion.html |
| T10 | «Quién te acompaña»: nombre una sola vez, foto con mirada hacia el contenido, «Más de 500 pymes» | C | 1 | Codex (run C) | presentacion.html |
| T11 | Prueba en navegador (selectores de rubro, testimonios, atajos) y revisión de diff | A | 2 | Claude | — |

`presentacion.html` lo toca **un solo agente a la vez**: Codex corre A → B → C en secuencia; Claude trabaja en paralelo en `propuesta-meg.html` (T1). Tras cada run: Claude revisa el diff y marca `hecho`.

## Datos que no se inventan (placeholder visible «PENDIENTE: …»)
1. Promesa: «Profesionalizar las finanzas de tu empresa y hacerla entre un 5% y un 15% más rentable» → validar con Mati (se carga como propuesta, marcada).
2. «Más de 500 pymes» → confirmar dato y redacción.
3. Condiciones de «De A a B»: seis meses, tres diagnósticos, un grupo cerrado, un grupo abierto.
4. Nombre exacto de cada empresa de los casos (fuente original).
5. Video de testimonio: confirmar con Walter y Marquise si se reproduce y cierra en la página.
6. **Logo oficial** (archivo) y **foto de Matías** nueva/orientada.
7. Contenido técnico por rubro (lo revisa Mati).

## Criterios de 100%
- C1 Cada ítem ☐ del docx está hecho o tiene su `PENDIENTE` con responsable.
- C2 Al abrir la inversión solo se ve pago único; ninguna etiqueta de cuotas/seña visible; aparecen por atajo.
- C3 No hay simulador de peso ni cálculos en vivo.
- C4 Fabricación e importación muestran su vocabulario y ejemplos.
- C5 Orden: … → garantía → placa del beneficio → inversión → bono (tras negociar).
- C6 Recorrido visual y De A a B presentes; testimonio por rubro con ocultar/mostrar.
- C7 Sin errores de consola; `node --test test/*.test.js` verde; prueba en navegador de selectores, testimonios y atajos.

## Pendiente para el dev (lo que pido que consigas)
Logo oficial, foto de Matías, confirmaciones 1-5 y 7 de arriba.
