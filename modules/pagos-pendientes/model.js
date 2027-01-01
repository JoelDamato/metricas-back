// Seguimiento de pagos pendientes: qué clientes deben y hace más de 35 días que no cargan un comprobante.
const {totals, openingBalance} = require('../metricasv2/services/comprobantes-contacto.service');

const LIMIT_DAYS = 35;
const MIN_BALANCE = 1;
const STATES = ['Sin contactar', 'Contactado', 'Respondió', 'No respondió'];

const argentineDay = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Argentina/Buenos_Aires'});
const bounced = row => String(row.estado || '').trim().toLowerCase() === 'rebotado' || String(row.rebotar_pago) === 'true';
const refund = row => /^devoluci[oó]n$/i.test(String(row.tipo || '').trim());

function dayOf(value) {
  const text = String(value || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : argentineDay.format(time);
}

// Acá el abonado cuenta todo comprobante no rebotado, aunque esté sin conciliar.
function balanceFor(receipts, opening = null) {
  const result = totals(receipts.map(row => bounced(row) ? row : {...row, estado: 'conciliado'}), opening);
  return {total: result.facturacion, abonado: result.cobradoAplicado, saldo: result.saldo};
}

// Última carga que reinicia el plazo: ni rebotada ni devolución.
function lastUpload(receipts) {
  return receipts.filter(row => !bounced(row) && !refund(row) && dayOf(row.fecha_creado || row.f_venta))
    .map(row => ({id: row.id, day: dayOf(row.fecha_creado || row.f_venta)}))
    .sort((a, b) => a.day.localeCompare(b.day) || String(a.id).localeCompare(String(b.id))).at(-1) || null;
}

// Cada comprobante va a un cliente por GHL ID; si no lo trae, por la venta relacionada o por el cliente.
function groupByClient(receipts, ghlByLeadId = new Map()) {
  const byId = new Map(receipts.map(row => [row.id, row]));
  const direct = row => row?.ghlid || ghlByLeadId.get(row?.cliente) || null;
  const groups = new Map();
  for (const row of receipts) {
    const key = direct(row) || direct(byId.get(row.venta_relacionada));
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

function daysSince(day, now) {
  return Math.round((Date.parse(argentineDay.format(now)) - Date.parse(day)) / 86400000);
}

// Estado actual de un cliente, o null si no debe o no tiene comprobantes.
function evaluate(receipts, opening = null, now = new Date()) {
  const amounts = balanceFor(receipts, opening);
  const last = lastUpload(receipts);
  if (!last) return null;
  const days = daysSince(last.day, now);
  return {...amounts, days, lastDay: last.day, lastReceiptId: last.id,
    pending: amounts.saldo >= MIN_BALANCE && days > LIMIT_DAYS};
}

// El seguimiento vale para el último comprobante cargado; si entra otro, vuelve a «Sin contactar».
function followupFor(saved, lastReceiptId) {
  if (!saved || saved.last_receipt_id !== lastReceiptId) return {estado: STATES[0], observaciones: '', updatedBy: null, updatedAt: null};
  return {estado: saved.estado, observaciones: saved.observaciones || '', updatedBy: saved.updated_by, updatedAt: saved.updated_at};
}

// Las etiquetas «Apurar»/«Deudor» se ocultan si el cliente no debe o pagó hace 35 días o menos.
function hidesDebtLabels(receipts, opening = null, now = new Date()) {
  const state = evaluate(receipts, opening, now);
  return Boolean(state) && (state.saldo < MIN_BALANCE || state.days <= LIMIT_DAYS);
}

module.exports = {LIMIT_DAYS, STATES, balanceFor, lastUpload, groupByClient, evaluate, followupFor, hidesDebtLabels, openingBalance};
