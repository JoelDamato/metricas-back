const axios = require('axios');
const env = require('../metricasv2/config/env');
const monthlyClose = require('./monthly-close');
const bonuses = require('./agenda-bonuses');

const PAGE_SIZE = 1000;

async function read(table, params) {
  const { data } = await axios.get(`${env.supabaseUrl}/rest/v1/${table}`, {
    headers: { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}` },
    params,
    timeout: 30000
  });
  return data;
}

function createReader(request = read) {
  async function allRows(table, params) {
    const rows = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await request(table, { ...params, limit: PAGE_SIZE, offset });
      rows.push(...page);
      if (page.length < PAGE_SIZE) return rows;
    }
  }

  return async function list({ now = new Date() } = {}) {
    const first = monthlyClose.FIRST_AUTOMATIC_MONTH;
    const current = monthlyClose.currentMonth(now);
    if (current <= first) return { months: [], pendingCount: 0 };

    const inRange = month => month >= first && month < current;
    const range = { and: `(month_key.gte.${first},month_key.lt.${current})` };
    // Esta bandeja sólo lee cierres existentes; nunca genera ni recupera un cierre.
    const closures = (await allRows('agenda_bonus_closures', {
      ...range, select: 'month_key,awards', order: 'month_key.desc'
    })).filter(row => inRange(row.month_key));
    if (!closures.length) return { months: [], pendingCount: 0 };

    const movements = await allRows('commission_movements', {
      ...range,
      kind: 'eq.bono',
      select: 'id,month_key,person_email,source_key,status,amount,currency,exchange_rate',
      order: 'month_key.desc,person_email,source_key,id'
    });
    const byMonth = new Map();
    for (const movement of movements) {
      if (!inRange(movement.month_key)) continue;
      if (!byMonth.has(movement.month_key)) byMonth.set(movement.month_key, []);
      byMonth.get(movement.month_key).push(movement);
    }

    const months = closures.map(closure => {
      const pending = bonuses.withMovements(closure.awards || [], byMonth.get(closure.month_key) || [])
        .filter(award => !award.movement);
      const totals = { USD: 0, ARS: 0 };
      for (const award of pending) totals[award.currency] += Number(award.amount);
      for (const currency of ['USD', 'ARS']) totals[currency] = Math.round((totals[currency] + Number.EPSILON) * 100) / 100;
      return { month: closure.month_key, pendingCount: pending.length, totals };
    }).filter(month => month.pendingCount > 0)
      .sort((a, b) => b.month.localeCompare(a.month));

    return { months, pendingCount: months.reduce((sum, month) => sum + month.pendingCount, 0) };
  };
}

module.exports = { createReader, list: createReader() };
