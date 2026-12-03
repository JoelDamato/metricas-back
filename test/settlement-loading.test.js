const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../modules/auth/service');
const commissions = require('../modules/metricasv2/services/commissions.service');
const ledger = require('../modules/settlements/service');
const close = require('../modules/settlements/monthly-close');
const router = require('../modules/settlements/router');

const getSettlements = router.stack.find(layer => layer.route?.path === '/' && layer.route.methods.get).route.stack[0].handle;
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
const carlos = { email: 'charliecarlostu@gmail.com', nombre: 'Carlos Tu', role: 'comercial', activo: true };
const patricia = { email: 'posadaelmontecito@gmail.com', nombre: 'Patricia Conti', role: 'comercial', activo: true };
const nadia = { email: 'nadia.cavallini@gmail.com', nombre: 'Nadia', role: 'total', activo: true };
function fixture() {
  const movements = [
    { id: 'bonus', person_email: carlos.email, kind: 'bono', status: 'approved', source_key: 'sistema-agendas:kpis-logrados', amount: 27, currency: 'USD', exchange_rate: 1400, amount_ars: 37800 },
    { id: 'carlos-withdrawal', person_email: carlos.email, kind: 'retiro', status: 'approved', amount_ars: 500 },
    { id: 'patricia-withdrawal', person_email: patricia.email, kind: 'adelanto', status: 'approved', amount_ars: 100 },
    { id: 'void', person_email: patricia.email, kind: 'retiro', status: 'void', amount_ars: 5000 }
  ];
  const dashboard = {
    config: { personRoles: [carlos, patricia].map(person => ({ person: person.nombre, role: 'Closer' })) },
    details: [], bonusCandidates: [], locked: true, movementRows: movements
  };
  const award = { person_email: carlos.email, person_name: carlos.nombre, source_key: 'sistema-agendas:kpis-logrados', concept: '1 KPI × USD 27', amount: 27, currency: 'USD' };
  const closure = { status: 'closed', captured_at: '2026-12-01T03:00:00.000Z', closed_at: '2026-12-01T03:00:01.000Z', awards: [award], reviews: [] };
  return { movements, dashboard, award, closure };
}
function personalFor(dashboard, user) {
  return user.email === carlos.email
    ? { summary: { totalCommission: 38800 }, details: [{ isBonus: true, commissionAmount: 37800 }] }
    : { summary: { totalCommission: 500 }, details: [] };
}
function preventWrites(t) {
  const write = t.mock.method(ledger, 'write', async () => { throw new Error('Unexpected ledger write'); });
  const persist = t.mock.method(close, 'persist', async () => { throw new Error('Unexpected monthly close write'); });
  return () => {
    assert.equal(write.mock.callCount(), 0);
    assert.equal(persist.mock.callCount(), 0);
  };
}

test('Liquidaciones inicia las lecturas independientes juntas y mantiene importes, cierre y permisos', async t => {
  const { dashboard, movements, award, closure } = fixture();
  const reads = { dashboard: deferred(), users: deferred(), first: deferred(), opening: deferred(), bonuses: deferred() };
  const started = [];
  const dashboardRead = t.mock.method(commissions, 'buildCommissionDashboard', (month, options) => {
    assert.equal(month, '2026-11'); assert.deepEqual(options, { includeSourceRows: true });
    started.push('dashboard'); return reads.dashboard.promise;
  });
  const userRead = t.mock.method(auth, 'listUsers', () => { started.push('users'); return reads.users.promise; });
  t.mock.method(ledger, 'firstWithdrawalMonth', (month, email) => {
    assert.equal(month, '2026-11'); assert.equal(email, null);
    started.push('first'); return reads.first.promise;
  });
  t.mock.method(commissions, 'buildUserCommercialArea', personalFor);
  t.mock.method(ledger, 'openingBalances', (month, people, first, loadDashboard, personal) => {
    assert.equal(month, '2026-11'); assert.equal(first, '2026-09');
    assert.deepEqual(people.map(person => person.email), [carlos.email, patricia.email]);
    assert.deepEqual(people.map(person => person.raw), [carlos, patricia]);
    assert.equal(loadDashboard, commissions.buildCommissionDashboard);
    assert.equal(personal, commissions.buildUserCommercialArea);
    started.push('opening'); return reads.opening.promise;
  });
  t.mock.method(close, 'state', month => {
    assert.equal(month, '2026-11'); started.push('bonuses'); return reads.bonuses.promise;
  });
  const assertNoWrites = preventWrites(t);
  let result;
  const request = getSettlements({ query: { month: '2026-11' }, authUser: nadia }, {
    json(value) { result = JSON.parse(JSON.stringify(value)); }
  }, error => { throw error; });
  assert.deepEqual(started, ['dashboard', 'users', 'first']);
  reads.dashboard.resolve(dashboard);
  await flush();
  assert.deepEqual(started, ['dashboard', 'users', 'first'], 'Los saldos esperan destinatarios y primer mes');
  reads.users.resolve([patricia, nadia, carlos]); reads.first.resolve('2026-09');
  await flush();
  assert.deepEqual(started, ['dashboard', 'users', 'first', 'opening', 'bonuses']);
  assert.equal(result, undefined, 'La respuesta no sale antes de tener saldos y bonos completos');
  reads.opening.resolve({ [carlos.email]: -300, [patricia.email]: -100 });
  await flush();
  assert.equal(result, undefined);
  reads.bonuses.resolve(closure);
  await request;
  assert.deepEqual(result, {
    month: '2026-11', locked: true, canManage: true, canApprove: true,
    rows: [
      { email: carlos.email, name: carlos.nombre, bank: null, openingBalance: -300, commission: 1000, bonuses: 37800, withdrawals: 500, total: 38000, entries: movements.filter(row => row.person_email === carlos.email) },
      { email: patricia.email, name: patricia.nombre, bank: null, openingBalance: -100, commission: 500, bonuses: 0, withdrawals: 100, total: 300, entries: movements.filter(row => row.person_email === patricia.email) }
    ],
    closure: { status: 'closed', captured_at: closure.captured_at, closed_at: closure.closed_at, reviews: [] },
    candidates: [{ ...award, ready: true, movement: { id: 'bonus', status: 'approved', amount: 27, currency: 'USD', exchange_rate: 1400 } }]
  });
  assert.equal(dashboardRead.mock.callCount(), 1);
  assert.equal(userRead.mock.callCount(), 1, 'users reutiliza la lectura inicial');
  assertNoWrites();
});

test('un comisionista conserva sólo sus saldos y movimientos, y no inicia la lectura de bonos privados', async t => {
  const { dashboard, movements } = fixture();
  t.mock.method(commissions, 'buildCommissionDashboard', async () => dashboard);
  t.mock.method(auth, 'listUsers', async () => [carlos, nadia, patricia]);
  t.mock.method(ledger, 'firstWithdrawalMonth', async (month, email) => {
    assert.equal(month, '2026-11'); assert.equal(email, patricia.email); return '2026-09';
  });
  t.mock.method(ledger, 'openingBalances', async (month, people, first) => {
    assert.equal(first, '2026-09'); assert.deepEqual(people.map(person => person.email), [patricia.email]);
    return { [patricia.email]: -100 };
  });
  t.mock.method(commissions, 'buildUserCommercialArea', personalFor);
  const bonusRead = t.mock.method(close, 'state', async () => { throw new Error('No debe consultar bonos privados'); });
  const assertNoWrites = preventWrites(t);
  let result;
  await getSettlements({ query: { month: '2026-11', email: carlos.email, canManage: true }, authUser: patricia }, {
    json(value) { result = JSON.parse(JSON.stringify(value)); }
  }, error => { throw error; });
  assert.deepEqual(result, {
    month: '2026-11', locked: true, canManage: false, canApprove: false,
    rows: [{ email: patricia.email, name: patricia.nombre, openingBalance: -100, commission: 500, bonuses: 0, withdrawals: 100, total: 300, entries: movements.filter(row => row.person_email === patricia.email) }],
    candidates: [], closure: null
  });
  assert.equal(bonusRead.mock.callCount(), 0);
  assertNoWrites();
});
