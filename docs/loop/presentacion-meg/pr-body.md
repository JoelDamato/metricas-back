## Qué cambia
Cambios del documento «Modificaciones Presentación MEG» (reunión del 10/12 con Mati y Walter) sobre `Herramientas → Presentación`.

- **Portada:** promesa «Profesionalizar las finanzas de tu empresa y hacerla entre un 5% y un 15% más rentable»; lugar para el logo oficial (si el archivo no existe, se ve el actual). No hay enlace previo para el lead (Jota confirmó), se quitó ese pendiente.
- **Tu negocio hoy / pilares:** «¿Dónde está parada tu empresa hoy?», tres pilares, «¿Cuánto gana realmente tu empresa?» en Resultado económico. Se quita el simulador de peso; las métricas quedan como puntos a revisar.
- **Rubros:** fabricación (lote de producción, costos de producción/variables/estructura, «¿Qué contrato aporta mejor margen?») e importación (despachante, costo de nacionalización).
- **Quién te acompaña:** nombre una sola vez, foto orientada al contenido, «Más de 500 pymes».
- **Cómo trabajamos:** recorrido visual en dos placas y «De A a B» (seis meses, tres diagnósticos, grupo cerrado y abierto).
- **Casos:** testimonio por rubro, ocultable, con reproductor que se cierra en la misma página (usa los videos de YouTube que ya estaban cargados).
- **Cierre:** garantía → placa «¿En qué creés que este programa te podría beneficiar?» → inversión → bono.
- **Pago:** la propuesta abre en pago único; cuotas (Alt+2) y seña (Alt+3) solo por atajo.
- Herramientas: la tarjeta ya no promete «simular cuotas».

## Feedback de Walter aplicado (14/12)
- Se quita la barra de recorrido superior y los textos «SIGUE»; placas centradas y con más aire.
- **De A a B:** camino curvo sin solapamientos, tres tramos desplegables («Ver este tramo»), textos en minúscula.
- **Placas según el PDF 2026:** Costos y precios, Resultados económicos y Resultados financieros (título, pregunta, lista y captura real de la herramienta a la derecha); sesión de diagnóstico inicial; ecosistema («Cómo vamos a trabajar juntos»); «¿Qué te llevás?» con colores por persona.
- **Garantía del 200%** con el texto del PDF y botones «Quiero sumarme» / «Sumate al MEG»; se quitan frases internas visibles para el cliente.
- Imágenes: matriz y estado de resultado redibujados en HTML (nítidos), foto de Matías en alta resolución, logo oficial grande.
- Responsive revisado en 1920/1366/1024/768/390 y en los 9 rubros: sin desbordes ni elementos superpuestos.

## ⏳ PENDIENTES (no mergear hasta cerrarlos) — para Scalito
- [ ] **Revisión de Scalito:** comparar con las presentaciones anteriores (PDF «Presentación MEG 2026 - Ultima») y con lo que pide Walter: atractiva, con color, hilo conductor claro, sin monotonía.
- [ ] **Respuesta de Walter** a la última versión (se la mandamos por WhatsApp el 14/12 con nota de 1 a 10 y pedido de superposiciones).
- [ ] **Videos de testimonios:** confirmar que se reproducen dentro de la presentación y se cierran en la misma página — **Coco**. Falta el testimonio en video real por rubro.
- [ ] **Revisión de Mati** del contenido técnico por rubro (Costos, Económico, Financiero; fabricación e importación).
- [ ] **Llamada simulada:** selectores de rubro, testimonios y atajos de inversión — **Coco / Mati**.
- [ ] Textos «gancho» por rubro (falta tono/frases) y decidir si las capturas de ejemplo (con cifras de muestra) se reemplazan.
- [x] ~~Logo oficial, horarios y sesiones, placa de compromiso, carteles «PENDIENTE» visibles~~ — hechos.

## Cómo se probó
- `node --test test/*.test.js`: 905/905.
- Navegador a 1366×768: consola sin errores salvo el 404 del logo pendiente; los 9 rubros; la inversión abre solo con pago único y Alt+2/Alt+3 muestran cuotas y seña.
- Barrido automático de las 20 placas (1920/1366/1024/768/390 y 9 rubros): sin desbordes, solapamientos ni imágenes rotas.
- **No probado:** celular real, modo «Presentar» en pantalla completa y reproducción real de los videos incrustados.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
