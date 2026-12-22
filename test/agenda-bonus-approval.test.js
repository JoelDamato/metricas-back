const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const commissions = require('../modules/metricasv2/services/commissions.service');
const auth = require('../modules/auth/service');
const ledger = require('../modules/settlements/service');
const close = require('../modules/settlements/monthly-close');
const bonuses = require('../modules/settlements/agenda-bonuses');
const router = require('../modules/settlements/router');

test('Nadia aprueba el cierre guardado; Leo lo consulta; no se recalculan importes cerrados', async t => {
  const nadia = { email: 'nadia.cavallini@gmail.com' }, leo = { email: 'leonardoalaniz19@gmail.com' };
  const person = { email: 'charliecarlostu@gmail.com', nombre: 'Carlos Tu', role: 'comercial', activo: true };
  const dashboard = { config: { personRoles: [{ person: 'Carlos Tu', role: 'Closer' }] }, details: [], bonusCandidates: [], locked: false, movementRows: [] };
  t.mock.method(commissions, 'getCommissionConfig', async () => dashboard);
  t.mock.method(ledger, 'list', async () => dashboard.movementRows);
  t.mock.method(auth, 'listUsers', async () => [person]);
  t.mock.method(commissions, 'buildCommissionDashboard', async () => dashboard);
  const award = { person_email: person.email, person_name: person.nombre, source_key: 'sistema-agendas:kpis-logrados', concept: '3 KPIs × USD 27', amount: 81, currency: 'USD' };
  let status = 'closed';
  t.mock.method(close, 'state', async () => ({ status, awards: [award], reviews: [] }));
  t.mock.method(bonuses, 'loadInputs', async () => { throw Error('No se debe recalcular el mes cerrado'); });
  t.mock.method(ledger, 'write', async (action, user, payload) => {
    const row = { ...payload, id: 'saved', created_by: user.email, status: 'approved', amount_ars: payload.amount * payload.exchange_rate };
    dashboard.movementRows.push(row); return row;
  });
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.authUser = { nadia, leo, closer: person }[req.headers['x-user']]; next(); });
  app.use(router); app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  t.after(() => new Promise(r => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const user of ['nadia', 'leo']) {
    const data = await (await fetch(base + '/agenda-bonuses?month=2026-11', { headers: { 'x-user': user } })).json();
    assert.equal(data.candidates[0].amount, 81); assert.equal(data.canApprove, user === 'nadia');
  }
  const payload = { month: '2026-11', email: person.email, sourceKey: award.source_key, expectedAmount: 81, exchangeRate: 1400, requestKey: '00000000-0000-4000-8000-000000000021' };
  const approve = (who, body = payload) => fetch(base + '/approve', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-user': who }, body: JSON.stringify(body) });
  dashboard.locked = true; assert.equal((await approve('nadia')).status, 409); dashboard.locked = false;
  assert.equal((await approve('leo')).status, 403); assert.equal((await approve('closer')).status, 403);
  assert.equal((await approve('nadia', { ...payload, expectedAmount: 108 })).status, 409);
  assert.equal((await approve('nadia', { ...payload, exchangeRate: 0 })).status, 400);
  assert.equal((await approve('nadia')).status, 200); assert.equal((await approve('nadia')).status, 409);
  assert.equal(ledger.calculate({ summary: { totalCommission: 100 } }, dashboard.movementRows).total, 113500);
  dashboard.movementRows.push({ person_email: person.email, source_key: 'sistema-agendas', status: 'approved', amount: 40, currency: 'USD', exchange_rate: 1400 });
  const matched = bonuses.withMovements(['periodos', 'concentracion'].map(key => ({ ...award, source_key: 'sistema-agendas:' + key })), dashboard.movementRows);
  assert(matched.every(row => row.movement), 'No duplicar bonos agrupados históricos');
  status = 'in_progress';
  t.mock.method(bonuses, 'loadInputs', async () => ({}));
  t.mock.method(bonuses, 'calculate', () => ({ awards: [award], reviews: [] }));
  assert.equal((await approve('nadia')).status, 409, 'No aprobar estimaciones de meses sin cierre');
});
