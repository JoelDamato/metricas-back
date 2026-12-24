const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { createRouter } = require('../modules/onboarding/router');
const { crearGhl, CAMPO_TIPO, CAMPO_CONTRATO } = require('../modules/onboarding/ghl');
const { F, limpiar, validar, camposGhl, precargar } = require('../modules/onboarding/ficha');
const { crearStoreMemoria, crearGhlSimulado } = require('../scripts/onboarding-local/simulador');

const ID = 'ContactoDePrueba01';
const COMPLETO = 'Contrato pago Completo', CUOTAS = 'Contrato con Cuotas';
const datos = { empresa: 'Panadería Norte', cuit: '30-71111222-9', dni: '30111222', mail: 'martina@ejemplo.com', tel: '+54 9 11 5555 0142', pais: 'Argentina', prov: 'Córdoba', dep: 'General San Martín', ig: '@norte', modelo: 'Gastronomía', rubro: 'Panadería', canal: 'Minorista', fiscal: 'Responsable Inscripto', desc: 'Dos locales.', n: 1, cols: [{ nombre: 'Lucas Ruiz', tel: '+54 9 11 5555 0100' }] };

async function levantar(t, { tipo = COMPLETO, campos = {}, user = { role: 'total', email: 'a@ejemplo.com' }, ghl: cambiosGhl = {} } = {}) {
  const store = crearStoreMemoria();
  const ghl = Object.assign(crearGhlSimulado({ [ID]: { nombre: 'Martina Pereyra', email: 'martina@ejemplo.com', phone: '+54 9 11 5555 0142', campos: { [CAMPO_TIPO]: tipo, ...campos } } }), cambiosGhl);
  const app = express();
  app.use((req, res, next) => { req.authUser = user; next(); });
  app.use('/api/onboarding', createRouter({ store, ghl, freno: () => false }));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => server.close());
  const pedir = async (method, ruta = '', body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/onboarding${ruta}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const crear = async () => '/' + (await pedir('POST', '', { ghlid: ID })).body.ruta.split('/').pop();
  return { store, ghl, pedir, crear, contacto: () => ghl.contactos.get(ID) };
}
const cuenta = (ghl, texto) => ghl.eventos.filter((e) => e.texto.startsWith(texto)).length;

test('formulario: mismas opciones que el de GHL y reglas por país, provincia y modelo', () => {
  assert.equal(Object.keys(F.dep).length, 24);
  assert.deepEqual(Object.keys(F.dep), F.prov.opciones);
  assert.deepEqual(Object.keys(F.rubro), F.modelo.opciones);
  assert.equal(validar(limpiar(datos)), null);
  assert.equal(validar(limpiar({ ...datos, dep: 'La Matanza' })).sub, 1);
  assert.equal(validar(limpiar({ ...datos, rubro: 'Veterinaria' })).sub, 2);
  assert.match(validar(limpiar({ ...datos, cuit: '30-7111' })).message, /11 números/);
  const uruguay = { ...datos, pais: 'Uruguay', prov: '', dep: '', cuit: '211234560018' };
  assert.match(validar(limpiar(uruguay)).message, /provincia, estado o región/);
  assert.equal(validar(limpiar({ ...uruguay, region: 'Canelones', loc: 'Las Piedras' })), null);
  assert.equal(validar(limpiar({ ...datos, n: 2 })).sub, 4);
});

test('ficha de GHL: escribe los campos que corresponden y vacía los de la provincia o el rubro anterior', () => {
  const viejo = { [F.dep.Salta.id]: 'Anta', [F.rubro.Servicios.id]: 'Veterinaria' };
  const c = camposGhl(limpiar(datos), viejo);
  assert.equal(c[F.dep['Córdoba'].id], 'General San Martín');
  assert.equal(c[F.dep.Salta.id], '');
  assert.equal(c[F.rubro.Servicios.id], '');
  assert.equal(c[F.rubro['Gastronomía'].id], 'Panadería');
  assert.equal(F.campos.loc in c, false);
});

test('precarga: trae todo lo que GHL ya tiene y descarta opciones que ya no existen', () => {
  const d = limpiar({ ...datos, n: 0, cols: [] });
  assert.deepEqual(precargar({ email: 'otro@ejemplo.com', phone: datos.tel, campos: camposGhl(d) }), d);
  const uy = limpiar({ ...d, pais: 'Uruguay', prov: '', dep: '', region: 'Canelones', loc: 'Las Piedras' });
  assert.deepEqual(precargar({ phone: datos.tel, campos: camposGhl(uy) }), uy);
  const viejo = precargar({ email: 'otro@ejemplo.com', campos: { [F.modelo.id]: 'Franquicias', [F.prov.id]: 'Salta' } });
  assert.deepEqual([viejo.mail, viejo.modelo, viejo.rubro, viejo.pais, viejo.prov, viejo.dep], ['otro@ejemplo.com', '', '', 'Argentina', 'Salta', '']);
});

test('crear el link: sólo gente autorizada, uno por cliente y con los datos que ya tiene GHL', async (t) => {
  const e = await levantar(t, { campos: { [F.campos.empresa]: 'Norte SRL' } });
  const a = await e.pedir('POST', '', { ghlid: ID });
  assert.equal(a.status, 201);
  const b = await e.pedir('POST', '', { ghlid: ID });
  assert.equal(b.status, 200);
  assert.equal(b.body.ruta, a.body.ruta);
  const g = await e.pedir('GET', '/' + a.body.ruta.split('/').pop());
  assert.equal(g.body.datos.empresa, 'Norte SRL');
  assert.equal(g.body.datos.mail, 'martina@ejemplo.com');
  assert.equal(JSON.stringify(g.body).includes(ID), false);
  assert.equal((await e.pedir('POST', '', { ghlid: 'NoExisteEsteId1' })).status, 404);
  assert.equal((await (await levantar(t, { user: null })).pedir('POST', '', { ghlid: ID })).status, 401);
  assert.equal((await (await levantar(t, { user: { role: 'closer', email: 'x@ejemplo.com' } })).pedir('POST', '', { ghlid: ID })).status, 403);
  assert.equal((await e.pedir('GET', '/' + 'x'.repeat(32))).status, 404);
  assert.equal((await e.pedir('GET', '/no-valido')).status, 404);
});

test('el link con el ID de GHL alcanza: se abre solo, una vez, y después de firmar muestra los accesos', async (t) => {
  const e = await levantar(t, { user: null }), k = '/' + ID;
  const r = await Promise.all(Array.from({ length: 6 }, () => e.pedir('GET', k)));
  assert.deepEqual(r.map((x) => x.status), Array(6).fill(200));
  assert.equal(e.store.filas.size, 1);
  assert.equal((await e.pedir('GET', '/NoExisteEsteId1')).status, 404);
  await e.pedir('POST', k + '/enviar', { datos });
  e.contacto().campos[CAMPO_CONTRATO] = 'Realizado';
  await e.pedir('POST', k + '/contrato');
  assert.equal((await e.pedir('GET', k)).body.paso, 3);
  assert.equal(e.store.filas.size, 1);
});

test('el avance se guarda y se retoma; «Continuar» no avanza si falta algo, pero no pierde lo escrito', async (t) => {
  const e = await levantar(t), k = await e.crear();
  const mal = await e.pedir('PUT', k, { paso: 1, sub: 0, datos: { ...datos, dni: '' }, continuar: true });
  assert.equal(mal.status, 400);
  let g = (await e.pedir('GET', k)).body;
  assert.deepEqual([g.paso, g.sub, g.datos.empresa], [1, 0, 'Panadería Norte']);
  assert.equal((await e.pedir('PUT', k, { paso: 1, sub: 0, datos, continuar: true })).status, 200);
  g = (await e.pedir('GET', k)).body;
  assert.equal(g.sub, 1);
  await e.pedir('PUT', k, { paso: 3, sub: 0, datos });
  assert.equal((await e.pedir('GET', k)).body.paso, 1, 'el cliente no puede saltar a los accesos');
  assert.equal((await e.pedir('POST', k + '/enviar', { datos: { ...datos, canal: '' } })).body.sub, 3);
});

for (const tipo of [COMPLETO, CUOTAS]) {
  test(`contrato según GHL: ${tipo}; recargar no genera otro y la bienvenida sale una vez`, async (t) => {
    const e = await levantar(t, { tipo }), k = await e.crear();
    const r = (await e.pedir('POST', k + '/enviar', { datos })).body;
    assert.equal(r.paso, 2);
    assert.equal(r.contrato.tipo, tipo);
    assert.ok(r.contrato.link);
    assert.equal(e.contacto().colaboradores[0].nombre, 'Lucas Ruiz');
    await Promise.all(Array.from({ length: 8 }, () => e.pedir('POST', k + '/contrato')));
    await e.pedir('POST', k + '/enviar', { datos });
    assert.equal(cuenta(e.ghl, 'Contrato generado'), 1);
    e.contacto().campos[CAMPO_CONTRATO] = 'Realizado';
    await Promise.all(Array.from({ length: 8 }, () => e.pedir('POST', k + '/contrato')));
    const f = (await e.pedir('GET', k)).body;
    assert.equal(f.paso, 3);
    assert.equal(f.accesos.whatsapp, true);
    assert.equal(cuenta(e.ghl, 'WhatsApp'), 1);
    assert.equal((await e.pedir('PUT', k, { paso: 1, datos })).status, 409);
  });
}

test('sin «Tipo contrato» espera; al cargarlo aparece, y si se corrige se genera el que corresponde', async (t) => {
  const e = await levantar(t, { tipo: '' }), k = await e.crear();
  assert.equal((await e.pedir('POST', k + '/enviar', { datos })).body.contrato.link, null);
  assert.equal(cuenta(e.ghl, 'Contrato generado'), 0);
  e.contacto().campos[CAMPO_TIPO] = COMPLETO;
  assert.equal((await e.pedir('POST', k + '/contrato')).body.contrato.tipo, COMPLETO);
  e.contacto().campos[CAMPO_TIPO] = CUOTAS;
  assert.equal((await e.pedir('POST', k + '/contrato')).body.contrato.tipo, CUOTAS);
  await e.pedir('POST', k + '/enviar', { datos: { ...datos, dni: '30111223' } });
  assert.equal(cuenta(e.ghl, 'Contrato generado'), 3, 'corregir el DNI rehace el contrato');
});

test('quien ya firmó no abre otro ticket con el link; si se lo abre el equipo, ese «Realizado» no cuenta como firma', async (t) => {
  const e = await levantar(t, { campos: { [CAMPO_CONTRATO]: 'Realizado' } });
  assert.equal((await e.pedir('GET', '/' + ID)).status, 404);
  assert.equal(e.store.filas.size, 0);
  const k = await e.crear();
  assert.equal((await e.pedir('POST', k + '/enviar', { datos })).body.paso, 2);
  assert.equal((await e.pedir('POST', k + '/contrato')).body.paso, 2);
});

test('si GHL rechaza se reintenta; si quedó en duda no se manda dos veces', async (t) => {
  let n = 0, error = Object.assign(new Error('429'), { response: { status: 429 } });
  const e = await levantar(t, { ghl: { enviarContrato: async () => { if (n++ === 0) throw error; return { id: 'd', link: 'https://ejemplo.com/d' }; } } });
  let k = await e.crear();
  const primero = await e.pedir('POST', k + '/enviar', { datos });
  assert.equal(primero.body.contrato.link, null);
  assert.equal(JSON.stringify(primero.body).includes('429'), false);
  assert.equal((await e.pedir('POST', k + '/contrato')).body.contrato.link, 'https://ejemplo.com/d');
  n = 0; error = new Error('timeout');
  const d = await levantar(t, { ghl: { enviarContrato: async () => { n++; throw error; } } });
  k = await d.crear();
  await d.pedir('POST', k + '/enviar', { datos });
  await d.pedir('POST', k + '/contrato');
  assert.equal(n, 1);
  n = 0; error = Object.assign(new Error('504'), { response: { status: 504 } });
  await d.pedir('POST', k + '/enviar', { datos: { ...datos, dni: '30111999' } });
  await d.pedir('POST', k + '/contrato');
  assert.equal(n, 1, 'un 5xx también queda en duda');
  assert.match([...d.store.filas.values()][0].ultimo_error, /Revisar a mano/);
});

test('si GHL no responde, el cliente ve un mensaje claro y no pierde sus datos', async (t) => {
  const e = await levantar(t, { ghl: { guardarFicha: async () => { throw new Error('ECONNRESET interno'); } } }), k = await e.crear();
  const r = await e.pedir('POST', k + '/enviar', { datos });
  assert.equal(r.status, 503);
  assert.equal(JSON.stringify(r.body).includes('ECONNRESET'), false);
  assert.equal((await e.pedir('GET', k)).body.datos.desc, 'Dos locales.');
});

test('adaptador de GHL: lee, escribe y manda la plantilla que corresponde', async () => {
  const antes = { ...process.env };
  Object.assign(process.env, { GHL_API_KEY: 'prueba', GHL_LOCATION_ID: 'loc', GHL_CONTRATO_COMPLETO_TEMPLATE_ID: 'tCompleto', GHL_CONTRATO_CUOTAS_TEMPLATE_ID: 'tCuotas', GHL_CONTRATO_USER_ID: 'u1', GHL_CONTRATO_URL: 'https://firma.ejemplo.com/{referencia}', GHL_BIENVENIDA_WORKFLOW_ID: 'w1' });
  try {
    const pedidos = [];
    const ghl = crearGhl(async (c) => {
      pedidos.push(c);
      if (c.url.endsWith('/customFields')) return { data: { customFields: [{ id: 'c1n', fieldKey: 'contact.colaborador_1_nombre' }] } };
      if (c.url.endsWith('/send')) return { data: { success: true, links: [{ entityName: 'users', recipientCategory: 'recipient', referenceId: 'no' }, { entityName: 'contacts', recipientCategory: 'recipient', referenceId: 'ref1', documentId: 'doc1' }] } };
      return { data: { contact: { locationId: 'loc', firstName: 'Martina', lastName: 'Pereyra', phone: '+5491155550142', customFields: [{ id: CAMPO_TIPO, value: CUOTAS }] } } };
    });
    const c = await ghl.leerContacto(ID);
    assert.equal(ghl.tipoContrato(c), CUOTAS);
    assert.equal(ghl.estaFirmado(c), false);
    assert.deepEqual(await ghl.guardarFicha(ID, limpiar(datos), { x: 'y' }, c), ['contact.colaborador_1_whatsapp']);
    const put = pedidos.at(-1);
    assert.equal(put.method, 'put');
    assert.equal('phone' in put.data, false, 'mismo teléfono: no se toca');
    assert.deepEqual(put.data.customFields[0], { id: 'x', field_value: 'y' });
    assert.deepEqual(await ghl.enviarContrato(ID, CUOTAS), { id: 'doc1', link: 'https://firma.ejemplo.com/ref1' });
    assert.equal(pedidos.at(-1).data.templateId, 'tCuotas');
    assert.equal(pedidos.at(-1).headers.Version, 'v3');
    assert.deepEqual(pedidos.at(-2).data.customFields, [{ id: CAMPO_CONTRATO, field_value: 'Pendiente' }]);
    delete process.env.GHL_CONTRATO_CUOTAS_TEMPLATE_ID;
    const cuantos = pedidos.length;
    await assert.rejects(ghl.enviarContrato(ID, CUOTAS), (x) => x.sinEnviar === true);
    assert.equal(pedidos.length, cuantos);
  } finally { process.env = antes; }
});

test('migración: un link abierto por cliente y sin acceso público', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated;');
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261224120000_onboarding_clientes.sql'), 'utf8');
  await db.exec(sql); await db.exec(sql);
  const nueva = (c) => db.query('insert into onboarding_clientes (token, ghlid) values ($1, $2)', [c.repeat(32), 'g1']);
  await nueva('a');
  await assert.rejects(nueva('b'), /abierto_uk/);
  await db.exec('update onboarding_clientes set firmado_at = now()');
  await nueva('b');
  await assert.rejects(db.exec('set role anon; select * from onboarding_clientes'), /permission denied/);
  await db.close();
});
