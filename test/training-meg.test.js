const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createMegTestDb, applyConditionalTextMigration } = require('./helpers/training-meg-db');
const { createService, snapshotCatalog, publicState } = require('../modules/training/meg/service');
const { createRouter } = require('../modules/training/meg/router');

const catalog = {
  key: 'meg', version: 'meg-test-v1', title: 'MEG de prueba', questions: [
    { id: 'q1', prompt: 'Primera', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], required: true, allowText: false, textRequired: false },
    { id: 'q2', prompt: 'Justificá', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], required: true, allowText: true, textRequired: true, section: 'Ventas', textLabel: 'Justificación' },
    { id: 'q3', prompt: 'Texto opcional', options: [{ id: 'a', label: 'A' }], required: true, allowText: true, textRequired: false }
  ]
};
const answers = { q1: { option: 'a' }, q2: { option: 'b', text: 'Una explicación.' }, q3: { option: 'a' } };
const user = id => ({ id, email: id === 90 ? 'leonardoalaniz19@gmail.com' : id === 91 ? 'matirandazzo@gmail.com' : `persona${id}@example.test` });

test('MEG catálogo y respuestas públicas no exponen claves o resultados', () => {
  const copy = structuredClone(catalog);
  copy.questions[0].correctAnswer = 'a'; copy.questions[0].options[0].correct = true;
  const clean = snapshotCatalog(copy);
  assert.equal(clean.questions[0].correctAnswer, undefined);
  assert.equal(clean.questions[0].options[0].correct, undefined);
  assert.equal(clean.questions[1].textLabel, 'Justificación');
  for (const status of ['submitted', 'expired', 'not_started']) {
    const state = publicState({ ok: true, status, answers, questions: catalog.questions, score: 100, correctAnswers: answers });
    assert.equal(state.answers, undefined); assert.equal(state.questions, undefined); assert.equal(state.score, undefined); assert.equal(state.correctAnswers, undefined);
  }
  copy.questions[0].options.push(copy.questions[0].options[0]); assert.throws(() => snapshotCatalog(copy));
});

test('MEG SQL: intento único, reloj, CAS, cierre y permisos sin base real', async t => {
  const { db, rpc, seedExpired } = await createMegTestDb();
  const service = createService({ catalog, rpc });
  try {
    await t.test('status no crea y start simultáneo no cambia el plazo ni permite otro catálogo', async () => {
      assert.equal((await service.participant(user(1), 'status')).status, 'not_started');
      assert.equal((await db.query('select count(*)::int n from training_meg_attempts')).rows[0].n, 0);
      const starts = await Promise.all(Array.from({ length: 6 }, () => service.participant(user(1), 'start')));
      assert.equal(new Set(starts.map(s => s.attemptId)).size, 1);
      assert.equal(new Set(starts.map(s => s.startedAt)).size, 1);
      assert.equal(new Set(starts.map(s => s.deadlineAt)).size, 1);
      assert.equal(Date.parse(starts[0].deadlineAt) - Date.parse(starts[0].startedAt), 1200000);
      assert(Math.abs(Date.parse(starts[0].serverNow) - Date.now()) < 5000);
      const newer = createService({ catalog: { ...catalog, version: 'meg-test-v2', questions: [catalog.questions[0]] }, rpc });
      const resumed = await newer.participant(user(1), 'start');
      assert.equal(resumed.version, catalog.version); assert.equal(resumed.questions.length, 3);
      assert.equal(resumed.deadlineAt, starts[0].deadlineAt);
      assert.equal((await service.participant(user(2), 'status')).status, 'not_started');
      assert.equal((await service.participant(user(99), 'start')).code, 'UNAUTHORIZED');
    });
    await t.test('autoguardado conserva borrador y CAS impide pisadas entre pestañas', async () => {
      const partial = { q1: { option: 'a' } };
      const saved = await service.participant(user(1), 'save', { answers: partial, revision: 0 });
      assert.equal(saved.revision, 1); assert.deepEqual(saved.answers, partial);
      const retry = await service.participant(user(1), 'save', { answers: partial, revision: 0 });
      assert.equal(retry.revision, 1);
      const results = await Promise.all([
        service.participant(user(1), 'save', { answers, revision: 1 }),
        service.participant(user(1), 'save', { answers: { q1: { option: 'b' } }, revision: 1 })
      ]);
      assert.equal(results.filter(s => s.ok).length, 1);
      const conflict = results.find(s => !s.ok);
      assert.equal(conflict.code, 'REVISION_CONFLICT'); assert.equal(conflict.revision, 2);
      assert.deepEqual(conflict.answers, answers);
      assert.deepEqual((await service.participant(user(1), 'status')).answers, answers);
    });
    await t.test('valida opciones, preguntas, tipos, texto y campos requeridos en DB', async () => {
      await service.participant(user(3), 'start');
      const invalid = [
        { q1: { option: 'z' } }, { q99: { option: 'a' } }, { q1: { option: 1 } },
        { q1: { option: 'a', text: 'No se admite' } }, { q1: { answer: 'a' } },
        { q2: { text: 'x'.repeat(4001) } }, { q2: { text: 3 } }, { q1: null }
      ];
      for (const value of invalid) assert.equal((await service.participant(user(3), 'save', { answers: value, revision: 0 })).code, 'INVALID_ANSWERS');
      assert.equal((await service.participant(user(3), 'submit', { answers: {}, revision: 0 })).code, 'INVALID_ANSWERS');
      assert.equal((await service.participant(user(3), 'submit', { answers: { ...answers, q2: { option: 'a', text: ' ' } }, revision: 0 })).code, 'INVALID_ANSWERS');
      assert.equal((await service.participant(user(3), 'status')).revision, 0);
    });
    await t.test('envío es irreversible, idempotente y nunca devuelve respuestas al participante', async () => {
      const submitted = await service.participant(user(1), 'submit', { answers, revision: 2 });
      assert.equal(submitted.status, 'submitted'); assert.equal(submitted.revision, 3);
      for (const action of ['status', 'start', 'save', 'submit']) {
        const result = await service.participant(user(1), action, { answers: {}, revision: 999 });
        assert.equal(result.status, 'submitted'); assert.equal(result.attemptId, submitted.attemptId);
        assert.equal(result.submittedAt, submitted.submittedAt); assert.equal(result.revision, 3);
        assert.equal(result.answers, undefined); assert.equal(result.questions, undefined);
      }
      assert.deepEqual((await db.query('select answers from training_meg_attempts where user_id=1')).rows[0].answers, answers);
      await assert.rejects(db.query("update training_meg_attempts set status='in_progress',closed_at=null where user_id=1"), /IMMUTABLE/);
      await assert.rejects(db.query('delete from training_meg_attempts where user_id=1'), /IMMUTABLE/);
      await assert.rejects(db.query('update training_meg_attempts set deadline_at=deadline_at+interval \'1 hour\' where user_id=3'), /IMMUTABLE/);
    });
    await t.test('vencimiento conserva último borrador y bloquea cualquier envío tardío o reinicio', async () => {
      const partial = { q1: { option: 'b' } };
      await seedExpired(4, catalog, partial);
      const expired = await service.participant(user(4), 'submit', { answers, revision: 0 });
      assert.equal(expired.status, 'expired'); assert.equal(expired.submittedAt, expired.deadlineAt);
      assert.equal(expired.answers, undefined); assert.equal(expired.questions, undefined);
      assert.deepEqual((await db.query('select answers from training_meg_attempts where user_id=4')).rows[0].answers, partial);
      assert.equal((await service.participant(user(4), 'start')).status, 'expired');
      await assert.rejects(db.query("update training_meg_attempts set answers='{}'::jsonb where user_id=4"), /IMMUTABLE/);
      await seedExpired(5, catalog, partial);
      assert.equal((await service.participant(user(5), 'status')).status, 'expired');
    });
    await t.test('revisión sólo Leo/Mati, cierra vencidos aunque navegador cerrado y oculta intentos activos', async () => {
      const expiredId = await seedExpired(6, catalog, { q2: { option: 'a', text: 'Guardado' } });
      assert.equal((await service.review(user(2))).code, 'FORBIDDEN');
      assert.equal((await db.query('select status from training_meg_attempts where user_id=6')).rows[0].status, 'in_progress');
      const list = await service.review(user(90));
      assert(list.rows.some(row => row.id === expiredId && row.status === 'expired'));
      assert(list.rows.every(row => row.status !== 'in_progress' && row.answers === undefined && row.questions === undefined));
      const reviewed = await service.review(user(91), expiredId);
      assert.deepEqual(reviewed.answers, { q2: { option: 'a', text: 'Guardado' } });
      assert.equal(reviewed.submission.answeredCount, 1); assert.equal(reviewed.submission.questionCount, 3);
      assert.equal(reviewed.questions.length, 3);
      const active = await service.participant(user(3), 'status');
      assert.equal((await service.review(user(90), active.attemptId)).code, 'IN_PROGRESS');
      assert.equal((await service.review(user(90), '00000000-0000-4000-8000-000000000000')).code, 'NOT_FOUND');
      assert.equal((await service.review(user(90), null, -1)).code, 'INVALID_OFFSET');
    });
    await t.test('revisión pagina con orden estable y sin respuestas en la lista', async () => {
      await db.query(`with moment as (select clock_timestamp() t)
        insert into training_meg_attempts(user_id,user_name,user_email,content_version,title,questions,started_at,deadline_at,closed_at,status)
        select id,nombre,email,$1,$2,$3,t-interval '1 hour',t-interval '30 minutes',t-interval '40 minutes','submitted'
        from metricas_usuarios cross join moment where id between 8 and 59`,
      [catalog.version, catalog.title, JSON.stringify(catalog.questions)]);
      const first = await service.review(user(90));
      const second = await service.review(user(90), null, 50);
      assert.equal(first.rows.length, 50); assert.equal(first.hasMore, true);
      assert(second.rows.length > 0 && second.rows.length < 50); assert.equal(second.hasMore, false);
      assert(second.rows.every(row => !first.rows.some(other => other.id === row.id)));
      assert.deepEqual((await service.review(user(90))).rows, first.rows);
      assert(first.rows.every(row => row.questionCount === 3 && row.answers === undefined));
    });
    await t.test('RLS y ACL niegan tablas/RPC al navegador y escrituras directas al service role', async () => {
      assert.equal((await db.query("select relrowsecurity from pg_class where relname='training_meg_attempts'")).rows[0].relrowsecurity, true);
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await db.exec(`set role ${role}`);
        await assert.rejects(db.query('select * from training_meg_attempts'), /permission denied/);
        await assert.rejects(db.query('delete from training_meg_attempts'), /permission denied/);
        await assert.rejects(db.query("select training_meg_answers_valid('[]','{}',false)"), /permission denied/);
        await assert.rejects(db.query("select training_meg_effective_questions('[]')"), /permission denied/);
        if (role !== 'service_role') await assert.rejects(service.participant(user(1), 'status'), /permission denied/);
        else assert.equal((await service.participant(user(1), 'status')).status, 'submitted');
        await db.exec('reset role');
      }
      assert.equal((await db.query('select count(*)::int n from metricas_usuarios')).rows[0].n, 100);
    });
    await t.test('eliminar cuenta conserva evaluación histórica y revoca su acceso', async () => {
      await service.participant(user(7), 'start');
      await service.participant(user(7), 'submit', { answers, revision: 0 });
      await db.query('delete from metricas_usuarios where id=7');
      const row = (await db.query('select * from training_meg_attempts where user_id=7')).rows[0];
      assert.equal(row.user_email, 'persona7@example.test'); assert.equal(row.status, 'submitted');
      assert.equal((await service.participant(user(7), 'status')).code, 'UNAUTHORIZED');
      assert.equal((await service.review(user(90), row.id)).submission.email, 'persona7@example.test');
    });
  } finally { await db.close(); }
});

test('MEG router real: identidad de sesión, confirmación, privacidad y revisión', async () => {
  const { db, rpc } = await createMegTestDb();
  const calls = [];
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (req.headers['x-user']) req.authUser = user(Number(req.headers['x-user'])); next(); });
  app.use('/meg', createRouter({ catalog, rpc: async (name, params) => { calls.push({ name, params }); return rpc(name, params); } }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/meg`;
  async function request(path, id, body) {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: {
      ...(id ? { 'x-user': String(id) } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  }
  try {
    assert.equal((await request('/status')).status, 401);
    assert.equal((await request('/status', 99)).status, 401);
    const status = await request('/status', 1); assert.equal(status.body.status, 'not_started'); assert.equal(status.cache, 'no-store');
    const start = await request('/start', 1, { userId: 2, email: 'matirandazzo@gmail.com', startedAt: '2099-01-01' });
    assert.equal(start.body.status, 'in_progress'); assert.equal(calls.at(-1).params.p_user_id, '1');
    assert.equal((await request('/status', 2)).body.status, 'not_started');
    assert.equal((await request('/submit', 1, { answers, revision: 0 })).body.code, 'CONFIRMATION_REQUIRED');
    assert.equal((await request('/submit', 1, { answers, revision: 0, confirmed: 'true' })).status, 400);
    assert.equal((await request('/save', 1, { answers, revision: '0' })).status, 400);
    assert.equal((await request('/save', 1, { answers, revision: 0 })).status, 200);
    const conflict = await request('/save', 1, { answers: {}, revision: 0 });
    assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'REVISION_CONFLICT'); assert.deepEqual(conflict.body.answers, answers);
    assert.equal(conflict.body.revision, 1);
    const submit = await request('/submit', 1, { answers, revision: 1, confirmed: true });
    assert.equal(submit.body.status, 'submitted'); assert.equal(submit.body.answers, undefined); assert.equal(submit.body.questions, undefined);
    assert.equal((await request('/status', 1)).body.answers, undefined);
    const before = calls.length;
    assert.equal((await request('/submissions', 1)).status, 403); assert.equal(calls.length, before);
    assert.equal((await request(`/submissions/${start.body.attemptId}`, 2)).status, 403);
    assert.equal((await request('/submissions?offset=-1', 90)).status, 400);
    assert.equal((await request('/submissions/not-an-id', 90)).status, 400);
    const list = await request('/submissions', 90); assert.equal(list.body.rows[0].id, start.body.attemptId); assert.equal(list.body.hasMore, false);
    const detail = await request(`/submissions/${start.body.attemptId}`, 91);
    assert.deepEqual(detail.body.answers, answers); assert.equal(detail.body.submission.questionCount, 3);
    assert.equal(detail.body.submission.answeredCount, 3);
  } finally { await new Promise(resolve => server.close(resolve)); await db.close(); }
});

test('MEG service sanitiza terminales incluso si una respuesta RPC agrega campos privados', async () => {
  const service = createService({ catalog, rpc: async () => ({ ok: true, status: 'expired', answers, questions: catalog.questions, score: 100 }) });
  const result = await service.participant(user(1), 'status');
  assert.deepEqual(result, { ok: true, status: 'expired' });
});

test('MEG service cierra si el reloj vence dentro del UPDATE sin reintentar respuestas tardías', async () => {
  const actions = [];
  const service = createService({ catalog, rpc: async (_name, params) => {
    actions.push(params.p_action);
    if (params.p_action === 'save') throw { response: { data: { message: 'MEG_DEADLINE_REACHED' } } };
    return { ok: true, status: 'expired', answers };
  } });
  assert.deepEqual(await service.participant(user(1), 'save', { answers, revision: 2 }), { ok: true, status: 'expired' });
  assert.deepEqual(actions, ['save', 'status']);
});

test('MEG catálogo condiciona únicamente los textos existentes a Ninguna de las anteriores', () => {
  const realCatalog = require('../modules/training/meg/catalog');
  const snapshot = snapshotCatalog(realCatalog);
  assert.deepEqual(snapshot.questions.filter(q => q.allowText).map(q => [q.id, q.textRequired, q.textRequiredOptions]), [
    ['q6', false, []], ['q7', false, ['d']], ['q16', false, ['d']], ['q20', false, ['d']]
  ]);
  assert.equal(snapshot.questions.find(q => q.id === 'q19').allowText, false);
  for (const invalid of [null, 'd', ['missing'], ['d', 'd'], [1]]) {
    const copy = structuredClone(realCatalog);
    copy.questions.find(q => q.id === 'q7').textRequiredOptions = invalid;
    assert.throws(() => snapshotCatalog(copy), /Condición de texto/);
  }
  const copy = structuredClone(realCatalog);
  copy.questions[0].textRequiredOptions = ['a'];
  assert.throws(() => snapshotCatalog(copy), /Condición de texto/);
});

test('MEG migración corrige intentos ya iniciados sin reescribir preguntas, respuestas ni tiempos', async () => {
  const realCatalog = require('../modules/training/meg/catalog');
  const legacyCatalog = structuredClone(realCatalog);
  for (const question of legacyCatalog.questions) {
    delete question.textRequiredOptions;
    if (question.allowText) question.textRequired = true;
  }
  const { db, rpc } = await createMegTestDb({ applyLatest: false });
  const legacyService = createService({ catalog: legacyCatalog, rpc });
  const service = createService({ catalog: realCatalog, rpc });
  const nonNone = Object.fromEntries(realCatalog.questions.map(q => [q.id, { option: 'a' }]));
  // Question 19 has no written field, so selecting Ninguna never invents one.
  nonNone.q19.option = 'd';
  const storedRow = async id => (await db.query('select to_jsonb(a) row from training_meg_attempts a where user_id=$1', [id])).rows[0].row;
  try {
    const legacyStart = await legacyService.participant(user(1), 'start');
    assert.equal(legacyStart.questions.find(q => q.id === 'q6').textRequired, true);
    const saved = await legacyService.participant(user(1), 'save', { answers: nonNone, revision: 0 });
    assert.equal((await legacyService.participant(user(1), 'submit', { answers: nonNone, revision: 1 })).code, 'INVALID_ANSWERS');
    // A second unfinished attempt will check the three individually required fields.
    const otherStart = await legacyService.participant(user(2), 'start');
    const completedAnswers = structuredClone(nonNone);
    for (const id of ['q6', 'q7', 'q16', 'q20']) completedAnswers[id].text = 'Respuesta anterior';
    await legacyService.participant(user(3), 'start');
    await legacyService.participant(user(3), 'submit', { answers: completedAnswers, revision: 0 });
    const before = await Promise.all([1, 2, 3].map(storedRow));
    await applyConditionalTextMigration(db);
    assert.deepEqual(await Promise.all([1, 2, 3].map(storedRow)), before);
    const resumed = await service.participant(user(1), 'status');
    assert.equal(resumed.deadlineAt, legacyStart.deadlineAt);
    assert.equal(resumed.startedAt, legacyStart.startedAt);
    assert.equal(resumed.attemptId, legacyStart.attemptId);
    assert.equal(resumed.revision, saved.revision);
    assert.deepEqual(resumed.answers, nonNone);
    assert.deepEqual(resumed.questions.filter(q => q.allowText).map(q => [q.id, q.textRequired, q.textRequiredOptions]), [
      ['q6', false, []], ['q7', false, ['d']], ['q16', false, ['d']], ['q20', false, ['d']]
    ]);
    assert.equal((await service.participant(user(1), 'submit', { answers: nonNone, revision: 1 })).status, 'submitted');
    const submitted = await storedRow(1);
    assert.deepEqual(submitted.questions, before[0].questions);
    assert.equal(submitted.deadline_at, before[0].deadline_at);
    assert.deepEqual(submitted.answers, nonNone);
    const choicesNone = structuredClone(nonNone);
    for (const id of ['q7', 'q16', 'q20']) choicesNone[id] = { option: 'd', text: 'Mi alternativa' };
    for (const id of ['q7', 'q16', 'q20']) {
      for (const whitespace of ['   ', '\n\t\r', '\u00a0\ufeff', '\u1680\u2000\u2028\u2029\u202f\u205f\u3000']) {
        assert.equal(whitespace.trim(), '');
        const missing = structuredClone(choicesNone); missing[id].text = whitespace;
        assert.equal((await service.participant(user(2), 'submit', { answers: missing, revision: 0 })).code, 'INVALID_ANSWERS');
        assert.deepEqual(await storedRow(2), before[1]);
      }
    }
    const partial = structuredClone(choicesNone); delete partial.q7.text;
    assert.equal((await service.participant(user(2), 'save', { answers: partial, revision: 0 })).status, 'in_progress');
    const sent = await service.participant(user(2), 'submit', { answers: choicesNone, revision: 1 });
    assert.equal(sent.status, 'submitted'); assert.equal(sent.deadlineAt, otherStart.deadlineAt);
    assert.equal(sent.answers, undefined); assert.equal(sent.questions, undefined);
    assert.deepEqual((await service.review(user(90), otherStart.attemptId)).answers, choicesNone);
    assert.deepEqual(await storedRow(3), before[2]);
    assert.equal((await service.participant(user(3), 'start')).status, 'submitted');
  } finally { await db.close(); }
});

test('MEG nuevos intentos aceptan textos opcionales y exigen sólo la alternativa seleccionada', async () => {
  const realCatalog = require('../modules/training/meg/catalog');
  const { db, rpc } = await createMegTestDb();
  const service = createService({ catalog: realCatalog, rpc });
  const nonNone = Object.fromEntries(realCatalog.questions.map(q => [q.id, { option: 'a' }]));
  try {
    await service.participant(user(1), 'start');
    const savedText = { ...nonNone, q6: { option: 'a', text: 'Aclaración opcional' }, q7: { option: 'b', text: 'Texto conservado al cambiar de opción' } };
    assert.equal((await service.participant(user(1), 'submit', { answers: savedText, revision: 0 })).status, 'submitted');
    assert.deepEqual((await db.query('select answers from training_meg_attempts where user_id=1')).rows[0].answers, savedText);
    await service.participant(user(2), 'start');
    const missing = { ...nonNone, q20: { option: 'd' } };
    assert.equal((await service.participant(user(2), 'submit', { answers: missing, revision: 0 })).code, 'INVALID_ANSWERS');
    assert.equal((await service.participant(user(2), 'submit', { answers: nonNone, revision: 0 })).status, 'submitted');
    // Explicit [] is authoritative even if a stale unconditional flag is present.
    const explicitOptional = [{ ...realCatalog.questions.find(q => q.id === 'q6'), textRequired: true, textRequiredOptions: [] }];
    const valid = await db.query('select public.training_meg_answers_valid($1,$2,true) valid', [JSON.stringify(explicitOptional), JSON.stringify({ q6: { option: 'a' } })]);
    assert.equal(valid.rows[0].valid, true);
  } finally { await db.close(); }
});
