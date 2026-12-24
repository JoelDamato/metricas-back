# Ticket de bienvenida (onboarding post-venta)

Un solo link después de la venta, `/bienvenida/<ID del contacto en GHL>`: sobre y ticket → formulario → contrato → accesos. Reemplaza la mensajería que hoy se dispara cuando el vendedor carga los datos.

**Estado:** construido y probado contra un HighLevel simulado. Nunca se conectó al GHL real. Está apagado hasta poner `ONBOARDING_ACTIVO=1`.

## Verlo en local
`node scripts/start-onboarding-local.js` y abrir http://127.0.0.1:3120. No usa claves ni manda nada. A la izquierda, el teléfono del cliente; a la derecha, un panel que simula la ficha de HighLevel y sólo existe en local.

## Cómo funciona
- **Formulario:** «Acceso Matias Randazzo V2» (`pco262NhnpF6m8hiiP1m`). Opciones, reglas e IDs de campos en `modules/onboarding/formulario.json`; si cambia en GHL, hay que actualizar ese archivo. Lo que GHL ya sabe viene cargado. Se suman hasta 5 colaboradores (nombre y WhatsApp).
- **Contrato:** según «Tipo contrato» del contacto. Si está vacío, el cliente espera y el contrato aparece solo cuando lo cargan.
- **Firma:** ocurre en GHL. La página da por firmado cuando «Contrato» pasa a «Realizado».
- **Sin repetidos:** un contrato por venta y una bienvenida. Se rehace sólo si antes de firmar cambian el tipo o los datos del contrato. Si GHL no contesta o devuelve 5xx, no se reintenta solo: queda `ultimo_error` = «Revisar a mano…» en `onboarding_clientes`.
- **Otra venta a quien ya firmó:** `POST /api/onboarding` con `{ghlid}` y sesión de Administración le abre un ticket nuevo. No tiene botón todavía.

## Configuración
| Variable | Qué es |
|---|---|
| `ONBOARDING_ACTIVO` | `1` para encenderlo |
| `GHL_API_KEY` | La actual, con permiso para leer campos, editar contactos, enviar documentos y sumar a workflows |
| `GHL_CONTRATO_COMPLETO_TEMPLATE_ID` / `GHL_CONTRATO_CUOTAS_TEMPLATE_ID` | Plantillas de cada tipo de contrato |
| `GHL_CONTRATO_USER_ID` | Usuario de GHL que envía el contrato |
| `GHL_CONTRATO_URL` | Dirección de firma con `{referencia}` donde va el código (la API no devuelve la URL) |
| `GHL_CONTRATO_EMBEBIDO` | `1` si GHL permite mostrarlo dentro de la página; si no, se abre en otra pestaña |
| `GHL_BIENVENIDA_WORKFLOW_ID` | Workflow del WhatsApp de bienvenida |
| `ONBOARDING_PLATAFORMA_URL` / `ONBOARDING_VIDEO_URL` | Botones de la última pantalla |

## Falta probar con un contacto nuestro (nunca con un cliente)
- [ ] Aplicar `supabase/migrations/20261224120000_onboarding_clientes.sql`.
- [ ] Que la API acepte escribir las listas y vaciar un campo con `''`.
- [ ] Que se envíe la plantilla correcta para cada tipo y armar `GHL_CONTRATO_URL` con un link real.
- [ ] Si se puede firmar dentro de la página, en iPhone y Android.
- [ ] Que al firmar «Contrato» pase solo a «Realizado». Si no, hay que cambiar cómo se detecta la firma.
- [ ] Qué pasa con el contrato anterior cuando se rehace: si sigue pudiéndose firmar, anularlo.
- [ ] Que escribir la ficha o poner «Contrato» en «Pendiente» no dispare otros workflows.
- [ ] Que el inicio del programa sea a los 7 días también en el contrato.
- [ ] Que el WhatsApp de bienvenida llegue una sola vez y que los accesos ya funcionen en ese momento.

## Cambios en GHL
- [ ] Carpeta «Colaboradores» con 10 campos de texto: `colaborador_1_nombre`, `colaborador_1_whatsapp`… hasta 5. Mientras no existan, esos datos quedan sólo en `onboarding_clientes.datos`.
- [ ] La automatización que dispara el vendedor tiene que mandar sólo el link, `https://central.matirandazzook.com/bienvenida/{{contact.id}}`, y no volver a dispararse con los campos que escribe el formulario.

## A revisar
- Quien tenga el link ve los datos cargados (DNI, CUIT, mail, teléfono) sin iniciar sesión. Se eligió así para que GHL arme el link con el ID del contacto. Hay límite de pedidos por IP, sin indexar y sin referrer.
