const axios = require('axios');
const env = require('../config/env');
const access = require('../../auth/access');
const { hasRecordedWebinarOrigin } = require('./webinar-commissions');
const { saleIdFor } = require('./commission-sale-overrides.service');
const round = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const headers = () => ({ apikey: env.supabaseKey, Authorization: 'Bearer ' + env.supabaseKey });
const fail = (message, statusCode = 400) => Object.assign(Error(message), { statusCode });
function validDate(value) {
  return /^20\d{2}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}
function datedOrigin(value, reference) {
  const text = String(value || '');
  if (!/webinar/i.test(text)) return '';
  const iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return validDate(iso[1]) ? iso[1] : '';
  const local = text.match(/\b(\d{1,2})[ /-](\d{1,2})(?:[ /-](20\d{2}|\d{2}))?\b/);
  if (!local) return '';
  const suffix = '-' + local[2].padStart(2, '0') + '-' + local[1].padStart(2, '0');
  const year = local[3] ? Number(local[3].length === 2 ? '20' + local[3] : local[3]) : Number(String(reference).slice(0, 4));
  const candidate = `${year}${suffix}`;
  return validDate(candidate) ? candidate : '';
}
function ownCampaign(row) {
  if (!row || !hasRecordedWebinarOrigin(row)) return '';
  const reference = row.f_venta_only || row.f_acreditacion_only;
  if (validDate(row.webinarBookingCampaign)) return row.webinarBookingCampaign;
  const dates = [...new Set([row.receiptOrigin ?? row.origen_actual, row.receiptFirstOrigin ?? row.primer_origen]
    .map(origin => {
      const candidate = datedOrigin(origin, reference);
      if (!candidate) return '';
      const explicitYear = /20\d{2}-\d{2}-\d{2}|\b\d{1,2}[ /-]\d{1,2}[ /-](?:20\d{2}|\d{2})\b/.test(String(origin));
      if (explicitYear) return candidate;
      const matching = [...new Set(row.webinarContact?.campaigns || [])].filter(date => validDate(date) && date.slice(4) === candidate.slice(4));
      if (matching.length === 1) return matching[0];
      if (matching.length > 1 || (String(row.tipo).toLowerCase() === 'cobranza' && !row.f_venta_only)) return '';
      return candidate;
    }).filter(Boolean))];
  if (dates.length === 1) return dates[0];
  if (dates.length > 1) return '';
  // A later launch on the contact cannot reassign a previous sale. Multiple
  // historical campaigns remain unresolved without receipt/booking evidence.
  const eligible = [...new Set(row.webinarContact?.campaigns || [])].filter(date => validDate(date) && reference && date <= reference);
  return eligible.length === 1 ? eligible[0] : '';
}
function normalizeRates(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value).filter(([date, rule]) => validDate(date)
    && typeof rule?.pct === 'number' && Number.isFinite(rule.pct) && rule.pct >= 0 && rule.pct <= 1)
    .map(([date, rule]) => [date, { pct: rule.pct, revision: Number(rule.revision || 0) }]));
}
function buildSummary({ monthKey, config, rows }) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const seen = new Set(), groups = new Map(), details = [];
  const rates = normalizeRates(config.webinarNahuelRates);
  const legacy = rates === null;
  for (const row of rows) {
    const type = String(row.tipo || '').toLowerCase();
    if (!row.id || seen.has(row.id) || !['venta', 'cobranza'].includes(type)) continue;
    if (!String(row.f_acreditacion_only).startsWith(monthKey + '-') || String(row.estado).toLowerCase() !== 'conciliado'
      || ['true', '1'].includes(String(row.rebotar_pago).toLowerCase())) continue;
    if (config.global.includeOnlyVerified && !row.verified_for_commissions) continue;
    const sale = type === 'cobranza' ? byId.get(saleIdFor(row, byId)) : null;
    // Club is outside Randazzo's webinar base, including installments whose
    // own product is missing but whose linked sale identifies Club.
    if ([row, sale].some(receipt => /club/i.test(receipt?.producto_format || ''))) continue;
    if (!hasRecordedWebinarOrigin(row) && !hasRecordedWebinarOrigin(sale)) continue;
    seen.add(row.id);
    const bookingPending = row.webinarBookingVerificationPending || sale?.webinarBookingVerificationPending;
    const campaign = bookingPending ? 'undated' : ownCampaign(sale) || ownCampaign(row) || 'undated';
    const rule = rates?.[campaign];
    const pct = legacy ? config.global.webinarNahuelRandazzoPct : rule?.pct ?? null;
    const cashArs = round(row.cash_collected_ars || 0);
    const commissionAmount = pct === null ? null : cashArs * pct;
    if (!groups.has(campaign)) groups.set(campaign, { campaign, pct, revision: rule?.revision || 0,
      salesCashArs: 0, collectionsCashArs: 0, salesCommissionArs: 0, collectionsCommissionArs: 0,
      sales: 0, collections: 0, cashArs: 0, commissionAmount: 0, pendingTransactions: 0 });
    const group = groups.get(campaign), key = type === 'venta' ? 'sales' : 'collections';
    group[key]++; group[key + 'CashArs'] += cashArs;
    group[key + 'CommissionArs'] += commissionAmount || 0;
    group.cashArs += cashArs; group.commissionAmount += commissionAmount || 0;
    if (pct === null) group.pendingTransactions++;
    details.push({ transactionId: row.id, clientName: row.cliente_format, product: row.producto_format,
      tipo: row.tipo, date: row.f_acreditacion_only, saleId: sale?.id || (type === 'venta' ? row.id : null),
      campaign, cashArs, pct, commissionAmount, bookingVerificationPending: Boolean(bookingPending),
      pendingReason: pct === null ? bookingPending ? 'Falta verificar la reserva del webinar'
        : campaign === 'undated' ? 'Falta identificar el webinar' : 'Falta el porcentaje del webinar' : null });
  }
  const campaigns = [...groups.values()].sort((a, b) => a.campaign.localeCompare(b.campaign)).map(group => {
    for (const key of ['salesCashArs', 'collectionsCashArs', 'salesCommissionArs', 'collectionsCommissionArs', 'cashArs', 'commissionAmount']) group[key] = round(group[key]);
    if (group.pct === null) group.salesCommissionArs = group.collectionsCommissionArs = group.commissionAmount = null;
    else {
      group.salesCommissionArs = round(group.salesCashArs * group.pct);
      group.collectionsCommissionArs = round(group.collectionsCashArs * group.pct);
      group.commissionAmount = round(group.salesCommissionArs + group.collectionsCommissionArs);
    }
    return group;
  });
  const sum = key => round(campaigns.reduce((total, row) => total + Number(row[key] || 0), 0));
  const pendingTransactions = campaigns.reduce((total, row) => total + row.pendingTransactions, 0);
  return { person: 'Nahuel Randazzo', legacy, pct: legacy ? config.global.webinarNahuelRandazzoPct : null,
    cashArs: sum('cashArs'), salesCashArs: sum('salesCashArs'), collectionsCashArs: sum('collectionsCashArs'),
    salesCommissionArs: sum('salesCommissionArs'), collectionsCommissionArs: sum('collectionsCommissionArs'),
    commissionAmount: pendingTransactions ? null : sum('commissionAmount'), knownCommissionArs: sum('commissionAmount'),
    transactions: details.length, pendingTransactions, campaigns, details };
}
async function readRates() {
  const { data } = await axios.get(env.supabaseUrl + '/rest/v1/commission_webinar_nahuel_rates', {
    headers: headers(), params: { select: 'campaign_date,pct,revision', order: 'campaign_date.asc' }, timeout: 20000
  });
  return Object.fromEntries(data.map(row => [row.campaign_date, { pct: Number(row.pct), revision: row.revision }]));
}
async function writeRate(user, data) {
  if (!access.canAccessCommissionsForUser(user)) throw fail('Sin permiso para configurar comisiones', 403);
  if (!validDate(data?.campaign) || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(data?.month || '')) throw fail('Indicá un webinar y un mes válidos');
  if (typeof data.pct !== 'number' || !Number.isFinite(data.pct) || data.pct < 0 || data.pct > 1) throw fail('El porcentaje debe estar entre 0 y 100');
  if (!Number.isInteger(data.revision) || data.revision < 0) throw fail('Actualizá el porcentaje antes de guardar');
  try {
    return (await axios.post(env.supabaseUrl + '/rest/v1/rpc/commission_webinar_nahuel_rate_write', {
      p_campaign: data.campaign, p_pct: data.pct, p_revision: data.revision,
      p_month: data.month, p_actor: String(user.email).trim().toLowerCase()
    }, { headers: headers(), timeout: 20000 })).data;
  } catch (error) { throw fail(error.response?.data?.message || 'No se pudo guardar el porcentaje', 409); }
}
module.exports = { validDate, datedOrigin, ownCampaign, normalizeRates, buildSummary, readRates, writeRate };
