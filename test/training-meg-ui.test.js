const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('public/metricas-v2/js/views/evaluacion-meg.page.js', 'utf8');
const html = fs.readFileSync('public/metricas-v2/views/evaluacion-meg.html', 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const questions = [
  { id: 'q1', prompt: 'Pregunta uno', section: 'Sección', required: true, allowText: false, options: [{ id: 'a', label: 'Primera' }, { id: 'b', label: 'Segunda' }] },
  { id: 'q2', prompt: 'Pregunta dos', required: true, allowText: true, textRequired: false, textRequiredOptions: ['d'], textLabel: 'Justificá', options: [{ id: 'a', label: 'Opción A' }, { id: 'd', label: 'Ninguna de las anteriores' }] }
];
function active(overrides = {}) {
  return { ok: true, status: 'in_progress', attemptId: 'attempt1', startedAt: '2026-12-04T12:00:00Z', deadlineAt: '2026-12-04T12:30:00Z', serverNow: '2026-12-04T12:00:00Z', revision: 0, questions, answers: {}, ...overrides };
}
function closed(status = 'submitted') { return { ok: true, status, attemptId: 'attempt1', submittedAt: '2026-12-04T12:30:00Z', serverNow: '2026-12-04T12:30:00Z', revision: 3 }; }
function page() {
  const elements = {}, timers = new Map(), intervals = [], calls = [], windowEvents = new Map(), documentEvents = new Map();
  let mono = 0, sequence = 0, localNow = 1;
  function element(id) {
    const events = new Map(); let markup = '';
    const el = { hidden: false, disabled: false, required: false, textContent: '', value: '', dataset: {}, open: false,
      addEventListener(name, listener) { events.set(name, listener); },
      dispatch(name, event = {}) { return events.get(name)?.({ type: name, preventDefault() {}, ...event }); },
      classList: { toggle() {} }, scrollIntoView() {}, focus() {}, showModal() { this.open = true; }, close() { this.open = false; },
      querySelectorAll(selector) { return selector === 'fieldset' ? Object.entries(elements).filter(([key]) => key.startsWith('meg-question-q')).map(([, value]) => value) : []; },
      querySelector() { return { focus() {} }; },
      get innerHTML() { return markup; }, set innerHTML(value) {
        markup = value;
        for (const [, child] of value.matchAll(/id="(meg-(?:question|text)-[^"]+)"/g)) if (!elements[child]) elements[child] = element(child);
        for (const [, child, content] of value.matchAll(/<textarea id="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)) elements[child].value = content;
      }
    };
    return el;
  }
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) elements[id] = element(id);
  const schedule = (callback, delay) => { const id = ++sequence; timers.set(id, { callback, at: mono + delay }); return id; };
  const window = { addEventListener(name, callback) { windowEvents.set(name, callback); } };
  const document = { visibilityState: 'visible', getElementById(id) { return elements[id] || null; }, addEventListener(name, callback) { documentEvents.set(name, callback); } };
  class FakeDate extends Date { static now() { return localNow; } }
  vm.runInNewContext(source, {
    window, document, Date: FakeDate, performance: { now: () => mono }, AbortController,
    setTimeout: schedule, clearTimeout: id => timers.delete(id), setInterval: callback => intervals.push(callback),
    localStorage: { setItem() { assert.fail('No se deben persistir respuestas en localStorage'); }, getItem() { assert.fail('No se deben leer respuestas de localStorage'); } },
    fetch(url, options) { return new Promise((resolve, reject) => calls.push({ url, options, payload: options.body ? JSON.parse(options.body) : null, resolve, reject })); }
  });
  return {
    elements, calls, window, document,
    async reply(index, data, status = 200) { calls[index].resolve({ ok: status < 400, status, json: async () => data }); await flush(); },
    async fail(index) { calls[index].reject(new Error('offline')); await flush(); },
    async advance(ms) {
      mono += ms;
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= mono);
      for (const [id, timer] of due) if (timers.delete(id)) timer.callback();
      intervals.forEach(callback => callback()); await flush();
    },
    setClock(value) { localNow = value; },
    choose(id, value) { elements['meg-questions'].dispatch('change', { target: { dataset: { question: id }, type: 'radio', value } }); },
    write(id, value) {
      if (elements[`meg-text-${id}`]) elements[`meg-text-${id}`].value = value;
      elements['meg-questions'].dispatch('input', { target: { dataset: { question: id, answerText: 'true' }, type: 'textarea', value } });
    },
    event(name, event = {}) { return windowEvents.get(name)?.(event); },
    visibility() { return documentEvents.get('visibilitychange')?.(); }
  };
}

test('abrir sólo consulta; inicio explícito es único y reanudar usa el plazo del servidor', async () => {
  const app = page();
  assert.equal(app.calls.length, 1); assert.equal(app.calls[0].options.method, 'GET');
  await app.reply(0, { ok: true, status: 'not_started', durationSeconds: 1200 });
  assert.equal(app.elements['meg-intro'].hidden, false);
  assert.equal(app.elements['meg-duration'].textContent, '20 minutos');
  assert.equal(app.elements['meg-start'].textContent, 'Empezar evaluación · 20 minutos');
  app.elements['meg-start'].dispatch('click'); app.elements['meg-start'].dispatch('click');
  assert.equal(app.calls.length, 2); assert.match(app.calls[1].url, /\/start$/);
  await app.reply(1, active({ deadlineAt: '2026-12-04T12:20:00Z' }));
  assert.equal(app.elements['meg-timer'].textContent, '20:00');
  app.setClock(9999999999999); await app.advance(1000);
  assert.equal(app.elements['meg-timer'].textContent, '19:59');
  assert.match(html, /Podés consultar tus apuntes/); assert.match(html, /1 intento/);
  assert.doesNotMatch(html, /30 minutos|30:00/);
  const campus = fs.readFileSync('public/metricas-v2/views/entrenamiento.html', 'utf8');
  assert.match(campus, /Tenés 20 minutos y un único intento/);
});

test('intento anterior de treinta minutos conserva su deadline y no se recorta al nuevo límite', async () => {
  const app = page(); await app.reply(0, active({ answers: { q1: { option: 'b' } } }));
  assert.equal(app.elements['meg-timer'].textContent, '30:00');
  assert.equal(app.elements['meg-intro'].hidden, true); assert.equal(app.calls.length, 1);
  await app.advance(61000); assert.equal(app.elements['meg-timer'].textContent, '28:59');
  app.event('pageshow', { persisted: true });
  await app.reply(1, active({ serverNow: '2026-12-04T12:02:00Z', answers: { q1: { option: 'b' } } }));
  assert.equal(app.elements['meg-timer'].textContent, '28:00');
  assert.match(app.elements['meg-questions'].innerHTML, /value="b" checked/);
  assert(app.calls.every(call => call.options.method === 'GET'));
});

test('aviso previo usa durationSeconds validado del servidor sin modificar el reloj del intento', async () => {
  for (const [durationSeconds, expected] of [[1800, '30 minutos'], [1200, '20 minutos'], [60, '1 minuto'], [null, '20 minutos'], [-1200, '20 minutos'], ['1800', '20 minutos'], [1200.5, '20 minutos']]) {
    const app = page(); await app.reply(0, { ok: true, status: 'not_started', durationSeconds });
    assert.equal(app.elements['meg-duration'].textContent, expected);
    assert.equal(app.elements['meg-start'].textContent, `Empezar evaluación · ${expected}`);
  }
});

test('autoguardado serializa snapshots y envío espera los cambios más recientes y exige confirmación', async () => {
  const app = page(); await app.reply(0, active());
  app.choose('q1', 'a'); await app.advance(600);
  assert.equal(app.calls[1].payload.revision, 0);
  app.choose('q1', 'b'); app.choose('q2', 'a'); app.write('q2', 'Mi explicación');
  app.elements['meg-form'].dispatch('submit');
  assert.equal(app.elements['meg-confirm'].open, true);
  app.elements['meg-cancel'].dispatch('click'); assert.equal(app.calls.length, 2);
  app.elements['meg-form'].dispatch('submit'); app.elements['meg-confirm-submit'].dispatch('click');
  assert.equal(app.calls.length, 2, 'no envía ni guarda concurrentemente');
  await app.reply(1, active({ revision: 1, answers: { q1: { option: 'a' } } }));
  assert.equal(app.calls[2].payload.revision, 1); assert.equal(app.calls[2].payload.answers.q1.option, 'b');
  assert.equal(app.calls[2].payload.answers.q2.text, 'Mi explicación');
  await app.reply(2, active({ revision: 2, answers: app.calls[2].payload.answers }));
  assert.match(app.calls[3].url, /\/submit$/); assert.equal(app.calls[3].payload.confirmed, true); assert.equal(app.calls[3].payload.revision, 2);
  await app.reply(3, closed());
  assert.equal(app.elements['meg-receipt'].hidden, false); assert.equal(app.elements['meg-questions'].innerHTML, '');
  assert.doesNotMatch(app.elements['meg-receipt-message'].textContent, /Mi explicación|correcta|nota/);
  app.event('online'); app.event('pageshow', { persisted: true }); await app.advance(30000);
  assert.equal(app.calls.length, 4, 'terminal no guarda ni vuelve a cargar respuestas');
});

test('el texto condicional impide confirmar sólo al elegir Ninguna y respeta el límite del servidor', async () => {
  const app = page(); await app.reply(0, active()); app.choose('q1', 'a'); app.choose('q2', 'd');
  app.elements['meg-form'].dispatch('submit');
  assert.equal(app.elements['meg-confirm'].open, false); assert.match(app.elements['meg-form-error'].textContent, /una pregunta/);
  assert.match(app.elements['meg-questions'].innerHTML, /maxlength="4000"/);
});

test('el contrato genérico conserva textRequired cuando falta la lista, y una lista explícita tiene prioridad', async () => {
  const generic = { ...questions[1], textRequired: true }; delete generic.textRequiredOptions;
  for (const [question, expectedRequired] of [[generic, true], [{ ...generic, textRequiredOptions: [] }, false]]) {
    const app = page(); await app.reply(0, active({ questions: [questions[0], question] }));
    app.choose('q1', 'a'); app.choose('q2', 'a'); app.elements['meg-form'].dispatch('submit');
    assert.equal(app.elements['meg-text-q2'].required, expectedRequired);
    assert.equal(app.elements['meg-text-requirement-q2'].textContent, expectedRequired ? ' · Obligatorio' : ' · Opcional');
    assert.equal(app.elements['meg-confirm'].open, !expectedRequired);
  }
});

function fullQuestions() {
  return Array.from({ length: 20 }, (_, index) => {
    const number = index + 1, conditional = [7, 16, 20].includes(number);
    return { id: `q${number}`, prompt: `Pregunta ${number}`, required: true,
      allowText: number === 6 || conditional, textRequired: false, textRequiredOptions: conditional ? ['d'] : [],
      options: [{ id: 'a', label: 'Opción A' }, ...(conditional || number === 19 ? [{ id: 'd', label: 'Ninguna de las anteriores' }] : [])] };
  });
}

test('las veinte opciones contestadas sin Ninguna permiten enviar con todos los textos vacíos', async () => {
  const catalog = fullQuestions(), saved = Object.fromEntries(catalog.map(q => [q.id, { option: 'a', text: '' }]));
  const app = page(); await app.reply(0, active({ questions: catalog, answers: saved, revision: 6 }));
  for (const id of ['q6', 'q7', 'q16', 'q20']) {
    assert.equal(app.elements[`meg-text-${id}`].required, false, id);
    assert.equal(app.elements[`meg-text-requirement-${id}`].textContent, ' · Opcional', id);
  }
  app.elements['meg-form'].dispatch('submit'); assert.equal(app.elements['meg-confirm'].open, true);
  app.elements['meg-confirm-submit'].dispatch('click'); await flush();
  assert.match(app.calls[1].url, /\/submit$/); assert.equal(app.calls[1].payload.revision, 6);
  assert(Object.values(app.calls[1].payload.answers).every(answer => answer.text === ''));
  await app.reply(1, closed()); assert.equal(app.elements['meg-receipt'].hidden, false);
  assert.match(html, /sólo es obligatorio escribir si elegís «Ninguna de las anteriores»/);
  assert.match(html, /evaluacion-meg\.page\.js\?v=20261204-meg-20-minutes-3/);
});

test('Ninguna exige el texto de su propia pregunta 7, 16 o 20; q6 sigue opcional y q19 no agrega texto', async () => {
  const catalog = fullQuestions(), saved = Object.fromEntries(catalog.map(q => [q.id, { option: 'a', text: '' }]));
  const app = page(); await app.reply(0, active({ questions: catalog, answers: saved }));
  app.choose('q19', 'd'); assert.equal(app.elements['meg-text-q19'], undefined);
  app.elements['meg-form'].dispatch('submit'); assert.equal(app.elements['meg-confirm'].open, true);
  app.elements['meg-cancel'].dispatch('click');
  for (const id of ['q7', 'q16', 'q20']) {
    app.choose(id, 'd');
    assert.equal(app.elements[`meg-text-${id}`].required, true);
    assert.match(app.elements[`meg-text-requirement-${id}`].textContent, /Obligatorio porque elegiste/);
    assert.equal(app.elements['meg-text-q6'].required, false);
    app.write('q6', 'Este texto opcional no reemplaza la respuesta de otra pregunta');
    app.write(id, '   '); app.elements['meg-form'].dispatch('submit');
    assert.equal(app.elements['meg-confirm'].open, false, id); assert.match(app.elements['meg-form-error'].textContent, /una pregunta/);
    app.write(id, 'Mi alternativa'); app.elements['meg-form'].dispatch('submit');
    assert.equal(app.elements['meg-confirm'].open, true, id); app.elements['meg-cancel'].dispatch('click');
    app.choose(id, 'a'); app.write(id, '');
  }
});

test('cambiar entre Ninguna y otra opción actualiza required y etiqueta sin recrear ni perder el texto escrito', async () => {
  const catalog = fullQuestions(), saved = Object.fromEntries(catalog.map(q => [q.id, { option: 'a' }]));
  const app = page(); await app.reply(0, active({ questions: catalog, answers: saved }));
  const input = app.elements['meg-text-q7'];
  app.choose('q7', 'd'); app.write('q7', 'Texto que debe conservarse');
  assert.equal(input.required, true);
  app.choose('q7', 'a');
  assert.equal(app.elements['meg-text-q7'], input); assert.equal(input.value, 'Texto que debe conservarse');
  assert.equal(input.required, false); assert.equal(app.elements['meg-text-requirement-q7'].textContent, ' · Opcional');
  app.choose('q7', 'd');
  assert.equal(input.required, true); assert.equal(input.value, 'Texto que debe conservarse');
  app.elements['meg-form'].dispatch('submit'); assert.equal(app.elements['meg-confirm'].open, true);
  await app.advance(600);
  assert.equal(app.calls[1].payload.answers.q7.text, 'Texto que debe conservarse'); assert.equal(app.calls[1].payload.answers.q7.option, 'd');
});

test('fallo de red conserva borrador; una respuesta perdida se reconoce sin pisar cambios posteriores', async () => {
  const app = page(); await app.reply(0, active()); app.choose('q1', 'a'); await app.advance(600);
  await app.fail(1); assert.match(app.elements['meg-save-status'].textContent, /sin guardar/);
  app.event('online'); assert.equal(app.calls[2].payload.revision, 0);
  app.choose('q1', 'b');
  await app.reply(2, { ...active({ revision: 1, answers: { q1: { option: 'a' } } }), ok: false, code: 'REVISION_CONFLICT' }, 409);
  assert.equal(app.elements['meg-conflict'].hidden, true); assert.equal(app.calls[3].payload.revision, 1); assert.equal(app.calls[3].payload.answers.q1.option, 'b');
  await app.reply(3, active({ revision: 2, answers: { q1: { option: 'b' } } }));
  assert.equal(app.elements['meg-save-status'].textContent, 'Respuestas guardadas.');
});

test('un cambio diferente en otra pestaña pausa y sólo reemplaza el borrador al elegir cargar guardadas', async () => {
  const app = page(); await app.reply(0, active()); app.choose('q1', 'a'); await app.advance(600);
  await app.reply(1, { ...active({ revision: 2, answers: { q1: { option: 'b' } } }), ok: false, code: 'REVISION_CONFLICT' }, 409);
  assert.equal(app.elements['meg-conflict'].hidden, false); assert.equal(app.elements['meg-submit'].disabled, true);
  app.choose('q2', 'a'); await app.advance(10000); assert.equal(app.calls.length, 2);
  app.elements['meg-reload-state'].dispatch('click'); assert.match(app.calls[2].url, /\/status$/);
  await app.reply(2, active({ revision: 2, answers: { q1: { option: 'b' } } }));
  assert.equal(app.elements['meg-conflict'].hidden, true);
  assert.match(app.elements['meg-questions'].innerHTML, /value="b" checked/);
});

test('al vencer elimina el contenido y sólo consulta estado, sin mandar los cambios pendientes fuera de plazo', async () => {
  const app = page(); await app.reply(0, active({ deadlineAt: '2026-12-04T12:00:01Z' }));
  await app.advance(600); app.choose('q1', 'a'); await app.advance(400);
  assert.equal(app.elements['meg-active'].hidden, true); assert.equal(app.elements['meg-questions'].innerHTML, '');
  await app.advance(1); assert.equal(app.calls.length, 2); assert.equal(app.calls[1].options.method, 'GET');
  await app.reply(1, closed('expired')); await app.advance(10000);
  assert.equal(app.calls.length, 2); assert.match(app.elements['meg-receipt-title'].textContent, /Tiempo cumplido/);
});

test('BFCache revalida conservando borrador con la misma revisión y evita edición si falla consultar el reloj', async () => {
  const app = page(); await app.reply(0, active()); app.choose('q1', 'b');
  app.event('pageshow', { persisted: true }); assert.match(app.calls[1].url, /\/status$/);
  await app.reply(1, active({ serverNow: '2026-12-04T12:05:00Z' }));
  await app.advance(600); assert.equal(app.calls[2].payload.answers.q1.option, 'b');
  await app.reply(2, active({ revision: 1, answers: { q1: { option: 'b' } }, serverNow: '2026-12-04T12:05:01Z' }));
  app.visibility(); await app.fail(3); assert.equal(app.elements['meg-submit'].disabled, true);
  assert.match(app.elements['meg-status'].textContent, /pausada/);
  app.event('online'); await app.reply(4, closed());
  assert.equal(app.elements['meg-questions'].innerHTML, '');
});

test('no confirma éxito ante envío ambiguo; consulta y conserva cierre definitivo si ya se guardó', async () => {
  const saved = { q1: { option: 'a' }, q2: { option: 'a', text: 'Texto' } };
  const app = page(); await app.reply(0, active({ answers: saved, revision: 2 }));
  app.elements['meg-form'].dispatch('submit'); app.elements['meg-confirm-submit'].dispatch('click'); await flush();
  assert.match(app.calls[1].url, /\/submit$/); await app.fail(1);
  assert.match(app.calls[2].url, /\/status$/); assert.equal(app.elements['meg-submit'].disabled, true);
  await app.reply(2, closed()); assert.equal(app.elements['meg-receipt'].hidden, false); assert.equal(app.elements['meg-questions'].innerHTML, '');
});

test('online no intercala lecturas de estado durante inicio o envío y un estado pendiente bloquea la confirmación', async () => {
  const app = page(); await app.reply(0, { ok: true, status: 'not_started' });
  app.elements['meg-start'].dispatch('click'); app.event('online');
  assert.equal(app.calls.length, 2, 'inicio en curso no admite GET not_started tardío');
  const filled = { q1: { option: 'a' }, q2: { option: 'a', text: 'Texto' } };
  await app.reply(1, active({ answers: filled, revision: 2 }));
  app.elements['meg-form'].dispatch('submit'); app.event('online');
  assert.equal(app.calls[2].options.method, 'GET');
  app.elements['meg-confirm-submit'].dispatch('click'); await flush();
  assert.equal(app.calls.length, 3, 'no confirma mientras la lectura puede traer otra revisión');
  await app.reply(2, active({ answers: filled, revision: 2 }));
  app.elements['meg-confirm-submit'].dispatch('click'); await flush();
  assert.match(app.calls[3].url, /\/submit$/);
  app.event('online'); app.visibility(); app.event('pageshow', { persisted: true });
  assert.equal(app.calls.length, 4, 'no intercala status durante el envío');
  await app.reply(3, closed());
  assert.equal(app.elements['meg-active'].hidden, true); assert.equal(app.elements['meg-questions'].innerHTML, '');
});

test('un status activo retenido no vuelve a mostrar respuestas después del vencimiento local', async () => {
  const app = page(); await app.reply(0, active({ deadlineAt: '2026-12-04T12:00:01Z' }));
  app.event('online'); assert.equal(app.calls.length, 2);
  await app.advance(1000); await app.advance(1);
  assert.equal(app.elements['meg-active'].hidden, true);
  await app.reply(1, active({ answers: { q1: { option: 'a' } }, deadlineAt: '2026-12-04T12:00:01Z' }));
  assert.equal(app.elements['meg-active'].hidden, true); assert.equal(app.elements['meg-questions'].innerHTML, '');
  assert.equal(app.calls.length, 3); assert.match(app.calls[2].url, /\/status$/);
  await app.reply(2, closed('expired')); assert.equal(app.elements['meg-receipt'].hidden, false);
});
