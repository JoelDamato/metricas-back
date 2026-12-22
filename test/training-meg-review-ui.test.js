const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('public/metricas-v2/js/views/evaluacion-meg-respuestas.page.js', 'utf8');
const html = fs.readFileSync('public/metricas-v2/views/evaluacion-meg-respuestas.html', 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function page() {
  const elements = {}, calls = [];
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    const events = new Map();
    elements[id] = { hidden: false, disabled: false, value: '', textContent: '', innerHTML: '',
      addEventListener(name, callback) { events.set(name, callback); },
      dispatch(name, event = {}) { return events.get(name)?.(event); }, scrollIntoView() {}, focus() {}
    };
  }
  vm.runInNewContext(source, {
    document: { getElementById: id => elements[id] }, Date, Intl,
    fetch(url, options) { return new Promise((resolve, reject) => calls.push({ url, options, resolve, reject })); }
  });
  return { calls, elements,
    async reply(index, data, status = 200) { calls[index].resolve({ ok: status < 400, status, json: async () => data }); await flush(); },
    detail(id) { elements['meg-submissions'].dispatch('click', { target: { closest: () => ({ dataset: { submission: id } }) } }); },
    more() { elements['meg-more'].dispatch('click'); }, refresh() { elements['meg-refresh'].dispatch('click'); }
  };
}
function grade(percentage) { return { percentage, correctCount: percentage / 5, totalQuestions: 20, passed: percentage > 80, threshold: 80, keyVersion: 'fixture-key' }; }
function row(id = 'one', percentage = 85, overrides = {}) {
  return { id, name: `Persona ${id}`, email: `${id}@example.test`, status: 'submitted', startedAt: '2026-12-04T12:00:00Z', submittedAt: '2026-12-04T12:05:00Z', answeredCount: 20, questionCount: 20, grade: percentage === null ? null : grade(percentage), ...overrides };
}
function detail(submission = row()) {
  return { submission, questions: [
    { id: 'q1', prompt: 'Pregunta correcta', options: [{ id: 'a', label: 'Elegida A' }, { id: 'b', label: 'Alternativa B' }] },
    { id: 'q2', prompt: 'Pregunta incorrecta', options: [{ id: 'a', label: 'Elegida A' }, { id: 'b', label: 'Correcta B <segura>' }], allowText: true, textLabel: 'Explicación' },
    { id: 'q3', prompt: 'Pregunta sin responder', options: [{ id: 'a', label: 'Alternativa A' }] }
  ], answers: { q1: { option: 'a' }, q2: { option: 'a', text: '<img onerror=evil> Texto alumno' } },
  grading: submission.grade ? {
    q1: { correct: true, correctOption: 'a' },
    q2: { correct: false, correctOption: 'b', referenceText: '<script>ejemplo</script> Referencia privada' },
    q3: { correct: false, correctOption: 'a' }
  } : null };
}

test('lista muestra 85 y 100 aprobados, 80 no aprobado y diferencia clave ausente de cero', async () => {
  const app = page(); await app.reply(0, { rows: [row('pass85', 85), row('edge80', 80), row('perfect', 100), row('empty', 0, { status: 'expired', answeredCount: 0 }), row('unknown', null)], hasMore: true });
  const cards = [...app.elements['meg-submissions'].innerHTML.matchAll(/<article[^>]*>([\s\S]*?)<\/article>/g)].map(match => match[1]);
  assert.match(cards[0], /meg-grade-pass/); assert.match(cards[0], /85%/); assert.match(cards[0], /17 de 20 correctas/);
  assert.match(cards[1], /meg-grade-fail/); assert.match(cards[1], /80%/); assert.match(cards[1], /No aprobado/); assert.match(cards[1], /16 de 20 correctas/);
  assert.match(cards[2], /100%/); assert.match(cards[2], /meg-grade-pass/);
  assert.match(cards[3], /0%/); assert.match(cards[3], /Cerrada por tiempo/);
  assert.match(cards[4], /Sin clave disponible/); assert.doesNotMatch(cards[4], /0%|No aprobado|meg-grade-fail/);
  assert.match(html, /superar el 80%: mínimo 17 de 20 correctas \(85%\)/);
  app.elements['meg-search'].value = 'edge80'; app.elements['meg-search'].dispatch('input');
  assert.match(app.elements['meg-submissions'].innerHTML, /edge80/); assert.doesNotMatch(app.elements['meg-submissions'].innerHTML, /pass85/);
  app.more(); assert.match(app.calls[1].url, /offset=5$/);
  await app.reply(1, { rows: [row('next', 90)], hasMore: false }); assert.equal(app.elements['meg-more'].hidden, true);
  assert.equal(app.calls[0].options.cache, 'no-store');
});

test('detalle señala acierto, error y sin respuesta; muestra clave y referencias sólo desde API escapadas', async () => {
  const app = page(); await app.reply(0, { rows: [row()], hasMore: false }); app.detail('one'); await app.reply(1, detail());
  assert.match(app.elements['meg-detail-grade'].innerHTML, /85%/); assert.match(app.elements['meg-detail-grade'].innerHTML, /Aprobado/);
  const answers = app.elements['meg-detail-answers'].innerHTML;
  assert.match(answers, /meg-answer-correct[\s\S]*Acierto/);
  assert.match(answers, /meg-answer-incorrect[\s\S]*Error/);
  assert.match(answers, /meg-answer-missing[\s\S]*Sin respuesta/);
  assert.match(answers, /Opción correcta:<\/strong> B\. Correcta B &lt;segura&gt;/);
  assert.match(answers, /revisión manual, no suma puntos/);
  assert.match(answers, /&lt;script&gt;ejemplo&lt;\/script&gt; Referencia privada/); assert.match(answers, /&lt;img onerror=evil&gt; Texto alumno/);
  assert.doesNotMatch(answers, /<script>|<img/);
  assert.doesNotMatch(source, /Referencia privada|Correcta B/);
});

test('detalle desconocido no inventa calificación ni respuesta correcta', async () => {
  const app = page(); const unknown = row('legacy', null);
  await app.reply(0, { rows: [unknown], hasMore: false }); app.detail('legacy'); await app.reply(1, detail(unknown));
  assert.match(app.elements['meg-detail-grade'].innerHTML, /Sin clave disponible/);
  assert.doesNotMatch(app.elements['meg-detail-grade'].innerHTML, /0%|No aprobado/);
  assert.match(app.elements['meg-detail-answers'].innerHTML, /Sin clave disponible/);
  assert.doesNotMatch(app.elements['meg-detail-answers'].innerHTML, /Opción correcta:|meg-review-reference/);
});

test('detalle tardío no sustituye la evaluación seleccionada y cerrar limpia todas las claves', async () => {
  const app = page(); await app.reply(0, { rows: [row('old'), row('current', 80)], hasMore: false });
  app.detail('old'); app.detail('current'); await app.reply(2, detail(row('current', 80)));
  await app.reply(1, detail(row('old')));
  assert.equal(app.elements['meg-detail-title'].textContent, 'Persona current'); assert.match(app.elements['meg-detail-grade'].innerHTML, /80%/);
  app.elements['meg-close-detail'].dispatch('click');
  assert.equal(app.elements['meg-detail'].hidden, true);
  for (const id of ['meg-detail-answers', 'meg-detail-grade']) assert.equal(app.elements[id].innerHTML, '');
  for (const id of ['meg-detail-title', 'meg-detail-meta', 'meg-detail-status']) assert.equal(app.elements[id].textContent, '');
});

test('401/403 borra datos y una página tardía no restaura calificaciones privadas', async () => {
  for (const status of [401, 403]) {
    const app = page(); await app.reply(0, { rows: [row()], hasMore: true });
    app.detail('one'); await app.reply(1, detail());
    app.more(); app.detail('one');
    await app.reply(3, { message: 'Sin acceso' }, status);
    await app.reply(2, { rows: [row('stale', 100)], hasMore: false });
    assert.equal(app.elements['meg-submissions'].innerHTML, ''); assert.equal(app.elements['meg-detail-answers'].innerHTML, '');
    assert.equal(app.elements['meg-detail-grade'].innerHTML, ''); assert.equal(app.elements['meg-detail-title'].textContent, '');
    assert.equal(app.elements['meg-search'].disabled, true); assert.equal(app.elements['meg-refresh'].disabled, true);
    app.elements['meg-search'].dispatch('input'); app.refresh(); app.detail('one'); assert.equal(app.calls.length, 4);
    assert.match(app.elements['meg-review-status'].textContent, status === 401 ? /sesión venció/ : /Sólo Leonardo y Matías/);
  }
});

test('401/403 de la lista o de un detalle anterior invalida respuestas privadas todavía en vuelo', async () => {
  for (const sourceOfDenial of ['list', 'older-detail']) {
    const app = page(); await app.reply(0, { rows: [row('one'), row('two')], hasMore: true });
    if (sourceOfDenial === 'list') app.more(); else app.detail('one');
    app.detail('two');
    await app.reply(1, { message: 'Sin acceso' }, sourceOfDenial === 'list' ? 401 : 403);
    await app.reply(2, detail(row('two')));
    assert.equal(app.elements['meg-submissions'].innerHTML, ''); assert.equal(app.elements['meg-detail-answers'].innerHTML, '');
    assert.equal(app.elements['meg-detail-grade'].innerHTML, ''); assert.equal(app.elements['meg-detail'].hidden, true);
  }
});
