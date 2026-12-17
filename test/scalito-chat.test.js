// Scalito en la central (SOL-261204-24): hilo por pedido, «dar por terminado» y acceso sólo por lista.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http'), express = require('express');
const { createRouter, puedeUsar } = require('../modules/scalito-chat/router');
const access = require('../modules/auth/access');

function app(user) {
  const db = { mensajes: [], tareas: [{ id: 'SOL-261201-01', titulo: 'Contrato nuevo', estado: 'en_progreso', personas: [] }, { id: 'SOL-261201-02', titulo: 'Viejo', estado: 'terminada', personas: [] }], cierres: [] };
  const store = {
    async mensajes(conv, tarea) { return db.mensajes.filter((m) => m.conversacion === conv && (m.tarea || null) === tarea); },
    async enviar(f) { const m = { id: String(db.mensajes.length + 1), fecha: new Date().toISOString(), ...f }; db.mensajes.push(m); return m; },
    async hilos(conv) { return [...new Set(db.mensajes.filter((m) => m.conversacion === conv && m.tarea).map((m) => m.tarea))]; },
    async tarea(id) { return db.tareas.find((t) => t.id === id) || null; },
    async cerrar(t, u) { db.cierres.push({ tarea: t.id, ...u }); db.tareas.find((x) => x.id === t.id).estado = 'terminada'; },
    async tareas() { return db.tareas.map(({ personas, ...t }) => ({ ...t, mia: false })); },
    async latido() { return new Date().toISOString(); }
  };
  const a = express(); a.use(express.json()); a.use((req, _r, next) => { req.authUser = user; next(); }); a.use('/', createRouter(store));
  return { a, db };
}
async function call(a, method, path, body) {
  const s = http.createServer(a); await new Promise((r) => s.listen(0, r));
  try {
    const res = await fetch(`http://127.0.0.1:${s.address().port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  } finally { s.close(); }
}
const NADIA = { email: 'nadia.cavallini@gmail.com', nombre: 'Nadia Cavallini', role: 'total' };

test('sólo Mati, Nadia, Leo, Belu y la prueba de Scalo; el resto de los admin no', async () => {
  for (const email of ['matirandazzo@gmail.com', 'nadia.cavallini@gmail.com', 'leonardoalaniz19@gmail.com', 'belenherrera.gestion@gmail.com', 'scalito@scalo.tech']) {
    assert.equal(puedeUsar({ email, role: 'comercial' }), true, email);
    assert.equal(access.canAccessPageForUser({ email, role: 'csm' }, 'scalito.html'), true, email);
  }
  const otro = { email: 'nahuerandazzo@gmail.com', role: 'total' };
  assert.equal(access.canAccessPageForUser(otro, 'scalito.html'), false);
  assert.equal(access.getUserPermissions(otro).canAccessScalito, false);
  assert.equal(access.getUserPermissions({ email: 'BelenHerrera.gestion@gmail.com', role: 'csm' }).canAccessScalito, true);
  assert.equal((await call(app(otro).a, 'GET', '/tareas')).status, 403);
});

test('cada pedido tiene su hilo, separado de la charla general', async () => {
  const { a, db } = app(NADIA);
  assert.equal((await call(a, 'POST', '/mensajes', { texto: 'hola' })).status, 201);
  assert.equal((await call(a, 'POST', '/mensajes', { texto: '¿cómo va?', tarea: 'SOL-261201-01' })).status, 201);
  assert.equal((await call(a, 'POST', '/mensajes', { texto: 'x', tarea: 'SOL-999999-99' })).status, 400);
  assert.equal((await call(a, 'GET', '/mensajes?tarea=nada')).status, 400);
  const general = await call(a, 'GET', '/mensajes'); assert.deepEqual(general.body.mensajes.map((m) => m.texto), ['hola']);
  const hilo = await call(a, 'GET', '/mensajes?tarea=SOL-261201-01'); assert.deepEqual(hilo.body.mensajes.map((m) => m.texto), ['¿cómo va?']);
  assert.equal(db.mensajes[1].tarea, 'SOL-261201-01');
  const t = (await call(a, 'GET', '/tareas')).body.tareas;
  assert.equal(t.find((x) => x.id === 'SOL-261201-01').hilo, true);
  assert.equal(t.find((x) => x.id === 'SOL-261201-02').hilo, false);
});

test('dar por terminado queda con quién lo cerró y no se cierra dos veces', async () => {
  const { a, db } = app(NADIA);
  const r = await call(a, 'POST', '/tareas/SOL-261201-01/terminar', {});
  assert.equal(r.status, 200); assert.equal(r.body.tarea.estado, 'terminada');
  assert.deepEqual(db.cierres, [{ tarea: 'SOL-261201-01', email: 'nadia.cavallini@gmail.com', nombre: 'Nadia Cavallini' }]);
  assert.equal(db.mensajes.at(-1).rol, 'sistema'); assert.equal(db.mensajes.at(-1).tarea, 'SOL-261201-01');
  assert.equal((await call(a, 'POST', '/tareas/SOL-261201-01/terminar', {})).status, 409);
  assert.equal((await call(a, 'POST', '/tareas/SOL-261201-02/terminar', {})).status, 409);
  assert.equal((await call(a, 'POST', '/tareas/SOL-000000-00/terminar', {})).status, 404);
});
