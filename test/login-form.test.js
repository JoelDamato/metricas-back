const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/auth/login.page.js'), 'utf8');
const htmlPath = path.join(__dirname, '../public/metricas-v2/login.html');
const LOGIN_PATH = '/api/metricas/auth/login';
const SESSION_PATH = '/api/metricas/auth/session';
const WELCOME_KEY = 'metricas-play-login-welcome';

function makeElement(initial = {}) {
  const attributes = new Map();
  const listeners = new Map();
  const classes = new Set();
  return {
    textContent: '',
    value: '',
    disabled: false,
    dataset: {},
    ...initial,
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); },
    addEventListener(type, callback) { listeners.set(type, callback); },
    dispatch(type) {
      const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      assert.ok(listeners.has(type), `Se registró el evento ${type}`);
      return { event, completion: listeners.get(type)(event) };
    },
    focus() { this.focused = true; },
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, force) {
        const enabled = force ?? !classes.has(name);
        if (enabled) classes.add(name);
        else classes.delete(name);
        return enabled;
      }
    }
  };
}

function makeLogin({ storageBlocked = false } = {}) {
  const elements = {
    loginForm: makeElement(),
    email: makeElement({ value: 'persona@example.test', type: 'email' }),
    password: makeElement({ value: 'clave-de-prueba', type: 'password' }),
    authStatus: makeElement(),
    loginSubmit: makeElement(),
    loginSubmitLabel: makeElement({ textContent: 'Ingresar' }),
    togglePassword: makeElement()
  };
  elements.togglePassword.setAttribute('aria-pressed', 'false');
  elements.togglePassword.setAttribute('aria-label', 'Mostrar contraseña');
  const requests = [];
  const storageWrites = [];
  const window = { location: { href: '/login.html', pathname: '/login.html' } };
  function request(method, url, payload) {
    return new Promise((resolve, reject) => requests.push({ method, url, payload, resolve, reject }));
  }
  window.http = {
    getJson(url) { return request('GET', url); },
    postJson(url, payload) { return request('POST', url, payload); }
  };
  const sessionStorage = {
    setItem(key, value) {
      storageWrites.push({ key, value });
      if (storageBlocked) throw new Error('El navegador bloqueó sessionStorage');
    }
  };
  vm.runInNewContext(script, {
    window,
    document: { getElementById(id) { return elements[id] ?? null; } },
    sessionStorage
  });
  return { elements, requests, storageWrites, window };
}

async function allowAnonymous(login) {
  assert.equal(login.requests[0].method, 'GET');
  assert.equal(login.requests[0].url, SESSION_PATH);
  login.requests[0].reject(new Error('Sesión no iniciada'));
  await new Promise(resolve => setImmediate(resolve));
}

const destinations = [
  { name: 'el dashboard por defecto', permissions: {}, path: '/dashboard.html' },
  { name: 'Marketing para acceso exclusivo', permissions: { onlyMarketingAccess: true }, path: '/views/marketing.html' },
  {
    name: 'el homePath explícito antes que Marketing',
    permissions: { homePath: '/views/entrenamiento.html', onlyMarketingAccess: true },
    path: '/views/entrenamiento.html'
  }
];

for (const destination of destinations) {
  test(`una sesión existente redirige a ${destination.name} sin repetir la bienvenida`, async () => {
    const login = makeLogin();
    assert.equal(login.requests[0].url, SESSION_PATH);
    login.requests[0].resolve({ user: { permissions: destination.permissions } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(login.window.location.href, destination.path);
    assert.equal(login.storageWrites.length, 0);
    assert.equal(login.requests.length, 1);
  });

  test(`un ingreso correcto redirige a ${destination.name} y habilita la bienvenida`, async () => {
    const login = makeLogin();
    await allowAnonymous(login);
    const submission = login.elements.loginForm.dispatch('submit');
    assert.equal(submission.event.defaultPrevented, true);
    assert.equal(login.requests[1].method, 'POST');
    assert.equal(login.requests[1].url, LOGIN_PATH);
    assert.equal(login.requests[1].payload.email, 'persona@example.test');
    assert.equal(login.requests[1].payload.password, 'clave-de-prueba');
    assert.equal(login.elements.loginSubmit.disabled, true);
    assert.equal(login.elements.loginForm.getAttribute('aria-busy'), 'true');
    assert.match(login.elements.loginSubmitLabel.textContent, /Ingresando/i);
    login.requests[1].resolve({ user: { permissions: destination.permissions } });
    await submission.completion;
    assert.equal(login.window.location.href, destination.path);
    assert.deepEqual(login.storageWrites, [{ key: WELCOME_KEY, value: '1' }]);
  });
}

test('una sesión ausente deja el formulario disponible para ingresar', async () => {
  const login = makeLogin();
  await allowAnonymous(login);
  assert.equal(login.window.location.href, '/login.html');
  assert.equal(login.elements.loginSubmit.disabled, false);
  assert.equal(login.elements.authStatus.textContent, '');
  assert.equal(login.storageWrites.length, 0);
});

test('evita solicitudes duplicadas y permite reintentar después de credenciales inválidas', async () => {
  const login = makeLogin();
  await allowAnonymous(login);
  const first = login.elements.loginForm.dispatch('submit');
  const duplicate = login.elements.loginForm.dispatch('submit');
  await duplicate.completion;
  assert.equal(login.requests.length, 2);
  assert.equal(duplicate.event.defaultPrevented, true);
  login.requests[1].reject(new Error('Credenciales inválidas'));
  await first.completion;

  assert.equal(login.window.location.href, '/login.html');
  assert.equal(login.elements.loginSubmit.disabled, false);
  assert.notEqual(login.elements.loginForm.getAttribute('aria-busy'), 'true');
  assert.equal(login.elements.loginSubmitLabel.textContent, 'Ingresar');
  assert.match(login.elements.authStatus.textContent, /Credenciales inválidas/);
  assert.equal(login.elements.email.value, 'persona@example.test');
  assert.equal(login.elements.password.value, 'clave-de-prueba');
  assert.equal(login.storageWrites.length, 0);

  login.elements.password.value = 'clave-corregida';
  const retry = login.elements.loginForm.dispatch('submit');
  assert.equal(login.requests.length, 3);
  assert.equal(login.requests[2].payload.password, 'clave-corregida');
  assert.equal(login.elements.loginSubmit.disabled, true);
  assert.doesNotMatch(login.elements.authStatus.textContent, /Credenciales inválidas/);
  login.requests[2].resolve({ user: {} });
  await retry.completion;
  assert.equal(login.window.location.href, '/dashboard.html');
  assert.deepEqual(login.storageWrites, [{ key: WELCOME_KEY, value: '1' }]);
});

test('un error de conexión libera el formulario y muestra el error', async () => {
  const login = makeLogin();
  await allowAnonymous(login);
  const submission = login.elements.loginForm.dispatch('submit');
  login.requests[1].reject(new Error('No se pudo conectar al servidor'));
  await submission.completion;
  assert.equal(login.elements.loginSubmit.disabled, false);
  assert.notEqual(login.elements.loginForm.getAttribute('aria-busy'), 'true');
  assert.match(login.elements.authStatus.textContent, /No se pudo conectar al servidor/);
  assert.equal(login.window.location.href, '/login.html');
});

test('mostrar y ocultar contraseña conserva el valor y no envía el formulario', async () => {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const button = html.match(/<button\b[^>]*\bid="togglePassword"[^>]*>/);
  assert.ok(button, 'El control de visibilidad es un botón');
  assert.match(button[0], /\btype="button"/);
  const login = makeLogin();
  await allowAnonymous(login);
  await login.elements.togglePassword.dispatch('click').completion;
  assert.equal(login.elements.password.type, 'text');
  assert.equal(login.elements.togglePassword.getAttribute('aria-pressed'), 'true');
  assert.match(login.elements.togglePassword.getAttribute('aria-label'), /Ocultar contraseña/i);
  assert.equal(login.elements.password.value, 'clave-de-prueba');
  assert.equal(login.requests.length, 1);
  await login.elements.togglePassword.dispatch('click').completion;
  assert.equal(login.elements.password.type, 'password');
  assert.equal(login.elements.togglePassword.getAttribute('aria-pressed'), 'false');
  assert.match(login.elements.togglePassword.getAttribute('aria-label'), /Mostrar contraseña/i);
  assert.equal(login.elements.password.value, 'clave-de-prueba');
  assert.equal(login.requests.length, 1);
});

test('el almacenamiento bloqueado no impide redirigir después de autenticarse', async () => {
  const login = makeLogin({ storageBlocked: true });
  await allowAnonymous(login);
  const submission = login.elements.loginForm.dispatch('submit');
  login.requests[1].resolve({ user: { permissions: { homePath: '/views/entrenamiento.html' } } });
  await submission.completion;
  assert.equal(login.window.location.href, '/views/entrenamiento.html');
  assert.deepEqual(login.storageWrites, [{ key: WELCOME_KEY, value: '1' }]);
  assert.doesNotMatch(login.elements.authStatus.textContent, /bloqueó sessionStorage/);
});
