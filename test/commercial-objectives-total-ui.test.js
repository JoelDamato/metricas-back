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
  elements['co-compare'] = element();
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

const liveTotals = {
  source: 'GoHighLevel', verifiedAt: '2026-12-08T15:20:00Z', baselineCutoff: '2026-11-30T21:30:00-03:00',
  baselinePeople: 72, newPeople: 2, people: 74, sold: 14, club: 6, missingAmounts: 1,
  criteria: 'Personas del corte y nuevas con atribución explícita al Webinar 2.'
};
function launch(overrides = {}) {
  return summary({ channel: 'lanzamiento', webinar: 'webinar-2', month: '2026-11',
    event: { id: 'webinar-2', label: 'Webinar 2 · 26/11/2026' }, docTotals: null, liveTotals,
    actual: { agendas: 74, calls: 40, sales: 14, billing: 18500, attendance: 54.05, closing: 35, ticket: 1321.43, fortnightAverage: 37 },
    consultedAt: '2026-12-08T18:45:00Z', canViewLeads: false, ...overrides });
}
function comparison() {
  return { consultedAt: '2026-12-08T18:45:00Z', webinars: [
    { id: 'webinar-1', label: 'Webinar 1', agendas: 20, calls: 15, cancelled: 2, noShow: 1, pending: 0, withoutResult: 2, sales: 4, products: { MEG: 4 }, salesOverCalls: 26.7, lostOverResolved: 16.7, billing: 9500 },
    { id: 'webinar-2', label: 'Webinar 2', agendas: 74, calls: 40, cancelled: 2, noShow: 3, pending: 5, withoutResult: 24, sales: 14, products: { MEG: 8, Club: 6 }, salesOverCalls: 35, lostOverResolved: 11.1, billing: 18500, liveTotals }
  ] };
}

test('Webinar 2 muestra fuente viva, fecha real, nuevas personas y facturación parcial sin mezclar el corte histórico', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2&month=2026-12');
  await resolveSummary(app, launch());
  assert.match(app.elements['co-status'].textContent, /Datos actualizados desde GoHighLevel: 08\/12\/2026, 12:20/);
  assert.doesNotMatch(app.elements['co-status'].textContent, /15:45|Datos consultados/);
  const results = app.elements['co-results'].innerHTML;
  assert.match(results, /Personas con cita/); assert.match(results, /74 personas con cita · 14 compras \(8 MEG\/Costos Rentables \+ 6 Club\)/);
  assert.match(results, /72 personas del corte original/); assert.match(results, /2 personas nuevas con atribución al Webinar 2/);
  assert.match(results, /30\/11, 21:30/); assert.match(results, /Hay 1 venta sin monto cargado en GHL; facturación parcial/);
  assert.match(results, /puede corresponder a una compra anterior al webinar/);
  assert.doesNotMatch(results, /se cuenta desde el doc|desde el 1\/12 se cuenta igual/);
  assert.equal(app.elements['co-period'].hidden, true); assert.equal(app.elements['co-history-button'].hidden, true);
  assert.equal(new URL(app.window.location.href).searchParams.get('month'), '2026-12', 'el mes conservado no cambia el alcance del evento');
});

test('sólo Actualizar manual fuerza el resumen de lanzamiento y deduplica clics simultáneos', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2&month=2026-11');
  const initial = app.calls[0]; assert.equal(query(initial).has('refresh'), false);
  const refreshing = app.elements['co-refresh'].dispatch('click');
  const forced = app.calls.at(-1); assert.equal(query(forced).get('refresh'), '1');
  assert.equal(initial.options.signal.aborted, true);
  app.elements['co-refresh'].dispatch('click'); assert.equal(app.calls.length, 2);
  forced.resolve(launch()); await refreshing;
  initial.resolve(launch({ actual: { ...launch().actual, agendas: 999 } })); await flush();
  assert.doesNotMatch(app.elements['co-results'].innerHTML, /999/);
  assert.equal(new URL(app.window.location.href).searchParams.has('refresh'), false);
  app.elements['co-month'].value = '10';
  const changedMonth = app.elements['co-month'].dispatch('change', { refresh: true });
  assert.equal(query(app.calls.at(-1)).has('refresh'), false);
  await resolveSummary(app, launch()); await changedMonth;
  app.elements['co-webinar'].value = 'webinar-1'; app.elements['co-webinar'].dispatch('change', { refresh: true });
  assert.equal(query(app.calls.at(-1)).get('webinar'), 'webinar-1'); assert.equal(query(app.calls.at(-1)).has('refresh'), false);
  await resolveSummary(app, launch({ webinar: 'webinar-1', event: { id: 'webinar-1', label: 'Webinar 1' }, liveTotals: null }));
  app.tab('total').onclick(); await resolveSummary(app);
  const totalRefresh = app.elements['co-refresh'].dispatch('click');
  assert.equal(query(app.calls.at(-1)).has('refresh'), false); await resolveSummary(app); await totalRefresh;
});

test('comparación usa actualización GHL y advierte faltantes sin repetir el refresh forzado', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2&month=2026-11');
  await resolveSummary(app, launch({ canViewLeads: true }));
  const call = app.calls.at(-1); assert.match(call.url, /\/comparison$/); assert.equal(query(call).has('refresh'), false);
  call.resolve(comparison()); await flush();
  const content = app.elements['co-compare'].innerHTML;
  assert.match(content, /Webinar 2: GoHighLevel actualizado al 08\/12\/2026, 12:20/);
  assert.match(content, /72 del corte original y 2 nuevas/); assert.match(content, /6 Club/);
  assert.match(content, /Hay 1 venta sin monto cargado en GHL; facturación parcial/);
  assert.doesNotMatch(content, /Webinar 2: filas del doc|15:45/);
});

test('detalles y leads vivos explican personas y fuente actual sin afirmar reservas o documento congelado', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2&month=2026-11');
  await resolveSummary(app, launch({ canViewLeads: true })); app.calls.at(-1).resolve(comparison()); await flush();
  for (const stage of ['agendas', 'calls', 'sales', 'billing']) {
    const loading = app.elements['co-results'].dispatch('click', { target: { closest: () => ({ dataset: { stage } }) } });
    const call = app.calls.at(-1); assert.equal(query(call).get('stage'), stage); assert.equal(query(call).has('refresh'), false);
    call.resolve({ details: [], total: launch().actual[stage] }); await loading;
    const note = app.elements['co-detail-note'].textContent;
    assert.match(note, /GoHighLevel/); assert.doesNotMatch(note, /igual que el doc|reservas confirmadas del vivo/);
    if (['sales', 'billing'].includes(stage)) assert.match(note, /Hay 1 venta sin monto cargado en GHL; facturación parcial/);
  }
  const leads = app.elements['co-leads-button'].onclick();
  assert.equal(query(app.calls.at(-1)).has('refresh'), false);
  app.calls.at(-1).resolve({ leads: [{ name: 'Persona', closer: 'Carlos Tu', agenda: '2026-12-05', callDate: '2026-12-05', status: 'Asistió', applies: 'Aplica' }] }); await leads;
  assert.match(app.elements['co-lead-content'].innerHTML, /Una fila por persona, con el resultado actual de su cita en GoHighLevel/);
  assert.doesNotMatch(app.elements['co-lead-content'].innerHTML, /Incluye agendas que no aplican|registros de agenda del CRM|reservas confirmadas del vivo/);
});

test('respuesta tardía de comparación o detalle no revive la selección anterior después de refrescar o cambiar canal', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2&month=2026-11');
  await resolveSummary(app, launch({ canViewLeads: true })); const oldComparison = app.calls.at(-1);
  const detail = app.elements['co-results'].dispatch('click', { target: { closest: () => ({ dataset: { stage: 'agendas' } }) } }); const oldDetail = app.calls.at(-1);
  app.elements['co-refresh'].dispatch('click'); const refresh = app.calls.at(-1);
  app.tab('total').onclick(); assert.equal(refresh.options.signal.aborted, true);
  await resolveSummary(app);
  const old = comparison(); old.webinars[1].label = 'Respuesta atrasada'; oldComparison.resolve(old);
  oldDetail.resolve({ details: [{ name: 'Persona atrasada' }], total: 999 }); await detail;
  refresh.resolve(launch()); await flush();
  assert.match(app.elements['co-results'].innerHTML, /Total mensual/);
  assert.doesNotMatch(app.elements['co-compare'].innerHTML, /Respuesta atrasada/);
  assert.doesNotMatch(app.elements['co-detail-content'].innerHTML, /Persona atrasada/);
});

test('un respaldo del documento informa su corte verdadero y no la hora actual de consulta', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2');
  await resolveSummary(app, launch({ liveTotals: null, docTotals: { cutoff: '2026-11-30T21:30:00-03:00', people: 72, sold: 10, club: 5, inProgress: 38, notSold: 24, criteria: 'Criterio del documento.' } }));
  assert.match(app.elements['co-status'].textContent, /Datos del documento al corte: 30\/11\/2026, 21:30/);
  assert.doesNotMatch(app.elements['co-status'].textContent, /Datos actualizados|08\/12/);
  assert.match(app.elements['co-results'].innerHTML, /se cuenta desde el doc de agendas/);
});

test('los leads distinguen citas pendientes de las quince pasadas sin resultado y permiten filtrarlas', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2&month=2026-11');
  await resolveSummary(app, launch({ canViewLeads: true })); app.calls.at(-1).resolve(comparison()); await flush();
  const loading = app.elements['co-leads-button'].onclick();
  const lead = (name, status) => ({ name, status, closer: 'Carlos Tu', agenda: '2026-12-02', callDate: '2026-12-02', applies: 'Aplica' });
  app.calls.at(-1).resolve({ leads: [
    ...Array.from({ length: 15 }, (_, i) => lead(`Pasada ${i + 1}`, 'Sin resultado')),
    ...Array.from({ length: 3 }, (_, i) => lead(`Futura ${i + 1}`, 'Pendiente'))
  ] }); await loading;
  assert.match(app.elements['co-lead-content'].innerHTML, /Pendiente: 3 · Sin resultado: 15/);
  app.elements['co-lead-status'].value = 'Sin resultado'; app.elements['co-lead-status'].dispatch('input');
  assert.match(app.elements['co-lead-content'].innerHTML, /15 personas/);
  assert.match(app.elements['co-lead-content'].innerHTML, /Pendiente: 0 · Sin resultado: 15/);
  assert.match(app.elements['co-lead-content'].innerHTML, /Pasada 15/); assert.doesNotMatch(app.elements['co-lead-content'].innerHTML, /Futura/);
  assert.match(html, /<option>Sin resultado<\/option>/);
  assert.match(html, /sus citas y compras se actualizan desde GoHighLevel/);
  assert.match(html, /commercial-objectives\.page\.js\?v=20261209-launch-cash-1/);
});


test('cash del lanzamiento aparece en tarjeta, tabla y tarjetas móviles sin agregarse a los objetivos mensuales', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2');
  const actual = { ...launch().actual, cashCollected: 12345.67 };
  await resolveSummary(app, launch({ actual, cashAvailable: true,
    closers: [{ ...actual, closer: 'Carlos Tu' }],
    canViewStages: { ...launch().canViewStages, cashCollected: true } }));
  const content = app.elements['co-results'].innerHTML;
  assert.match(content, /co-cash-card/);
  assert.match(content, /data-stage="cashCollected"/);
  assert.match(content, /<th>Cash collected USD<\/th>/);
  assert.match(content, /<dt>Cash collected<\/dt><dd>USD 12\.345,67<\/dd>/);
  assert.match(content, /<td>USD 12\.345,67<\/td>/);
  assert.doesNotMatch(app.elements['co-fields'].innerHTML, /cashCollected/);
  for (const channel of ['evergreen', 'total']) {
    app.tab(channel).onclick(); await resolveSummary(app, summary({ channel }));
    assert.doesNotMatch(app.elements['co-results'].innerHTML, /Cash collected|co-cash-card/);
  }
});

test('cash distingue datos pendientes del cero real y conserva ventas en el lanzamiento vivo', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2');
  await resolveSummary(app, launch({ cashAvailable: false,
    actual: { ...launch().actual, cashCollected: null },
    canViewStages: { ...launch().canViewStages, cashCollected: false } }));
  let card = app.elements['co-results'].innerHTML.match(/<article class="co-card co-cash-card">([\s\S]*?)<\/article>/)[1];
  assert.match(card, /co-number">—/); assert.match(card, /pendiente de consulta/);
  assert.doesNotMatch(card, /data-stage=|USD 0/);
  assert.match(app.elements['co-results'].innerHTML, /14 compras/);
  const reload = app.elements['co-refresh'].dispatch('click');
  await resolveSummary(app, launch({ cashAvailable: true,
    actual: { ...launch().actual, cashCollected: 0 },
    canViewStages: { ...launch().canViewStages, cashCollected: false } })); await reload;
  card = app.elements['co-results'].innerHTML.match(/<article class="co-card co-cash-card">([\s\S]*?)<\/article>/)[1];
  assert.match(card, /co-number">USD 0/); assert.doesNotMatch(card, /pendiente de consulta|data-stage=/);
});

test('detalle cash usa comprobantes y acreditación, filtra cobros y no adopta la explicación de compras GHL', async () => {
  const app = page('?channel=lanzamiento&webinar=webinar-2');
  await resolveSummary(app, launch({ cashAvailable: true,
    actual: { ...launch().actual, cashCollected: 125.5 },
    canViewStages: { ...launch().canViewStages, cashCollected: true } }));
  const pending = app.elements['co-results'].dispatch('click', { target: { closest: () => ({ dataset: { stage: 'cashCollected' } }) } });
  assert.equal(query(app.calls.at(-1)).get('stage'), 'cashCollected');
  assert.equal(query(app.calls.at(-1)).get('webinar'), 'webinar-2');
  assert.match(app.elements['co-detail-title'].textContent, /^Cash collected USD/);
  app.calls.at(-1).resolve({ total: 125.5, details: [
    { name: 'Ana', closer: 'Carlos Tu', product: 'MEG', agenda: '2026-11-27', date: '2026-12-09', amount: 100 },
    { name: 'Beto', closer: 'Patricia Conti', product: 'Costos Rentables', agenda: '2026-11-28', date: '2026-12-09', amount: 25.5 }
  ] }); await pending;
  assert.equal(app.elements['co-detail-count'].textContent, '2 comprobantes · USD 125,5');
  assert.match(app.elements['co-detail-content'].innerHTML, /<th>Acreditación<\/th>/);
  assert.match(app.elements['co-detail-content'].innerHTML, /<th>Cobro neto USD<\/th>/);
  assert.match(app.elements['co-detail-note'].textContent, /cobro neto conciliado.*cuotas de todos los meses/);
  assert.doesNotMatch(app.elements['co-detail-note'].textContent, /Producto Adquirido|Club cuenta/);
  app.elements['co-detail-closer'].value = 'Patricia Conti'; app.elements['co-detail-closer'].dispatch('input');
  assert.equal(app.elements['co-detail-count'].textContent, '1 comprobante · USD 25,5');
  assert.doesNotMatch(app.elements['co-detail-content'].innerHTML, /Ana/);
  app.elements['co-detail-search'].value = 'MEG'; app.elements['co-detail-search'].dispatch('input');
  assert.match(app.elements['co-detail-content'].innerHTML, /Sin cobros para estos filtros/);
});
