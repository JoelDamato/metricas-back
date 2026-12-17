const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http'), express = require('express');
const { createRouter } = require('../modules/retargeting/router');

function app(user, filas) {
  const store = {
    async listar(setter) { return filas.filter((f) => !setter || f.setter === setter); },
    async leer(id) { return filas.find((f) => f.id === id) || null; },
    async actualizar(id, c) { Object.assign(filas.find((f) => f.id === id), c); return filas.find((f) => f.id === id); }
  };
  const a = express(); a.use(express.json()); a.use((req, _res, next) => { req.authUser = user; next(); }); a.use('/', createRouter(store)); return a;
}
async function call(a, method, path, body) {
  const s = http.createServer(a); await new Promise((r) => s.listen(0, r));
  try {
    const res = await fetch(`http://127.0.0.1:${s.address().port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  } finally { s.close(); }
}
const ID1 = '11111111-1111-1111-1111-111111111111', ID2 = '22222222-2222-2222-2222-222222222222';
const datos = () => [{ id: ID1, setter: 'Carol Garay', contactado: '', resultado: '' }, { id: ID2, setter: 'Brenda Damato', contactado: '', resultado: '' }];

test('un setter ve sólo lo suyo y puede anotar', async () => {
  const filas = datos(); const a = app({ nombre: 'Carol Garay', role: 'comercial' }, filas);
  const lista = await call(a, 'GET', '/'); assert.equal(lista.body.filas.length, 1); assert.equal(lista.body.admin, false);
  const r = await call(a, 'PATCH', `/${ID1}`, { contactado: 'si', resultado: 'interesado', fecha_proximo: '2026-12-10', notas: 'Pidió llamada' });
  assert.equal(r.status, 200); assert.equal(filas[0].contactado, 'si'); assert.ok(filas[0].fecha_contacto); assert.equal(filas[0].actualizado_por, 'Carol Garay');
});
test('un setter no toca contactos de otro ni reasigna', async () => {
  const a = app({ nombre: 'Carol Garay', role: 'comercial' }, datos());
  assert.equal((await call(a, 'PATCH', `/${ID2}`, { contactado: 'si' })).status, 403);
  assert.equal((await call(a, 'PATCH', `/${ID1}`, { setter: 'Brenda Damato' })).status, 403);
});
test('quien no es setter ni admin queda afuera; el admin ve todo y reasigna', async () => {
  assert.equal((await call(app({ nombre: 'Walter Alegre', role: 'comercial' }, datos()), 'GET', '/')).status, 403);
  const a = app({ nombre: 'Leo Alaniz', email: 'leonardoalaniz19@gmail.com', role: 'comercial' }, datos());
  assert.equal((await call(a, 'GET', '/')).body.filas.length, 2);
  assert.equal((await call(a, 'PATCH', `/${ID1}`, { setter: 'Brenda Damato' })).status, 200);
});
test('valida valores', async () => {
  const a = app({ nombre: 'Carol Garay', role: 'comercial' }, datos());
  for (const b of [{ resultado: 'xx' }, { contactado: 'tal vez' }, { fecha_proximo: '10/12' }, {}]) assert.equal((await call(a, 'PATCH', `/${ID1}`, b)).status, 400);
});

test('los setters con cuenta de sólo capacitación igual acceden a la página y al menú', () => {
  const access = require('../modules/auth/access');
  const user = { nombre: 'Brenda Damato', email: 'x@y.com', role: 'comercial', access_config: { useCustomAccess: true, homePath: '/views/entrenamiento.html', allowedPages: ['entrenamiento.html', 'guion-meg.html', 'grabaciones.html'] } };
  assert.equal(access.isTrainingOnlyUser(user), true);
  assert.equal(access.canAccessPageForUser(user, 'retargeting.html'), true);
  assert.equal(access.getUserPermissions(user).canAccessRetargeting, true);
  assert.equal(access.canAccessPageForUser({ ...user, nombre: 'Walter Alegre' }, 'retargeting.html'), false);
});
