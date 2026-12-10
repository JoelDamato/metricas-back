const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const pendingBonuses = require('../modules/settlements/pending-bonuses');
const monthlyClose = require('../modules/settlements/monthly-close');
const ledger = require('../modules/settlements/service');
const router = require('../modules/settlements/router');

const NOW = new Date('2027-03-01T03:00:00Z');
function award(person, source, amount, currency = 'USD') {
  return { person_email: person + '@example.com', person_name: person, source_key: 'sistema-agendas:' + source, amount, currency, concept: source };
}
function movement(month, person, source, status = 'approved') {
  return { id: month + ':' + person + ':' + source, month_key: month, person_email: person + '@example.com', source_key: source === 'legacy' ? 'sistema-agendas' : 'sistema-agendas:' + source, status, amount: 1, currency: 'USD', exchange_rate: 1400 };
}
function stubReader(closures, movements) {
  const calls = [];
  const list = pendingBonuses.createReader(async (table, params) => {
    calls.push({ table, ...params });
    const rows = table === 'agenda_bonus_closures' ? closures : movements;
    return rows.slice(params.offset, params.offset + params.limit);
  });
  return { list, calls };
}

test('agrupa pendientes de cierres automáticos por mes y moneda sin mezclar quincenal, mensual ni aprobaciones de otro mes', async () => {
  const closures = [
    { month_key: '2026-11', awards: [award('noviembre', 'periodos', 999)] },
    { month_key: '2026-12', awards: [award('carlos', 'periodos', 20), award('carlos', 'concentracion', 40), award('patricia', 'periodos', 30), award('patricia', 'concentracion', 40), award('claudio', 'puntos', 45000, 'ARS'), award('walter', 'periodos', 0.1), award('walter', 'concentracion', 0.2)] },
    { month_key: '2027-01', awards: [award('carlos', 'periodos', 50), award('patricia', 'concentracion', 40)] },
    { month_key: '2027-02', awards: [award('carlos', 'periodos', 20), award('carlos', 'concentracion', 40), award('patricia', 'periodos', 30), award('patricia', 'concentracion', 40)] },
    { month_key: '2027-03', awards: [award('mes-en-curso', 'periodos', 999)] }
  ];
  const movements = [
    movement('2026-12', 'carlos', 'periodos'),
    movement('2026-12', 'patricia', 'periodos', 'void'),
    movement('2027-02', 'carlos', 'legacy'),
    movement('2027-02', 'patricia', 'legacy', 'void'),
    movement('2026-11', 'patricia', 'concentracion'),
    movement('2027-03', 'carlos', 'concentracion')
  ];
  const original = JSON.stringify({ closures, movements });
  const reader = stubReader(closures, movements);
  assert.deepEqual(await reader.list({ now: NOW }), {
    months: [
      { month: '2027-01', pendingCount: 2, totals: { USD: 90, ARS: 0 } },
      { month: '2026-12', pendingCount: 5, totals: { USD: 80.3, ARS: 45000 } }
    ],
    pendingCount: 7
  });
  assert.equal(JSON.stringify({ closures, movements }), original, 'No modifica cierres ni movimientos');
  assert.equal(reader.calls[0].select, 'month_key,awards');
  assert.equal(reader.calls[1].kind, 'eq.bono');
  assert(reader.calls.every(call => call.and === '(month_key.gte.2026-12,month_key.lt.2027-03)'));
  assert.equal(reader.calls[0].order, 'month_key.desc');
  assert.equal(reader.calls[1].order, 'month_key.desc,person_email,source_key,id');
});

test('antes de enero en Argentina no consulta nada; sin cierres guardados no consulta movimientos', async () => {
  const reader = stubReader([], []);
  assert.deepEqual(await reader.list({ now: new Date('2027-01-01T02:59:59Z') }), { months: [], pendingCount: 0 });
  assert.equal(reader.calls.length, 0);
  assert.deepEqual(await reader.list({ now: new Date('2027-01-01T03:00:00Z') }), { months: [], pendingCount: 0 });
  assert.equal(reader.calls.length, 1);
  assert.equal(reader.calls[0].table, 'agenda_bonus_closures');
  assert.equal(reader.calls[0].and, '(month_key.gte.2026-12,month_key.lt.2027-01)');
});

test('pagina todos los movimientos y reconoce los atendidos en la segunda página', async () => {
  const awards = Array.from({ length: 1002 }, (_, index) => award('persona' + index, 'periodos', 27));
  const movements = awards.slice(0, 1001).map((_, index) => movement('2026-12', 'persona' + index, 'periodos', index === 1000 ? 'void' : 'approved'));
  const reader = stubReader([{ month_key: '2026-12', awards }], movements);
  assert.deepEqual(await reader.list({ now: NOW }), {
    months: [{ month: '2026-12', pendingCount: 1, totals: { USD: 27, ARS: 0 } }], pendingCount: 1
  });
  assert.deepEqual(reader.calls.filter(call => call.table === 'commission_movements').map(call => [call.limit, call.offset]), [[1000, 0], [1000, 1000]]);
});

test('la lectura real usa sólo axios GET y nunca genera, recupera ni persiste cierres', async t => {
  const calls = [];
  t.mock.method(axios, 'get', async (url, options) => {
    calls.push({ url, params: options.params });
    assert.equal(options.timeout, 30000);
    return { data: url.endsWith('/agenda_bonus_closures') ? [{ month_key: '2026-12', awards: [award('carlos', 'periodos', 27)] }] : [] };
  });
  const forbidden = [
    ...['post', 'put', 'patch', 'delete'].map(method => t.mock.method(axios, method, () => { throw new Error('Escritura HTTP inesperada'); })),
    ...['state', 'runDue', 'closeMonth', 'persist', 'read'].map(method => t.mock.method(monthlyClose, method, () => { throw new Error('No invocar el proceso de cierre'); })),
    t.mock.method(ledger, 'write', () => { throw new Error('Escritura financiera inesperada'); })
  ];
  assert.equal((await pendingBonuses.list({ now: NOW })).pendingCount, 1);
  assert.equal(calls.length, 2);
  assert(calls[0].url.endsWith('/rest/v1/agenda_bonus_closures'));
  assert(calls[1].url.endsWith('/rest/v1/commission_movements'));
  for (const spy of forbidden) assert.equal(spy.mock.callCount(), 0);
});

function getPending(user) {
  return new Promise((resolve, reject) => {
    const response = {
      statusCode: 200, headers: {},
      set(name, value) { this.headers[name] = value; return this; },
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, headers: this.headers, body }); return this; }
    };
    router.handle({ method: 'GET', url: '/pending-bonuses?month=2026-11&canApprove=true', headers: {}, authUser: user }, response, error => error ? reject(error) : reject(new Error('Ruta no encontrada')));
  });
}

test('sólo Nadia o Mati pueden consultar la bandeja; anónimo recibe 401 y los demás 403', async t => {
  const data = { months: [{ month: '2026-12', pendingCount: 2, totals: { USD: 67, ARS: 0 } }], pendingCount: 2 };
  const read = t.mock.method(pendingBonuses, 'list', async (...args) => { assert.deepEqual(args, []); return data; });
  assert.equal((await getPending(undefined)).status, 401);
  for (const user of [
    { email: 'leonardoalaniz19@gmail.com', role: 'total' },
    { email: 'charliecarlostu@gmail.com', role: 'comercial' },
    { email: 'otra-persona@example.com', role: 'total' }
  ]) assert.equal((await getPending(user)).status, 403);
  assert.equal(read.mock.callCount(), 0);
  for (const email of ['nadia.cavallini@gmail.com', 'matirandazzo@gmail.com']) {
    const result = await getPending({ email });
    assert.equal(result.status, 200);
    assert.equal(result.headers['Cache-Control'], 'no-store');
    assert.deepEqual(result.body, data);
  }
  assert.equal(read.mock.callCount(), 2);
});
