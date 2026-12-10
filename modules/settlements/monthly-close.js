const axios = require('axios');
const env = require('../metricasv2/config/env');
const auth = require('../auth/service');
const commissions = require('../metricasv2/services/commissions.service');
const { commissionRecipients } = require('./recipients');
const ledger = require('./service');
const bonuses = require('./agenda-bonuses');

const TIME_ZONE = 'America/Argentina/Buenos_Aires';
// November predates this job and needs an explicit historical close. Never silently
// recalculate that disputed month with receipts reconciled after November ended.
const FIRST_AUTOMATIC_MONTH = '2026-12';
const headers = () => ({ apikey: env.supabaseKey, Authorization: 'Bearer ' + env.supabaseKey });
function currentMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit' }).formatToParts(now);
  return parts.find(p => p.type === 'year').value + '-' + parts.find(p => p.type === 'month').value;
}
function nextMonth(month) {
  const [year, m] = ledger.month(month).split('-').map(Number);
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
}
async function read(month) {
  const { data } = await axios.get(env.supabaseUrl + '/rest/v1/agenda_bonus_closures', {
    headers: headers(), params: { month_key: 'eq.' + ledger.month(month), select: 'month_key,captured_at,closed_at,basis,awards,reviews', limit: 1 }, timeout: 20000
  });
  return data[0] || null;
}
async function persist(month, payload) {
  const { data } = await axios.post(env.supabaseUrl + '/rest/v1/rpc/agenda_bonus_close', {
    p_month: ledger.month(month), p_data: payload
  }, { headers: headers(), timeout: 30000 });
  return data;
}
async function closeMonth(month, { now = new Date(), basis = 'scheduled', inputs: suppliedInputs } = {}) {
  ledger.month(month);
  if (month >= currentMonth(now)) throw Error('El mes todavía no terminó en Argentina');
  const existing = await api.read(month);
  if (existing) return existing;
  if (month < FIRST_AUTOMATIC_MONTH && basis === 'scheduled') throw Error('El mes requiere un cierre histórico revisado');
  const capturedAt = now.toISOString();
  const [configuration, allUsers, inputs] = await Promise.all([
    commissions.getCommissionConfig(month), auth.listUsers(), suppliedInputs || bonuses.loadInputs(month)
  ]);
  const people = commissionRecipients(allUsers, configuration).map(user => ({ email: ledger.email(user), nombre: user.nombre, raw: user }));
  const result = bonuses.calculate(month, inputs, people, now);
  return api.persist(month, { captured_at: capturedAt, basis, version: 1,
    awards: result.awards, reviews: result.reviews,
    evidence: { inputs, scores: result.scores, kpis: result.kpis, cash: result.cash, kpi_unit_usd: 27, timezone: TIME_ZONE } });
}
async function state(month, now = new Date()) {
  const existing = await api.read(month);
  if (existing) return { status: 'closed', ...existing };
  if (month >= currentMonth(now)) return { status: 'in_progress', available_on: nextMonth(month) + '-01', awards: [], reviews: [] };
  if (month < FIRST_AUTOMATIC_MONTH) return { status: 'historical_pending', awards: [], reviews: [] };
  // Also recover a missed job when Administration opens Liquidaciones.
  return { status: 'closed', ...await api.closeMonth(month, { now }) };
}
let running = false;
let recoveredThrough = '';
async function runDue(now = new Date()) {
  const current = currentMonth(now);
  if (running || recoveredThrough === current) return [];
  running = true;
  try {
    const completed = [];
    for (let month = FIRST_AUTOMATIC_MONTH; month < current; month = nextMonth(month)) {
      if (await api.read(month)) continue;
      await api.closeMonth(month, { now });
      completed.push(month);
      console.info('[agenda bonus close] Cerrado ' + month + '; pendiente de aprobación de Nadia');
    }
    recoveredThrough = current;
    return completed;
  } finally { running = false; }
}
function start() {
  const run = () => api.runDue().catch(error => console.error('[agenda bonus close]', error.message));
  run();
  const timer = setInterval(run, 60000);
  timer.unref();
  return timer;
}
const api = { read, persist, closeMonth, state, runDue, start, currentMonth, nextMonth, FIRST_AUTOMATIC_MONTH };
module.exports = api;
