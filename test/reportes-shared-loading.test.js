const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/views/reportes.page.js'), 'utf8')
  .replace(/setupFilters\(\);\s*document\.getElementById\('reload'\)\.addEventListener\('click', loadReportes\);\s*loadReportes\(\);\s*$/, '');

function receipt(overrides = {}) {
  return {
    responsable_venta: 'Patricia Conti', creado_por: 'Otra persona', tipo: 'Cobranza',
    producto_format: 'MEG 2.1', f_venta: '2026-10-10', f_acreditacion: '2026-11-12',
    cash_collected_neto: 100, cash_collected_neto_ars: 100000,
    cash_collected: 121, cash_collected_ars: 121000, estado: 'Conciliado', rebotar_pago: false,
    ...overrides
  };
}

function makeReport(receipts) {
  const calls = [], rendered = [];
  let rejectAccreditations = false;
  const elements = {
    desde: { value: '2026-11-01' }, hasta: { value: '2026-11-30' }, status: { textContent: '' },
    reportesContainer: { innerHTML: '', querySelectorAll() { return []; } }
  };
  const context = {
    document: { getElementById(id) { return elements[id] || null; } },
    window: {
      metricasAuthPermissions: { canEditReportesPremio: true },
      metricasAuthUser: { nombre: 'Usuario de prueba' },
      metricasApi: {
        async fetchReportesPremioConfig() { return { config: { cash_collected_premio_pct: 3 } }; },
        async fetchAgendaDetalleDiarioCloser() { return { rows: [] }; },
        async fetchAllRows(resource, options) {
          calls.push({ resource, ...options });
          if (resource !== 'comprobantes') return { rows: [] };
          if (options.dateField === 'f_acreditacion' && rejectAccreditations) throw new Error('Lectura no disponible');
          const selected = options.select?.split(',');
          const rows = receipts.filter(row => row[options.dateField] >= options.from && row[options.dateField] <= options.to)
            .map(row => selected ? Object.fromEntries(selected.map(key => [key, row[key]])) : { ...row });
          return { rows };
        }
      }
    },
    Intl, console
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  context.buildReportMarkup = data => {
    rendered.push(JSON.parse(JSON.stringify(data)));
    return 'Reporte cargado';
  };
  return { context, calls, rendered, elements, failAccreditations(value) { rejectAccreditations = value; } };
}

function findCloser(rows, closer) {
  return rows.find(row => row.closer === closer);
}

test('cada carga comparte acreditaciones sin mezclar el cash conciliado con los estados de todos los comprobantes', async () => {
  const receipts = [
    receipt({ tipo: 'Venta', f_venta: '2026-11-12' }),
    receipt({ estado: null }),
    receipt({ estado: 'Pendiente', tipo: 'Venta', f_venta: '2026-11-15' }),
    receipt({ estado: 'Rebotado' }),
    receipt({ rebotar_pago: true }),
    receipt({ rebotar_pago: '1' }),
    receipt({ rebotar_pago: 'TRUE' }),
    receipt({ estado: 'Rectificado' }),
    receipt({ producto_format: 'Club', tipo: 'Venta', f_venta: '2026-11-12', cash_collected_neto: 1000 }),
    receipt({ responsable_venta: '', creado_por: 'Mauro Gaitan', cash_collected_neto: null, cash_collected_neto_ars: null, cash_collected: 50, cash_collected_ars: 50000 }),
    receipt({ responsable_venta: 'Mauro Gaitan', cash_collected_neto: 0, cash_collected: 999 }),
    receipt({ responsable_venta: 'Nahuel Iasci' }),
    receipt({ responsable_venta: 'Shirley' }),
    receipt({ responsable_venta: '', creado_por: '' }),
    receipt({ tipo: 'Venta', f_venta: '2026-11-10', f_acreditacion: '2026-10-25' }),
    receipt({ responsable_venta: 'Mauro Gaitan', tipo: 'Venta', f_venta: '2026-11-28', f_acreditacion: '2026-12-01' })
  ];
  const report = makeReport(receipts);
  await report.context.loadReportes();

  const accreditationCalls = report.calls.filter(call => call.dateField === 'f_acreditacion');
  const saleCalls = report.calls.filter(call => call.dateField === 'f_venta');
  assert.equal(accreditationCalls.length, 1);
  assert.equal(saleCalls.length, 1, 'Las ventas conservan su lectura independiente por fecha de venta');
  assert.equal(accreditationCalls[0].from, '2026-11-01');
  assert.equal(accreditationCalls[0].to, '2026-11-30');
  assert.equal(accreditationCalls[0].limit, 1000);
  assert.equal(accreditationCalls[0].select.split(',').length, 10, 'Sólo se traen los campos usados por ambos resúmenes');
  assert(!accreditationCalls[0].select.includes('*'));
  assert.equal(report.rendered.length, 1);
  const result = report.rendered[0];
  assert.equal(result.canEditReportesPremio, true);
  assert.deepEqual(result.cashResumen.map(row => [row.closer, row.cash_collected_usd, row.cash_collected_ars_total, row.cash_collected_conciliado, row.cash_collected_premio]), [
    ['Patricia Conti', 100, 100000, 100, 3], ['Mauro Gaitan', 50, 50000, 50, 1.5]
  ]);
  assert.equal(findCloser(result.cashResumen, 'Patricia Conti').cash_collected_pct, 100 / 150 * 100);
  assert.deepEqual(result.comprobantesStates, ['Conciliado', 'Rectificado', 'Rebotado', 'Sin estado', 'Pendiente']);
  assert.deepEqual(result.comprobantesResumen, [
    { closer: 'Patricia Conti', total_comprobantes: 8, estado_conciliado: 4, estado_sin_estado: 1, estado_pendiente: 1, estado_rebotado: 1, estado_rectificado: 1 },
    { closer: 'Mauro Gaitan', total_comprobantes: 2, estado_conciliado: 2 }
  ]);
  assert.deepEqual(result.ventasResumen, [{ closer: 'Patricia Conti', ventas: 3 }, { closer: 'Mauro Gaitan', ventas: 1 }]);
  assert.equal(report.elements.status.textContent, 'Rango cargado: 2026-11-01 a 2026-11-30');
});

test('volver a cargar y cambiar fechas consultan acreditaciones nuevamente sin conservar datos del rango anterior', async () => {
  const receipts = [receipt(), receipt({ f_acreditacion: '2026-12-01', responsable_venta: 'Carlos Tu', cash_collected_neto: 75 })];
  const report = makeReport(receipts);
  await report.context.loadReportes();
  receipts[0].cash_collected_neto = 200;
  await report.context.loadReportes();
  assert.equal(report.rendered[1].cashResumen[0].cash_collected_usd, 200);
  report.elements.desde.value = '2026-12-01';
  report.elements.hasta.value = '2026-12-31';
  await report.context.loadReportes();
  assert.equal(report.calls.filter(call => call.dateField === 'f_acreditacion').length, 3);
  assert.deepEqual(report.rendered[2].cashResumen.map(row => [row.closer, row.cash_collected_usd]), [['Carlos Tu', 75]]);
  assert.deepEqual(report.rendered[2].comprobantesResumen, [{ closer: 'Carlos Tu', total_comprobantes: 1, estado_conciliado: 1 }]);
});

test('una lectura fallida no muestra resúmenes parciales ni bloquea el siguiente intento', async () => {
  const report = makeReport([receipt()]);
  report.failAccreditations(true);
  await report.context.loadReportes();
  assert.equal(report.rendered.length, 0);
  assert.equal(report.elements.reportesContainer.innerHTML, '');
  assert.equal(report.elements.status.textContent, 'Lectura no disponible');
  report.failAccreditations(false);
  await report.context.loadReportes();
  assert.equal(report.calls.filter(call => call.dateField === 'f_acreditacion').length, 2);
  assert.equal(report.rendered.length, 1);
  assert.equal(report.rendered[0].cashResumen[0].cash_collected_usd, 100);
});
