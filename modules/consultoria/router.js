// Consultorías (SOL-261216-38): Nadia crea una sesión con su slug y su link de Meet desde
// /consultoria/panel. Cada sesión tiene su página pública /consultoria/<slug>: el cliente escribe su
// mail; si es cliente activo de MEG o de Costos Rentables (misma regla de acceso/soporte que usa la
// central) se lo manda al Meet de esa sesión.
const express = require('express');
const axios = require('axios');
const env = require('../metricasv2/config/env');
const { canAccessAdministrationForUser } = require('../auth/access');

const plegar = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const EMAIL = /^[^\s@,()*%\\"]{1,64}@[^\s@,()*%\\"]{1,255}$/;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const SLUGS_RESERVADOS = new Set(['panel', 'api', 'admin', 'login']);

function hoyArgentina(ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(ahora);
}

// Producto MEG o Costos Rentables (cualquier versión: Meg 1.0, 2.0, Renovación, Personalizado…).
function tieneProducto(row) {
  const texto = plegar(`${row.productos_adquiridos || ''} ${row.ultimo_producto_adquirido || ''}`);
  return /\bmeg\b/.test(texto) || /costos? rentables?/.test(texto);
}

// Deuda (pedido de Nadia, 17/12): aunque figure activo, no pasa si el Estado de pago es Deudor o
// Apurar (moroso) o si en GHL tiene alguna de estas etiquetas.
const ESTADOS_DEUDA = new Set(['deudor', 'apurar']);
const ETIQUETAS_DEUDA = new Set(['deudor', 'moroso', 'apurar', 'moroso de modulo']);
const esDeudor = (row) => ESTADOS_DEUDA.has(plegar(row.estado_pago));
const tieneEtiquetaDeuda = (tags) => (tags || []).some((t) => ETIQUETAS_DEUDA.has(plegar(t)));

// Mismas puertas que «Acceso y soporte vigentes» de la central: con acceso, sin pausa,
// abandono ni despedida, y con fecha final todavía vigente (si no tiene fecha, no se descarta).
function esActivo(row, hoy = hoyArgentina()) {
  if (plegar(row.acceso) !== 'acceso') return false;
  if (esDeudor(row)) return false;
  if (plegar(row.pausa) === 'en pausa') return false;
  if (plegar(row.abandono).includes('abandono')) return false;
  if (plegar(row.despedida).includes('despedid')) return false;
  const fin = String(row.fecha_final || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fin) && fin < hoy) return false;
  return tieneProducto(row);
}

// «Sesión Martes 17» → «sesion-martes-17»
function normalizarSlug(valor) {
  return plegar(valor).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
}
const slugValido = (s) => SLUG.test(s) && !SLUGS_RESERVADOS.has(s);

function urlValida(valor) {
  try {
    const u = new URL(String(valor || '').trim());
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.');
  } catch { return false; }
}

const puedeEditar = (user) => Boolean(user) && (user.role === 'total' || canAccessAdministrationForUser(user));

function headers(extra = {}) {
  if (!env.supabaseUrl || !env.supabaseKey) throw Object.assign(new Error('Falta configuración de Supabase'), { statusCode: 500 });
  return { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`, 'Content-Type': 'application/json', ...extra };
}

const CAMPOS = 'slug,nombre,meet_url,activa,created_at,updated_at,updated_by_email';

function crearStore() {
  const url = () => `${env.supabaseUrl}/rest/v1`;
  return {
    async buscarPorMail(email) {
      const { data } = await axios.get(`${url()}/csm`, {
        headers: headers(), timeout: 15000,
        params: { select: 'mail,ghlid,estado_pago,acceso,pausa,abandono,despedida,fecha_final,productos_adquiridos,ultimo_producto_adquirido', mail: `ilike.${email.replace(/_/g, '\\_')}`, limit: 50 }
      });
      return (data || []).filter((r) => String(r.mail || '').trim().toLowerCase() === email);
    },
    // Etiquetas del contacto en GHL (null si no se pudo leer).
    async etiquetasGhl(ghlid) {
      const key = process.env.GHL_API_KEY;
      const locationId = process.env.GHL_LOCATION_ID || 'WU2z8kl23Dr3IyBW1hv5';
      if (!key || !ghlid) return null;
      const base = (process.env.GHL_BASE_URL || process.env.GHL_API_BASE || 'https://services.leadconnectorhq.com').replace(/\/$/, '');
      try {
        const { data } = await axios.get(`${base}/contacts/${encodeURIComponent(ghlid)}`, { headers: { Authorization: `Bearer ${key}`, Version: '2021-07-28' }, timeout: 8000 });
        if (!data?.contact || data.contact.locationId !== locationId) return null;
        return Array.isArray(data.contact.tags) ? data.contact.tags : [];
      } catch (e) {
        console.warn('[consultoria] no se pudieron leer las etiquetas de GHL', ghlid, e.response?.status || e.message);
        return null;
      }
    },
    async leerSesion(slug) {
      const { data } = await axios.get(`${url()}/consultoria_sesiones`, { headers: headers(), timeout: 15000, params: { select: CAMPOS, slug: `eq.${slug}` } });
      return data?.[0] || null;
    },
    async listarSesiones() {
      const { data } = await axios.get(`${url()}/consultoria_sesiones`, { headers: headers(), timeout: 15000, params: { select: CAMPOS, order: 'created_at.desc' } });
      return data || [];
    },
    async crearSesion(fila) {
      try {
        const { data } = await axios.post(`${url()}/consultoria_sesiones`, [fila], { headers: headers({ Prefer: 'return=representation' }), timeout: 15000 });
        return data?.[0] || null;
      } catch (e) {
        if (e.response?.status === 409 || e.response?.data?.code === '23505') return null; // slug repetido
        throw e;
      }
    },
    async actualizarSesion(slug, cambios) {
      const { data } = await axios.patch(`${url()}/consultoria_sesiones`, cambios, { headers: headers({ Prefer: 'return=representation' }), timeout: 15000, params: { slug: `eq.${slug}` } });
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
  router.use((req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }); next(); });

  // Público: nombre de la sesión para el título de la página (sin el link de Meet).
  router.get('/sesion/:slug', async (req, res, next) => {
    try {
      const slug = String(req.params.slug || '').toLowerCase();
      const s = slugValido(slug) ? await store.leerSesion(slug) : null;
      if (!s || !s.activa) return res.status(404).json({ ok: false, message: 'Este link de consultoría no existe o ya no está disponible.' });
      res.json({ ok: true, slug: s.slug, nombre: s.nombre });
    } catch (e) { next(e); }
  });

  router.post('/verificar', async (req, res, next) => {
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
      if (freno(ip)) return res.status(429).json({ ok: false, message: 'Demasiados intentos. Esperá un minuto y probá de nuevo.' });
      const slug = String(req.body?.slug || '').trim().toLowerCase();
      const sesion = slugValido(slug) ? await store.leerSesion(slug) : null;
      if (!sesion || !sesion.activa || !sesion.meet_url) return res.status(404).json({ ok: false, message: 'Este link de consultoría no existe o ya no está disponible.' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!EMAIL.test(email)) return res.status(400).json({ ok: false, message: 'Escribí un mail válido.' });
      const filas = await store.buscarPorMail(email);
      const deuda = { ok: true, activo: false, message: 'Tu acceso a la consultoría está suspendido. Escribinos por WhatsApp para regularizarlo.' };
      // Si cualquier ficha con ese mail está marcada como deudora, no pasa (aunque otra figure activa).
      if (filas.some(esDeudor)) return res.json(deuda);
      const activas = filas.filter((f) => esActivo(f));
      if (!activas.length) {
        return res.json({ ok: true, activo: false, message: 'No encontramos un acceso activo con ese mail. Verificá que sea el mismo con el que ingresás a la plataforma o contactanos desde tu número de WhatsApp registrado para soporte.' });
      }
      // Etiquetas de GHL: si no responde, queda el control por Estado de pago de la ficha.
      const ids = [...new Set(filas.map((f) => f.ghlid).filter(Boolean))].slice(0, 5);
      const etiquetas = await Promise.all(ids.map((id) => (store.etiquetasGhl ? store.etiquetasGhl(id) : null)));
      if (etiquetas.some(tieneEtiquetaDeuda)) return res.json(deuda);
      res.json({ ok: true, activo: true, destino: sesion.meet_url });
    } catch (e) { next(e); }
  });

  // Panel de sesiones: sólo con sesión de la central y rol total o Administración (Nadia).
  router.use('/sesiones', (req, res, next) => {
    if (!req.authUser) return res.status(401).json({ ok: false, message: 'Sesión requerida' });
    if (!puedeEditar(req.authUser)) return res.status(403).json({ ok: false, message: 'Sólo administración puede gestionar las consultorías.' });
    next();
  });
  router.get('/sesiones', async (req, res, next) => {
    try { res.json({ ok: true, sesiones: await store.listarSesiones() }); } catch (e) { next(e); }
  });
  router.post('/sesiones', async (req, res, next) => {
    try {
      const nombre = String(req.body?.nombre || '').trim().slice(0, 120);
      const slug = normalizarSlug(req.body?.slug || nombre);
      const meet = String(req.body?.meet_url || '').trim();
      if (!nombre) return res.status(400).json({ ok: false, message: 'Poné un nombre para la sesión.' });
      if (!slugValido(slug)) return res.status(400).json({ ok: false, message: 'El slug sólo puede tener letras, números y guiones.' });
      if (!urlValida(meet)) return res.status(400).json({ ok: false, message: 'Pegá un link completo que empiece con https://' });
      const ahora = new Date().toISOString();
      const fila = await store.crearSesion({ slug, nombre, meet_url: meet, activa: true, created_at: ahora, updated_at: ahora, updated_by_email: String(req.authUser.email || '') });
      if (!fila) return res.status(409).json({ ok: false, message: `Ya existe una sesión con el slug «${slug}». Elegí otro.` });
      res.status(201).json({ ok: true, sesion: fila });
    } catch (e) { next(e); }
  });
  router.put('/sesiones/:slug', async (req, res, next) => {
    try {
      const slug = String(req.params.slug || '').toLowerCase();
      const cambios = {};
      if (req.body?.nombre !== undefined) {
        cambios.nombre = String(req.body.nombre).trim().slice(0, 120);
        if (!cambios.nombre) return res.status(400).json({ ok: false, message: 'El nombre no puede quedar vacío.' });
      }
      if (req.body?.meet_url !== undefined) {
        cambios.meet_url = String(req.body.meet_url).trim();
        if (!urlValida(cambios.meet_url)) return res.status(400).json({ ok: false, message: 'Pegá un link completo que empiece con https://' });
      }
      if (req.body?.activa !== undefined) cambios.activa = Boolean(req.body.activa);
      if (!Object.keys(cambios).length) return res.status(400).json({ ok: false, message: 'No hay cambios para guardar.' });
      cambios.updated_at = new Date().toISOString();
      cambios.updated_by_email = String(req.authUser.email || '');
      const fila = slugValido(slug) ? await store.actualizarSesion(slug, cambios) : null;
      if (!fila) return res.status(404).json({ ok: false, message: 'No existe esa sesión.' });
      res.json({ ok: true, sesion: fila });
    } catch (e) { next(e); }
  });
  return router;
}

module.exports = { createRouter, crearStore, crearFreno, esActivo, esDeudor, tieneEtiquetaDeuda, tieneProducto, urlValida, normalizarSlug, slugValido, puedeEditar };
