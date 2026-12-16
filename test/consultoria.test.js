const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createRouter, crearFreno, esActivo, urlValida } = require('../modules/consultoria/router');

const base = { acceso: 'Acceso', pausa: null, abandono: null, despedida: null, fecha_final: '2099-01-01T00:00:00+00:00', productos_adquiridos: 'Meg 2.1' };

test('esActivo: MEG y Costos Rentables con acceso vigente', () => {
  assert.equal(esActivo(base), true);
  assert.equal(esActivo({ ...base, productos_adquiridos: 'Costos Rentables' }), true);
  assert.equal(esActivo({ ...base, productos_adquiridos: 'Meg 2.0,Renovacion Meg 2.1' }), true);
});
test('esActivo: descarta Club solo, sin acceso, pausa, abandono, despedido y vencidos', () => {
  assert.equal(esActivo({ ...base, productos_adquiridos: 'Club' }), false);
  assert.equal(esActivo({ ...base, acceso: 'Sin acceso' }), false);
  assert.equal(esActivo({ ...base, pausa: 'En Pausa' }), false);
  assert.equal(esActivo({ ...base, pausa: 'Pausa vencida' }), true);
  assert.equal(esActivo({ ...base, abandono: 'Abandono' }), false);
  assert.equal(esActivo({ ...base, despedida: 'Despedido' }), false);
  assert.equal(esActivo({ ...base, fecha_final: '2020-01-01T00:00:00+00:00' }), false);
  assert.equal(esActivo({ ...base, fecha_final: null }), true);
});
test('urlValida exige https', () => {
  assert.equal(urlValida('https://meet.google.com/abc-defg-hij'), true);
  assert.equal(urlValida('http://meet.google.com/x'), false);
  assert.equal(urlValida('javascript:alert(1)'), false);
});

async function levantar(store, user, freno) {
  const app = express();
  app.use((req, res, next) => { req.authUser = user; next(); });
  app.use('/api/consultoria', createRouter(store, freno));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}/api/consultoria`;
  return { url, cerrar: () => server.close() };
}
const post = (url, body, method = 'POST') => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));

test('verificar: activo recibe el destino; no cliente no', async () => {
  const store = { buscarPorMail: async (m) => (m === 'ana@mail.com' ? [{ ...base, mail: m }] : [{ ...base, mail: m, acceso: 'Sin acceso' }]), leerEnlace: async () => ({ meet_url: 'https://meet.google.com/aaa-bbbb-ccc' }) };
  const s = await levantar(store, null);
  try {
    const ok = await post(`${s.url}/verificar`, { email: ' Ana@Mail.com ' });
    assert.equal(ok.body.activo, true);
    assert.equal(ok.body.destino, 'https://meet.google.com/aaa-bbbb-ccc');
    const no = await post(`${s.url}/verificar`, { email: 'otro@mail.com' });
    assert.equal(no.body.activo, false);
    assert.equal(no.body.destino, undefined);
    assert.equal((await post(`${s.url}/verificar`, { email: 'no-es-mail' })).status, 400);
  } finally { s.cerrar(); }
});
test('verificar: frena ráfagas', async () => {
  const store = { buscarPorMail: async () => [], leerEnlace: async () => ({}) };
  const s = await levantar(store, null, crearFreno({ max: 2 }));
  try {
    await post(`${s.url}/verificar`, { email: 'a@b.com' }); await post(`${s.url}/verificar`, { email: 'a@b.com' });
    assert.equal((await post(`${s.url}/verificar`, { email: 'a@b.com' })).status, 429);
  } finally { s.cerrar(); }
});
test('enlace: sólo rol total puede ver y cambiar', async () => {
  let guardado = null;
  const store = { leerEnlace: async () => ({ meet_url: 'https://meet.google.com/x-y-z' }), guardarEnlace: async (u, e) => { guardado = { u, e }; return { meet_url: u }; } };
  for (const [user, esperado] of [[null, 401], [{ email: 'c@x.com', role: 'csm' }, 403]]) {
    const s = await levantar(store, user);
    try { assert.equal((await post(`${s.url}/enlace`, { meet_url: 'https://meet.google.com/q' }, 'PUT')).status, esperado); } finally { s.cerrar(); }
  }
  const s = await levantar(store, { email: 'nadia@x.com', role: 'total' });
  try {
    assert.equal((await post(`${s.url}/enlace`, { meet_url: 'javascript:1' }, 'PUT')).status, 400);
    assert.equal((await post(`${s.url}/enlace`, { meet_url: 'https://meet.google.com/new-link-abc' }, 'PUT')).status, 200);
    assert.deepEqual(guardado, { u: 'https://meet.google.com/new-link-abc', e: 'nadia@x.com' });
  } finally { s.cerrar(); }
});
