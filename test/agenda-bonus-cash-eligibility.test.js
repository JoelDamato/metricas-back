const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const bonuses = require('../modules/settlements/agenda-bonuses');
const supabase = require('../modules/metricasv2/services/supabase.service');
const report = require('../public/metricas-v2/js/agenda-monthly-report');

const closeDate = new Date('2027-01-01T03:00:00Z');
const people = report.TEAM.map((nombre, index) => ({ nombre, email: `closer${index}@example.test`, raw: { nombre } }));
const bouncedFlags = [true, 'true', 'TrUe', '1', 1];
const receipt = (name, amount, extra = {}) => ({
  responsable_venta: name, cash_collected_neto: amount, estado: 'Conciliado',
  producto_format: 'MEG', f_acreditacion: '2026-12-20', ...extra,
});
function inputs(cashRows) {
  return { cashRows, rules: {}, prize: { cash_collected_premio_pct: 1 }, kpiRows: [], kpiRules: {}, checkpoints: { entries: [] } };
}
const awardsFor = (result, source) => Object.fromEntries(result.awards
  .filter(row => row.source_key === source).map(row => [row.person_name, row.amount]));

function monthlyThresholdRows(flag) {
  return [receipt('Carlos Tu', 35000), receipt('Patricia Conti', 45000), receipt('Claudio Nicolini', 20000),
    receipt('Carlos Tu', 10000, { rebotar_pago: flag })];
}

test('un cash rebotado no activa el 40% mensual ni aumenta el quincenal o el premio de Reportes', () => {
  for (const flag of bouncedFlags) {
    const result = bonuses.calculate('2026-12', inputs(monthlyThresholdRows(flag)), people, closeDate);
    assert.equal(result.cash.teamTotal, 100000, `Marca ${String(flag)}`);
    assert.deepEqual(awardsFor(result, 'sistema-agendas:concentracion'), { 'Patricia Conti': 40 });
    assert.deepEqual(awardsFor(result, 'sistema-agendas:periodos'), { 'Carlos Tu': 1050, 'Patricia Conti': 1350, 'Claudio Nicolini': 600 });
    assert.deepEqual(awardsFor(result, 'reportes-cash'), { 'Carlos Tu': 350, 'Patricia Conti': 450, 'Claudio Nicolini': 200 });
  }
});

test('un rebotado que alcanzaría el objetivo quincenal no crea ese bono y conserva ambos bonos mensuales válidos', () => {
  for (const flag of bouncedFlags) {
    const result = bonuses.calculate('2026-12', inputs([
      receipt('Carlos Tu', 15500), receipt('Patricia Conti', 15500),
      receipt('Carlos Tu', 1000, { rebotar_pago: flag }),
    ]), people, closeDate);
    assert.equal(result.cash.weeks[1].target, 32000, 'La segunda quincena de diciembre tiene 16 días');
    assert.equal(result.cash.weeks[1].total, 31000);
    assert.equal(result.cash.weeklyBonusTotal, 0);
    assert.deepEqual(awardsFor(result, 'sistema-agendas:periodos'), {});
    assert.deepEqual(awardsFor(result, 'sistema-agendas:concentracion'), { 'Carlos Tu': 40, 'Patricia Conti': 40 });
  }
});

test('cash sin marca de rebote mantiene su elegibilidad y un aporte menor al 10% cobra su parte', () => {
  for (const flag of [undefined, null, false, 'false', 'FALSE', 0, '0', '']) {
    const result = bonuses.calculate('2026-12', inputs([
      receipt('Carlos Tu', 26500, { rebotar_pago: flag }), receipt('Patricia Conti', 26500), receipt('Mauro Gaitan', 500),
    ]), people, closeDate);
    assert.equal(result.cash.teamTotal, 53500);
    assert.deepEqual(awardsFor(result, 'sistema-agendas:periodos'), { 'Carlos Tu': 795, 'Patricia Conti': 795, 'Mauro Gaitan': 15 });
    assert.deepEqual(awardsFor(result, 'sistema-agendas:concentracion'), { 'Carlos Tu': 40, 'Patricia Conti': 40 });
    assert(result.awards.filter(row => row.source_key === 'sistema-agendas:periodos')
      .every(row => row.concept === 'Bono quincenal · objetivos del equipo'));
  }
});

test('el concepto semanal histórico conserva su cadencia y no se confunde con el bono mensual', () => {
  const result = bonuses.calculate('2026-08', inputs([
    receipt('Carlos Tu', 50000, { f_acreditacion: '2026-08-31' }),
  ]), people, new Date('2026-09-01T03:00:00Z'));
  assert.equal(result.cash.cadence, 'weekly');
  assert.equal(result.awards.find(row => row.source_key === 'sistema-agendas:periodos').concept, 'Bono semanal · objetivos del equipo');
  assert.equal(result.awards.find(row => row.source_key === 'sistema-agendas:concentracion').amount, 40);
});

test('el cargador del cierre conserva la marca de rebote al consultar los comprobantes', async t => {
  const rows = monthlyThresholdRows(true);
  t.mock.method(supabase, 'listAllRows', async (table, query) => {
    if (table !== 'comprobantes') return [];
    assert.equal(query.from, '2026-12-01'); assert.equal(query.to, '2026-12-31');
    const selected = query.select.split(',');
    return rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => selected.includes(key))));
  });
  t.mock.method(supabase, 'getAgendaBonusRules', async () => ({}));
  t.mock.method(supabase, 'getReportesPremioConfig', async () => ({ cash_collected_premio_pct: 1 }));
  t.mock.method(supabase, 'getKpiCloserRules', async () => ({}));
  t.mock.method(supabase, 'getAgendaCheckpoints', async () => ({ entries: [] }));
  const loaded = await bonuses.loadInputs('2026-12');
  const result = bonuses.calculate('2026-12', loaded, people, closeDate);
  assert.equal(loaded.cashRows.at(-1).rebotar_pago, true);
  assert.equal(result.cash.teamTotal, 100000);
  assert.deepEqual(awardsFor(result, 'sistema-agendas:concentracion'), { 'Patricia Conti': 40 });
});

test('el reporte mensual consulta la misma marca y devuelve los mismos bonos de cash que el cierre', async () => {
  const source = fs.readFileSync('public/metricas-v2/js/views/agenda-monthly-report.page.js', 'utf8');
  const start = source.indexOf('  async function fetchReportData(');
  const end = source.indexOf('  function buildReasonList(', start);
  const rows = monthlyThresholdRows('TRUE');
  const fetchReportData = vm.runInNewContext(source.slice(start, end) + ';fetchReportData', {
    console,
    monthRange: () => ({ from: '2026-12-01', to: '2026-12-31' }),
    fetchKpiRules: async () => ({}),
    report: { buildReportModel: input => report.buildReportModel({ ...input, now: closeDate }) },
    window: { metricasApi: {
      fetchAllRows: async (table, query) => {
        if (table !== 'comprobantes') return { rows: [] };
        const selected = query.select.split(',');
        return { rows: rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => selected.includes(key)))) };
      },
      fetchAgendaCheckpoints: async () => ({ entries: [] }),
      fetchAgendaBonusRules: async () => ({ rules: {} }),
    } },
  });
  const monthly = await fetchReportData(2026, 12);
  const closing = bonuses.calculate('2026-12', inputs(rows), people, closeDate);
  assert.equal(monthly.cash.teamTotal, 100000);
  for (const row of monthly.cash.distributions) {
    assert.equal(row.weeklyBonus, awardsFor(closing, 'sistema-agendas:periodos')[row.name] || 0);
    assert.equal(row.monthlyBonus, awardsFor(closing, 'sistema-agendas:concentracion')[row.name] || 0);
  }
});
