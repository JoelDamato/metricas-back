// Scalito en la central (SOL-261204-24, Jota 04-12-2026): chat de texto con Scalo y lista de
// pedidos del cliente. Los mensajes quedan en scalito_mensajes; los contesta el Scalito del
// servidor de Scalo (modo cliente, el mismo que atiende por WhatsApp) y deja la respuesta en la
// misma tabla. Los pedidos se espejan en scalito_tareas desde el registro de Scalo.
// Acceso: quien puede ver la página scalito.html (rol total).
const express = require('express');
const axios = require('axios');
const env = require('../metricasv2/config/env');
const access = require('../auth/access');

const CONECTADO_MS = 2 * 60 * 1000;
const MAX_TEXTO = 4000;

function headers(extra = {}) {
  if (!env.supabaseUrl || !env.supabaseKey) throw Object.assign(new Error('Falta configuración de Supabase'), { statusCode: 500 });
  return { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`, 'Content-Type': 'application/json', ...extra };
}

function createStore() {
  const base = () => `${env.supabaseUrl}/rest/v1`;
  return {
    async mensajes(conversacion, desde) {
      const params = { conversacion: `eq.${conversacion}`, select: 'id,rol,autor_nombre,texto,estado,fecha', order: 'fecha.desc', limit: 200 };
      if (desde) params.fecha = `gt.${desde}`;
      const { data } = await axios.get(`${base()}/scalito_mensajes`, { headers: headers(), params, timeout: 15000 });
      return data.reverse();
    },
    async enviar(fila) {
      const { data } = await axios.post(`${base()}/scalito_mensajes`, fila, { headers: headers({ Prefer: 'return=representation' }), timeout: 15000 });
      return data[0];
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
  return Boolean(user) && access.canAccessPageForUser(user, 'scalito.html');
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

  router.get('/mensajes', async (req, res, next) => {
    try {
      const desde = typeof req.query.desde === 'string' && !Number.isNaN(Date.parse(req.query.desde)) ? req.query.desde : null;
      const [mensajes, latido] = await Promise.all([store.mensajes(conversacion(req), desde), store.latido().catch(() => null)]);
      res.json({ ok: true, mensajes, conectado: Boolean(latido && Date.now() - Date.parse(latido) < CONECTADO_MS) });
    } catch (e) { next(e); }
  });

  router.post('/mensajes', async (req, res, next) => {
    try {
      const texto = String(req.body?.texto || '').trim();
      if (!texto) return res.status(400).json({ ok: false, message: 'Escribí un mensaje' });
      if (texto.length > MAX_TEXTO) return res.status(400).json({ ok: false, message: `El mensaje es muy largo (máximo ${MAX_TEXTO} caracteres)` });
      const mensaje = await store.enviar({ conversacion: conversacion(req), autor_email: conversacion(req), autor_nombre: req.authUser.nombre || req.authUser.email, rol: 'usuario', texto, estado: 'pendiente' });
      res.status(201).json({ ok: true, mensaje });
    } catch (e) { next(e); }
  });

  router.get('/tareas', async (req, res, next) => {
    try { res.json({ ok: true, tareas: await store.tareas(conversacion(req)) }); } catch (e) { next(e); }
  });

  return router;
}

module.exports = { createRouter, createStore, puedeUsar };
