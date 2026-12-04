const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/views/commercial-objectives.page.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/views/objetivos-comerciales.html'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function element() {
  const listeners = new Map(), attributes = new Map(), monthButtons = new Map();
  return {
    value: '', hidden: false, disabled: false, innerHTML: '', textContent: '', className: '', dataset: {}, options: [],
    add(option) { this.options.push(option); },
    addEventListener(name, callback) { listeners.set(name, callback); },
    dispatch(name, event = {}) { return listeners.get(name)?.(event); },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name); },
    close() { this.open = false; }, showModal() { this.open = true; }, scrollIntoView() {},
    querySelectorAll(selector) {
      if (selector !== '[data-month]') return [];
      return [...this.innerHTML.matchAll(/data-month="([^"]+)"/g)].map(([, month]) => {
        if (!monthButtons.has(month)) monthButtons.set(month, { dataset: { month } });
        return monthButtons.get(month);
      });
    }
  };
}

function page(search = '?channel=total&month=2026-11') {
  const elements = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, element()]));
  const tabs = [...html.matchAll(/<button\b[^>]*data-channel="([^"]+)"[^>]*>([^<]+)<\/button>/g)].map(([, channel, label]) => Object.assign(element(), { dataset: { channel }, textContent: label }));
  elements['co-webinar'].options = ['webinar-1', 'webinar-2', 'unassigned'].map(value => ({ value }));
  elements['co-form'].elements = Object.fromEntries(['agendas', 'calls', 'sales', 'billing', 'attendance', 'closing'].map(key => [key, element()]));
  const calls = [];
  let current = new URL('https://example.test/views/objetivos-comerciales.html' + search);
  const location = { href: current.href, search: current.search };
  const window = {
    location,
    history: { replaceState(state, title, next) { current = new URL(String(next), current); location.href = current.href; location.search = current.search; } },
    http: {
      getJson(url, options) { return request('GET', url, undefined, options); },
      postJson(url, body) { return request('POST', url, body); }
    }
  };
  function request(method, url, body, options) {
    return new Promise((resolve, reject) => calls.push({ method, url, body, options, resolve, reject }));
  }
  vm.runInNewContext(source, {
    window, document: { getElementById(id) { return elements[id] || null; }, querySelectorAll(selector) { return selector === '[data-channel]' ? tabs : []; } },
    URL, URLSearchParams, Intl, Date, AbortController,
    Option: function Option(text, value) { this.text = text; this.value = value; }
  });
  return { elements, tabs, calls, window, tab(channel) { return tabs.find(tab => tab.dataset.channel === channel); } };
}

const target = { agendas: 222, calls: 100, sales: 30, billing: 90000, attendance: 45, closing: 30, updatedAt: '2026-12-04T12:00:00Z' };
function summary(overrides = {}) {
  return {
    channel: 'total', month: '2026-11', target, legacyTarget: null, event: null,
    actual: { agendas: 148, calls: 61, sales: 12, billing: 76666.67, attendance: 41.22, closing: 19.67, ticket: 6388.89, fortnightAverage: 74 },
    closers: [], canEdit: true, canViewLeads: true,
    canViewStages: { agendas: true, calls: true, sales: true, billing: true },
    consultedAt: '2026-12-04T12:00:00Z', ...overrides
  };
}
async function resolveSummary(app, data = summary()) {
  app.calls.at(-1).resolve(data);
  await flush();
}
function query(call) { return new URL(call.url, 'https://example.test').searchParams; }

test('restaura Total mensual y su mes desde el enlace, muestra la meta propia y explica la diferencia con eventos', async () => {
  const app = page();
  assert.deepEqual(app.tabs.map(tab => tab.dataset.channel), ['evergreen', 'lanzamiento', 'total']);
  assert.equal(app.elements['co-month'].value, '11');
  assert.equal(app.elements['co-year'].value, '2026');
  assert.equal(query(app.calls[0]).get('channel'), 'total');
  assert.equal(query(app.calls[0]).get('month'), '2026-11');
  assert.equal(query(app.calls[0]).has('webinar'), false);
  await resolveSummary(app);
  assert.equal(app.tab('total').getAttribute('aria-pressed'), 'true');
  assert.equal(app.tab('evergreen').getAttribute('aria-pressed'), 'false');
  assert.equal(app.elements['co-period'].hidden, false);
  assert.equal(app.elements['co-webinar-control'].hidden, true);
  assert.equal(app.elements['co-history-button'].hidden, false);
  assert.equal(app.elements['co-edit'].hidden, false);
  const results = app.elements['co-results'].innerHTML;
  assert.match(results, /Total mensual · noviembre de 2026/);
  assert.match(results, /Evergreen \+ Lanzamiento, por mes de agenda/);
  assert.match(results, /Un evento puede incluir agendas de otros meses/);
  assert.match(results, /no se suman las metas de las otras pestañas/);
  assert.match(results, /class="co-goal">Objetivo: 222</);
  assert.match(results, /co-progress/);
  assert.match(results, /Diferencia:/);
  assert.match(results, /Ticket objetivo:/);
  assert.doesNotMatch(results, /Evergreen <strong>no incluye/);
});

test('cambiar mes, año y pestañas conserva el período mensual incluso al visitar un evento de otro mes', async () => {
  const app = page();
  await resolveSummary(app);
  app.elements['co-month'].value = '07';
  const monthLoad = app.elements['co-month'].dispatch('change');
  await resolveSummary(app, summary({ month: '2026-07' })); await monthLoad;
  app.elements['co-year'].value = '2025';
  const yearLoad = app.elements['co-year'].dispatch('change');
  await resolveSummary(app, summary({ month: '2025-07' })); await yearLoad;
  assert.equal(new URL(app.window.location.href).searchParams.get('month'), '2025-07');
  app.tab('lanzamiento').onclick();
  assert.equal(query(app.calls.at(-1)).get('webinar'), 'webinar-2');
  await resolveSummary(app, summary({ channel: 'lanzamiento', month: '2026-11', event: { label: 'Webinar 2', id: 'webinar-2' }, canViewLeads: false }));
  assert.equal(app.elements['co-period'].hidden, true);
  assert.equal(app.elements['co-history-button'].hidden, true);
  assert.equal(new URL(app.window.location.href).searchParams.get('month'), '2025-07');
  app.tab('evergreen').onclick();
  assert.equal(query(app.calls.at(-1)).get('channel'), 'evergreen');
  assert.equal(query(app.calls.at(-1)).get('month'), '2025-07');
  assert.equal(query(app.calls.at(-1)).has('webinar'), false);
  await resolveSummary(app, summary({ channel: 'evergreen', month: '2025-07' }));
  assert.match(app.elements['co-results'].innerHTML, /Evergreen <strong>no incluye Webinar/);
  app.tab('total').onclick();
  await resolveSummary(app, summary({ month: '2025-07' }));
  const restored = page(new URL(app.window.location.href).search);
  assert.equal(query(restored.calls[0]).get('month'), '2025-07');
  assert.equal(query(restored.calls[0]).get('channel'), 'total');
});

test('la comparación total muestra real y meta propios, y seleccionar un mes conserva el canal', async () => {
  const app = page(); await resolveSummary(app);
  const history = app.elements['co-history-button'].onclick();
  assert.equal(query(app.calls.at(-1)).get('year'), '2026');
  assert.equal(query(app.calls.at(-1)).get('channel'), 'total');
  assert.equal(query(app.calls.at(-1)).has('webinar'), false);
  app.calls.at(-1).resolve({ months: [summary(), summary({ month: '2026-10', target: null })] });
  await history;
  const content = app.elements['co-history-content'].innerHTML;
  assert.match(content, /metas son independientes de Evergreen y Lanzamiento/);
  assert.match(content, /<td>148 \/ 222<\/td>/);
  assert.match(content, /<td>148 \/ —<\/td>/);
  app.elements['co-history-content'].querySelectorAll('[data-month]').find(button => button.dataset.month === '2026-10').onclick();
  assert.equal(query(app.calls.at(-1)).get('month'), '2026-10');
  assert.equal(query(app.calls.at(-1)).get('channel'), 'total');
  await resolveSummary(app, summary({ month: '2026-10' }));
  assert.equal(new URL(app.window.location.href).searchParams.get('month'), '2026-10');
  assert.equal(app.elements['co-history'].hidden, true);
});

test('guardar la meta total envía channel=total y webinar=all sin cambiar metas de otros canales', async () => {
  const app = page(); await resolveSummary(app);
  app.elements['co-edit'].onclick();
  assert.equal(app.elements['co-editor-title'].textContent, 'Objetivos · Total mensual');
  assert.equal(app.elements['co-editor-description'].textContent, 'Se guardan sólo para el total de este mes. Las metas de Evergreen y Lanzamiento se conservan.');
  assert.equal(app.elements['co-example'].hidden, true);
  for (const key of ['agendas', 'calls', 'sales', 'billing', 'attendance', 'closing']) assert.equal(app.elements['co-form'].elements[key].value, target[key]);
  app.elements['co-form'].elements.agendas.value = '240';
  const saving = app.elements['co-form'].onsubmit({ preventDefault() {} });
  const post = app.calls.at(-1);
  assert.equal(post.method, 'POST');
  assert.deepEqual(JSON.parse(JSON.stringify(post.body)), { month: '2026-11', channel: 'total', webinar: 'all', agendas: 240, calls: 100, sales: 30, billing: 90000, attendance: 45, closing: 30 });
  assert.equal(app.elements['co-month'].disabled, true);
  app.tab('evergreen').onclick();
  assert.equal(app.calls.at(-1), post, 'No cambia de canal durante el guardado');
  post.resolve({ ok: true }); await flush();
  assert.equal(query(app.calls.at(-1)).get('channel'), 'total');
  await resolveSummary(app, summary({ target: { ...target, agendas: 240 } }));
  await saving;
  assert.equal(app.elements['co-month'].disabled, false);
  assert.equal(app.elements['co-status'].textContent, 'Objetivos guardados correctamente.');
  assert.equal(app.calls.filter(call => call.method === 'POST').length, 1);
});

test('sin permisos no habilita el editor ni envía objetivos; sin meta total no reutiliza otra meta', async () => {
  const app = page();
  await resolveSummary(app, summary({ canEdit: false, target: null }));
  assert.equal(app.elements['co-edit'].hidden, true);
  app.elements['co-edit'].onclick();
  await app.elements['co-form'].onsubmit({ preventDefault() {} });
  assert.equal(app.elements['co-editor'].hidden, true);
  assert.equal(app.calls.filter(call => call.method === 'POST').length, 0);
  assert.match(app.elements['co-results'].innerHTML, /Todavía no hay objetivos cargados para el total de este mes/);
  assert.match(app.elements['co-results'].innerHTML, /class="co-goal">Objetivo: —</);
});

test('las respuestas tardías del resumen y de la comparación no pisan la pestaña elegida', async () => {
  const app = page(), oldSummary = app.calls[0];
  app.tab('evergreen').onclick();
  assert.equal(oldSummary.options.signal.aborted, true);
  await resolveSummary(app, summary({ channel: 'evergreen' }));
  oldSummary.resolve(summary()); await flush();
  assert.match(app.elements['co-results'].innerHTML, /Evergreen · noviembre/);
  const historyLoad = app.elements['co-history-button'].onclick(), oldHistory = app.calls.at(-1);
  app.tab('total').onclick(); await resolveSummary(app);
  oldHistory.resolve({ months: [summary({ channel: 'evergreen', target: { ...target, agendas: 999 } })] });
  await historyLoad;
  assert.equal(app.elements['co-history'].hidden, true);
  assert.doesNotMatch(app.elements['co-history-content'].innerHTML, /999/);
  assert.match(app.elements['co-results'].innerHTML, /Total mensual · noviembre/);
});

test('acepta años válidos de enlaces y reemplaza un mes inválido por el período actual', () => {
  const oldPeriod = page('?channel=total&month=2023-04');
  assert.equal(oldPeriod.elements['co-year'].value, '2023');
  assert(oldPeriod.elements['co-year'].options.some(option => option.value === '2023'));
  assert.equal(query(oldPeriod.calls[0]).get('month'), '2023-04');
  const invalid = page('?channel=total&month=2026-13');
  assert.match(query(invalid.calls[0]).get('month'), /^20\d{2}-(0[1-9]|1[0-2])$/);
  assert.notEqual(new URL(invalid.window.location.href).searchParams.get('month'), '2026-13');
});
