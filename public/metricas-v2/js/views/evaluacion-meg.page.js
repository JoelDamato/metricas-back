(() => {
  'use strict';
  const API = '/api/metricas/training/meg';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const clone = value => JSON.parse(JSON.stringify(value));
  let state = null, answers = {}, revision = 0, editVersion = 0, savedVersion = 0;
  let savePromise = null, syncPromise = null, saveTimer = null, expiryTimer = null;
  let starting = false, submitting = false, submitUncertain = false, synchronizing = false;
  let conflict = null, timeExpired = false, statusUncertain = false, fatal = false;
  let transition = 0;
  let clockAnchor = 0, clockRemaining = 0, clockAttempt = null;

  async function request(path, payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(API + path, {
        method: payload === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        ...(payload === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      });
      const data = await response.json();
      if (!response.ok) { const error = new Error(data.message || 'No se pudo completar la solicitud.'); error.status = response.status; error.data = data; throw error; }
      return data;
    } finally { clearTimeout(timeout); }
  }
  const active = () => state?.status === 'in_progress' && !timeExpired && !fatal;
  const dirty = () => editVersion > savedVersion;
  const locked = () => !active() || Boolean(conflict) || submitting || synchronizing || submitUncertain || statusUncertain;
  const remaining = () => Math.max(0, clockRemaining - (performance.now() - clockAnchor));
  function showDuration(durationSeconds) {
    const seconds = Number.isInteger(durationSeconds) && durationSeconds > 0 && durationSeconds <= 86400
      && durationSeconds % 60 === 0 ? durationSeconds : 1200;
    const minutes = seconds / 60, label = `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
    $('meg-duration').textContent = label;
    $('meg-start').textContent = `Empezar evaluación · ${label}`;
  }
  function anchorClock(data) {
    const next = Math.max(0, Date.parse(data.deadlineAt) - Date.parse(data.serverNow));
    const previous = clockAttempt === data.attemptId ? remaining() : Infinity;
    clockRemaining = Math.min(previous, Number.isFinite(next) ? next : 0);
    clockAnchor = performance.now(); clockAttempt = data.attemptId;
  }
  function metadata(data) { state = data; revision = Number(data.revision) || 0; anchorClock(data); }
  function requiresText(question) {
    if (question.allowText !== true) return false;
    if (Array.isArray(question.textRequiredOptions)) return question.textRequiredOptions.includes(answers[question.id]?.option);
    return question.textRequired === true;
  }
  function textRequirement(question) {
    if (!requiresText(question)) return ' · Opcional';
    return Array.isArray(question.textRequiredOptions) ? ' · Obligatorio porque elegiste «Ninguna de las anteriores»' : ' · Obligatorio';
  }
  function complete(question) {
    const answer = answers[question.id] || {};
    return (!question.required || question.options.some(option => option.id === answer.option))
      && (!requiresText(question) || Boolean(String(answer.text || '').trim()));
  }
  function answeredCount() { return (state?.questions || []).filter(q => Boolean(answers[q.id]?.option)).length; }
  function updateControls() {
    $('meg-start').disabled = starting || synchronizing;
    $('meg-submit').disabled = locked();
    $('meg-submit').textContent = submitting ? 'Enviando evaluación…' : 'Revisar y enviar evaluación';
    $('meg-questions').querySelectorAll('fieldset').forEach(field => { field.disabled = locked(); });
    $('meg-conflict').hidden = !conflict;
    $('meg-reload-state').disabled = synchronizing;
    if (active()) {
      $('meg-progress').textContent = `${answeredCount()} de ${state.questions.length} respondidas`;
      for (const question of state.questions) {
        const input = $(`meg-text-${question.id}`), label = $(`meg-text-requirement-${question.id}`);
        if (input) input.required = requiresText(question);
        if (label) label.textContent = textRequirement(question);
      }
    }
  }
  function saveStatus(message) { $('meg-save-status').textContent = message; }
  function renderQuestions() {
    $('meg-questions').innerHTML = state.questions.map((q, index) => {
      const answer = answers[q.id] || {};
      return `<fieldset class="meg-question" id="meg-question-${esc(q.id)}"><legend><span>${index + 1}.</span> ${esc(q.prompt)}</legend>${q.section ? `<p class="meg-question-section">${esc(q.section)}</p>` : ''}<div class="meg-options">${q.options.map(option => `<label class="meg-option"><input type="radio" name="meg-${esc(q.id)}" data-question="${esc(q.id)}" value="${esc(option.id)}"${answer.option === option.id ? ' checked' : ''}${q.required ? ' required' : ''}><span>${esc(option.label)}</span></label>`).join('')}</div>${q.allowText ? `<label class="meg-text-label">${esc(q.textLabel || 'Tu explicación')}<span id="meg-text-requirement-${esc(q.id)}">${esc(textRequirement(q))}</span><textarea id="meg-text-${esc(q.id)}" data-question="${esc(q.id)}" data-answer-text="true" maxlength="4000"${requiresText(q) ? ' required' : ''}>${esc(answer.text || '')}</textarea></label>` : ''}</fieldset>`;
    }).join('');
  }
  function showActive(data, preserve = false) {
    metadata(data);
    if (!preserve) { answers = clone(data.answers || {}); editVersion = savedVersion = 0; renderQuestions(); }
    $('meg-intro').hidden = $('meg-receipt').hidden = true;
    $('meg-active').hidden = false; $('meg-status').textContent = '';
    if (!dirty()) saveStatus('Respuestas guardadas.');
    updateControls(); tick();
  }
  function clearAnswers() {
    answers = {}; editVersion = savedVersion = 0; conflict = null;
    $('meg-questions').innerHTML = '';
    if (state) { const { status, attemptId, startedAt, deadlineAt, submittedAt, serverNow, revision: savedRevision } = state; state = { status, attemptId, startedAt, deadlineAt, submittedAt, serverNow, revision: savedRevision }; }
  }
  function terminal(data) {
    transition++;
    clearTimeout(saveTimer); clearTimeout(expiryTimer); saveTimer = expiryTimer = null;
    state = data; clearAnswers(); submitting = submitUncertain = statusUncertain = false;
    if ($('meg-confirm').open) $('meg-confirm').close();
    $('meg-active').hidden = $('meg-intro').hidden = $('meg-retry').hidden = true;
    $('meg-status').textContent = ''; $('meg-receipt').hidden = false;
    const expired = data.status === 'expired';
    $('meg-receipt-title').textContent = expired ? 'Tiempo cumplido · Evaluación cerrada' : 'Evaluación enviada';
    $('meg-receipt-message').textContent = expired ? 'Tu intento quedó cerrado con las respuestas que se guardaron dentro del plazo. Leonardo y Matías podrán revisarlas.' : 'Recibimos tu evaluación. Leonardo y Matías podrán revisar tus respuestas. Tu único intento quedó cerrado.';
    $('meg-receipt-date').textContent = data.submittedAt ? `Cierre: ${new Date(data.submittedAt).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })} · hora Argentina` : '';
    updateControls();
  }
  function handleAccessError(error) {
    if (![401, 403].includes(error.status)) return false;
    fatal = true; transition++; clearTimeout(saveTimer); clearTimeout(expiryTimer); clearAnswers();
    $('meg-active').hidden = $('meg-intro').hidden = true;
    $('meg-status').textContent = error.status === 401 ? 'Tu sesión venció. Ingresá nuevamente para consultar tu intento; el plazo sigue corriendo.' : 'Tu cuenta no tiene permiso para acceder a esta evaluación.';
    $('meg-retry').hidden = true;
    return true;
  }
  function setConflict(data) {
    conflict = data; clearTimeout(saveTimer); saveTimer = null;
    if ($('meg-confirm').open) $('meg-confirm').close();
    saveStatus('Edición pausada: hay otra versión guardada.'); updateControls();
  }
  function sameAnswers(left, right) {
    return (state?.questions || []).every(q => String(left?.[q.id]?.option || '') === String(right?.[q.id]?.option || '')
      && (!q.allowText || String(left?.[q.id]?.text || '') === String(right?.[q.id]?.text || '')));
  }
  function acceptSave(data, version) {
    if (['submitted', 'expired'].includes(data.status)) { terminal(data); return; }
    if (timeExpired) return;
    metadata(data); savedVersion = Math.max(savedVersion, version);
    saveStatus(dirty() ? 'Guardando los últimos cambios…' : 'Respuestas guardadas.');
    $('meg-retry').hidden = true; tick(); updateControls();
  }
  function scheduleSave(delay = 550) {
    clearTimeout(saveTimer);
    if (!active() || conflict || submitUncertain) return;
    saveTimer = setTimeout(() => { saveTimer = null; void drainSave(); }, delay);
  }
  function drainSave() {
    if (savePromise) return savePromise;
    if (!active() || conflict || submitUncertain || synchronizing || statusUncertain) return Promise.resolve(false);
    clearTimeout(saveTimer); saveTimer = null;
    savePromise = (async () => {
      while (dirty() && active() && !conflict) {
        const snapshot = clone(answers), version = editVersion, expectedRevision = revision;
        saveStatus('Guardando respuestas…');
        try {
          const data = await request('/save', { answers: snapshot, revision: expectedRevision });
          acceptSave(data, version);
        } catch (error) {
          if (handleAccessError(error)) return false;
          if (['submitted', 'expired'].includes(error.data?.status)) { terminal(error.data); return false; }
          if (timeExpired) return false;
          if (error.status === 409 && error.data?.code === 'REVISION_CONFLICT') {
            // A lost HTTP response may still have committed our exact snapshot.
            if (sameAnswers(snapshot, error.data.answers)) { acceptSave(error.data, version); continue; }
            setConflict(error.data); return false;
          }
          saveStatus('Hay cambios sin guardar. Mantené esta página abierta; reintentaremos al recuperar conexión.');
          $('meg-retry').hidden = false; scheduleSave(8000); return false;
        }
      }
      return active() && !conflict && !dirty();
    })().finally(() => { savePromise = null; updateControls(); });
    return savePromise;
  }
  function expireLocally() {
    if (timeExpired || !state || fatal) return;
    timeExpired = true; transition++; clearTimeout(saveTimer); saveTimer = null;
    if ($('meg-confirm').open) $('meg-confirm').close();
    clearAnswers(); $('meg-active').hidden = true;
    $('meg-status').textContent = 'Tiempo cumplido. Confirmando el cierre de tu evaluación…';
    expiryTimer = setTimeout(async () => {
      expiryTimer = null;
      if (syncPromise) await syncPromise;
      await synchronize();
    }, 0);
  }
  function tick() {
    if (!active()) return;
    const seconds = Math.ceil(remaining() / 1000);
    $('meg-timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    $('meg-toolbar').classList.toggle('is-urgent', seconds <= 300);
    if (!seconds) expireLocally();
  }
  function synchronize({ replace = false, recovery = false } = {}) {
    if (syncPromise) return syncPromise;
    if (starting || (submitting && !recovery && !timeExpired)) return Promise.resolve();
    if (fatal || ['submitted', 'expired'].includes(state?.status)) return Promise.resolve();
    const generation = transition;
    synchronizing = true; updateControls();
    syncPromise = (async () => {
      if (savePromise) await savePromise;
      if (generation !== transition || fatal || ['submitted', 'expired'].includes(state?.status)) return;
      try {
        const data = await request('/status');
        if (generation !== transition || fatal || ['submitted', 'expired'].includes(state?.status)) return;
        statusUncertain = false;
        if (['submitted', 'expired'].includes(data.status)) { terminal(data); return; }
        if (timeExpired) { expiryTimer = setTimeout(() => { expiryTimer = null; void synchronize(); }, 1000); return; }
        if (data.status === 'not_started') {
          showDuration(data.durationSeconds);
          state = data; $('meg-intro').hidden = false; $('meg-active').hidden = $('meg-receipt').hidden = true;
          $('meg-status').textContent = ''; $('meg-retry').hidden = true; return;
        }
        if (data.status !== 'in_progress') throw new Error('Estado de evaluación no disponible.');
        if (!replace && dirty() && state?.attemptId === data.attemptId && revision !== Number(data.revision)) { setConflict(data); return; }
        const keepDraft = !replace && dirty() && state?.attemptId === data.attemptId;
        conflict = null; submitUncertain = false; showActive(data, keepDraft);
        $('meg-retry').hidden = true;
        if (dirty()) scheduleSave();
      } catch (error) {
        if (generation !== transition || fatal || ['submitted', 'expired'].includes(state?.status)) return;
        if (!handleAccessError(error)) {
          statusUncertain = true;
          $('meg-status').textContent = timeExpired ? 'El tiempo terminó. Falta confirmar el cierre con el servidor. Reintentá cuando tengas conexión.' : 'No pudimos consultar tu intento. La edición queda pausada hasta confirmar el tiempo restante. Reintentá cuando tengas conexión; el plazo original se mantiene.';
          $('meg-retry').hidden = false;
        }
      }
    })().finally(() => { syncPromise = null; synchronizing = false; updateControls(); });
    return syncPromise;
  }

  $('meg-start').addEventListener('click', async () => {
    if (starting || state?.status !== 'not_started') return;
    starting = true; transition++; updateControls(); $('meg-status').textContent = 'Iniciando tu único intento…';
    try {
      const data = await request('/start', {});
      if (['submitted', 'expired'].includes(data.status)) terminal(data);
      else showActive(data);
    } catch (error) {
      if (!handleAccessError(error)) { $('meg-intro').hidden = true; $('meg-status').textContent = 'No se confirmó el inicio. Consultá tu intento para continuar sin empezar otro.'; $('meg-retry').hidden = false; }
    } finally { starting = false; updateControls(); }
  });
  function edit(event) {
    const input = event.target, id = input.dataset?.question;
    if (!id || locked() || (input.type === 'radio' && event.type !== 'change')) return;
    const question = state.questions.find(q => q.id === id); if (!question) return;
    const answer = { ...(answers[id] || {}) };
    if (input.dataset.answerText && question.allowText) answer.text = input.value;
    else if (input.type === 'radio' && question.options.some(option => option.id === input.value)) answer.option = input.value;
    else return;
    if (sameAnswers({ ...answers, [id]: answer }, answers)) return;
    answers[id] = answer; editVersion++;
    $('meg-form-error').textContent = ''; saveStatus('Cambios pendientes de guardar…'); updateControls(); scheduleSave();
  }
  $('meg-questions').addEventListener('change', edit);
  $('meg-questions').addEventListener('input', edit);
  $('meg-form').addEventListener('submit', event => {
    event.preventDefault(); if (locked()) return;
    const missing = state.questions.filter(q => !complete(q));
    if (missing.length) {
      $('meg-form-error').textContent = `Te falta completar ${missing.length === 1 ? 'una pregunta' : `${missing.length} preguntas`}. Revisá las opciones y los campos obligatorios antes de enviar.`;
      const field = $(`meg-question-${missing[0].id}`); field?.scrollIntoView({ behavior: 'smooth', block: 'center' }); field?.querySelector('input,textarea')?.focus({ preventScroll: true }); return;
    }
    $('meg-confirm-count').textContent = `${answeredCount()} de ${state.questions.length} preguntas respondidas.`;
    $('meg-confirm').showModal();
  });
  $('meg-cancel').addEventListener('click', () => $('meg-confirm').close());
  $('meg-confirm-submit').addEventListener('click', async () => {
    if (locked() || !$('meg-confirm').open) return;
    $('meg-confirm').close(); submitting = true; transition++; updateControls();
    try {
      if (!await drainSave() || !active()) return;
      const data = await request('/submit', { answers: clone(answers), revision, confirmed: true });
      if (['submitted', 'expired'].includes(data.status)) terminal(data);
      else throw new Error('El servidor no confirmó el cierre.');
    } catch (error) {
      if (handleAccessError(error)) return;
      if (['submitted', 'expired'].includes(error.data?.status)) { terminal(error.data); return; }
      if (timeExpired) return;
      if (error.status === 409 && error.data?.code === 'REVISION_CONFLICT') { setConflict(error.data); return; }
      if (error.status === 400) { $('meg-form-error').textContent = error.message; return; }
      submitUncertain = true;
      $('meg-status').textContent = 'No se confirmó el envío. Estamos consultando el estado antes de permitir nuevos cambios.';
      await synchronize({ recovery: true });
      if (active() && !submitUncertain) $('meg-status').textContent = 'Tu intento sigue abierto. El envío no se confirmó; podés revisar y volver a enviarlo.';
    } finally { submitting = false; updateControls(); }
  });
  $('meg-reload-state').addEventListener('click', () => { void synchronize({ replace: true }); });
  $('meg-retry').addEventListener('click', () => { if (dirty() && active() && !submitUncertain && !conflict && !statusUncertain) void drainSave(); else void synchronize(); });
  window.addEventListener('online', () => { if (dirty() && active() && !submitUncertain && !conflict && !statusUncertain) void drainSave(); else void synchronize(); });
  window.addEventListener('beforeunload', event => { if (active() && (dirty() || submitting || submitUncertain)) { event.preventDefault(); event.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !submitting) void synchronize(); });
  window.addEventListener('pageshow', event => {
    if (event.persisted && !submitting) {
      if (state?.status === 'in_progress') $('meg-active').hidden = true;
      void synchronize();
    }
  });
  setInterval(tick, 250);
  void synchronize();
})();
