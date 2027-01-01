// Ticket de bienvenida: /bienvenida/<ID del contacto en GHL> lleva al cliente del sobre a los accesos.
// El link lo manda la automatización de GHL y el avance se crea solo la primera vez que lo abre. El
// formulario es el de GHL, el contrato sale de «Tipo contrato» de su contacto y la firma ocurre en GHL.
// Detalle y pendientes: docs/ticket-de-bienvenida.md
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { crearFreno } = require('../consultoria/router');
const { canAccessAdministrationForUser } = require('../auth/access');
const ficha = require('./ficha');
const { crearStore } = require('./store');
const { crearGhl } = require('./ghl');

const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const GHLID = /^[A-Za-z0-9]{10,40}$/;
const [TICKET, DATOS, CONTRATO, ACCESOS] = [0, 1, 2, 3];
const fallo = (statusCode, message, extra) => Object.assign(new Error(message), { statusCode, extra });
const puedeCrear = (user) => Boolean(user) && (user.role === 'total' || canAccessAdministrationForUser(user));

// Inicio del programa: 7 días después del envío del contrato (o de hoy, si todavía no salió).
const fechaInicio = (desde) => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(new Date(desde || Date.now()).getTime() + 7 * 864e5));

function createRouter({ store = crearStore(), ghl = crearGhl(), freno = crearFreno({ max: 120 }) } = {}) {
  const router = express.Router();
  const ruta = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
    // Al cliente nunca le llegan detalles internos.
    if (!e.statusCode || e.statusCode >= 500) console.error('[onboarding]', e.response?.status || '', e.message);
    const propio = e.statusCode && e.statusCode < 500;
    res.status(propio ? e.statusCode : 503).json({ ok: false, message: propio ? e.message : 'No pudimos conectarnos. Tus datos están guardados: probá de nuevo en un minuto.', ...e.extra });
  });
  router.use(express.json({ limit: '30kb' }));
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
    if (freno(ip)) return res.status(429).json({ ok: false, message: 'Demasiados intentos. Esperá un minuto y probá de nuevo.' });
    next();
  });

  // Avance abierto de un contacto; si no tiene, lo crea con lo que GHL ya sabe. null: no existe en GHL.
  // Quien ya tiene un contrato firmado no lo abre con el link: para otra venta se lo abre el equipo.
  async function abrir(ghlid, email = null) {
    const contacto = await ghl.leerContacto(ghlid);
    if (!contacto || (email === null && ghl.estaFirmado(contacto))) return null;
    return await store.crear({ token: crypto.randomBytes(24).toString('base64url'), ghlid, nombre: contacto.nombre, datos: ficha.precargar(contacto), created_by_email: email }) || store.abiertoDe(ghlid);
  }

  const buscar = async (req) => {
    const id = req.params.token;
    const fila = TOKEN.test(id) ? await store.leer(id) : GHLID.test(id) ? await store.ultimoDe(id) || await abrir(id) : null;
    if (!fila) throw fallo(404, 'Este link no existe. Pedinos uno nuevo por WhatsApp.');
    return fila;
  };

  // Proyección pública: ni el ID de GHL ni los errores internos.
  const estado = (f) => ({
    ok: true, nombre: f.nombre, paso: f.paso, sub: f.sub, datos: ficha.limpiar(f.datos), inicio: fechaInicio(f.contrato_enviado_at),
    contrato: { tipo: f.contrato_link ? f.contrato_tipo : null, link: f.firmado_at ? null : f.contrato_link, embebido: process.env.GHL_CONTRATO_EMBEBIDO === '1', firmado: Boolean(f.firmado_at) },
    accesos: f.firmado_at ? { plataforma: process.env.ONBOARDING_PLATAFORMA_URL || null, video: process.env.ONBOARDING_VIDEO_URL || null, whatsapp: Boolean(f.bienvenida_at && !f.ultimo_error) } : null
  });

  // Ejecuta algo que no se puede repetir (contrato, bienvenida). Si GHL lo rechazó o ni se envió, se
  // libera para reintentar; si quedó en duda (se cortó la conexión), no se repite solo.
  async function unaVez(fila, reserva, si, accion, volver) {
    const mia = await store.cambiar(fila.token, reserva, si);
    if (!mia) return store.leer(fila.token);
    try { return await store.cambiar(fila.token, { ...(await accion()), ultimo_error: null }); } catch (e) {
      const seguro = e.sinEnviar || (e.response && e.response.status < 500);
      console.error('[onboarding]', fila.token.slice(0, 6), e.response?.status || '', e.message);
      return store.cambiar(fila.token, { ...(seguro ? volver : {}), ultimo_error: `${seguro ? '' : 'Revisar a mano: '}${e.message}`.slice(0, 300) });
    }
  }

  const bienvenida = (f) => (f.bienvenida_at ? f : unaVez(f, { bienvenida_at: new Date().toISOString() }, { bienvenida_at: null }, async () => { await ghl.darBienvenida(f.ghlid); return {}; }, { bienvenida_at: null }));

  // Mira el contacto en GHL y hace avanzar el contrato: lo genera según «Tipo contrato» o registra la firma.
  async function revisarContrato(f) {
    if (f.firmado_at) return bienvenida(f);
    if (f.paso !== CONTRATO) return f;
    const contacto = await ghl.leerContacto(f.ghlid);
    if (!contacto) throw new Error('Contacto de GHL inexistente');
    if (f.contrato_link && ghl.estaFirmado(contacto)) {
      const firmada = await store.cambiar(f.token, { firmado_at: new Date().toISOString(), paso: ACCESOS, sub: 0 }, { firmado_at: null });
      return bienvenida(firmada || await store.leer(f.token));
    }
    const tipo = ghl.tipoContrato(contacto);
    if (!tipo) return f.contrato_link ? (await store.cambiar(f.token, { contrato_link: null, contrato_clave: null }, { firmado_at: null })) || store.leer(f.token) : f;
    const clave = ficha.claveContrato(tipo, f.nombre, ficha.limpiar(f.datos));
    if (clave === f.contrato_clave) return f;
    const vacio = { contrato_clave: null, contrato_link: null };
    return unaVez(f, { contrato_clave: clave, contrato_tipo: tipo, contrato_link: null }, { contrato_clave: f.contrato_clave, firmado_at: null }, async () => {
      const c = await ghl.enviarContrato(f.ghlid, tipo);
      return { contrato_id: c.id, contrato_link: c.link, contrato_enviado_at: new Date().toISOString() };
    }, vacio);
  }

  router.get('/formulario', (req, res) => res.json({ ok: true, ...ficha.publico }));

  // Interno: abre un ticket nuevo a quien ya firmó uno antes (otra venta), o devuelve el que tiene abierto.
  router.post('/', ruta(async (req, res) => {
    if (!req.authUser) throw fallo(401, 'Sesión requerida');
    if (!puedeCrear(req.authUser)) throw fallo(403, 'Sin permiso para generar tickets de bienvenida.');
    const ghlid = String(req.body?.ghlid || '').trim();
    if (!GHLID.test(ghlid)) throw fallo(400, 'Falta el ID del contacto de HighLevel.');
    let fila = await store.abiertoDe(ghlid);
    const nuevo = !fila;
    if (!fila) fila = await abrir(ghlid, String(req.authUser.email || ''));
    if (!fila) throw fallo(404, 'No encontramos ese contacto en HighLevel.');
    res.status(nuevo ? 201 : 200).json({ ok: true, ruta: `/bienvenida/${fila.ghlid}` });
  }));

  router.get('/:token', ruta(async (req, res) => {
    let f = await buscar(req);
    if (f.firmado_at) f = await bienvenida(f);
    res.json(estado(f));
  }));

  // Autoguardado del ticket y del formulario.
  router.put('/:token', ruta(async (req, res) => {
    const f = await buscar(req);
    if (f.firmado_at) throw fallo(409, 'El contrato ya está firmado. Si hay un dato mal, escribinos.');
    const paso = Number(req.body?.paso) === TICKET ? TICKET : DATOS;
    const sub = paso === DATOS ? Math.min(4, Math.max(0, Math.trunc(Number(req.body?.sub)) || 0)) : 0;
    const datos = ficha.limpiar(req.body?.datos);
    // «Continuar» además revisa la pantalla. Si falta algo, lo escrito igual queda guardado.
    const falta = req.body?.continuar && paso === DATOS ? ficha.PANTALLAS[sub](datos) : '';
    const siguiente = req.body?.continuar && paso === DATOS && !falta ? Math.min(4, sub + 1) : sub;
    if (!(await store.cambiar(f.token, { paso, sub: siguiente, datos }, { firmado_at: null }))) throw fallo(409, 'El contrato ya está firmado.');
    if (falta) throw fallo(400, falta);
    res.json({ ok: true });
  }));

  // Formulario completo: a la ficha de GHL y al contrato.
  router.post('/:token/enviar', ruta(async (req, res) => {
    const f = await buscar(req);
    if (f.firmado_at) return res.json(estado(f));
    const datos = ficha.limpiar(req.body?.datos);
    const mal = ficha.validar(datos);
    if (mal) throw fallo(400, mal.message, { sub: mal.sub });
    await store.cambiar(f.token, { datos }, { firmado_at: null }); // si GHL falla, no pierde nada
    const contacto = await ghl.leerContacto(f.ghlid);
    if (!contacto) throw new Error('Contacto de GHL inexistente');
    const faltan = await ghl.guardarFicha(f.ghlid, datos, ficha.camposGhl(datos, contacto.campos), contacto);
    if (faltan?.length) console.warn('[onboarding] faltan campos en GHL:', faltan.join(', '));
    const lista = await store.cambiar(f.token, { paso: CONTRATO, sub: 0, formulario_at: new Date().toISOString() }, { firmado_at: null });
    res.json(estado(await revisarContrato(lista || await store.leer(f.token))));
  }));

  // La página pregunta cada pocos segundos mientras espera el contrato o la firma.
  router.post('/:token/contrato', ruta(async (req, res) => res.json(estado(await revisarContrato(await buscar(req))))));

  return router;
}

// Página pública, archivos y API. La usan index.js y el arranque local.
function montar(app, opciones) {
  const dir = path.join(__dirname, '../../public/bienvenida');
  app.use('/bienvenida-assets', express.static(dir, { index: false, redirect: false }));
  app.get('/bienvenida/:token', (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    res.sendFile(path.join(dir, 'index.html'));
  });
  app.use('/api/onboarding', createRouter(opciones));
}

module.exports = { createRouter, montar, fechaInicio };
