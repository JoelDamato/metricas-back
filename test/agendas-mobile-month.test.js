const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function page(closer) {
  let summary;
  const table = { innerHTML: '', classList: { toggle() {} }, querySelectorAll() { return []; } };
  const context = vm.createContext({
    document: { body: { dataset: {} }, getElementById: id => id === 'displayMonth' ? { value: '11' } : table },
    window: { agendaMobile: { setData(data) { summary = data; } } }, Intl, Date
  });
  const source = fs.readFileSync(`public/metricas-v2/js/views/${closer ? 'agendas-closer' : 'agendas'}.page.js`, 'utf8');
  vm.runInContext(source.slice(0, source.indexOf(closer ? 'const displayMonthSelect =' : 'let initialAgendaRows =')), context);
  return { context, summary: () => summary };
}

for (const closer of [false, true]) {
  test(`resumen ${closer ? 'closer' : 'totales'} separa meses y respeta el origen filtrado`, () => {
    const { context: c, summary } = page(closer);
    const rows = [
      { anio: 2026, mes: 10, origen: 'VSL', closer: 'Patricia Conti', total_agendados: 50, total_ventas: 10 },
      { anio: 2026, mes: 11, origen: 'VSL', closer: 'Patricia Conti', total_agendados: 20, total_ventas: 3, total_efectuadas: 10, cash_collected_real_mes: 5000, cash_collected_agendas_mes: 2000, facturacion_total_mes: 9000, facturacion_f_agenda: 7000 },
      { anio: 2026, mes: 11, origen: 'VSL', closer: 'Patricia Conti', total_agendados: 10, total_ventas: 3, total_efectuadas: 8, cash_collected_real_mes: 4000, cash_collected_agendas_mes: 1000, facturacion_total_mes: 6000, facturacion_f_agenda: 4000 },
      { anio: 2026, mes: 11, origen: 'ORG', closer: 'Carlos Tu', total_agendados: 90, total_ventas: 30 },
      { anio: 2025, mes: 11, origen: 'VSL', closer: 'Patricia Conti', total_agendados: 1000 }
    ];
    const filters = { anio: 2026, origen: 'VSL', origenes: ['VSL'], closer: 'Patricia Conti' };
    c.buildMatrixTable(c.applyLocalFilters(c.sanitizeRowsForYear(rows, 2026), filters), filters);
    const result = summary();
    const november = result.metricsByMonth.get(11);
    assert.equal(november.agendados, 30);
    assert.equal(november.efectuadas, 18);
    assert.equal(november.ventas, 6);
    assert.equal(november.tasaCierre, 20); // Recomputed from counts, not the mean of row percentages.
    assert.equal(november.ccRealMes, 9000); // Cash by accreditation, not just that month's agenda cohort.
    assert.equal(november.ccAgendasMes, 3000);
    assert.equal(november.factTotalMes, 15000);
    assert.equal(november.factAgenda, 11000);
    assert.equal(result.metricsByMonth.get(10).agendados, 50);
    assert.equal(result.metricsByMonth.size, 12); // Switching mobile month also works with one desktop column.
    assert.equal(result.metricsByMonth.get(12).agendados, 0);
    assert.equal(result.availableMonths.includes(12), false);
    assert.match(result.scope, /VSL/);
    if (closer) assert.match(result.scope, /Patricia/);
  });

  test(`resumen ${closer ? 'closer' : 'totales'} elimina datos anteriores si el filtro queda vacío`, () => {
    const { context: c, summary } = page(closer);
    c.buildMatrixTable([{ mes: 11, total_agendados: 20 }], { anio: 2026 });
    c.buildMatrixTable([], { anio: 2026 });
    assert.equal(summary().availableMonths.length, 0);
    assert.equal(summary().metricsByMonth.get(11).agendados, 0);
    assert.equal(summary().metricsByMonth.get(11).ccRealMes, 0);
  });
}

test('costos pendientes o fallidos no se presentan como cero ni como rentabilidad confirmada', () => {
  const { context: c, summary } = page(true);
  const rows = [{ mes: 11, total_agendados: 10, total_ventas: 2, facturacion_f_agenda: 5000 }];
  for (const status of [{ pending: true }, { unavailable: true }]) {
    c.buildMatrixTable(rows, { anio: 2026 }, status, status);
    const metrics = summary().metricsByMonth.get(11);
    assert.equal(metrics.agendados, 10);
    assert.equal(metrics.ventas, 2);
    assert.equal(metrics.factAgenda, 5000);
    assert.equal(metrics.aovDia1, null);
    assert.equal(metrics.costoAgendaCloser, null);
    assert.equal(metrics.rentabilidadTotal, null);
  }
});
