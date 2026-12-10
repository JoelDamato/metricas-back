const supabase = require('../metricasv2/services/supabase.service');
const loader = require('../metricasv2/services/comprobantes-loader.service');
const report = require('../../public/metricas-v2/js/agenda-monthly-report');
const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

function personForName(people, name) {
  return people.find(user => norm(loader.getResponsibleNameForUser(user.raw)) === norm(name)
    || norm(user.nombre) === norm(name)
    || loader.getComprobantesSetterNames(user.raw).some(alias => norm(alias) === norm(name)));
}

async function loadInputs(month) {
  const [year, m] = month.split('-').map(Number);
  const [cashRows, rules, prize, kpiRows, kpiRules, checkpoints] = await Promise.all([
    supabase.listAllRows('comprobantes', { from: month + '-01', to: month + '-' + new Date(Date.UTC(year, m, 0)).getUTCDate(), dateField: 'f_acreditacion', limit: 1000, timeoutMs: 30000, select: 'id,responsable_venta,creado_por,producto_format,f_acreditacion,cash_collected_neto,cash_collected,estado,rebotar_pago' }),
    supabase.getAgendaBonusRules({ anio: year, mes: m }),
    supabase.getReportesPremioConfig(),
    supabase.listAllRows('kpi_closers_mensual', { eqFilters: { anio: year, mes: m }, limit: 500, timeoutMs: 30000 }),
    supabase.getKpiCloserRules({ anio: year, mes: m }),
    supabase.getAgendaCheckpoints({ anio: year, mes: m, skipBucketEnsure: true })
  ]);
  return { cashRows, rules, prize, kpiRows, kpiRules, checkpoints };
}

function calculate(month, inputs, people, now = new Date()) {
  const [year, m] = month.split('-').map(Number);
  const { cashRows, rules, prize, kpiRows, kpiRules, checkpoints } = inputs;
  const scores = report.buildScoreRows(checkpoints.entries || []);
  const kpis = report.buildKpiRows(kpiRows, kpiRules || {}, { year, month: m });
  const cash = report.buildCashAndBonus(cashRows, rules, year, m, now);
  const awards = [], reviews = [];
  const scoreFor = name => month >= '2026-11' ? scores.find(row => norm(row.name) === norm(name))?.score || 0 : 0;
  function add(name, source, concept, amount, currency = 'USD', evidence = {}) {
    amount = Math.round(amount * 100) / 100;
    if (!(amount > 0)) return;
    const person = personForName(people, name);
    // A missing recipient must not silently erase an earned bonus from an immutable close.
    if (!person) throw Error('Falta un destinatario de liquidación para ' + name);
    awards.push({ person_email: person.email, person_name: person.nombre || name, source_key: source,
      concept, amount, currency, evidence });
  }
  for (const row of month >= '2026-11' ? scores : []) {
    if (row.reward.amount) add(row.name, 'sistema-agendas:puntos', `Ranking final · ${row.score} puntos`, row.reward.amount, row.reward.currency, { score: row.score, rule: row.reward.text });
    if (row.score >= 7 || row.score < 0) {
      const person = personForName(people, row.name);
      if (!person) throw Error('Falta un destinatario de liquidación para ' + row.name);
      reviews.push({ person_email: person.email, person_name: person.nombre || row.name, score: row.score, rule: row.reward.text });
    }
  }
  for (const row of month >= '2026-11' ? kpis : []) {
    if (scoreFor(row.name) < 0) continue;
    add(row.name, 'sistema-agendas:kpis-logrados', `${row.achieved.length} KPI${row.achieved.length === 1 ? '' : 's'} logrado${row.achieved.length === 1 ? '' : 's'} × USD 27 · ${row.achieved.join(', ')}`, row.achieved.length * 27, 'USD', { achieved: row.achieved, unitAmount: 27 });
  }
  for (const row of cash.distributions) {
    if (scoreFor(row.name) <= -2) continue;
    add(row.name, 'sistema-agendas:periodos', cash.cadence === 'fortnightly' ? 'Bono quincenal · objetivos del equipo' : 'Bono semanal · objetivos del equipo', row.weeklyBonus);
    add(row.name, 'sistema-agendas:concentracion', 'Bono mensual · 40% del cash del equipo', row.monthlyBonus, 'USD', { cash: row.cash, teamCash: cash.teamTotal, sharePct: row.sharePct });
  }
  for (const row of report.buildPerformanceBonus(cash, kpiRows, kpiRules || {}, checkpoints.entries || [], year, m)) {
    if (scoreFor(row.name) >= 0) add(row.name, 'sistema-agendas:kpis-50', 'Bono KPIs + 50% del cash del equipo · 1%', row.amount);
  }
  const byPerson = new Map();
  for (const row of cashRows) {
    if (norm(row.estado) !== 'conciliado' || norm(row.producto_format).includes('club')
      || ['true', '1'].includes(String(row.rebotar_pago).toLowerCase())) continue;
    const name = row.responsable_venta || row.creado_por;
    if (!name || ['sin closer', 'nahuel', 'shirlet', 'shirley'].some(term => norm(name).includes(term))) continue;
    // Preserve the existing Reportes scope: only people with a settlement identity.
    if (!personForName(people, name)) continue;
    const total = byPerson.get(norm(name)) || { name, amount: 0 };
    total.amount += Math.max(0, Number(row.cash_collected_neto ?? row.cash_collected ?? 0)) * Number(prize.cash_collected_premio_pct || 0) / 100;
    byPerson.set(norm(name), total);
  }
  for (const row of byPerson.values()) add(row.name, 'reportes-cash', 'Premio Cash Collected · Reportes', row.amount);
  return { awards, reviews, scores, kpis, cash };
}

function withMovements(awards, movements = []) {
  return awards.map(award => {
    const entry = movements.find(row => row.person_email === award.person_email && (row.source_key === award.source_key
      || (['sistema-agendas:periodos', 'sistema-agendas:concentracion'].includes(award.source_key) && row.source_key === 'sistema-agendas')));
    const movement = entry ? { id: entry.id, status: entry.status, amount: entry.amount, currency: entry.currency, exchange_rate: entry.exchange_rate } : null;
    return { ...award, movement };
  });
}

module.exports = { loadInputs, calculate, personForName, withMovements };
