const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const model = require('../modules/pagos-pendientes/model');
const {createRouter} = require('../modules/pagos-pendientes/router');

const now = new Date('2026-12-22T15:00:00Z');
const daysAgo = n => new Date(now.getTime() - n * 86400000).toISOString().slice(0, 10);
const sale = (days, extra = {}) => ({id: 'v1', ghlid: 'c1', tipo: 'Venta', estado: 'Conciliado', facturacion: 1000, cash_collected: 400, fecha_creado: daysAgo(days), ...extra});
const pay = (days, cash, extra = {}) => ({id: 'p1', ghlid: 'c1', tipo: 'Cobranza', estado: 'Sin conciliar', cash_collected: cash, fecha_creado: daysAgo(days), ...extra});

test('entra con saldo y más de 35 días desde la última carga', () => {
  assert.equal(model.evaluate([sale(36)], null, now).pending, true);
  assert.equal(model.evaluate([sale(35)], null, now).pending, false);
  assert.equal(model.evaluate([sale(20)], null, now).pending, false);
});

test('el saldo cuenta lo no rebotado aunque esté sin conciliar', () => {
  assert.equal(model.evaluate([sale(60), pay(10, 600)], null, now).saldo, 0);
  const bounced = model.evaluate([sale(60), pay(10, 600, {estado: 'Rebotado'})], null, now);
  assert.deepEqual([bounced.saldo, bounced.days, bounced.pending], [600, 60, true]);
});

test('un pago parcial reinicia el plazo y una devolución no', () => {
  assert.equal(model.evaluate([sale(60), pay(10, 100)], null, now).pending, false);
  assert.equal(model.evaluate([sale(60), pay(10, 100, {tipo: 'Devolución'})], null, now).days, 60);
});

test('suma el saldo histórico y excluye a quien no tiene comprobantes', () => {
  assert.equal(model.evaluate([pay(40, 100)], {facturacion: 500, cash_collected: 100}, now).saldo, 300);
  assert.equal(model.evaluate([], {facturacion: 500, cash_collected: 0}, now), null);
});

test('una cobranza sin GHL ID se agrupa por su venta o su cliente', () => {
  const groups = model.groupByClient([sale(60), pay(10, 1, {ghlid: null, venta_relacionada: 'v1'}), pay(9, 1, {id: 'p2', ghlid: null, cliente: 'lead1'})], new Map([['lead1', 'c1']]));
  assert.equal(groups.get('c1').length, 3);
});

test('el seguimiento vuelve a «Sin contactar» cuando entra otro comprobante', () => {
  const saved = {estado: 'Contactado', observaciones: 'x', last_receipt_id: 'v1'};
  assert.equal(model.followupFor(saved, 'v1').estado, 'Contactado');
  assert.equal(model.followupFor(saved, 'p1').estado, 'Sin contactar');
});

test('oculta Apurar/Deudor sólo si no debe o pagó hace poco', () => {
  assert.equal(model.hidesDebtLabels([sale(10)], null, now), true);
  assert.equal(model.hidesDebtLabels([sale(60), pay(50, 600)], null, now), true);
  assert.equal(model.hidesDebtLabels([sale(60)], null, now), false);
  assert.equal(model.hidesDebtLabels([], null, now), false);
});

test('cada closer ve y edita sólo sus asignados; el listado central es de Administración y Leo', async t => {
  const clients = [
    {ghlid: 'c1', closer: 'Walter Alegre', lastReceiptId: 'v1', saldo: 1},
    {ghlid: 'c2', closer: 'Carlos Tu', lastReceiptId: 'v2', saldo: 1}
  ];
  const writes = [];
  let user;
  const app = express();
  app.use(express.json(), (req, res, next) => { req.authUser = user; next(); });
  app.use(createRouter({list: async () => clients, request: {post: async (u, row) => writes.push(row)}}));
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({message: error.message}));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const call = (path, init) => fetch(`http://127.0.0.1:${server.address().port}${path}`, init);
  const put = id => call(`/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({estado: 'Contactado'})});

  user = {email: 'walteralegre56@gmail.com', role: 'comercial'};
  assert.equal((await call('/')).status, 403);
  assert.deepEqual((await (await call('/mios')).json()).clientes.map(c => c.ghlid), ['c1']);
  assert.equal((await put('c2')).status, 403);
  assert.equal((await put('c1')).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].last_receipt_id, 'v1');
  user = {email: 'leonardoalaniz19@gmail.com', role: 'comercial'};
  assert.equal((await (await call('/')).json()).clientes.length, 2);
});
