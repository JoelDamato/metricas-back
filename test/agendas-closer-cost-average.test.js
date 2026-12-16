const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function page() {
  const elements = {
    tableContainer: { innerHTML: '', classList: { toggle() {} }, querySelectorAll() { return []; } },
    displayMonth: { value: '1' }
  };
  const context = vm.createContext({
    document: { getElementById: (id) => elements[id] },
    window: {}, Intl, Date, setTimeout
  });
  const source = fs.readFileSync('public/metricas-v2/js/views/agendas-closer.page.js', 'utf8');
  vm.runInContext(source.slice(0, source.indexOf('const displayMonthSelect =')), context);
  return { context, elements };
}

test('promedio de venta usa facturación de las mismas agendas aunque se vendan otro mes', () => {
  const { context: c } = page();
  const metrics = c.metricRowsFor({ ...c.emptyAccumulator(), total_agendados: 10,
    total_ventas: 2, facturacion_f_agenda: 6000, facturacion_total_mes: 1500 }, 1000, 40);
  assert.equal(metrics.aov, 3000);
  assert.equal(metrics.costoAgenda, 25);
  assert.equal(metrics.costoAgendaCloser, 250);
  assert.equal(metrics.costoVentaCloser, 125);
  assert.equal(metrics.rentabilidadPromedio, 2875);
  assert.equal(metrics.rentabilidadTotal, 5750);
});

test('reparto de inversión conserva el total y promedio anual se pondera por ventas', () => {
  const { context: c } = page();
  const rows = [
    { mes: 1, total_agendados: 10, total_ventas: 1, facturacion_f_agenda: 1000 },
    { mes: 2, total_agendados: 30, total_ventas: 3, facturacion_f_agenda: 9000 }
  ];
  const { totals } = c.aggregateByMonth(rows, 2026);
  const annual = c.metricRowsFor(totals, 800, 40);
  assert.equal(annual.aov, 2500); // No es el promedio simple de 1000 y 3000.
  const closerA = c.metricRowsFor({ ...c.emptyAccumulator(), total_agendados: 10 }, 800, 40);
  const closerB = c.metricRowsFor({ ...c.emptyAccumulator(), total_agendados: 30 }, 800, 40);
  assert.equal(closerA.costoAgendaCloser + closerB.costoAgendaCloser, 800);
  const empty = c.metricRowsFor(c.emptyAccumulator(), 0, 0);
  assert.equal(empty.aov, 0);
  assert.equal(empty.costoVentaCloser, 0);
  assert.equal(empty.rentabilidadPromedio, null);
});

test('rentabilidad conserva pérdidas y costos sin ventas', () => {
  const { context: c } = page();
  const zeroSales = c.metricRowsFor({ ...c.emptyAccumulator(), total_agendados: 10 }, 800, 40);
  assert.equal(zeroSales.rentabilidadTotal, -200);
  assert.equal(zeroSales.rentabilidadPromedio, null);
  const loss = c.metricRowsFor({ ...c.emptyAccumulator(), total_agendados: 10,
    total_ventas: 2, facturacion_f_agenda: 100 }, 800, 40);
  assert.equal(loss.rentabilidadTotal, -100);
  assert.equal(loss.rentabilidadPromedio, -50);
});

test('costo y rentabilidad anuales suman asignaciones mensuales aunque cambie la participación', () => {
  const { context: c, elements } = page();
  const rows = [
    { mes: 1, total_agendados: 10, total_ventas: 2, facturacion_f_agenda: 6000 },
    { mes: 2, total_agendados: 30, total_ventas: 1, facturacion_f_agenda: 3000 }
  ];
  const render = () => c.buildMatrixTable(rows, { anio: 2026, closer: 'Carlos Tu' }, {},
    { total: 1000, byMonth: { 1: 800, 2: 200 } },
    { totalAgendados: 80, byMonth: { 1: 40, 2: 40 } });
  render();
  const card = key => elements.tableContainer.innerHTML.match(
    new RegExp('data-profitability-metric="' + key + '"[\\s\\S]*?</article>'))[0];
  assert.match(card('costoAgendaCloser'), /200,00/);
  assert.match(card('rentabilidadTotal'), /5\.800,00/);
  assert.match(card('rentabilidadPromedio'), /2\.900,00/);
  elements.displayMonth.value = 'all';
  render();
  // 800*10/40 + 200*30/40 = 350, no 1000*40/80 = 500.
  assert.match(card('costoAgendaCloser'), /350,00/);
  assert.match(card('rentabilidadTotal'), /8\.650,00/);
  assert.match(card('rentabilidadPromedio'), /2\.883,33/);
});

test('seis tarjetas de rentabilidad reemplazan la tabla Call Confirm', () => {
  const { context: c, elements } = page();
  c.buildMatrixTable([
    { mes: 1, total_agendados: 10, total_ventas: 2, facturacion_f_agenda: 6000, facturacion_total_mes: 1500 }
  ], { anio: 2026, closer: 'Carlos Tu' }, {},
  { total: 1000, byMonth: { 1: 1000 } }, { totalAgendados: 40, byMonth: { 1: 40 } });
  const rendered = elements.tableContainer.innerHTML;
  const keys = [...rendered.matchAll(/data-profitability-metric="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(keys, ['factAgenda', 'costoAgendaCloser', 'rentabilidadTotal', 'aov', 'costoVentaCloser', 'rentabilidadPromedio']);
  assert.match(rendered, /Venta promedio[\s\S]*3\.000,00/);
  assert.match(rendered, /Inversión asignada al closer[\s\S]*250,00/);
  assert.match(rendered, /Embudo de agendas[\s\S]*Facturación y cash/);
  assert.match(rendered, /Total anual/);
  assert.doesNotMatch(rendered, /Call Confirm y ejecución|CCE llamada|CCNE/);
});

test('el selector reconoce a Carola e Ignacio aunque todavía no haya filas propias', async () => {
  const { context: c, elements } = page();
  const selections = {};
  elements.status = {};
  c.getCurrentPeriod = () => ({ year: 2026, month: 1 });
  c.setOptions = (key, values) => { selections[key] = values; };
  c.window.metricasApi = { fetchAllRows: async () => ({ rows: [
    { anio: 2026, closer: 'Carlos Tu' },
    { anio: 2026, closer: 'Carol Garay' },
    { anio: 2026, closer: 'Ignacio Joaquin Irusta' },
    { anio: 2026, closer: 'Ignacio Irusta' }
  ] }) };
  await c.initFilters();
  assert.deepEqual(Array.from(selections.closer), ['Carlos Tu', 'Carola Damato', 'Ignacio Joaquín Irusta']);
});
