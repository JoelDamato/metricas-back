const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMegTestDb, applyDurationMigration } = require('./helpers/training-meg-db');
const { createService } = require('../modules/training/meg/service');
const catalog = require('../modules/training/meg/catalog');
const user = id => ({ id, email: id === 90 ? 'leonardoalaniz19@gmail.com' : `persona${id}@example.test` });
const completeAnswers = Object.fromEntries(catalog.questions.map(q => [q.id, { option: 'a', ...(q.allowText ? { text: 'Respuesta guardada.' } : {}) }]));
const partial = { q1: { option: 'b' } };

test('MEG migración 20 minutos conserva intactos intentos anteriores de 30 minutos', async () => {
  const { db, rpc, seedExpired } = await createMegTestDb({ applyDuration: false });
  const service = createService({ catalog, rpc });
  const rows = async () => (await db.query('select to_jsonb(a) row from public.training_meg_attempts a order by user_id')).rows.map(r => r.row);
  const protectedFunctions = async () => (await db.query(`select proname,prosrc,proacl::text from pg_proc
    where oid in ('public.training_meg_protect_attempt()'::regprocedure,
      'public.training_meg_grade(text,jsonb,jsonb,boolean)'::regprocedure,
      'public.training_meg_review(bigint,uuid,integer)'::regprocedure,
      'public.training_meg_answers_valid(jsonb,jsonb,boolean)'::regprocedure,
      'public.training_meg_participant_payload(public.training_meg_attempts)'::regprocedure)
    order by proname`)).rows;
  try {
    const oldStart = await service.participant(user(1), 'start');
    assert.equal(Date.parse(oldStart.deadlineAt) - Date.parse(oldStart.startedAt), 1800000);
    await service.participant(user(1), 'save', { answers: partial, revision: 0 });
    await seedExpired(2, catalog, partial);
    await service.participant(user(2), 'status');
    await service.participant(user(3), 'start');
    await service.participant(user(3), 'submit', { answers: completeAnswers, revision: 0 });
    // A legacy attempt already past minute 20 still has its promised 30-minute window.
    await db.query(`with moment as (select clock_timestamp() t)
      insert into public.training_meg_attempts(user_id,user_name,user_email,content_version,title,questions,answers,started_at,deadline_at)
      select id,nombre,email,$1,$2,$3,$4,t-interval '25 minutes',t+interval '5 minutes'
      from public.metricas_usuarios cross join moment where id=4`,
    [catalog.version, catalog.title, JSON.stringify(catalog.questions), JSON.stringify(partial)]);
    const before = await rows();
    const protections = await protectedFunctions();
    await applyDurationMigration(db);
    assert.deepEqual(await rows(), before);
    assert.deepEqual(await protectedFunctions(), protections);
    for (const action of ['status', 'start']) {
      const resumed = await service.participant(user(1), action);
      assert.equal(resumed.attemptId, oldStart.attemptId);
      assert.equal(resumed.startedAt, oldStart.startedAt); assert.equal(resumed.deadlineAt, oldStart.deadlineAt);
      assert.equal(resumed.revision, 1); assert.deepEqual(resumed.answers, partial);
    }
    const older = await service.participant(user(4), 'status');
    assert.equal(older.status, 'in_progress');
    assert.equal(Date.parse(older.deadlineAt) - Date.parse(older.startedAt), 1800000);
    const saved = await service.participant(user(4), 'save', { answers: completeAnswers, revision: 0 });
    assert.equal(saved.status, 'in_progress'); assert.equal(saved.deadlineAt, older.deadlineAt);
    assert.equal((await service.participant(user(4), 'submit', { answers: completeAnswers, revision: 1 })).status, 'submitted');
    const current = await rows();
    for (const id of [1, 2, 3]) assert.deepEqual(current.find(r => r.user_id === id), before.find(r => r.user_id === id));
    await assert.rejects(db.query("update public.training_meg_attempts set deadline_at=started_at+interval '20 minutes' where user_id=1"), /IMMUTABLE/);
    const constraints = (await db.query("select conname,pg_get_constraintdef(oid) definition from pg_constraint where conrelid='public.training_meg_attempts'::regclass and contype='c'")).rows;
    assert.equal(constraints.some(c => c.conname === 'training_meg_attempts_check'), false);
    const duration = constraints.find(c => c.conname === 'training_meg_attempts_duration_check');
    assert.match(duration.definition, /00:20:00/); assert.match(duration.definition, /00:30:00/);
    assert(constraints.some(c => c.conname === 'training_meg_attempts_check1'));
  } finally { await db.close(); }
});

test('MEG nuevos intentos duran 20 minutos, mantienen CAS y vencen sin aceptar respuestas tardías', async () => {
  const { db, rpc, seedExpired } = await createMegTestDb();
  const service = createService({ catalog, rpc });
  try {
    const intro = await service.participant(user(1), 'status');
    assert.equal(intro.durationSeconds, 1200); assert.equal(intro.status, 'not_started');
    const starts = await Promise.all(Array.from({ length: 5 }, () => service.participant(user(1), 'start')));
    assert.equal(new Set(starts.map(s => s.attemptId)).size, 1);
    assert.equal(new Set(starts.map(s => s.deadlineAt)).size, 1);
    assert.equal(Date.parse(starts[0].deadlineAt) - Date.parse(starts[0].startedAt), 1200000);
    const saved = await service.participant(user(1), 'save', { answers: partial, revision: 0 });
    assert.equal(saved.revision, 1); assert.equal(saved.deadlineAt, starts[0].deadlineAt);
    assert.equal((await service.participant(user(1), 'save', { answers: completeAnswers, revision: 0 })).code, 'REVISION_CONFLICT');
    const resumed = await service.participant(user(1), 'start');
    assert.equal(resumed.deadlineAt, starts[0].deadlineAt); assert.deepEqual(resumed.answers, partial);
    assert.equal((await service.participant(user(99), 'start')).code, 'UNAUTHORIZED');
    const expiredId = await seedExpired(2, catalog, partial, 20);
    const before = (await db.query('select to_jsonb(a) row from public.training_meg_attempts a where id=$1', [expiredId])).rows[0].row;
    assert.equal(Date.parse(before.deadline_at) - Date.parse(before.started_at), 1200000);
    const expired = await service.participant(user(2), 'submit', { answers: completeAnswers, revision: 0 });
    assert.equal(expired.status, 'expired'); assert.equal(expired.submittedAt, expired.deadlineAt);
    assert.equal(expired.answers, undefined); assert.equal(expired.questions, undefined); assert.equal(expired.revision, 0);
    for (const action of ['status', 'start', 'save', 'submit']) {
      const receipt = await service.participant(user(2), action, { answers: completeAnswers, revision: 0 });
      assert.equal(receipt.status, 'expired'); assert.equal(receipt.deadlineAt, expired.deadlineAt);
      assert.equal(receipt.submittedAt, expired.submittedAt); assert.equal(receipt.revision, 0);
    }
    const after = (await db.query('select to_jsonb(a) row from public.training_meg_attempts a where id=$1', [expiredId])).rows[0].row;
    assert.deepEqual(after.answers, before.answers); assert.deepEqual(after.questions, before.questions);
    assert.equal(after.started_at, before.started_at); assert.equal(after.deadline_at, before.deadline_at);
    assert.equal((await service.review(user(90), expiredId)).submission.grade.totalQuestions, 20);
    await assert.rejects(db.query("update public.training_meg_attempts set deadline_at=started_at+interval '30 minutes' where user_id=1"), /IMMUTABLE/);
    await assert.rejects(db.query(`with moment as (select clock_timestamp() t)
      insert into public.training_meg_attempts(user_id,user_name,user_email,content_version,title,questions,started_at,deadline_at)
      select id,nombre,email,$1,$2,$3,t,t+interval '21 minutes' from public.metricas_usuarios cross join moment where id=3`,
    [catalog.version, catalog.title, JSON.stringify(catalog.questions)]), /training_meg_attempts_duration_check/);
  } finally { await db.close(); }
});
