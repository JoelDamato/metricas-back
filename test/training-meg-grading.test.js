const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMegTestDb, applyPrivateGradingMigration } = require('./helpers/training-meg-db');
const { createService, snapshotCatalog, publicState } = require('../modules/training/meg/service');
const catalog = require('../modules/training/meg/catalog');

// Independently transcribed from Clave_MEG.docx to check every option in the SQL key.
const correctOptions = 'b c a b c c b a c b a c b a c d b a b d'.split(' ');
const references = {
  q6: 'Necesita incorporar un sistema y registrar sus operaciones. Retomar en seis meses para evaluar los datos disponibles.',
  q7: 'La facturación mensual del caso está por debajo del perfil trabajado, aunque tenga sistema y antigüedad.',
  q16: 'Aclarar quién implementa, qué acompañamiento recibe y confirmar si esa modalidad le sirve antes de cobrar.',
  q20: 'Primero averiguar qué necesita pensar. Ejemplo: «Claro, ¿qué punto de lo que vimos te gustaría pensar un poco más?»'
};
const user = id => ({ id, email: id === 90 ? 'leonardoalaniz19@gmail.com' : id === 91 ? 'matirandazzo@gmail.com' : `persona${id}@example.test` });
const answersWithCorrectCount = count => Object.fromEntries(catalog.questions.map((q, index) => [q.id, {
  option: index < count ? correctOptions[index] : q.options.find(o => o.id !== correctOptions[index]).id,
  ...(q.allowText ? { text: 'Desarrollo que revisará el evaluador.' } : {})
}]));
const summary = count => ({ percentage: count * 5, correctCount: count, totalQuestions: 20, passed: count > 16, threshold: 80, keyVersion: 'meg-v1-key-1' });

test('MEG clave privada: 20 opciones, 5% por acierto y aprobación estrictamente mayor que 80%', async () => {
  const { db } = await createMegTestDb();
  const grade = async (answers, { version = catalog.version, questions = catalog.questions, detail = false } = {}) =>
    (await db.query('select public.training_meg_grade($1,$2,$3,$4) grade', [version, JSON.stringify(questions), JSON.stringify(answers), detail])).rows[0].grade;
  try {
    for (const count of [0, 1, 16, 17, 20]) assert.deepEqual(await grade(answersWithCorrectCount(count)), summary(count));
    const detail = await grade(answersWithCorrectCount(20), { detail: true });
    assert.deepEqual(Object.keys(detail.questionResults).sort(), catalog.questions.map(q => q.id).sort());
    for (let index = 0; index < 20; index++) {
      const id = `q${index + 1}`;
      assert.deepEqual(detail.questionResults[id], { correct: true, correctOption: correctOptions[index], ...(references[id] ? { referenceText: references[id] } : {}) });
    }
    assert.deepEqual(await grade({}), summary(0));
    const missing = { q1: { option: 'b' }, q2: { text: 'C' }, q3: { option: 'z' } };
    assert.deepEqual(await grade(missing), summary(1));
    const manualTextIgnored = answersWithCorrectCount(20);
    for (const q of catalog.questions) if (q.allowText) manualTextIgnored[q.id].text = 'Esto no cambia la nota.';
    assert.deepEqual(await grade(manualTextIgnored), summary(20));
    const choicesOnly = Object.fromEntries(correctOptions.map((option, i) => [`q${i + 1}`, { option }]));
    assert.deepEqual(await grade(choicesOnly), summary(20));
    assert.equal(await grade(choicesOnly, { version: 'meg-v2' }), null);
    assert.equal(await grade(choicesOnly, { version: null }), null);
    for (const change of [
      qs => qs.pop(),
      qs => { qs[19].id = 'q1'; },
      qs => { qs[19].id = 'unknown'; },
      qs => { qs[15].options.pop(); },
      qs => { qs[0].options[0].id = 'z'; },
      qs => { qs[0].options[0].id = 'b'; },
      qs => { qs[0].options = null; }
    ]) {
      const questions = structuredClone(catalog.questions); change(questions);
      assert.equal(await grade(choicesOnly, { questions }), null);
    }
    const reordered = structuredClone(catalog.questions).reverse();
    reordered.forEach(q => q.options.reverse());
    assert.deepEqual(await grade(choicesOnly, { questions: reordered }), summary(20));
  } finally { await db.close(); }
});

test('MEG revisión califica históricos y nuevos sin modificar intentos; listas no incluyen claves', async () => {
  const { db, rpc, seedExpired } = await createMegTestDb({ applyGrading: false });
  const legacyCatalog = structuredClone(catalog);
  legacyCatalog.questions.forEach(q => { delete q.textRequiredOptions; if (q.allowText) q.textRequired = true; });
  const oldService = createService({ catalog: legacyCatalog, rpc });
  const service = createService({ catalog, rpc });
  const rows = async () => (await db.query('select to_jsonb(a) row from training_meg_attempts a order by user_id')).rows.map(r => r.row);
  const ids = new Map();
  try {
    for (const [id, count] of [[1, 16], [2, 17], [3, 20], [4, 0]]) {
      ids.set(id, (await oldService.participant(user(id), 'start')).attemptId);
      assert.equal((await oldService.participant(user(id), 'submit', { answers: answersWithCorrectCount(count), revision: 0 })).status, 'submitted');
    }
    ids.set(5, await seedExpired(5, legacyCatalog, { q1: { option: 'b' }, q2: { option: 'a' }, q3: { option: 'a' } }));
    await oldService.participant(user(5), 'status');
    const active = await oldService.participant(user(6), 'start');
    const before = await rows();
    await applyPrivateGradingMigration(db);
    assert.deepEqual(await rows(), before);
    const list = await service.review(user(90));
    assert.equal(list.rows.length, 5);
    for (const [id, count] of [[1, 16], [2, 17], [3, 20], [4, 0], [5, 2]]) {
      const item = list.rows.find(r => r.id === ids.get(id));
      assert.deepEqual(item.grade, summary(count));
      assert.equal(item.answers, undefined); assert.equal(item.grading, undefined); assert.equal(item.grade.questionResults, undefined);
      const detail = await service.review(user(91), ids.get(id));
      assert.deepEqual(detail.submission.grade, summary(count));
      assert.equal(detail.submission.grade.questionResults, undefined);
      assert.equal(Object.keys(detail.grading).length, 20);
      assert.equal(detail.grading.q6.referenceText, references.q6);
      assert.equal(detail.grading.q20.correctOption, 'd');
    }
    const partial = await service.review(user(90), ids.get(5));
    assert.equal(partial.grading.q4.correct, false);
    assert.equal(partial.submission.status, 'expired');
    assert.equal((await service.review(user(90), active.attemptId)).code, 'IN_PROGRESS');
    assert.deepEqual(await rows(), before);
    for (const action of ['status', 'start', 'save', 'submit']) {
      const terminal = await service.participant(user(2), action, { answers: {}, revision: 999, grade: summary(0), score: 0 });
      assert.equal(terminal.status, 'submitted');
      for (const field of ['grade', 'grading', 'questionResults', 'answers', 'questions']) assert.equal(terminal[field], undefined);
    }
    assert.equal((await service.review(user(7))).code, 'FORBIDDEN');
    assert.equal((await service.review(user(99))).code, 'FORBIDDEN');
    assert.deepEqual(await rows(), before);
    // A new submission uses the same key; client-supplied score fields have no effect.
    const next = await service.participant(user(7), 'start');
    await service.participant(user(7), 'submit', { answers: answersWithCorrectCount(16), revision: 0, grade: summary(20), percentage: 100, passed: true });
    assert.deepEqual((await service.review(user(90), next.attemptId)).submission.grade, summary(16));
    const unknown = createService({ catalog: { ...catalog, version: 'meg-v2' }, rpc });
    const unfamiliar = await unknown.participant(user(8), 'start');
    await unknown.participant(user(8), 'submit', { answers: answersWithCorrectCount(20), revision: 0 });
    const unknownDetail = await service.review(user(90), unfamiliar.attemptId);
    assert.equal(unknownDetail.submission.grade, null); assert.equal(unknownDetail.grading, null);
    const overdue = await seedExpired(9, catalog, { q1: { option: 'b' } });
    const overdueDetail = await service.review(user(91), overdue);
    assert.equal(overdueDetail.submission.status, 'expired'); assert.deepEqual(overdueDetail.submission.grade, summary(1));
    // Both database helpers and the service whitelist keep the key out of list responses.
    const raw = await rpc('training_meg_review', { p_reviewer_id: 90 });
    assert(raw.rows.every(r => r.answers === undefined && r.questions === undefined && !r.grade?.questionResults));
    assert.equal(JSON.stringify(raw).includes('correctOption'), false);
    assert.equal(JSON.stringify(raw).includes('referenceText'), false);
  } finally { await db.close(); }
});

test('MEG la clave no se puede ejecutar desde navegador/service role ni filtrar por participante', async () => {
  const { db, rpc } = await createMegTestDb();
  const service = createService({ catalog, rpc });
  try {
    const start = await service.participant(user(1), 'start');
    for (const key of ['grade', 'grading', 'questionResults']) assert.equal(start[key], undefined);
    assert.equal(JSON.stringify(start).includes('correctOption'), false);
    assert.equal(JSON.stringify(start).includes('referenceText'), false);
    const publicCatalog = snapshotCatalog({ ...catalog, questions: catalog.questions.map(q => ({ ...q, correctOption: 'a', referenceText: 'Privado' })) });
    assert.equal(JSON.stringify(publicCatalog).includes('correctOption'), false);
    assert.equal(JSON.stringify(publicCatalog).includes('referenceText'), false);
    for (const status of ['not_started', 'in_progress', 'submitted', 'expired']) {
      const state = publicState({ ok: true, status, grade: summary(20), grading: { q1: { correctOption: 'b' } }, questionResults: { q1: {} }, score: 100 });
      assert.deepEqual(state, { ok: true, status });
    }
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query("select public.training_meg_grade('meg-v1','[]','{}',true)"), /permission denied/);
      await assert.rejects(db.query('select * from public.training_meg_attempts'), /permission denied/);
      if (role === 'service_role') {
        assert.equal((await service.review(user(1))).code, 'FORBIDDEN');
        assert.equal((await service.review(user(90))).ok, true);
      } else await assert.rejects(service.review(user(90)), /permission denied/);
      await db.exec('reset role');
    }
  } finally { await db.close(); }
});

test('MEG service lista siempre descarta claves aunque el RPC agregue detalle', async () => {
  const service = createService({ catalog, rpc: async () => ({ ok: true, rows: [{ attemptId: 'fake', grade: { ...summary(20), questionResults: { q1: { correctOption: 'b' } }, referenceText: 'Privado' } }] }) });
  const result = await service.review(user(90));
  assert.deepEqual(result.rows[0].grade, summary(20));
  assert.equal(JSON.stringify(result).includes('correctOption'), false);
  assert.equal(JSON.stringify(result).includes('referenceText'), false);
});
