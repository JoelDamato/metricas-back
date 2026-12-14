# Tarea A (codex-1) — presentacion.html: pilares, simulador, rubros

Repo: C:\SCALO-WORK\central-matiasrandazzo (rama feat/presentacion-meg-cambios). Contexto: docs/loop/presentacion-meg/plan.md y pedido-literal.md (leelos primero).
Archivo a editar: SOLO public/metricas-v2/views/presentacion.html. Pesa 5 MB (imágenes base64, líneas enormes): NO lo leas entero ni lo reformatees ni lo reescribas; usá grep -n / lecturas por rango de línea y edits puntuales que conserven los saltos de línea. No toques otros archivos.

Hacé, en orden:
1. Slide `diagnostico` ("Tu negocio, hoy"): sumar la pregunta «¿Dónde está parada tu empresa hoy?».
2. Mantener los tres pilares (Costos y precios, Resultado económico, Resultado financiero). En `economia` (Resultado económico) usar «¿Cuánto gana realmente tu empresa?» como pregunta principal.
3. Quitar el simulador de peso: los campos numéricos editables (`data-amount`, `scenario`, cálculos de contribución en vivo, `cfg.sale/direct/variable` y su render). Dejar las métricas como lista de puntos a revisar, sin cálculos ni auditoría en vivo. Limpiá lo que quede huérfano (handlers, estilos, claves en sanitize/defaults) sin romper el resto.
4. Rubros (`const sectors`): adaptar vocabulario/ejemplos/conceptos. Fabricación: ejemplo «lote de producción»; en Costos y precios revisar costos de producción, variables y de estructura; ahí mismo «¿Qué contrato aporta mejor margen?» (solo cuando aplique, o sea en fabricación). Importación: mencionar despachante y costo de nacionalización. No inventes más contenido técnico: si falta, dejá «PENDIENTE: revisar con Mati» visible en la placa.

No romper: navegación, selector de rubro, modo presentación, iframe de inversión, `render()` sin errores en los 9 rubros.
Criterio de éxito: abrir el archivo en un navegador (o node + jsdom si no hay navegador) y comprobar: sin errores de consola, cambiar entre los 9 rubros funciona, no hay inputs de simulador, las frases pedidas aparecen. Autochequeo: `git diff --stat` debe mostrar solo presentacion.html con pocas líneas cambiadas.
Devolvé un reporte corto: qué cambiaste (con líneas), qué quedó PENDIENTE, cualquier caso borde que agregaste por tu cuenta.
