const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createRouter, crearFreno, esActivo, urlValida, normalizarSlug, slugValido } = require('../modules/consultoria/router');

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

test('slugs: se normalizan y se rechazan los reservados', () => {
  assert.equal(normalizarSlug('Consultoría Martes 17!'), 'consultoria-martes-17');
  assert.equal(slugValido('consultoria-martes-17'), true);
  assert.equal(slugValido('panel'), false);
  assert.equal(slugValido('-mal'), false);
  assert.equal(slugValido('con espacio'), false);
});

function storeMemoria(inicial = []) {
  const sesiones = new Map(inicial.map((s) => [s.slug, { ...s }]));
  return {
    sesiones,
    buscarPorMail: async (m) => (m === 'ana@mail.com' ? [{ ...base, mail: m }] : [{ ...base, mail: m, acceso: 'Sin acceso' }]),
    leerSesion: async (slug) => sesiones.get(slug) || null,
    listarSesiones: async () => [...sesiones.values()],
    crearSesion: async (f) => (sesiones.has(f.slug) ? null : (sesiones.set(f.slug, { ...f }), f)),
    actualizarSesion: async (slug, c) => (sesiones.has(slug) ? (Object.assign(sesiones.get(slug), c), sesiones.get(slug)) : null)
  };
}
const martes = { slug: 'martes-17', nombre: 'Consultoría martes 17', meet_url: 'https://meet.google.com/aaa-bbbb-ccc', activa: true };
const jueves = { slug: 'jueves-19', nombre: 'Consultoría jueves 19', meet_url: 'https://meet.google.com/ddd-eeee-fff', activa: true };

test('verificar: cada slug manda a su Meet y sólo a clientes activos', async () => {
  const s = await levantar(storeMemoria([martes, jueves]), null);
  try {
    const a = await post(`${s.url}/verificar`, { email: ' Ana@Mail.com ', slug: 'martes-17' });
    assert.equal(a.body.destino, martes.meet_url);
    const b = await post(`${s.url}/verificar`, { email: 'ana@mail.com', slug: 'jueves-19' });
    assert.equal(b.body.destino, jueves.meet_url);
    const no = await post(`${s.url}/verificar`, { email: 'otro@mail.com', slug: 'martes-17' });
    assert.equal(no.body.activo, false);
    assert.equal(no.body.destino, undefined);
    assert.equal((await post(`${s.url}/verificar`, { email: 'no-es-mail', slug: 'martes-17' })).status, 400);
    assert.equal((await post(`${s.url}/verificar`, { email: 'ana@mail.com', slug: 'no-existe' })).status, 404);
    const info = await fetch(`${s.url}/sesion/martes-17`).then((r) => r.json());
    assert.equal(info.nombre, martes.nombre);
    assert.equal(info.meet_url, undefined, 'el Meet no se expone sin verificar el mail');
  } finally { s.cerrar(); }
});
test('verificar: una sesión pausada no deja pasar a nadie', async () => {
  const s = await levantar(storeMemoria([{ ...martes, activa: false }]), null);
  try {
    assert.equal((await post(`${s.url}/verificar`, { email: 'ana@mail.com', slug: 'martes-17' })).status, 404);
    assert.equal((await fetch(`${s.url}/sesion/martes-17`)).status, 404);
  } finally { s.cerrar(); }
});
test('verificar: frena ráfagas', async () => {
  const s = await levantar(storeMemoria([martes]), null, crearFreno({ max: 2 }));
  try {
    await post(`${s.url}/verificar`, { email: 'a@b.com', slug: 'martes-17' }); await post(`${s.url}/verificar`, { email: 'a@b.com', slug: 'martes-17' });
    assert.equal((await post(`${s.url}/verificar`, { email: 'a@b.com', slug: 'martes-17' })).status, 429);
  } finally { s.cerrar(); }
});
test('panel: sin sesión 401, otro rol 403', async () => {
  for (const [user, esperado] of [[null, 401], [{ email: 'c@x.com', role: 'csm' }, 403]]) {
    const s = await levantar(storeMemoria(), user);
    try {
      assert.equal((await post(`${s.url}/sesiones`, { nombre: 'X', meet_url: 'https://meet.google.com/q' })).status, esperado);
      assert.equal((await fetch(`${s.url}/sesiones`)).status, esperado);
    } finally { s.cerrar(); }
  }
});
test('panel: Nadia (Administración) crea, edita y pausa sesiones', async () => {
  const store = storeMemoria([martes]);
  const s = await levantar(store, { email: 'nadia.cavallini@gmail.com', role: 'comercial' });
  try {
    const c = await post(`${s.url}/sesiones`, { nombre: 'Sesión Jueves 19', meet_url: 'https://meet.google.com/new-link-abc' });
    assert.equal(c.status, 201);
    assert.equal(c.body.sesion.slug, 'sesion-jueves-19');
    assert.equal(c.body.sesion.updated_by_email, 'nadia.cavallini@gmail.com');
    assert.equal((await post(`${s.url}/sesiones`, { nombre: 'Otra', slug: 'martes-17', meet_url: 'https://meet.google.com/x' })).status, 409);
    assert.equal((await post(`${s.url}/sesiones`, { nombre: 'Otra', slug: 'panel', meet_url: 'https://meet.google.com/x' })).status, 400);
    assert.equal((await post(`${s.url}/sesiones`, { nombre: 'Otra', meet_url: 'javascript:1' })).status, 400);
    assert.equal((await post(`${s.url}/sesiones/martes-17`, { meet_url: 'http://x.com' }, 'PUT')).status, 400);
    assert.equal((await post(`${s.url}/sesiones/martes-17`, { meet_url: 'https://meet.google.com/cambiado' }, 'PUT')).status, 200);
    assert.equal(store.sesiones.get('martes-17').meet_url, 'https://meet.google.com/cambiado');
    assert.equal((await post(`${s.url}/sesiones/martes-17`, { activa: false }, 'PUT')).body.sesion.activa, false);
    assert.equal((await post(`${s.url}/sesiones/no-existe`, { activa: false }, 'PUT')).status, 404);
    const lista = await fetch(`${s.url}/sesiones`).then((r) => r.json());
    assert.equal(lista.sesiones.length, 2);
  } finally { s.cerrar(); }
});
test('panel: rol total también gestiona', async () => {
  const s = await levantar(storeMemoria(), { email: 'joel@x.com', role: 'total' });
  try { assert.equal((await post(`${s.url}/sesiones`, { nombre: 'A', meet_url: 'https://meet.google.com/a' })).status, 201); } finally { s.cerrar(); }
});
