const axios = require('axios');
const env = require('../../metricasv2/config/env');

const canReview = user => ['leonardoalaniz19@gmail.com', 'matirandazzo@gmail.com']
  .includes(String(user?.email || '').trim().toLowerCase());

async function callRpc(name, params) {
  return (await axios.post(`${env.supabaseUrl}/rest/v1/rpc/${name}`, params, {
    headers: { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}` },
    timeout: 20000
  })).data;
}

// Whitelist public question fields: no future answer key can leak accidentally.
function snapshotCatalog(catalog) {
  if (!catalog || catalog.key !== 'meg' || typeof catalog.version !== 'string' || !catalog.version.trim()
      || typeof catalog.title !== 'string' || !catalog.title.trim()
      || !Array.isArray(catalog.questions) || !catalog.questions.length || catalog.questions.length > 100) {
    throw new Error('Catálogo MEG inválido');
  }
  const ids = new Set();
  const questions = catalog.questions.map(question => {
    if (!question || typeof question.id !== 'string' || !/^[a-zA-Z0-9_-]{1,50}$/.test(question.id)
        || ids.has(question.id) || typeof question.prompt !== 'string' || !question.prompt.trim()
        || !Array.isArray(question.options)) throw new Error('Pregunta MEG inválida');
    ids.add(question.id);
    const optionIds = new Set();
    const options = question.options.map(option => {
      if (!option || typeof option.id !== 'string' || !/^[a-zA-Z0-9_-]{1,30}$/.test(option.id)
          || optionIds.has(option.id) || typeof option.label !== 'string' || !option.label.trim()) {
        throw new Error('Opción MEG inválida');
      }
      optionIds.add(option.id);
      return { id: option.id, label: option.label };
    });
    if (question.textRequired === true && question.allowText !== true) throw new Error('Texto MEG inválido');
    const conditionalText = question.textRequiredOptions;
    if (conditionalText !== undefined && (!Array.isArray(conditionalText)
        || new Set(conditionalText).size !== conditionalText.length
        || conditionalText.some(id => typeof id !== 'string' || !optionIds.has(id))
        || (conditionalText.length > 0 && question.allowText !== true))) {
      throw new Error('Condición de texto MEG inválida');
    }
    return {
      id: question.id, prompt: question.prompt, options,
      required: question.required !== false, allowText: question.allowText === true,
      textRequired: question.textRequired === true,
      ...(conditionalText !== undefined ? { textRequiredOptions: [...conditionalText] } : {}),
      ...(typeof question.section === 'string' ? { section: question.section } : {}),
      ...(typeof question.textLabel === 'string' ? { textLabel: question.textLabel } : {})
    };
  });
  return { version: catalog.version, title: catalog.title, questions };
}

function publicState(result) {
  const response = {};
  for (const key of ['ok', 'code', 'status', 'attemptId', 'startedAt', 'deadlineAt', 'submittedAt', 'serverNow', 'revision']) {
    if (result[key] !== undefined && result[key] !== null) response[key] = result[key];
  }
  if (result.status === 'in_progress') {
    for (const key of ['answers', 'questions', 'version', 'title']) if (result[key] !== undefined) response[key] = result[key];
  }
  return response;
}

function gradeSummary(grade) {
  if (!grade || typeof grade !== 'object') return null;
  // The detailed key is never returned in list rows or the submission summary.
  return Object.fromEntries(['percentage', 'correctCount', 'totalQuestions', 'passed', 'threshold', 'keyVersion']
    .map(key => [key, grade[key]]));
}

function reviewSummary(row) {
  return {
    id: row.attemptId, userId: row.userId, name: row.name, email: row.email, status: row.status,
    startedAt: row.startedAt, deadlineAt: row.deadlineAt, submittedAt: row.submittedAt,
    version: row.version, answeredCount: row.answeredCount, questionCount: row.questionCount,
    grade: gradeSummary(row.grade),
    ...(row.title ? { title: row.title } : {})
  };
}

function createService({ catalog, rpc = callRpc } = {}) {
  const snapshot = snapshotCatalog(catalog);
  async function participant(user, action, body = {}) {
    const params = { p_user_id: String(user.id), p_action: action };
    if (action === 'start') Object.assign(params, {
      p_questions: snapshot.questions, p_version: snapshot.version, p_title: snapshot.title
    });
    if (action === 'save' || action === 'submit') Object.assign(params, {
      p_answers: body.answers, p_revision: body.revision
    });
    let result;
    try { result = await rpc('training_meg_attempt', params); }
    catch (error) {
      // The trigger also guards a deadline crossed in the final UPDATE itself.
      if (error.response?.data?.message !== 'MEG_DEADLINE_REACHED') throw error;
      result = await rpc('training_meg_attempt', { p_user_id: String(user.id), p_action: 'status' });
    }
    const response = publicState(result);
    if (result.status === 'not_started') Object.assign(response, {
      title: snapshot.title, questionCount: snapshot.questions.length, durationSeconds: 1200
    });
    return response;
  }
  async function review(user, id = null, offset = 0) {
    const result = await rpc('training_meg_review', { p_reviewer_id: String(user.id), p_id: id, p_offset: offset });
    if (!result.ok) return { ok: false, code: result.code };
    if (id) return {
      ok: true, submission: reviewSummary(result.row), questions: result.row.questions, answers: result.row.answers,
      grading: result.row.grade?.questionResults || null
    };
    return { ok: true, rows: result.rows.slice(0, 50).map(reviewSummary), hasMore: result.rows.length > 50, serverNow: result.serverNow };
  }
  return { participant, review };
}

module.exports = { canReview, createService, snapshotCatalog, publicState };
