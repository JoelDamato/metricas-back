# Tarea C (codex-1) — presentacion.html: portada, acompañamiento, casos

Repo: C:\SCALO-WORK\central-matiasrandazzo (rama feat/presentacion-meg-cambios). Leé primero docs/loop/presentacion-meg/plan.md y pedido-literal.md. Ya se aplicaron A y B: no las deshagas.
Archivo a editar: SOLO public/metricas-v2/views/presentacion.html (5 MB, líneas enormes: grep -n, rangos, edits puntuales, sin reformatear). No toques otros archivos.

Hacé:
1. Portada (`inicio`): preparar el lugar del logo oficial (hoy hay un logo/texto; usá un <img> apuntando a /metricas-v2/... ruta que te indico en el reporte, con fallback al actual si no existe el archivo; NO inventes ni dibujes un logo). Reforzar la promesa con la propuesta «Profesionalizar las finanzas de tu empresa y hacerla entre un 5% y un 15% más rentable» como promesa DEFINITIVA (confirmado por el dev), sin marca de pendiente. Alinear el mensaje con el enlace que el lead ve antes de la llamada: dejá un «PENDIENTE: texto del enlace previo» (no lo tenemos).
2. «Quién te acompaña» (`matias`): quitar la repetición del nombre de Matías Randazzo (que aparezca una sola vez en la placa), reubicar/ajustar la foto para que la mirada apunte al contenido (p. ej. espejar con transform: scaleX(-1) solo si la mirada hoy apunta afuera: verificá mirando la imagen), y sumar «Más de 500 pymes» como dato DEFINITIVO (confirmado), sin marca de pendiente.
3. Casos (`caso`): vincular el testimonio al rubro seleccionado; mantener la opción de mostrarlo u ocultarlo según relevancia; nombres de empresa como «PENDIENTE: verificar nombre exacto con la fuente original»; si hay video, que se reproduzca y se cierre dentro de la misma página (modal/inline con botón cerrar y Esc, pausando al cerrar), dejá el reproductor completamente listo y, mientras no haya URL, mostrá «PENDIENTE: video del testimonio» (la URL se carga en un único lugar claro, p. ej. campo `video` del caso).
No romper: navegación, rubros, modo presentación.
Criterio de éxito: sin errores de consola, los 9 rubros muestran caso coherente u ocultan el bloque, foto bien orientada. Autochequeo: git diff --stat solo presentacion.html.
Reporte corto: cambios con líneas, ruta esperada del logo, PENDIENTEs, casos borde agregados por tu cuenta.
