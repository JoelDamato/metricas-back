// Scalito en la central (SOL-261204-24, Jota 04-12-2026): chat de texto con Scalo y lista de
// pedidos del cliente. Los mensajes quedan en scalito_mensajes; los contesta el Scalito del
// servidor de Scalo (modo cliente, el mismo que atiende por WhatsApp) y deja la respuesta en la
// misma tabla. Los pedidos se espejan en scalito_tareas desde el registro de Scalo.
// Cada pedido tiene su hilo (tarea = SOL-…; sin tarea = charla general) y se puede dar por terminado
// desde la página (scalito_cierres; el servidor lo registra en Scalo). Jota 07-12-2026.
// Acceso (Jota 07-12-2026): sólo Mati, Nadia, Leo, Belu y el usuario de prueba de Scalo.
const express = require('express');
const axios = require('axios');
const env = require('../metricasv2/config/env');

const CONECTADO_MS = 2 * 60 * 1000;
const MAX_TEXTO = 4000;
const PERMITIDOS = new Set([
  'matirandazzo@gmail.com',        // Matías Randazzo
  'nadia.cavallini@gmail.com',     // Nadia Cavallini
  'leonardoalaniz19@gmail.com',    // Leo Alaniz (comercial)
  'belenherrera.gestion@gmail.com',// Belu (Belén Herrera)
  'scalito@scalo.tech'             // prueba de Scalo
]);
const ID_TAREA = /^SOL-[0-9A-Za-z-]{4,40}$/;
const CERRADAS = new Set(['terminada', 'cancelada']);

function headers(extra = {}) {
  if (!env.supabaseUrl || !env.supabaseKey) throw Object.assign(new Error('Falta configuración de Supabase'), { statusCode: 500 });
  return { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`, 'Content-Type': 'application/json', ...extra };
}

function createStore() {
  const base = () => `${env.supabaseUrl}/rest/v1`;
  return {
    async mensajes(conversacion, tarea, desde) {
      const params = { conversacion: `eq.${conversacion}`, tarea: tarea ? `eq.${tarea}` : 'is.null', select: 'id,rol,autor_nombre,texto,estado,fecha,tarea', order: 'fecha.desc', limit: 200 };
      if (desde) params.fecha = `gt.${desde}`;
      const { data } = await axios.get(`${base()}/scalito_mensajes`, { headers: headers(), params, timeout: 15000 });
      return data.reverse();
    },
    async enviar(fila) {
      const { data } = await axios.post(`${base()}/scalito_mensajes`, fila, { headers: headers({ Prefer: 'return=representation' }), timeout: 15000 });
      return data[0];
    },
    async hilos(conversacion) {
      // Pedidos en los que quien entra ya habló (para marcarlos en la lista).
      const { data } = await axios.get(`${base()}/scalito_mensajes`, { headers: headers(), params: { conversacion: `eq.${conversacion}`, tarea: 'not.is.null', select: 'tarea', limit: 5000 }, timeout: 15000 });
      return [...new Set(data.map((m) => m.tarea))];
    },
    async tarea(id) {
      const { data } = await axios.get(`${base()}/scalito_tareas`, { headers: headers(), params: { id: `eq.${id}`, select: 'id,titulo,estado' }, timeout: 15000 });
      return data[0] || null;
    },
    async cerrar(tarea, user) {
      await axios.post(`${base()}/scalito_cierres`, { tarea: tarea.id, email: user.email, nombre: user.nombre, estado_anterior: tarea.estado }, { headers: headers({ Prefer: 'return=minimal' }), timeout: 15000 });
      await axios.patch(`${base()}/scalito_tareas`, { estado: 'terminada', actualizada: new Date().toISOString() }, { headers: headers({ Prefer: 'return=minimal' }), params: { id: `eq.${tarea.id}` }, timeout: 15000 });
    },
    async tareas(email) {
      const { data } = await axios.get(`${base()}/scalito_tareas`, { headers: headers(), params: { select: 'id,titulo,estado,pidio,personas,creada,actualizada', order: 'actualizada.desc.nullslast', limit: 1000 }, timeout: 15000 });
      // «mia»: la pidió o la sigue quien entra (cambio de Nadia, 04-12). No se devuelven los emails.
      return data.map(({ personas, ...t }) => ({ ...t, mia: Array.isArray(personas) && personas.includes(email) }));
    },
    async latido() {
      const { data } = await axios.get(`${base()}/scalito_estado`, { headers: headers(), params: { clave: 'eq.worker', select: 'actualizado' }, timeout: 15000 });
      return data[0]?.actualizado || null;
    }
  };
}

function puedeUsar(user) {
  return Boolean(user) && PERMITIDOS.has(String(user.email || '').trim().toLowerCase());
}

function createRouter(store = createStore()) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (!req.authUser) return res.status(401).json({ ok: false, message: 'Sesión requerida' });
    if (!puedeUsar(req.authUser)) return res.status(403).json({ ok: false, message: 'Sin permiso para hablar con Scalito' });
    res.set('Cache-Control', 'no-store');
    next();
  });
  const conversacion = (req) => String(req.authUser.email || '').toLowerCase();
  // Hilo pedido: ?tarea=SOL-… o body.tarea; vacío = charla general. Un id inválido es 400.
  const hilo = (v) => {
    if (v === undefined || v === null || v === '') return { tarea: null };
    const t = String(v).trim();
    return ID_TAREA.test(t) ? { tarea: t } : { error: true };
  };

  router.get('/mensajes', async (req, res, next) => {
    try {
      const h = hilo(req.query.tarea);
      if (h.error) return res.status(400).json({ ok: false, message: 'Pedido inválido' });
      const desde = typeof req.query.desde === 'string' && !Number.isNaN(Date.parse(req.query.desde)) ? req.query.desde : null;
      const [mensajes, latido] = await Promise.all([store.mensajes(conversacion(req), h.tarea, desde), store.latido().catch(() => null)]);
      res.json({ ok: true, tarea: h.tarea, mensajes, conectado: Boolean(latido && Date.now() - Date.parse(latido) < CONECTADO_MS) });
    } catch (e) { next(e); }
  });

  router.post('/mensajes', async (req, res, next) => {
    try {
      const texto = String(req.body?.texto || '').trim();
      if (!texto) return res.status(400).json({ ok: false, message: 'Escribí un mensaje' });
      if (texto.length > MAX_TEXTO) return res.status(400).json({ ok: false, message: `El mensaje es muy largo (máximo ${MAX_TEXTO} caracteres)` });
      const h = hilo(req.body?.tarea);
      if (h.error || (h.tarea && !(await store.tarea(h.tarea)))) return res.status(400).json({ ok: false, message: 'Ese pedido no existe' });
      const mensaje = await store.enviar({ conversacion: conversacion(req), autor_email: conversacion(req), autor_nombre: req.authUser.nombre || req.authUser.email, rol: 'usuario', texto, estado: 'pendiente', tarea: h.tarea });
      res.status(201).json({ ok: true, mensaje });
    } catch (e) { next(e); }
  });

  router.get('/tareas', async (req, res, next) => {
    try {
      const [tareas, hilos] = await Promise.all([store.tareas(conversacion(req)), store.hilos(conversacion(req)).catch(() => [])]);
      const conHilo = new Set(hilos);
      res.json({ ok: true, tareas: tareas.map((t) => ({ ...t, hilo: conHilo.has(t.id) })) });
    } catch (e) { next(e); }
  });

  // «Dar por terminada» (Jota 07-12-2026): la página pide confirmación antes; queda quién y cuándo.
  router.post('/tareas/:id/terminar', async (req, res, next) => {
    try {
      const h = hilo(req.params.id);
      if (h.error || !h.tarea) return res.status(400).json({ ok: false, message: 'Pedido inválido' });
      const tarea = await store.tarea(h.tarea);
      if (!tarea) return res.status(404).json({ ok: false, message: 'Ese pedido no existe' });
      if (CERRADAS.has(tarea.estado)) return res.status(409).json({ ok: false, message: 'Ese pedido ya está terminado' });
      const user = { email: conversacion(req), nombre: req.authUser.nombre || req.authUser.email };
      await store.cerrar(tarea, user);
      await store.enviar({ conversacion: user.email, autor_email: user.email, autor_nombre: user.nombre, rol: 'sistema', texto: `${user.nombre} dio por terminado este pedido.`, estado: 'enviado', tarea: tarea.id }).catch(() => null);
      res.json({ ok: true, tarea: { ...tarea, estado: 'terminada' } });
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { createRouter, createStore, puedeUsar };
