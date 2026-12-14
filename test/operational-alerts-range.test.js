const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const supabase = require('../modules/metricasv2/services/supabase.service');
const controller = require('../modules/metricasv2/controllers/metricas.controller');

const pageSource = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/views/alertas-operativas.page.js'), 'utf8');
const apiSource = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/api/metricas.api.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function node() {
  return {
    textContent: '', innerHTML: '', hidden: false, disabled: false,
    classList: { toggle() {} }, listeners: {},
    addEventListener(event, callback) { this.listeners[event] = callback; },
    toggleAttribute(_, value) { this.hidden = Boolean(value); },
    querySelectorAll() { return []; }
  };
}

function pageHarness({ date, data = { csm: [], comprobantes: [], leads: [] }, filter = true, afterRead } = {}) {
  let clock = date.getTime();
  class LocalClock extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
  }
  const nodes = Object.fromEntries(['status', 'alertasAreaSummary', 'alertasSummary', 'alertasSections', 'alertasFechaCorte', 'alertasLastUpdate', 'reloadAlertas', 'alertasLoading'].map(id => [id, node()]));
  const calls = [], errors = [];
  const context = {
    Date: LocalClock, Intl,
    console: { error: error => errors.push(error.message) },
    document: { getElementById: id => nodes[id] || null, createElement: node, body: { appendChild() {} } },
    window: {
      metricasApi: {
        async fetchOperationalAlerts(range) {
          calls.push({ ...range });
          const leads = filter ? data.leads.filter(row => {
            const date = String(row.fecha_llamada || '').slice(0, 10);
            return date && date >= range.from && date <= range.to;
          }) : data.leads;
          if (afterRead) afterRead(calls.length, value => { clock = value.getTime(); });
          return { rows: { ...data, leads } };
        }
      }
    }
  };
  vm.runInNewContext(pageSource, context);
  return { nodes, calls, errors };
}

function lead(nombre, fecha_llamada, extra = {}) {
  return { nombre, ghlid: nombre, fecha_llamada, fecha_agenda: '2020-01-01', closer: 'Patricia', setter: 'Carlos', agendo: 'Agendo', aplica: 'Aplica', llamada_meg: 'Pendiente', ...extra };
}

function comparableMarkup(page) {
  return Object.fromEntries(['status', 'alertasAreaSummary', 'alertasSummary', 'alertasSections', 'alertasFechaCorte'].map(id => [id, page.nodes[id].innerHTML || page.nodes[id].textContent]));
}

for (const [date, expected] of [
  [new Date(2026, 11, 31, 23, 59), { from: '2026-12-01', to: '2026-12-31' }],
  [new Date(2027, 0, 1, 0, 1), { from: '2027-01-01', to: '2027-01-31' }],
  [new Date(2024, 1, 29, 23, 59), { from: '2024-02-01', to: '2024-02-29' }],
  [new Date(2025, 1, 1, 0, 1), { from: '2025-02-01', to: '2025-02-28' }],
  [new Date(2026, 3, 30, 23, 59), { from: '2026-04-01', to: '2026-04-30' }]
]) {
  test(`la página pide el mes local completo para ${dayKey(date)}`, async () => {
    const state = pageHarness({ date });
    await tick();
    assert.deepEqual(state.calls, [expected]);
    assert.deepEqual(state.errors, []);
    assert.equal(state.nodes.alertasLoading.hidden, true);
  });
}

test('las mismas alertas y detalles resultan del histórico completo y del mes por fecha_llamada', async () => {
  const date = new Date(2026, 11, 2, 12);
  const data = {
    csm: [
      { nombre: 'CSM histórico', ghlid: 'csm-old', f_pago_con_acceso: '2024-01-01', fecha_final: '2027-03-01', f_onboarding: null, f_diagnostico: null },
      { nombre: 'CSM vencido', ghlid: 'csm-venc', f_pago_con_acceso: '2024-01-01', fecha_final: '2024-09-01', f_onboarding: null, f_diagnostico: null },
      { nombre: 'CSM pausa', ghlid: 'csm-pausa', f_pago_con_acceso: '2024-01-01', fecha_final: '2027-03-01', pausa: 'En pausa', f_onboarding: null, f_diagnostico: null },
      { nombre: 'CSM despedido', ghlid: 'csm-desp', f_pago_con_acceso: '2024-01-01', fecha_final: '2027-03-01', despedida: 'Despedido', f_onboarding: null, f_diagnostico: null }
    ],
    comprobantes: [
      { estado: 'Sin conciliar', responsable_venta: 'Closer histórico', f_venta: '2023-01-01', facturacion: 1000 },
      { estado: 'Rebotado', creado_por: 'Rebote histórico', f_venta: '2022-01-01', facturacion: 900 }
    ],
    leads: [
      lead('Primer día', '2026-12-01'), lead('Hoy', '2026-12-02', { llamada_meg: '' }),
      lead('Hora del mismo día', '2026-12-02T23:45:00Z'), lead('Mes anterior', '2026-11-30'),
      lead('Futuro del mismo mes', '2026-12-03'), lead('Próximo mes', '2027-01-01'),
      lead('Sin fecha', null), lead('No agendó', '2026-12-01', { agendo: '' }),
      lead('No aplica', '2026-12-01', { aplica: 'No aplica' }),
      lead('Efectuada', '2026-12-01', { llamada_meg: 'Efectuada' })
    ]
  };
  const full = pageHarness({ date, data, filter: false });
  const reduced = pageHarness({ date, data });
  await tick();
  assert.deepEqual(comparableMarkup(reduced), comparableMarkup(full));
  assert.deepEqual(reduced.errors, []);
  const html = reduced.nodes.alertasSections.innerHTML;
  for (const name of ['Primer día', 'Hoy', 'Hora del mismo día', 'CSM histórico', 'Closer histórico', 'Rebote histórico']) assert(html.includes(name), name);
  for (const name of ['CSM vencido', 'CSM pausa', 'CSM despedido']) assert(!html.includes(name), `no debe figurar: ${name}`);
  for (const name of ['Mes anterior', 'Futuro del mismo mes', 'Próximo mes', 'No agendó', 'No aplica', 'Efectuada']) assert(!html.includes(name), name);
});

test('si cambia el día durante la carga incluye hasta el nuevo hoy dentro del mismo mes', async () => {
  const data = { csm: [], comprobantes: [], leads: [lead('Ayer', '2026-12-01'), lead('Nuevo hoy', '2026-12-02')] };
  const state = pageHarness({ date: new Date(2026, 11, 1, 23, 59), data, afterRead: (_, advance) => advance(new Date(2026, 11, 2, 0, 1)) });
  await tick();
  assert.equal(state.calls.length, 1);
  assert.match(state.nodes.alertasSections.innerHTML, /Nuevo hoy/);
});

test('si cambia el mes durante la carga vuelve a pedir el nuevo mes antes de mostrar alertas', async () => {
  const data = { csm: [], comprobantes: [], leads: [lead('Mes viejo', '2026-12-31'), lead('Mes nuevo', '2027-01-01')] };
  const state = pageHarness({ date: new Date(2026, 11, 31, 23, 59), data, afterRead: (count, advance) => { if (count === 1) advance(new Date(2027, 0, 1, 0, 1)); } });
  await tick();
  assert.deepEqual(state.calls, [{ from: '2026-12-01', to: '2026-12-31' }, { from: '2027-01-01', to: '2027-01-31' }]);
  assert.match(state.nodes.alertasSections.innerHTML, /Mes nuevo/);
  assert.doesNotMatch(state.nodes.alertasSections.innerHTML, /Mes viejo/);
  assert.deepEqual(state.errors, []);
});

test('el cliente API conserva la URL sin filtros y transmite el rango con queryString', async () => {
  const urls = [];
  const context = { URLSearchParams, window: { http: { getJson: async url => { urls.push(url); return {}; } } } };
  vm.runInNewContext(apiSource, context);
  await context.window.metricasApi.fetchOperationalAlerts();
  await context.window.metricasApi.fetchOperationalAlerts({ from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(urls, ['/api/metricas/alertas-operativas', '/api/metricas/alertas-operativas?from=2026-12-01&to=2026-12-31']);
});

async function callController(query) {
  const state = { status: 200, body: null, error: null };
  await controller.getOperationalAlertsData({ query }, {
    status(code) { state.status = code; return this; },
    json(body) { state.body = body; return this; }
  }, error => { state.error = error; });
  return state;
}

test('el controlador filtra solo leads y conserva la paginación completa de todas las fuentes', async t => {
  const calls = [];
  const fixtures = {
    csm: Array.from({ length: 1001 }, (_, id) => ({ id, f_pago_con_acceso: '2020-01-01' })),
    comprobantes: Array.from({ length: 1002 }, (_, id) => ({ id, f_venta: '2020-01-01' })),
    leads_raw: [...Array.from({ length: 1003 }, (_, id) => ({ id, fecha_llamada: '2026-12-01' })), { id: 'old', fecha_llamada: '2020-01-01' }]
  };
  t.mock.method(supabase, 'listRows', async (resource, options) => {
    calls.push({ resource, options });
    const rows = options.from ? fixtures[resource].filter(row => row[options.dateField] >= options.from && row[options.dateField] <= options.to) : fixtures[resource];
    return rows.slice(options.offset, options.offset + options.limit);
  });
  const result = await callController({ from: '2026-12-01', to: '2026-12-31' });
  assert.equal(result.status, 200);
  assert.equal(result.error, null);
  assert.equal(result.body.rows.csm.length, 1001);
  assert.equal(result.body.rows.comprobantes.length, 1002);
  assert.equal(result.body.rows.leads.length, 1003);
  for (const resource of ['csm', 'comprobantes', 'leads_raw']) {
    const requests = calls.filter(call => call.resource === resource);
    assert.deepEqual(requests.map(call => call.options.offset), [0, 1000]);
    for (const { options } of requests) {
      assert.equal(options.limit, 1000);
      if (resource === 'leads_raw') {
        assert.equal(options.from, '2026-12-01');
        assert.equal(options.to, '2026-12-31');
        assert.equal(options.dateField, 'fecha_llamada');
      } else {
        assert.equal(options.from, undefined);
        assert.equal(options.to, undefined);
        assert.equal(options.dateField, undefined);
      }
    }
  }
});

test('sin rango el controlador mantiene la lectura histórica anterior', async t => {
  const calls = [];
  t.mock.method(supabase, 'listRows', async (resource, options) => { calls.push({ resource, options }); return [{ resource, fecha_llamada: '2020-01-01' }]; });
  const result = await callController({});
  assert.equal(result.status, 200);
  assert.equal(result.body.rows.leads[0].fecha_llamada, '2020-01-01');
  assert(calls.every(call => call.options.from === undefined && call.options.to === undefined && call.options.dateField === undefined));
});

test('fechas inválidas, incompletas o invertidas devuelven 400 antes de consultar datos', async t => {
  let calls = 0;
  t.mock.method(supabase, 'listRows', async () => { calls++; return []; });
  for (const query of [
    { from: '2026-12-01' }, { to: '2026-12-31' }, { from: '', to: '' },
    { from: '2026-12-02', to: '2026-12-01' }, { from: '2026-02-29', to: '2026-03-01' },
    { from: '2026-02-01', to: '2026-02-30' }, { from: '2026-13-01', to: '2026-13-30' },
    { from: '2026-12-00', to: '2026-12-31' }, { from: '0000-01-01', to: '2026-12-31' },
    { from: ['2026-12-01'], to: '2026-12-31' }, { from: null, to: null },
    { from: '2026-12-01T00:00:00Z', to: '2026-12-31' }
  ]) {
    const result = await callController(query);
    assert.equal(result.status, 400, JSON.stringify(query));
    assert.equal(result.error, null);
  }
  assert.equal(calls, 0);
});

test('el controlador acepta día único, año nuevo y febrero bisiesto válidos', async t => {
  const calls = [];
  t.mock.method(supabase, 'listRows', async (resource, options) => { calls.push({ resource, options }); return []; });
  for (const query of [
    { from: '2026-12-31', to: '2026-12-31' },
    { from: '2026-12-31', to: '2027-01-01' },
    { from: '2024-02-01', to: '2024-02-29' }
  ]) {
    const result = await callController(query);
    assert.equal(result.status, 200);
    assert.equal(result.error, null);
  }
  assert.equal(calls.length, 9);
});
