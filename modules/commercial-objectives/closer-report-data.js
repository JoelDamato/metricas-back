// Lecturas para el reporte por closer: base de métricas (sólo GET) y GHL (sólo GET).
const axios = require('axios');
const env = require('../metricasv2/config/env');
const report = require('./closer-report');

const LOCATION = 'WU2z8kl23Dr3IyBW1hv5';
const GHL = (process.env.GHL_BASE_URL || 'https://services.leadconnectorhq.com').replace(/\/$/, '');
const cache = new Map();
const hit = (key, ttl, load) => {
  const found = cache.get(key);
  if (found && Date.now() - found.at < ttl) return found.value;
  const value = load().catch(error => { cache.delete(key); throw error; });
  cache.set(key, { at: Date.now(), value });
  return value;
};

async function rest(table, params) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data } = await axios.get(`${env.supabaseUrl}/rest/v1/${table}`, {
      params: { ...params, limit: 1000, offset },
      headers: { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}` }, timeout: 30000
    });
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

function ghl(path, params) {
  if (!process.env.GHL_API_KEY) throw new Error('Falta la conexión con GHL.');
  return axios.get(GHL + path, {
    params, timeout: 12000,
    headers: { Authorization: `Bearer ${process.env.GHL_API_KEY}`, Version: '2021-07-28', 'User-Agent': 'curl/8.7.1' }
  }).then(r => r.data);
}

async function pool(items, size, task) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await task(items[i]).catch(() => null); }
  }));
  return out;
}

const users = () => hit('users', 600000, async () => new Map(
  (await ghl('/users/', { locationId: LOCATION })).users.map(u => [u.id, u.name])));
const contact = id => hit('c:' + id, 300000, () => ghl('/contacts/' + id).then(d => d.contact));
const notesOf = id => hit('n:' + id, 300000, () => ghl(`/contacts/${id}/notes`).then(d => d.notes || []));

async function load({ from, to, today }) {
  report.validateRange(from, to);
  const [leads, salesFromStart] = await Promise.all([
    rest('leads_raw', {
      select: 'nombre,closer,llamada_meg,agendo,aplica,fecha_agenda,fecha_llamada,fecha_venta,origen,origen_actual,ghlid',
      and: `(fecha_llamada.gte.${from},fecha_llamada.lte.${to})`, order: 'fecha_llamada.asc'
    }),
    rest('comprobantes_cash_metricas', {
      select: 'id,cliente_format,tipo,producto_format,facturacion,fecha_de_agendamiento,f_venta,info_comprobantes,creado_por,ghlid',
      tipo: 'eq.Venta', f_venta: `gte.${from}`, order: 'f_venta.asc'
    })
  ]);
  const byGhl = new Map();
  for (const s of salesFromStart) if (s.ghlid) byGhl.set(s.ghlid, [...(byGhl.get(s.ghlid) || []), s]);
  const sales = salesFromStart.filter(s => String(s.f_venta).slice(0, 10) <= to);

  // Primera pasada sin GHL para saber a qué contactos hay que mirar.
  const base = report.buildReport({ leads, sales, salesByGhl: byGhl, from, to, today });
  const ghlids = new Set();
  const needNotes = new Set();
  for (const c of base.closers) {
    for (const k of ['sinCompra', 'inasistenciasLista', 'canceladasLista', 'pendientesLista', 'sinClasificarLista']) {
      for (const i of c[k]) if (i.ghlid) ghlids.add(i.ghlid);
    }
    for (const i of c.sinCompra) if (i.ghlid) needNotes.add(i.ghlid);
  }
  const warnings = [];
  const owners = new Map();
  const notes = new Map();
  try {
    const names = await users();
    const ids = [...ghlids];
    const contacts = await pool(ids, 5, contact);
    contacts.forEach((c, i) => { if (c?.assignedTo && names.get(c.assignedTo)) owners.set(ids[i], names.get(c.assignedTo)); });
    const nid = [...needNotes];
    const lists = await pool(nid, 5, notesOf);
    lists.forEach((list, i) => { const text = report.closerNote(list); if (text) notes.set(nid[i], text); });
    if (contacts.some(c => c === null) || lists.some(l => l === null)) warnings.push('Algunos contactos no se pudieron leer en GHL: sus notas o propietarios pueden faltar.');
  } catch (error) {
    warnings.push('No se pudo consultar GHL (notas y propietarios): ' + error.message);
  }
  const result = report.buildReport({ leads, sales, salesByGhl: byGhl, from, to, today, notes, owners });
  return { ...result, warnings };
}

module.exports = { load };
