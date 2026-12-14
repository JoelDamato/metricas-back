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

## ⏳ PENDIENTES (no mergear hasta cerrarlos) — para Scalito
Cada uno se ve como «PENDIENTE» en la presentación. Los datos se pidieron por WhatsApp a Walter el 14/12 (Jota dijo «consultalo todo con Walter»).

- [x] ~~Logo oficial~~ — cargado (`public/metricas-v2/assets/meg-logo-oficial.png`, tomado de la presentación 2026) y mostrado grande en la portada.
- [ ] **Confirmar que los videos de testimonios se reproducen bien dentro de la presentación** y se cierran en la misma página — lo confirma **Coco** (ya no hace falta Walter). Hay 8 videos de YouTube distintos cargados (campo `video` de cada rubro en `presentacion.html`, líneas ~73-81); se comprobó que los 8 son públicos y permiten incrustarse. Falta verlos reproducir en la página real.
- [x] ~~Nombre exacto de la empresa de cada caso~~ — ya figuraba en la versión anterior (Candelaria · Panadería 748, HD Climatización, Zona Mascotas, Nuit, Corbex, Españelec, La Maison, Narbu SRL) y se mantiene en cada placa. Opcional: **Coco** puede verificarlos contra la fuente original.
- [x] ~~Horarios de consultoría~~ — cargados desde la presentación 2026: lunes a jueves 14 a 15 hs por tema, viernes por medio 14 a 15:30 (Nahuel y Enzo); sesiones 48 Mati, 48 Belén, 12 Nahuel, 12 Enzo; 3 diagnósticos (inicial, intermedio, final) y canal abierto/cerrado de WhatsApp. Nueva placa «Tu camino en el MEG».
- [ ] **Revisión de Mati del contenido técnico por rubro** (Costos y precios, Resultado económico y Resultado financiero) — pedir a **Mati**. Hoy dice «PENDIENTE: revisar con Mati» (~l.138). Incluye los conceptos de fabricación e importación.
- [ ] **Probar en llamada simulada:** selectores de rubro, testimonios y atajos de inversión antes de usarla con leads (lo pide el Word) — **Coco / Mati**.
- [ ] Pasarle la versión a **Mati** para validar la promesa y el contenido por rubro.
- [ ] **Placa de compromiso** (Walter la menciona en un audio): falta su texto — pedir a **Walter**. Pendiente también: feedback de Walter sobre el diseño (más color, hilo conductor).

## Cómo se probó
- `node --test test/*.test.js`: 891/891.
- Navegador a 1366×768: consola sin errores salvo el 404 del logo pendiente; los 9 rubros; la inversión abre solo con pago único y Alt+2/Alt+3 muestran cuotas y seña.
- **No probado:** vista en móvil, modo «Presentar» en pantalla completa y reproducción real de los videos incrustados.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
