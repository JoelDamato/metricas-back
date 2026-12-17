// Retargeting webinar (SOL-261207-10): la lista de postulantes que no agendaron, repartida entre los
// setters del webinar. Cada setter ve y completa sólo la suya (contactó / resultado / fechas / notas);
// Leo ve todo, filtran por setter y pueden reasignar.
const express = require('express');
const axios = require('axios');
const env = require('../metricasv2/config/env');

const LISTA = 'retargeting-2026-12-04';
const RESULTADOS = { '': 'Sin resultado', sin_respuesta: 'No respondió', respondio: 'Respondió', interesado: 'Interesado', agendo: 'Agendó', no_interesado: 'No le interesa', numero_incorrecto: 'Número incorrecto', compro: 'Compró' };
// Setters del webinar = nombres de usuario de la central (metricas_usuarios.nombre).
const SETTERS = ['Carol Garay', 'Nahuel Iasci', 'Brenda Damato', 'Tomás Mórtola', 'María Eugenia Soliz', 'Ignacio Joaquin Irusta'];
const NOTAS_MAX = 2000;

const plegar = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
// Ven todo (y reasignan) sólo quienes coordinan a los setters: Leo. El resto de los administradores no lo ve.
const SUPERVISORES = new Set(['leonardoalaniz19@gmail.com']);
const esAdmin = (user) => SUPERVISORES.has(String(user?.email || '').trim().toLowerCase());
// Cuentas cuyo nombre en la central no coincide con el del setter: se reconocen por mail.
const SETTER_POR_MAIL = { 'tomas@romsconsultora.com': 'Tomás Mórtola', 'brendacarolaalbornoz659@gmail.com': 'Brenda Damato' };
function setterDe(user) {
  const porMail = SETTER_POR_MAIL[String(user?.email || '').trim().toLowerCase()];
  if (porMail) return porMail;
  const n = plegar(user?.nombre);
  return SETTERS.find((s) => plegar(s) === n) || null;
}
const puedeUsar = (user) => Boolean(user) && (esAdmin(user) || Boolean(setterDe(user)));
const fechaValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));

function headers(extra = {}) {
  if (!env.supabaseUrl || !env.supabaseKey) throw Object.assign(new Error('Falta configuración de Supabase'), { statusCode: 500 });
  return { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`, 'Content-Type': 'application/json', ...extra };
}
const COLUMNAS = 'id,orden,ghlid,nombre,whatsapp,tiene_whatsapp,telefono,mail,instagram,inversion,facturacion,rubro,rubros,motivo_no_agendo,decide_solo,cuando_empezar,finanzas,vende_a,origen,fecha_alta,ex_club,setter,contactado,resultado,fecha_contacto,fecha_proximo,notas,actualizado_por,actualizado';

function createStore() {
  const url = () => `${env.supabaseUrl}/rest/v1/retargeting_leads`;
  return {
    async listar(setter) {
      const params = { select: COLUMNAS, lista: `eq.${LISTA}`, order: 'orden.asc', limit: 1000 };
      if (setter) params.setter = `eq.${setter}`;
      const { data } = await axios.get(url(), { headers: headers(), params, timeout: 20000 });
      return data;
    },
    async leer(id) {
      const { data } = await axios.get(url(), { headers: headers(), params: { select: COLUMNAS, id: `eq.${id}`, lista: `eq.${LISTA}` }, timeout: 15000 });
      return data[0] || null;
    },
    async actualizar(id, cambios) {
      const { data } = await axios.patch(url(), cambios, { headers: headers({ Prefer: 'return=representation' }), params: { id: `eq.${id}`, lista: `eq.${LISTA}`, select: COLUMNAS }, timeout: 15000 });
      return data[0] || null;
    }
  };
}

function resumen(filas) {
  const porSetter = {};
  for (const f of filas) {
    const clave = f.setter || 'Sin asignar';
    const r = (porSetter[clave] ||= { setter: clave, total: 0, contactados: 0, agendaron: 0, compraron: 0 });
    r.total += 1;
    if (f.contactado === 'si') r.contactados += 1;
    if (f.resultado === 'agendo') r.agendaron += 1;
    if (f.resultado === 'compro') r.compraron += 1;
  }
  return Object.values(porSetter).sort((a, b) => a.setter.localeCompare(b.setter, 'es'));
}

function createRouter(store = createStore()) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (!req.authUser) return res.status(401).json({ ok: false, message: 'Sesión requerida' });
    if (!puedeUsar(req.authUser)) return res.status(403).json({ ok: false, message: 'Esta lista es para los setters del webinar.' });
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/', async (req, res, next) => {
    try {
      const admin = esAdmin(req.authUser);
      const mi = setterDe(req.authUser);
      const filas = await store.listar(admin ? null : mi);
      res.json({ ok: true, admin, miSetter: mi, setters: SETTERS, resultados: RESULTADOS, filas, resumen: admin ? resumen(filas) : resumen(filas) });
    } catch (e) { next(e); }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const id = String(req.params.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ ok: false, message: 'Contacto inválido' });
      const actual = await store.leer(id);
      if (!actual) return res.status(404).json({ ok: false, message: 'Contacto no encontrado' });
      const admin = esAdmin(req.authUser);
      if (!admin && actual.setter !== setterDe(req.authUser)) return res.status(403).json({ ok: false, message: 'Este contacto es de otro setter.' });
      const b = req.body || {};
      const cambios = {};
      if ('contactado' in b) {
        if (!['', 'si', 'no'].includes(b.contactado)) return res.status(400).json({ ok: false, message: 'Valor de «contactado» inválido' });
        cambios.contactado = b.contactado;
      }
      if ('resultado' in b) {
        if (!Object.hasOwn(RESULTADOS, b.resultado)) return res.status(400).json({ ok: false, message: 'Resultado inválido' });
        cambios.resultado = b.resultado;
      }
      for (const campo of ['fecha_contacto', 'fecha_proximo']) {
        if (campo in b) {
          const v = b[campo] ? String(b[campo]) : null;
          if (v && !fechaValida(v)) return res.status(400).json({ ok: false, message: 'Fecha inválida' });
          cambios[campo] = v;
        }
      }
      if ('notas' in b) {
        const n = String(b.notas || '').slice(0, NOTAS_MAX + 1);
        if (n.length > NOTAS_MAX) return res.status(400).json({ ok: false, message: `Las notas son muy largas (máximo ${NOTAS_MAX})` });
        cambios.notas = n.trim() || null;
      }
      if ('setter' in b) {
        if (!admin) return res.status(403).json({ ok: false, message: 'Sólo un administrador puede reasignar.' });
        if (b.setter && !SETTERS.includes(b.setter)) return res.status(400).json({ ok: false, message: 'Setter inválido' });
        cambios.setter = b.setter || null;
      }
      if (!Object.keys(cambios).length) return res.status(400).json({ ok: false, message: 'Nada para guardar' });
      // Si marcó que contactó y no puso fecha, queda la de hoy.
      if (cambios.contactado === 'si' && !('fecha_contacto' in cambios) && !actual.fecha_contacto) cambios.fecha_contacto = new Date().toLocaleDateString('sv', { timeZone: 'America/Argentina/Cordoba' });
      cambios.actualizado_por = req.authUser.nombre || req.authUser.email;
      cambios.actualizado = new Date().toISOString();
      res.json({ ok: true, fila: await store.actualizar(id, cambios) });
    } catch (e) { next(e); }
  });
  return router;
}

module.exports = { createRouter, createStore, setterDe, puedeUsar, SETTERS, RESULTADOS, LISTA };
