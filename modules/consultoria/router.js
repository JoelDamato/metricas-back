// Página pública /consultoria (SOL-261216-38): el cliente escribe su mail; si es cliente activo de
// MEG o de Costos Rentables (misma regla de acceso/soporte que usa la central) se lo manda al link de
// la reunión (Meet). El link lo edita Nadia (rol «total») desde la misma página.
const express = require('express');
const axios = require('axios');
const env = require('../metricasv2/config/env');

const plegar = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const EMAIL = /^[^\s@,()*%\\"]{1,64}@[^\s@,()*%\\"]{1,255}$/;

function hoyArgentina(ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(ahora);
}

// Producto MEG o Costos Rentables (cualquier versión: Meg 1.0, 2.0, Renovación, Personalizado…).
function tieneProducto(row) {
  const texto = plegar(`${row.productos_adquiridos || ''} ${row.ultimo_producto_adquirido || ''}`);
  return /\bmeg\b/.test(texto) || /costos? rentables?/.test(texto);
}

// Mismas puertas que «Acceso y soporte vigentes» de la central: con acceso, sin pausa,
// abandono ni despedida, y con fecha final todavía vigente (si no tiene fecha, no se descarta).
function esActivo(row, hoy = hoyArgentina()) {
  if (plegar(row.acceso) !== 'acceso') return false;
  if (plegar(row.pausa) === 'en pausa') return false;
  if (plegar(row.abandono).includes('abandono')) return false;
  if (plegar(row.despedida).includes('despedid')) return false;
  const fin = String(row.fecha_final || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fin) && fin < hoy) return false;
  return tieneProducto(row);
}

function headers(extra = {}) {
  if (!env.supabaseUrl || !env.supabaseKey) throw Object.assign(new Error('Falta configuración de Supabase'), { statusCode: 500 });
  return { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`, 'Content-Type': 'application/json', ...extra };
}

function urlValida(valor) {
  try {
    const u = new URL(String(valor || '').trim());
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.');
  } catch { return false; }
}

function crearStore() {
  const url = () => `${env.supabaseUrl}/rest/v1`;
  return {
    async buscarPorMail(email) {
      const { data } = await axios.get(`${url()}/csm`, {
        headers: headers(), timeout: 15000,
        params: { select: 'mail,acceso,pausa,abandono,despedida,fecha_final,productos_adquiridos,ultimo_producto_adquirido', mail: `ilike.${email.replace(/_/g, '\\_')}`, limit: 50 }
      });
      return (data || []).filter((r) => String(r.mail || '').trim().toLowerCase() === email);
    },
    async leerEnlace() {
      try {
        const { data } = await axios.get(`${url()}/consultoria_config`, { headers: headers(), timeout: 15000, params: { select: 'meet_url,updated_at,updated_by_email', id: 'eq.1' } });
        if (data?.[0]?.meet_url) return data[0];
      } catch (e) {
        if (![404, 400].includes(e.response?.status)) throw e;
      }
      return process.env.CONSULTORIA_MEET_URL ? { meet_url: process.env.CONSULTORIA_MEET_URL } : { meet_url: null };
    },
    async guardarEnlace(meetUrl, email) {
      const { data } = await axios.post(`${url()}/consultoria_config`, [{ id: 1, meet_url: meetUrl, updated_at: new Date().toISOString(), updated_by_email: email }], {
        headers: headers({ Prefer: 'resolution=merge-duplicates,return=representation' }), timeout: 15000, params: { on_conflict: 'id' }
      });
      return data?.[0] || null;
    }
  };
}

// Freno simple por IP: la página responde «es / no es cliente», así que no se deja probar mails en ráfaga.
function crearFreno({ max = 8, ventanaMs = 60000 } = {}) {
  const golpes = new Map();
  return (clave, ahora = Date.now()) => {
    const lista = (golpes.get(clave) || []).filter((t) => ahora - t < ventanaMs);
    lista.push(ahora);
    golpes.set(clave, lista);
    if (golpes.size > 5000) for (const [k, v] of golpes) if (!v.some((t) => ahora - t < ventanaMs)) golpes.delete(k);
    return lista.length > max;
  };
}

function createRouter(store = crearStore(), freno = crearFreno()) {
  const router = express.Router();
  router.use(express.json({ limit: '10kb' }));

  router.post('/verificar', async (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
      if (freno(ip)) return res.status(429).json({ ok: false, message: 'Demasiados intentos. Esperá un minuto y probá de nuevo.' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!EMAIL.test(email)) return res.status(400).json({ ok: false, message: 'Escribí un mail válido.' });
      const filas = await store.buscarPorMail(email);
      if (!filas.some((f) => esActivo(f))) {
        return res.json({ ok: true, activo: false, message: 'No encontramos un acceso activo con ese mail. Revisá que sea el mismo con el que compraste, o escribinos por WhatsApp.' });
      }
      const { meet_url: destino } = await store.leerEnlace();
      if (!destino) return res.status(503).json({ ok: false, message: 'El link de la consultoría todavía no está cargado. Escribinos por WhatsApp.' });
      res.json({ ok: true, activo: true, destino });
    } catch (e) { next(e); }
  });

  // Edición del link: sólo con sesión de la central y rol «total» (Nadia, Joel).
  router.use('/enlace', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.authUser) return res.status(401).json({ ok: false, message: 'Sesión requerida' });
    if (req.authUser.role !== 'total') return res.status(403).json({ ok: false, message: 'Sólo administradores pueden cambiar el link.' });
    next();
  });
  router.get('/enlace', async (req, res, next) => {
    try { res.json({ ok: true, ...(await store.leerEnlace()) }); } catch (e) { next(e); }
  });
  router.put('/enlace', async (req, res, next) => {
    try {
      const destino = String(req.body?.meet_url || '').trim();
      if (!urlValida(destino)) return res.status(400).json({ ok: false, message: 'Pegá un link completo que empiece con https://' });
      const fila = await store.guardarEnlace(destino, String(req.authUser.email || ''));
      res.json({ ok: true, ...fila });
    } catch (e) { next(e); }
  });
  return router;
}

module.exports = { createRouter, crearStore, crearFreno, esActivo, tieneProducto, urlValida };
