const test = require('node:test');
const assert = require('node:assert/strict');

const authService = require('../modules/auth/service');
const { metricasApiGuard } = require('../modules/auth/middleware');
const access = require('../modules/auth/access');

const trainingConfig = {
  useCustomAccess: true,
  homePath: '/views/entrenamiento.html',
  allowedPages: ['entrenamiento.html', 'guion-meg.html', 'grabaciones.html'],
  allowedResources: [],
  allowedFeatures: { views: ['GET'] }
};
const trainingSetters = [
  { email: 'va.carolgaray@gmail.com', nombre: 'Carol Garay' },
  { email: 'tomasmortola123@gmail.com', nombre: 'Tomás Mórtola' },
  { email: 'solizeugenia@gmail.com', nombre: 'María Eugenia Soliz' }
].map(user => ({ ...user, role: 'comercial', access_config: trainingConfig }));

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test('la API de carga de comprobantes exige el mismo acceso que la pantalla', async (t) => {
  const deniedUser = {
    email: 'sin-acceso@example.com',
    role: 'sin_acceso'
  };
  t.mock.method(authService, 'getActiveUserByEmail', async () => deniedUser);

  const req = {
    path: '/comprobantes-loader/venta-relacionada',
    method: 'GET',
    authUser: deniedUser
  };
  const res = responseRecorder();
  let nextCalled = false;

  await metricasApiGuard(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body?.message, 'Sin permiso para cargar comprobantes');
});

test('un vendedor con acceso a la pantalla puede usar la API de comprobantes', async (t) => {
  const seller = {
    email: 'vendedor@example.com',
    role: 'comercial'
  };
  t.mock.method(authService, 'getActiveUserByEmail', async () => seller);

  const req = {
    path: '/comprobantes-loader',
    method: 'POST',
    authUser: seller
  };
  const res = responseRecorder();
  let nextCalled = false;

  await metricasApiGuard(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, null);
});

test('la conciliación completa queda restringida a usuarios de Administración', async (t) => {
  const seller = {
    email: 'vendedor@example.com',
    role: 'comercial'
  };
  t.mock.method(authService, 'getActiveUserByEmail', async () => seller);

  const req = {
    path: '/comprobantes-reconciliation',
    method: 'GET',
    authUser: seller
  };
  const res = responseRecorder();
  let nextCalled = false;

  await metricasApiGuard(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body?.message, 'Sin permiso para Administración');
});

test('un usuario de Administración puede listar y cambiar conciliaciones', async (t) => {
  const admin = {
    email: 'matirandazzo@gmail.com',
    role: 'total'
  };
  t.mock.method(authService, 'getActiveUserByEmail', async () => admin);

  for (const req of [
    { path: '/comprobantes-reconciliation', method: 'GET', authUser: admin },
    { path: `/comprobantes-reconciliation/${'49f48251-7a95-800d-9168-fefc4ff0ff16'}`, method: 'PATCH', authUser: admin }
  ]) {
    const res = responseRecorder();
    let nextCalled = false;
    await metricasApiGuard(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(res.statusCode, 200);
  }
});

test('todos los usuarios con rol pueden cargar y ver comprobantes, también marketing y overrides', () => {
  const access = require('../modules/auth/access');
  const users = [
    { email: 'juanma@romsconsultora.com', role: 'comercial' },
    { email: 'iascinahuel@gmail.com', role: 'comercial' },
    { email: 'otro@example.com', role: 'csm', access_config: { useCustomAccess: true, allowedPages: ['dashboard.html'] } },
    { email: 'admin@example.com', role: 'total' }
  ];
  for (const user of users) {
    assert.equal(access.canAccessPageForUser(user, 'carga-comprobantes.html'), true, user.email);
    assert.equal(access.canAccessPageForUser(user, 'mis-comprobantes.html'), true, user.email);
  }
  assert.equal(access.canAccessPageForUser({ email: 'x@example.com', role: 'sin_acceso' }, 'carga-comprobantes.html'), false);
});

test('los setters conservan capacitación y reciben sólo carga y comprobantes propios', () => {
  for (const user of trainingSetters) {
    const permissions = access.getUserPermissions(user);
    for (const page of [...trainingConfig.allowedPages, 'carga-comprobantes.html', 'mis-comprobantes.html']) {
      assert.equal(access.canAccessPageForUser(user, page), true, `${user.nombre}: ${page}`);
      assert.ok(permissions.allowedPages.includes(page), `${user.nombre}: menú ${page}`);
    }
    for (const page of ['dashboard.html', 'comprobantes.html', 'comprobantes-config.html', 'conciliacion.html', 'admin-usuarios.html']) {
      assert.equal(access.canAccessPageForUser(user, page), false, `${user.nombre}: ${page}`);
    }
    assert.deepEqual(permissions.allowedResources, []);
  }
  const trainee = { ...trainingSetters[0], email: 'alumno@example.com', nombre: 'Alumno' };
  assert.equal(access.canAccessPageForUser(trainee, 'carga-comprobantes.html'), false);
  assert.equal(access.canAccessPageForUser({ ...trainingSetters[0], role: 'sin_acceso' }, 'carga-comprobantes.html'), false);
});

test('el setter con perfil de capacitación puede completar el flujo de carga por API', async t => {
  const setter = trainingSetters[0];
  t.mock.method(authService, 'getActiveUserByEmail', async () => setter);
  for (const [path, method, allowed] of [
    ['/comprobantes-loader/bootstrap', 'GET', true],
    ['/comprobantes-loader/cliente', 'GET', true],
    ['/comprobantes-loader/venta-relacionada', 'GET', true],
    ['/comprobantes-direct/preview', 'POST', true],
    ['/comprobantes-loader', 'POST', true],
    ['/comprobantes-loader/mine', 'GET', true],
    ['/comprobantes-loader/receipt-id/files', 'GET', true],
    ['/comprobantes-loader/receipt-id/editable', 'GET', true],
    ['/comprobantes-loader/receipt-id', 'PATCH', true],
    ['/comprobantes-loader-other', 'POST', false],
    ['/comprobantes-direct/preview-other', 'POST', false],
    ['/comprobantes-direct/config', 'GET', false],
    ['/comprobantes-reconciliation', 'GET', false],
    ['/comprobantes-reconciliation/receipt-id', 'PATCH', false],
    ['/views/comprobantes', 'GET', false]
  ]) {
    const res = responseRecorder();
    let passed = false;
    await metricasApiGuard({ path, method, authUser: setter }, res, error => {
      if (error) throw error;
      passed = true;
    });
    assert.equal(passed, allowed, `${method} ${path}`);
    assert.equal(res.statusCode, allowed ? 200 : 403, path);
  }
});
