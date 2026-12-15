# Tarea B (codex-1) — presentacion.html: recorrido, De A a B, cierre

Repo: C:\SCALO-WORK\central-matiasrandazzo (rama feat/presentacion-meg-cambios). Leé primero docs/loop/presentacion-meg/plan.md y pedido-literal.md. Ya se aplicó la tarea A (commit local): no la deshagas.
Archivo a editar: SOLO public/metricas-v2/views/presentacion.html (5 MB, líneas enormes: grep -n, lecturas por rango, edits puntuales, sin reformatear). No toques otros archivos.

Hacé:
1. Reemplazar el slide `metodo` («Método de trabajo») por un recorrido visual de varias placas: abre con el diagnóstico inicial 1 a 1 con un integrante del equipo (se revisa la situación de la empresa y se definen prioridades); diferencia capacitación, sesiones prácticas y consultorías 1 a 1 y destaca el acompañamiento de especialistas con experiencia en distintos modelos de negocio; deja claro cuál es el próximo paso y cuándo ocurre.
2. «De A a B» más visual (placa propia o dentro del recorrido) para resumir duración, horarios de consultoría, cantidad y tipo de sesiones, diagnósticos y grupos. Condiciones CONFIRMADAS por el dev, cargalas como definitivas: seis meses de duración, tres diagnósticos, un grupo cerrado y un grupo abierto. Los horarios de consultoría y la cantidad/tipo exacto de sesiones NO los tenemos: ponelos como «PENDIENTE: horarios y sesiones» visible, sin inventar.
3. Cierre: orden garantía → NUEVA placa (slide `beneficio`, id propio) con «¿En qué creés que este programa te podría beneficiar?» y una nota breve para el closer (escucha, resume el beneficio que identificó el lead, después presenta la inversión) → `inversion` → bono de acción rápida después de la negociación (mantener `bono` después de `inversion`). La garantía va antes de la inversión (hoy depende de `cfg.guarantee`: no cambies ese comportamiento).
Mantené el estilo visual (clases existentes), accesibilidad (aria-label) y que el nav lateral liste las placas nuevas.
No romper: navegación, rubros, iframe de inversión.
Criterio de éxito: sin errores de consola, el orden de slides es el pedido, recorrido legible en pantalla de 1366x768 y en móvil. Autochequeo: git diff --stat solo presentacion.html.
Reporte corto: cambios con líneas, PENDIENTEs, casos borde agregados por tu cuenta.
