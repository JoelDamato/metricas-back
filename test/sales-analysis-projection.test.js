const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/views/analisis-ventas.page.js'), 'utf8')
  .replace(/\ninit\(\);\s*$/, '\n');
const base = {
  tipo: 'Venta', producto_format: 'MEG', responsable_venta: 'Patricia Conti', creado_por: 'Mauro Gaitan',
  facturacion: 1000, cash_collected_neto_total: null, cash_collected_total: null,
  cash_collected_neto: null, cash_collected: 0, cliente: '', cliente_format: '', mail: '', comprobante: '',
  ghlid: '', fecha_de_agendamiento: '2026-11-01', f_venta: '2026-11-02',
  info_comprobantes: 'Detalle ajeno al reporte '.repeat(200), nota_conciliacion: 'No se muestra aquí'
};
const receipt = (values) => ({ ...base, ...values });
const rows = [
  receipt({ cliente: 'Ana', ghlid: 'contact-ana', cash_collected_neto_total: 299, cash_collected_total: 900, cash_collected_neto: 100 }),
  receipt({ cliente_format: 'Bruno', ghlid: 'contact-bruno', fecha_de_agendamiento: '2026-10-31', cash_collected_neto_total: 300 }),
  receipt({ mail: 'carla@example.test', cash_collected_neto_total: 0, cash_collected_total: 900, cash_collected_neto: 20, cash_collected: 800 }),
  receipt({ comprobante: 'Venta sin nombre', fecha_de_agendamiento: '2026-12-02', f_venta: '2025-12-30', cash_collected_total: 500 }),
  receipt({ cliente: 'Elena', fecha_de_agendamiento: '2023-11-01', cash_collected_neto: 350 }),
  receipt({ cliente: 'Fabián', responsable_venta: 'Carlos Tu', cash_collected: 500 }),
  receipt({ cliente: 'Gabriela', responsable_venta: '', cash_collected: 400 }),
  receipt({ cliente: 'Helena', producto_format: 'Club', cash_collected: 1000 }),
  receipt({ cliente: 'Ignacio', tipo: 'Cobranza', cash_collected: 1000 }),
  receipt({ cliente: 'Jorge', producto_format: 'empty', cash_collected: 1000 }),
  receipt({ cliente: 'Karina', producto_format: '', cash_collected: 1000 }),
  receipt({ cliente: 'Laura', f_venta: '2027-01-02', cash_collected: 400 }),
  receipt({ cliente: 'Mario', fecha_de_agendamiento: null, cash_collected: 400 }),
  receipt({ cliente: 'Nora', fecha_de_agendamiento: '2021-01-01', f_venta: '2021-01-01', cash_collected: 300 })
];

function element() {
  return { innerHTML: '', textContent: '', value: '', addEventListener() {}, remove() {} };
}
function setup({ project = true, responsible = 'Patricia Conti' } = {}) {
  const elements = Object.fromEntries(['anio', 'status', 'kpiContainer', 'tableContainer', 'salesAnalysisDetailPopupClose'].map(id => [id, element()]));
  const calls = [], popups = [], histories = [];
  elements.anio.value = '2026';
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-12-02T12:00:00.000Z'])); }
  }
  const context = vm.createContext({
    Date: FixedDate, Intl, URLSearchParams,
    document: {
      getElementById: id => elements[id] || null,
      querySelectorAll: () => [],
      createElement: () => element(),
      body: { appendChild: popup => popups.push(popup) }
    },
    window: {
      metricasAuthUser: { nombre: responsible },
      location: { search: '?anio=2024', pathname: '/views/analisis-ventas.html' },
      history: { replaceState: (_, __, url) => histories.push(url) },
      metricasGhl: { renderContactCell: (name, ghlid) => `<a href="/contacto-estado/${ghlid}">${name}</a>` },
      metricasApi: {
        async fetchAllRows(resource, options) {
          assert.equal(resource, 'comprobantes');
          const columns = options.select.split(',');
          for (const column of columns) assert(Object.hasOwn(base, column), `Columna conocida: ${column}`);
          const result = rows.filter(row => {
            const date = row[options.dateField];
            return date && date >= options.from && date <= options.to;
          }).sort((a, b) => String(a[options.orderBy]).localeCompare(String(b[options.orderBy])) * (options.orderDir === 'desc' ? -1 : 1));
          const projected = project ? result.map(row => Object.fromEntries(columns.map(column => [column, row[column]]))) : result;
          calls.push({ resource, options: { ...options }, rows: projected });
          return { rows: projected };
        }
      }
    }
  });
  vm.runInContext(source, context);
  return { context, elements, calls, popups, histories };
}

function assertSameRender(full, projected) {
  for (const id of ['kpiContainer', 'tableContainer']) assert.equal(projected.elements[id].innerHTML, full.elements[id].innerHTML);
  assert.equal(projected.elements.status.textContent, full.elements.status.textContent);
  assert.deepEqual(projected.histories, full.histories);
}

test('el selector mantiene años históricos, rango, orden y año solicitado con solo tres campos por fecha', async () => {
  const full = setup({ project: false }), projected = setup();
  await Promise.all([full.context.initYearFilter(), projected.context.initYearFilter()]);
  assert.equal(projected.elements.anio.innerHTML, full.elements.anio.innerHTML);
  assert.equal(projected.elements.anio.value, '2024');
  assert.match(projected.elements.anio.innerHTML, /value="2023"/);
  assert.match(projected.elements.anio.innerHTML, /value="2027"/);
  assert.doesNotMatch(projected.elements.anio.innerHTML, /value="2021"/);
  assert.equal(projected.calls.length, 2);
  for (const call of projected.calls) {
    const { options } = call;
    assert.equal(options.from, '2023-01-01');
    assert.equal(options.to, '2027-12-31');
    assert.equal(options.limit, 1000);
    assert.equal(options.orderBy, options.dateField);
    assert.equal(options.orderDir, 'desc');
    assert.deepEqual(options.select.split(','), [options.dateField, 'tipo', 'producto_format']);
  }
});

for (const responsible of ['Patricia Conti', 'Carlos Tu', 'Persona sin coincidencias', '']) {
  test(`las proyecciones conservan KPIs, tablas y detalles para ${responsible || 'vista general'}`, async () => {
    const full = setup({ project: false, responsible }), projected = setup({ responsible });
    await Promise.all([full.context.loadSalesAnalysis(), projected.context.loadSalesAnalysis()]);
    assertSameRender(full, projected);
    assert.equal(projected.calls.length, 2);
    for (let i = 0; i < projected.calls.length; i++) {
      const { options, rows: projectedRows } = projected.calls[i];
      assert.equal(options.from, '2026-01-01');
      assert.equal(options.to, '2026-12-31');
      assert.equal(options.limit, 1000);
      assert.equal(options.orderBy, options.dateField);
      assert.equal(options.orderDir, 'asc');
      assert.equal(options.select.split(',').length, 15);
      assert(!options.select.includes('*'));
      assert(!options.select.includes('info_comprobantes'));
      assert(JSON.stringify(projectedRows).length < JSON.stringify(full.calls[i].rows).length / 4);
      const section = { key: 'test', title: 'Análisis', dateField: options.dateField };
      for (const current of [full, projected]) {
        const summary = current.context.buildYearSummary(current.calls[i].rows, 2026, options.dateField);
        for (const key of ['ventas', 'senias', 'mayor30']) {
          for (const [month, bucket] of summary.byMonth) {
            current.context.showDetailPopup({ section, rowDefinition: { label: key, detailLabel: key }, month, year: 2026, rows: bucket[key] });
          }
        }
      }
    }
    assert.deepEqual(projected.popups.map(popup => popup.innerHTML), full.popups.map(popup => popup.innerHTML));
  });
}

test('conserva los límites de 30%, la prioridad del cash neto acumulado y todos los fallbacks visibles', async () => {
  const projected = setup({ responsible: '' });
  await projected.context.loadSalesAnalysis();
  const saleRows = projected.calls.find(call => call.options.dateField === 'f_venta').rows;
  const byName = new Map(saleRows.map(row => [projected.context.getClientName(row), row]));
  assert.equal(projected.context.getCashPct(byName.get('Ana')), 29.9);
  assert.equal(projected.context.getCashPct(byName.get('Bruno')), 30);
  assert.equal(projected.context.getCashPct(byName.get('carla@example.test')), 2);
  assert.equal(projected.context.getEffectiveCashCollected(byName.get('Elena')), 350);
  assert.equal(projected.context.getEffectiveCashCollected(byName.get('Fabián')), 500);
  assert.equal(projected.context.getResponsibleCloser(byName.get('Gabriela')), 'Mauro Gaitan');
  assert.match(projected.context.renderClientLink(byName.get('Ana')), /contact-ana/);
  assert.equal(projected.context.isValidSaleRow(byName.get('Helena'), 'f_venta'), false);
  assert.equal(projected.context.isValidSaleRow(byName.get('Ignacio'), 'f_venta'), false);
  const agendaRows = projected.calls.find(call => call.options.dateField === 'fecha_de_agendamiento').rows;
  assert(agendaRows.some(row => projected.context.getClientName(row) === 'Venta sin nombre'));
});
