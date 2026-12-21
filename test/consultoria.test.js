const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createRouter, crearFreno, esActivo, estadoCliente, urlValida, normalizarSlug, slugValido } = require('../modules/consultoria/router');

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

test('deuda (Nadia 17/12): Estado de pago Deudor o Apurar no pasa aunque figure activo', () => {
  assert.equal(esActivo({ ...base, estado_pago: 'Deudor' }), false);
  assert.equal(esActivo({ ...base, estado_pago: 'Apurar' }), false);
  assert.equal(esActivo({ ...base, estado_pago: 'Situacion normal' }), true);
});
test('deuda: etiquetas de GHL deudor, moroso, apurar o moroso de módulo bloquean; las de prueba no', async () => {
  const fichas = {
    'normal@mail.com': [{ ...base, ghlid: 'g1' }],
    'etiqueta@mail.com': [{ ...base, ghlid: 'g2' }],
    'modulo@mail.com': [{ ...base, ghlid: 'g3' }],
    'prueba@mail.com': [{ ...base, ghlid: 'g4' }],
    'singhl@mail.com': [{ ...base, ghlid: 'g5' }],
    'deudor@mail.com': [{ ...base, ghlid: 'g1', estado_pago: 'Deudor' }],
    'doble@mail.com': [{ ...base, ghlid: 'g1' }, { ...base, ghlid: 'g6', estado_pago: 'Apurar', acceso: 'Sin acceso' }]
  };
  const tags = { g1: ['meg 2.1'], g2: ['Moroso'], g3: ['moroso de modulo'], g4: ['prueba-estado-deudor'], g5: null, g6: [] };
  const store = { ...storeMemoria([martes]), buscarPorMail: async (m) => fichas[m] || [], etiquetasGhl: async (id) => tags[id] };
  const app = await levantar(store, null, crearFreno({ max: 100 }));
  try {
    const v = (email) => post(`${app.url}/verificar`, { slug: 'martes-17', email }).then((r) => r.body);
    assert.equal((await v('normal@mail.com')).activo, true);
    assert.equal((await v('prueba@mail.com')).activo, true);
    assert.equal((await v('singhl@mail.com')).activo, true); // GHL no respondió: queda el control por Estado de pago
    for (const m of ['etiqueta@mail.com', 'modulo@mail.com', 'deudor@mail.com', 'doble@mail.com']) {
      const r = await v(m);
      assert.equal(r.activo, false, m);
      assert.match(r.message, /suspendido/);
      assert.equal(r.destino, undefined);
    }
  } finally { app.cerrar(); }
});

test('estadoCliente: Activo, Moroso, Deudor, Inactivo y No registrado', () => {
  const act = { ...base };
  assert.equal(estadoCliente([], []), 'No registrado');
  assert.equal(estadoCliente([act], [act]), 'Activo');
  assert.equal(estadoCliente([{ ...base, acceso: 'Sin acceso' }], []), 'Inactivo');
  assert.equal(estadoCliente([{ ...base, estado_pago: 'Deudor' }], []), 'Deudor');
  assert.equal(estadoCliente([{ ...base, estado_pago: 'Apurar' }], []), 'Moroso');
  assert.equal(estadoCliente([act], [act], [['Moroso']]), 'Moroso');
  assert.equal(estadoCliente([act], [act], [['moroso de modulo']]), 'Moroso');
  assert.equal(estadoCliente([act], [act], [['Deudor']]), 'Deudor');
  assert.equal(estadoCliente([act], [act], [['meg 2.1'], null]), 'Activo');
});

test('ingresos: cada intento queda registrado con su estado y resultado, y un fallo del registro no frena el acceso', async () => {
  const fichas = {
    'ana@mail.com': [{ ...base, ghlid: 'g1' }],
    'inactivo@mail.com': [{ ...base, acceso: 'Sin acceso' }],
    'deudor@mail.com': [{ ...base, estado_pago: 'Deudor' }],
    'moroso@mail.com': [{ ...base, estado_pago: 'Apurar' }],
    'tag@mail.com': [{ ...base, ghlid: 'g2' }]
  };
  const registro = [];
  const store = { ...storeMemoria([martes]), buscarPorMail: async (m) => fichas[m] || [], etiquetasGhl: async (id) => (id === 'g2' ? ['Moroso'] : []), registrarIngreso: async (f) => { registro.push(f); } };
  const app = await levantar(store, null, crearFreno({ max: 100 }));
  try {
    const v = (email) => post(`${app.url}/verificar`, { slug: 'martes-17', email }).then((r) => r.body);
    assert.equal((await v('ana@mail.com')).activo, true);
    for (const m of ['inactivo@mail.com', 'deudor@mail.com', 'moroso@mail.com', 'tag@mail.com', 'nadie@mail.com']) assert.equal((await v(m)).activo, false, m);
    assert.deepEqual(registro.map((r) => [r.email, r.estado_cliente, r.resultado]), [
      ['ana@mail.com', 'Activo', 'Accedió'],
      ['inactivo@mail.com', 'Inactivo', 'Sin acceso'],
      ['deudor@mail.com', 'Deudor', 'Sin acceso'],
      ['moroso@mail.com', 'Moroso', 'Sin acceso'],
      ['tag@mail.com', 'Moroso', 'Sin acceso'],
      ['nadie@mail.com', 'No registrado', 'Sin acceso']
    ]);
    assert.equal(registro[0].slug, 'martes-17');
    assert.equal(registro[0].sesion_nombre, martes.nombre);
    // el registro falla: el cliente activo igual pasa
    store.registrarIngreso = async () => { throw new Error('tabla inexistente'); };
    assert.equal((await v('ana@mail.com')).destino, martes.meet_url);
  } finally { app.cerrar(); }
});

test('ingresos: el listado es sólo para Administración y respeta el rango de fechas', async () => {
  let pedido;
  const store = { ...storeMemoria(), listarIngresos: async (p) => { pedido = p; return [{ id: 1, email: 'a@b.com' }]; } };
  for (const [user, esperado] of [[null, 401], [{ email: 'c@x.com', role: 'csm' }, 403]]) {
    const s = await levantar(store, user);
    try { assert.equal((await fetch(`${s.url}/ingresos`)).status, esperado); } finally { s.cerrar(); }
  }
  const s = await levantar(store, { email: 'joel@x.com', role: 'total' });
  try {
    const r = await fetch(`${s.url}/ingresos?desde=2026-12-01&hasta=2026-12-21`).then((x) => x.json());
    assert.equal(r.ingresos.length, 1);
    assert.equal(pedido.desde, '2026-12-01T03:00:00.000Z');
    assert.equal(pedido.hasta, '2026-12-22T03:00:00.000Z');
    const sin = await fetch(`${s.url}/ingresos?desde=malo`).then((x) => x.json());
    assert.match(sin.desde, /^\d{4}-\d{2}-\d{2}$/);
  } finally { s.cerrar(); }
});
