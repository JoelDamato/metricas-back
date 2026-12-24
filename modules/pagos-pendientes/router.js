const express = require('express');
const axios = require('axios');
const env = require('../metricasv2/config/env');
const access = require('../auth/access');
const model = require('./model');
const {getResponsibleNameForUser} = require('../metricasv2/services/comprobantes-loader.service');
const {CLOSER_USERS} = require('../commercial-objectives/appointment-closers');

const RECEIPT_COLUMNS = 'id,ghlid,cliente,cliente_format,tipo,estado,rebotar_pago,facturacion,cash_collected,cash_ar,cash_collected_ar,cash_collected_ars,iva,tc,cash_amount_basis,received_gross_ars,venta_relacionada,fecha_creado,f_venta,f_acreditacion';
const CENTRAL_EXTRA_EMAILS = new Set(['leonardoalaniz19@gmail.com']);
const CLOSER_ROLES = ['total', 'comercial', 'csm'];
const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const fail = (status, message) => Object.assign(new Error(message), {statusCode: status});

const canSeeAll = user => Boolean(user) && (access.canAccessAdministrationForUser(user) || CENTRAL_EXTRA_EMAILS.has(norm(user.email)));
const canSeeOwn = user => Boolean(user) && CLOSER_ROLES.includes(user.role) && access.canAccessPageForUser(user, 'pagos-pendientes.html');

const headers = () => ({apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`});
const url = table => `${env.supabaseUrl}/rest/v1/${table}`;
const inList = values => `in.(${values.map(v => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',')})`;

async function readAll(table, params) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const {data} = await axios.get(url(table), {headers: headers(), timeout: 30000, params: {...params, limit: 1000, offset}});
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

// Lee en tandas de 50 valores, hasta 6 tandas a la vez (con datos reales eran 18 lecturas seguidas de leads_raw).
async function readIn(table, column, values, params, parallel = 6) {
  const chunks = [];
  for (let i = 0; i < values.length; i += 50) chunks.push(values.slice(i, i + 50));
  const results = new Array(chunks.length);
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const index = next++;
      results[index] = await readAll(table, {...params, [column]: inList(chunks[index])});
    }
  };
  await Promise.all(Array.from({length: Math.min(parallel, chunks.length)}, worker));
  return results.flat();
}

const assigneeName = lead => String(lead?.responsable || '').trim() || CLOSER_USERS.get(lead?.responsable_id) || '';

async function buildList(now = new Date()) {
  const receipts = await readAll('comprobantes', {select: RECEIPT_COLUMNS, order: 'id.asc'});
  const leadColumns = 'id,ghlid,nombre,responsable,responsable_id,extra';
  const orphanClients = [...new Set(receipts.filter(r => !r.ghlid && r.cliente).map(r => r.cliente))];
  const orphanLeads = await readIn('leads_raw', 'id', orphanClients, {select: 'id,ghlid', order: 'id.asc'});
  const groups = model.groupByClient(receipts, new Map(orphanLeads.filter(l => l.ghlid).map(l => [l.id, l.ghlid])));
  const ids = [...groups.keys()];
  const leadsByGhl = new Map();
  for (const lead of await readIn('leads_raw', 'ghlid', ids, {select: leadColumns, order: 'id.asc'})) {
    if (!leadsByGhl.has(lead.ghlid)) leadsByGhl.set(lead.ghlid, []);
    leadsByGhl.get(lead.ghlid).push(lead);
  }
  const clients = [];
  for (const [ghlid, rows] of groups) {
    const leads = leadsByGhl.get(ghlid) || [];
    let opening = null;
    try {
      opening = model.openingBalance((leads.find(l => l.extra?.ghl_opening_balance) || {}).extra);
    } catch {
      continue; // Saldo histórico inconsistente: se revisa desde Estado del cliente.
    }
    const state = model.evaluate(rows, opening, now);
    if (!state?.pending) continue;
    const owner = leads.find(assigneeName);
    clients.push({
      ghlid,
      nombre: leads.find(l => l.nombre)?.nombre || rows.find(r => r.cliente_format)?.cliente_format || 'Sin nombre',
      closer: assigneeName(owner) || 'Sin asignar',
      total: state.total, abonado: state.abonado, saldo: state.saldo,
      dias: state.days, ultimoComprobante: state.lastDay, lastReceiptId: state.lastReceiptId
    });
  }
  const wanted = clients.map(c => c.ghlid);
  const [saved, csm] = await Promise.all([
    readIn('pagos_pendientes_seguimiento', 'ghlid', wanted, {select: '*', order: 'ghlid.asc'}),
    readIn('csm', 'ghlid', wanted, {select: 'ghlid,estado_pago', order: 'ghlid.asc'})
  ]);
  const followups = new Map(saved.map(row => [row.ghlid, row]));
  const adminStates = new Map(csm.filter(r => r.estado_pago).map(r => [r.ghlid, r.estado_pago]));
  return clients.map(client => ({
    ...client,
    estadoAdmin: adminStates.get(client.ghlid) || '',
    seguimiento: model.followupFor(followups.get(client.ghlid), client.lastReceiptId)
  })).sort((a, b) => b.dias - a.dias || a.nombre.localeCompare(b.nombre, 'es'));
}

const ownedBy = (client, user) => {
  const name = norm(getResponsibleNameForUser(user));
  return Boolean(name) && norm(client.closer) === name;
};

const publicRow = ({lastReceiptId, ...row}) => row;

function createRouter({list = buildList, request = axios} = {}) {
  const router = express.Router();
  const handle = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  router.get('/', handle(async (req, res) => {
    if (!canSeeAll(req.authUser)) throw fail(403, 'Sin permiso para ver todos los pagos pendientes');
    res.set('Cache-Control', 'no-store').json({ok: true, estados: model.STATES, clientes: (await list()).map(publicRow)});
  }));
  router.get('/mios', handle(async (req, res) => {
    if (!canSeeOwn(req.authUser)) throw fail(403, 'Sin permiso para ver pagos pendientes');
    const clientes = (await list()).filter(c => ownedBy(c, req.authUser)).map(publicRow);
    res.set('Cache-Control', 'no-store').json({ok: true, estados: model.STATES, closer: getResponsibleNameForUser(req.authUser), clientes});
  }));
  router.put('/:ghlid', handle(async (req, res) => {
    if (!canSeeOwn(req.authUser)) throw fail(403, 'Sin permiso para cargar seguimiento');
    const {estado, observaciones = ''} = req.body || {};
    if (!model.STATES.includes(estado)) throw fail(400, 'Estado de seguimiento inválido');
    if (typeof observaciones !== 'string' || observaciones.length > 1000) throw fail(400, 'Las observaciones admiten hasta 1000 caracteres');
    const client = (await list()).find(c => c.ghlid === req.params.ghlid && ownedBy(c, req.authUser));
    if (!client) throw fail(403, 'Ese cliente no está en tus pagos pendientes');
    const row = {ghlid: client.ghlid, estado, observaciones: observaciones.trim(), last_receipt_id: client.lastReceiptId,
      updated_by: req.authUser.email, updated_at: new Date().toISOString()};
    await request.post(url('pagos_pendientes_seguimiento'), row, {timeout: 15000, params: {on_conflict: 'ghlid'},
      headers: {...headers(), Prefer: 'resolution=merge-duplicates,return=minimal'}});
    res.json({ok: true, seguimiento: model.followupFor(row, client.lastReceiptId)});
  }));
  return router;
}

module.exports = {createRouter, buildList, canSeeAll, canSeeOwn};
