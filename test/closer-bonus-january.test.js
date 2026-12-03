const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const close = require('../modules/settlements/monthly-close');
const bonuses = require('../modules/settlements/agenda-bonuses');
const commissions = require('../modules/metricasv2/services/commissions.service');
const auth = require('../modules/auth/service');
const ledger = require('../modules/settlements/service');
const report = require('../public/metricas-v2/js/agenda-monthly-report');
const router = require('../modules/settlements/router');

function decemberInputs() {
  const rows = (date, amounts) => Object.entries(amounts).map(([responsable_venta, cash_collected_neto]) => ({
    responsable_venta, cash_collected_neto, estado: 'Conciliado', producto_format: 'MEG', f_acreditacion: date
  }));
  return {
    cashRows: [
      ...rows('2026-12-10', { 'Patricia Conti': 15000, 'Carlos Tu': 10000, 'Claudio Nicolini': 3000, 'Mauro Gaitan': 1500, 'Pablo Butera': 500 }),
      ...rows('2026-12-31', { 'Patricia Conti': 15000, 'Carlos Tu': 15000, 'Claudio Nicolini': 1000, 'Mauro Gaitan': 500, 'Pablo Butera': 500 }),
      { ...rows('2026-12-10', { 'Carlos Tu': 999999 })[0], producto_format: 'Club' },
      { ...rows('2026-12-10', { 'Carlos Tu': 999999 })[0], estado: 'Pendiente' },
      ...rows('2026-11-30', { 'Carlos Tu': 999999 }),
      ...rows('2027-01-01', { 'Carlos Tu': 999999 })
    ],
    rules: {}, prize: { cash_collected_premio_pct: 0 }, kpiRows: [], kpiRules: {}, checkpoints: { entries: [] }
  };
}

// The clock, database and writes are simulated. No live close or payment is made.
test('el 1 de enero llegan quincenal y mensual de diciembre, se aprueban por separado y noviembre permanece intacto', async t => {
  const people = report.TEAM.map((nombre, i) => ({ nombre, email: `closer${i}@example.test`, role: 'comercial', activo: true }));
  const patricia = people.find(p => p.nombre === 'Patricia Conti');
  const config = { config: { personRoles: people.map(p => ({ person: p.nombre, role: 'Closer' })) }, locked: false };
  const historical = { month_key: '2026-11', awards: [{ person_email: patricia.email, source_key: 'sistema-agendas:concentracion', amount: 40, currency: 'USD' }], reviews: [], captured_at: '2026-12-02T12:00:00Z' };
  const saved = new Map([['2026-11', structuredClone(historical)]]);
  const entries = [{ id: 'november-already-paid', month_key: '2026-11', person_email: patricia.email, source_key: 'sistema-agendas:concentracion', amount: 40, currency: 'USD', amount_ars: 40000, status: 'approved', kind: 'bono' }];
  const originalEntries = structuredClone(entries), inputMonths = [], savedMonths = [];
  t.mock.method(auth, 'listUsers', async () => people);
  t.mock.method(commissions, 'getCommissionConfig', async () => config);
  t.mock.method(bonuses, 'loadInputs', async month => { inputMonths.push(month); assert.equal(month, '2026-12'); return decemberInputs(); });
  t.mock.method(close, 'read', async month => saved.get(month) || null);
  t.mock.method(close, 'persist', async (month, payload) => {
    savedMonths.push(month);
    if (!saved.has(month)) saved.set(month, { month_key: month, closed_at: '2027-01-01T03:00:00Z', ...structuredClone(payload) });
    return saved.get(month);
  });
  t.mock.method(commissions, 'buildCommissionDashboard', async month => ({ ...config, details: [], bonusCandidates: [], movementRows: entries.filter(e => e.month_key === month) }));
  t.mock.method(commissions, 'buildUserCommercialArea', () => ({ summary: { totalCommission: 0 }, details: [] }));
  t.mock.method(ledger, 'firstWithdrawalMonth', async () => null);
  t.mock.method(ledger, 'list', async month => entries.filter(e => e.month_key === month));
  const writes = [];
  t.mock.method(ledger, 'write', async (action, user, payload) => {
    assert.equal(action, 'create'); assert.equal(user.email, 'nadia.cavallini@gmail.com');
    const row = { ...payload, id: `approved-${writes.length}`, status: 'approved', amount_ars: payload.amount * payload.exchange_rate };
    writes.push(row); entries.push(row); return row;
  });

  assert.deepEqual(await close.runDue(new Date('2027-01-01T02:59:59Z')), []);
  assert.deepEqual(await close.runDue(new Date('2027-01-01T03:00:00Z')), ['2026-12']);
  assert.deepEqual(await close.runDue(new Date('2027-01-01T03:01:00Z')), []);
  assert.deepEqual(inputMonths, ['2026-12']);
  assert.deepEqual(savedMonths, ['2026-12']);
  assert.equal(writes.length, 0, 'Cerrar genera pendientes, no pagos automáticos');
  assert.deepEqual(saved.get('2026-11'), historical);
  assert.deepEqual(entries, originalEntries);
  const captured = saved.get('2026-12');
  const bySource = source => Object.fromEntries(captured.awards.filter(a => a.source_key === source).map(a => [a.person_name, a.amount]));
  assert.deepEqual(bySource('sistema-agendas:periodos'), { 'Patricia Conti': 300, 'Carlos Tu': 250, 'Claudio Nicolini': 40, 'Mauro Gaitan': 20, 'Pablo Butera': 10 });
  assert.deepEqual(bySource('sistema-agendas:concentracion'), { 'Patricia Conti': 40, 'Carlos Tu': 40 });
  assert.equal(captured.evidence.cash.teamTotal, 62000);
  assert.equal(captured.evidence.cash.cadence, 'fortnightly');

  t.mock.method(bonuses, 'loadInputs', async () => { throw Error('El cierre guardado no se recalcula'); });
  assert.deepEqual(await close.closeMonth('2026-12', { now: new Date('2027-01-02T12:00:00Z') }), captured);
  assert.equal((await close.state('2026-12', new Date('2027-01-02T12:00:00Z'))).status, 'closed');

  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.authUser = { email: req.headers['x-user'] || 'nadia.cavallini@gmail.com' }; next(); });
  app.use(router); app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const read = async () => (await fetch(base + '/?month=2026-12')).json();
  const approve = (sourceKey, expectedAmount, who = 'nadia.cavallini@gmail.com') => fetch(base + '/approve', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-user': who },
    body: JSON.stringify({ month: '2026-12', email: patricia.email, sourceKey, expectedAmount, exchangeRate: 1000, requestKey: crypto.randomUUID() })
  });
  const initial = await read();
  const forPatricia = data => data.rows.find(p => p.email === patricia.email);
  assert.equal(initial.candidates.length, 7);
  assert(initial.candidates.every(c => c.ready && !c.movement));
  assert.equal(forPatricia(initial).total, 0);
  assert.equal((await approve('sistema-agendas:periodos', 300, 'leonardoalaniz19@gmail.com')).status, 403);
  assert.equal((await approve('sistema-agendas:periodos', 300)).status, 200);
  const afterFortnight = await read();
  assert.equal(forPatricia(afterFortnight).total, 300000);
  assert(afterFortnight.candidates.find(c => c.person_email === patricia.email && c.source_key === 'sistema-agendas:periodos').movement);
  assert.equal(afterFortnight.candidates.find(c => c.person_email === patricia.email && c.source_key === 'sistema-agendas:concentracion').movement, null);
  assert.equal((await approve('sistema-agendas:periodos', 300)).status, 409);
  assert.equal((await approve('sistema-agendas:concentracion', 40)).status, 200);
  assert.equal((await approve('sistema-agendas:concentracion', 40)).status, 409);
  assert.equal(forPatricia(await read()).total, 340000);
  assert.equal(writes.length, 2);
  assert.deepEqual(entries.filter(e => e.month_key === '2026-11'), originalEntries);
  assert.deepEqual(saved.get('2026-11'), historical);
});
