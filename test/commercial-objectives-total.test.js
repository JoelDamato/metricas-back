const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const model = require('../modules/commercial-objectives/model');
const api = require('../modules/commercial-objectives/router');
const service = require('../modules/metricasv2/services/supabase.service');
const bookings = require('../modules/commercial-objectives/webinar-bookings');
const webinarDoc = require('../modules/commercial-objectives/webinar-doc');
const webinarLive = require('../modules/commercial-objectives/webinar-live');

const owner = { role: 'total', email: 'matirandazzo@gmail.com' };
const commercial = { role: 'comercial', email: 'commercial@example.test' };
const limited = resources => ({
  role: 'comercial', email: 'limited@example.test',
  access_config: { useCustomAccess: true, allowedPages: ['mag-sistema-agendas.html'], allowedResources: resources }
});
const metric = (origen, closer, agendas, calls, sales, billing, anio = 2026, mes = 11) => ({
  origen, closer, anio, mes, total_aplica: agendas, total_efectuadas: calls, total_ventas: sales, facturacion_f_agenda: billing
});
const monthly = [
  metric('VSL', 'Carlos Tu', 10, 8, 2, 6000),
  metric('Webinar', 'Carlos Tu', 2, 1, 1, 3000),
  metric('Lanzamiento', 'Pablo Butera Vie', 4, 2, 1, 3500),
  metric(null, 'Patricia Conti', 4, 1, 0, 0),
  metric('VSL', 'Fuera del equipo', 100, 100, 100, 100000),
  metric('Webinar', 'Patricia Conti', 5, 2, 1, 2000, 2026, 12),
  metric('Webinar', 'Carlos Tu', 200, 100, 30, 90000, 2025, 11)
];
const agenda = (id, origen, extra = {}) => ({
  id, nombre: id, ghlid: `contact-${id}`, origen, closer: 'Carlos Tu',
  fecha_agenda: '2026-11-28', fecha_llamada: '2026-12-01', agendo: 'Agendo', aplica: 'Aplica', llamada_meg: 'Efectuada', ...extra
});
const sale = (id, origen, extra = {}) => ({
  id, cliente_format: id, ghlid: 'contact-shared', origen, responsable_venta: 'Carlos Tu', creado_por: 'Mauro Gaitan',
  fecha_de_agendamiento: '2026-11-28', f_venta: '2026-12-03', producto_format: 'MEG', facturacion: 3500, ...extra
});
const leads = [
  agenda('evergreen', 'VSL'), agenda('launch', 'Webinar', { closer: 'Patricia Conti', llamada_meg: 'Pendiente' }),
  agenda('cancelled', 'Webinar', { llamada_meg: 'Cancelado' }),
  agenda('not-applicable', 'VSL', { aplica: 'No aplica' }),
  agenda('out-of-team', 'Webinar', { closer: 'Fuera del equipo' }),
  agenda('other-month', 'Webinar', { fecha_agenda: '2026-12-01' }),
  agenda('other-year', 'VSL', { fecha_agenda: '2025-11-28' })
];
const sales = [
  sale('evergreen-sale', 'VSL'),
  sale('launch-sale', 'Webinar', { responsable_venta: 'Pablo Butera Vie', facturacion: 1500 }),
  sale('fallback-sale', null, { responsable_venta: '', creado_por: 'Patricia Conti', facturacion: 500 }),
  sale('out-of-team-sale', 'VSL', { responsable_venta: 'Fuera del equipo', facturacion: 90000 }),
  sale('other-month-sale', 'Webinar', { fecha_de_agendamiento: '2026-12-01' }),
  sale('other-year-sale', 'VSL', { fecha_de_agendamiento: '2025-11-28' })
];

function setup(t) {
  const queries = [], external = [], storageReads = [], writes = [], storage = new Map();
  const block = label => async () => { external.push(label); throw new Error(`Lectura externa inesperada: ${label}`); };
  t.mock.method(axios, 'get', async url => {
    if (!url.includes('/storage/v1/object/')) return block('CRM')();
    storageReads.push(url);
    if (!storage.has(url)) throw { response: { status: 404 } };
    return { data: structuredClone(storage.get(url)) };
  });
  t.mock.method(axios, 'post', async (url, data) => {
    assert(url.includes('/storage/v1/object/'), 'Solo se simula la persistencia de objetivos');
    writes.push({ url, data: structuredClone(data) });
    storage.set(url, structuredClone(data));
    return { data: {} };
  });
  t.mock.method(bookings, 'getSnapshot', block('snapshot'));
  t.mock.method(webinarLive, 'getSnapshot', block('live Webinar 2'));
  for (const method of ['agendas', 'sales', 'totals']) t.mock.method(webinarDoc, method, () => {
    external.push(`doc:${method}`);
    throw new Error('El total mensual no debe consultar el documento del evento');
  });
  t.mock.method(service, 'listAllRows', async (resource, options) => {
    queries.push({ resource, options: structuredClone(options) });
    let rows = resource === 'agenda_detalle_por_origen_closer' ? monthly
      : resource === 'closer_webinar_leads' ? leads
        : resource === 'commercial_objectives_sales' ? sales : null;
    assert(rows, `Fuente mensual conocida: ${resource}`);
    for (const [key, value] of Object.entries(options.eqFilters || {})) rows = rows.filter(row => row[key] === value);
    if (options.from) rows = rows.filter(row => row[options.dateField] >= options.from && row[options.dateField] <= options.to);
    return structuredClone(rows);
  });
  return { router: api.createRouter(), queries, external, storageReads, writes, storage };
}

function request(router, path, { user = owner, method = 'GET', body } = {}) {
  const url = new URL(path, 'http://local');
  return new Promise(resolve => {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(data) { resolve({ status: this.statusCode, body: data }); }
    };
    router.handle({ method, url: path, query: Object.fromEntries(url.searchParams), authUser: user, body }, response,
      error => resolve({ status: error?.statusCode || 500, body: { message: error?.message }, error }));
  });
}

test('Total conserva cada fila de ambos canales una sola vez y calcula tasas ponderadas', () => {
  const rows = monthly.filter(row => row.anio === 2026 && row.mes === 11);
  const evergreen = model.aggregate(model.channelRows(rows, 'evergreen'));
  const launch = model.aggregate(model.channelRows(rows, 'lanzamiento'));
  const total = model.aggregate(model.channelRows(rows, 'total'));
  assert.equal(model.channelRows(rows, 'total').length, rows.length);
  for (const key of Object.keys(model.fields)) assert.equal(total.actual[key], evergreen.actual[key] + launch.actual[key]);
  assert.deepEqual([total.actual.agendas, total.actual.calls, total.actual.sales, total.actual.billing], [20, 12, 4, 12500]);
  assert.equal(total.actual.attendance, 12 / 20 * 100);
  assert.equal(total.actual.closing, 4 / 12 * 100);
  assert.equal(total.actual.ticket, 12500 / 4);
  assert.equal(total.actual.fortnightAverage, 10);
  assert.notEqual(total.actual.attendance, (evergreen.actual.attendance + launch.actual.attendance) / 2);
  assert.equal(total.closers.length, 3);
  const carlos = total.closers.find(row => row.closer === 'Carlos Tu');
  assert.deepEqual([carlos.agendas, carlos.calls, carlos.sales, carlos.billing], [12, 9, 3, 9000]);
  assert.throws(() => model.channelRows([{ ...rows[0], origen: undefined }], 'total'), /origen/);
  assert.throws(() => model.aggregate([{ ...rows[0], total_ventas: null }]), /valor válido/);
});

test('el resumen Total consulta solo el mes y año pedidos y su meta propia, sin CRM ni snapshots', async t => {
  const state = setup(t);
  const { status, body } = await request(state.router, '/?channel=total&month=2026-11');
  assert.equal(status, 200);
  assert.equal(body.channel, 'total');
  assert.equal(body.month, '2026-11');
  assert.equal(body.webinar, 'all');
  assert.equal(body.event, undefined);
  assert.equal(body.target, null);
  assert.equal(body.legacyTarget, null);
  assert.equal(body.canEdit, true);
  assert.equal(body.bookingTotals, null);
  assert.equal(body.docTotals, null);
  // Se calcula por agenda y por venta del mes (closer de la cita, SOL-261221-06).
  assert.deepEqual([body.actual.agendas, body.actual.calls, body.actual.sales, body.actual.billing], [3, 1, 3, 5500]);
  assert.equal(body.closers.find(row => row.closer === 'Sin asignar').sales, 1, 'La venta sin responsable no se atribuye a quien la cargó');
  assert.equal(body.appointmentClosers, false, 'Sin acceso a GoHighLevel avisa que el closer es el del campo');
  assert.deepEqual(state.queries.map(q => q.resource).sort(), ['closer_webinar_leads', 'commercial_objectives_sales']);
  for (const query of state.queries) {
    assert.equal(query.options.from, '2026-11-01');
    assert.equal(query.options.to, '2026-11-30');
    assert.equal(query.options.limit, 1000);
  }
  assert.equal(state.storageReads.length, 1);
  assert.match(state.storageReads[0], /\/total\/2026-11\.json$/);
  assert.deepEqual(state.external, []);
});

test('el historial Total usa una lectura anual y coincide con cada resumen y meta mensual propia', async t => {
  const state = setup(t);
  const target = { agendas: 90, calls: 45, sales: 12, billing: 40000, attendance: 50, closing: 27 };
  await api.save('2026-11', target, owner, 'total');
  await api.save('2026-11', { ...target, agendas: 999 }, owner, 'evergreen');
  const history = await request(state.router, '/history?channel=total&year=2026');
  assert.equal(history.status, 200);
  assert.equal(history.body.months.length, 12);
  assert.deepEqual(state.queries.map(q => [q.resource, q.options.from, q.options.to]).sort(),
    [['closer_webinar_leads', '2026-01-01', '2026-12-31'], ['commercial_objectives_sales', '2026-01-01', '2026-12-31']]);
  for (const month of ['2026-11', '2026-12']) {
    const summary = await request(state.router, `/?channel=total&month=${month}`);
    const historical = history.body.months.find(row => row.month === month);
    assert.deepEqual(historical.actual, summary.body.actual);
    assert.deepEqual(historical.closers, summary.body.closers);
    assert.deepEqual(historical.target, summary.body.target);
  }
  assert.equal(history.body.months.find(row => row.month === '2026-11').target.agendas, 90);
  assert(history.body.months.filter(row => row.month !== '2026-11').every(row => row.target === null));
  assert.equal(state.storageReads.length, 14);
  assert(state.storageReads.every(url => /\/total\/2026-\d{2}\.json$/.test(url)));
  const empty = history.body.months[0].actual;
  assert.deepEqual([empty.agendas, empty.calls, empty.sales, empty.billing], [0, 0, 0, 0]);
  assert.equal(empty.attendance, null);
  assert.equal(empty.closing, null);
  assert.equal(empty.ticket, null);
  assert.deepEqual(state.external, []);
});

test('las cuatro etapas Total incluyen ambos canales y conservan el mes de agenda, predicados y ventas distintas', async t => {
  const state = setup(t);
  const expected = {
    agendas: ['evergreen', 'launch', 'cancelled'], calls: ['evergreen'],
    sales: ['evergreen-sale', 'launch-sale', 'fallback-sale'], billing: ['evergreen-sale', 'launch-sale', 'fallback-sale']
  };
  for (const stage of ['agendas', 'calls', 'sales', 'billing']) {
    const result = await request(state.router, `/details?channel=total&month=2026-11&stage=${stage}`, { user: commercial });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.details.map(row => row.id), expected[stage]);
    assert.equal(result.body.count, expected[stage].length);
    assert.equal(result.body.total, stage === 'billing' ? 5500 : expected[stage].length);
    const saleStage = stage === 'sales' || stage === 'billing';
    const query = state.queries.findLast(q => q.resource === (saleStage ? 'commercial_objectives_sales' : 'closer_webinar_leads'));
    assert.equal(query.resource, saleStage ? 'commercial_objectives_sales' : 'closer_webinar_leads');
    assert.equal(query.options.dateField, saleStage ? 'fecha_de_agendamiento' : 'fecha_agenda');
    assert.equal(query.options.orderBy, query.options.dateField);
    assert.equal(query.options.from, '2026-11-01');
    assert.equal(query.options.to, '2026-11-30');
    assert.equal(query.options.orderDir, 'asc');
    if (saleStage) {
      assert.equal(new Set(result.body.details.map(row => row.ghlid)).size, 1, 'Ventas diferentes del mismo contacto no se fusionan');
      assert.equal(result.body.details[1].closer, 'Pablo Butera');
      assert.equal(result.body.details[2].closer, 'Sin asignar', 'Sin responsable no cae en quien cargó el comprobante');
      assert(result.body.details.every(row => row.date.startsWith('2026-12')), 'La venta puede ocurrir después del mes de agenda');
    }
  }
  assert.deepEqual(state.external, []);
});

test('leads Total mantiene aplicables, no aplicables y estados de ambos canales sin otros meses', async t => {
  const state = setup(t);
  const result = await request(state.router, '/leads?channel=total&month=2026-11');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.leads.map(row => row.name), ['evergreen', 'launch', 'cancelled', 'not-applicable']);
  assert.deepEqual(result.body.leads.map(row => row.status), ['Asistió', 'Pendiente', 'Cancelada', 'Asistió']);
  assert.equal(result.body.leads.at(-1).applies, 'No aplica');
  assert.equal(state.queries[0].resource, 'closer_webinar_leads');
  assert.deepEqual(state.external, []);
});

test('Total mantiene permisos separados para resumen, contactos y ventas', async t => {
  const state = setup(t);
  const summaryOnly = limited([]);
  const summary = await request(state.router, '/?channel=total&month=2026-11', { user: summaryOnly });
  assert.equal(summary.status, 200);
  assert.equal(summary.body.canViewLeads, false);
  assert.deepEqual(summary.body.canViewStages, { agendas: false, calls: false, sales: false, billing: false });
  const queriesBeforeDenial = state.queries.length;
  for (const path of ['/leads', '/details?stage=agendas', '/details?stage=calls', '/details?stage=sales', '/details?stage=billing']) {
    const separator = path.includes('?') ? '&' : '?';
    assert.equal((await request(state.router, `${path}${separator}channel=total&month=2026-11`, { user: summaryOnly })).status, 403);
  }
  assert.equal(state.queries.length, queriesBeforeDenial);
  assert.equal((await request(state.router, '/leads?channel=total&month=2026-11', { user: limited(['leads_raw']) })).status, 200);
  assert.equal((await request(state.router, '/details?channel=total&month=2026-11&stage=billing', { user: limited(['leads_raw']) })).status, 403);
  assert.equal((await request(state.router, '/details?channel=total&month=2026-11&stage=billing', { user: limited(['comprobantes']) })).status, 200);
  assert.equal((await request(state.router, '/leads?channel=total&month=2026-11', { user: limited(['comprobantes']) })).status, 403);
  assert.deepEqual(state.external, []);
});

test('sin sesión o sin acceso a Agendas se bloquea Total antes de consultar datos', async t => {
  const state = setup(t);
  assert.equal((await request(state.router, '/?channel=total&month=2026-11', { user: null })).status, 401);
  const trainingOnly = { role: 'comercial', access_config: { useCustomAccess: true, allowedPages: ['entrenamiento.html'] } };
  assert.equal((await request(state.router, '/?channel=total&month=2026-11', { user: trainingOnly })).status, 403);
  assert.deepEqual(state.queries, []);
  assert.deepEqual(state.external, []);
});

test('Total valida mes, año y alcance: nunca convierte un evento completo en un mes', async t => {
  const state = setup(t);
  assert.equal(model.scope({ channel: 'total', month: '2026-12' }).month, '2026-12');
  for (const webinar of ['webinar-1', 'webinar-2', 'unassigned']) assert.throws(() => model.scope({ channel: 'total', month: '2026-12', webinar }), { statusCode: 400 });
  for (const path of [
    '/?channel=total&month=2026-13', '/?channel=total&month=2026-1', '/?channel=total',
    '/?channel=total&month=2026-11&webinar=webinar-2',
    '/leads?channel=total&month=2026-11&webinar=unassigned',
    '/details?channel=total&month=2026-11&stage=sales&webinar=webinar-1',
    '/history?channel=total&year=1999', '/history?channel=total&year=2100',
    '/history?channel=total&year=2026.5', '/history?channel=total&year=no',
    '/history?channel=total&year=2026&webinar=webinar-2'
  ]) assert.equal((await request(state.router, path)).status, 400, path);
  assert.deepEqual(state.queries, []);
  assert.deepEqual(state.external, []);
});

test('los detalles mensuales conservan correctamente el cierre de febrero y de año', async t => {
  const state = setup(t);
  for (const [month, end] of [['2024-02', '2024-02-29'], ['2025-02', '2025-02-28'], ['2026-12', '2026-12-31']]) {
    const result = await request(state.router, `/details?channel=total&month=${month}&stage=agendas`);
    assert.equal(result.status, 200);
    assert.equal(state.queries.at(-1).options.from, `${month}-01`);
    assert.equal(state.queries.at(-1).options.to, end);
  }
  assert.deepEqual(state.external, []);
});

test('la meta Total se guarda por mes y solo Mati o Leo pueden editarla', async t => {
  const state = setup(t);
  const body = { channel: 'total', month: '2026-11', webinar: 'all', agendas: 100, calls: 50, sales: 10, billing: 30000, attendance: 50, closing: 20 };
  for (const email of ['matirandazzo@gmail.com', 'leonardoalaniz19@gmail.com']) {
    const user = { role: 'total', email };
    const result = await request(state.router, '/', { method: 'POST', body, user });
    assert.equal(result.status, 200);
    assert.equal(result.body.target.channel, 'total');
    assert.equal(result.body.target.month, '2026-11');
    assert.equal(result.body.target.updatedBy, email);
    const summary = await request(state.router, '/?channel=total&month=2026-11', { user });
    assert.equal(summary.body.canEdit, true);
    assert.equal(summary.body.target.agendas, 100);
    assert.equal(summary.body.legacyTarget, null);
  }
  for (const user of [commercial, { role: 'total', email: 'other-admin@example.test' }]) {
    assert.equal((await request(state.router, '/', { method: 'POST', body, user })).status, 403);
    assert.equal((await request(state.router, '/?channel=total&month=2026-11', { user })).body.canEdit, false);
  }
  assert.equal(state.writes.length, 2);
  assert(state.writes.every(write => /\/total\/2026-11\.json$/.test(write.url)));
  assert.deepEqual(state.external, []);
});

test('metas Total, Evergreen, Lanzamiento, legado y eventos permanecen aisladas sin sumas ni prorrateos', async t => {
  const state = setup(t);
  const target = agendas => ({ agendas, calls: 50, sales: 10, billing: 30000, attendance: 50, closing: 20 });
  await api.save('2026-11', target(100), owner);
  await api.save('2026-11', target(200), owner, 'evergreen');
  await api.save('2026-11', target(300), owner, 'lanzamiento');
  await api.save('2026-11', target(400), owner, 'total');
  await api.save('2026-12', target(500), owner, 'total');
  await api.save('2026-11', target(600), owner, 'lanzamiento', 'webinar-2');
  await api.save('2026-10', target(700), owner, 'lanzamiento', 'webinar-1');
  assert.equal(state.storage.size, 7);
  assert.equal((await api.read('2026-11')).agendas, 100);
  assert.equal((await api.read('2026-11', 'evergreen')).agendas, 200);
  assert.equal((await api.read('2026-11', 'lanzamiento')).agendas, 300);
  assert.equal((await api.read('2026-11', 'total')).agendas, 400);
  assert.equal((await api.read('2026-12', 'total')).agendas, 500);
  assert.equal((await api.read('2026-11', 'lanzamiento', 'webinar-2')).agendas, 600);
  assert.equal((await api.read('2026-10', 'lanzamiento', 'webinar-1')).agendas, 700);
  const result = await request(state.router, '/?channel=total&month=2026-11');
  assert.equal(result.body.target.agendas, 400);
  assert.notEqual(result.body.target.agendas, 200 + 300);
  assert.equal(result.body.legacyTarget, null);
  assert.equal((await request(state.router, '/?channel=total&month=2027-01')).body.target, null);
  assert.deepEqual(state.external, []);
});

test('si falta la meta Total no reutiliza metas de canales, del evento o del legado', async t => {
  const state = setup(t);
  const target = { agendas: 100, calls: 50, sales: 10, billing: 30000, attendance: 50, closing: 20 };
  await api.save('2026-11', target, owner);
  await api.save('2026-11', target, owner, 'evergreen');
  await api.save('2026-11', target, owner, 'lanzamiento');
  await api.save('2026-11', target, owner, 'lanzamiento', 'webinar-2');
  const result = await request(state.router, '/?channel=total&month=2026-11');
  assert.equal(result.status, 200);
  assert.equal(result.body.target, null);
  assert.equal(result.body.legacyTarget, null);
  assert.equal(result.body.actual.agendas, 3);
  assert.equal(state.storageReads.length, 1);
  assert.match(state.storageReads[0], /\/total\/2026-11\.json$/);
  assert.deepEqual(state.external, []);
});
