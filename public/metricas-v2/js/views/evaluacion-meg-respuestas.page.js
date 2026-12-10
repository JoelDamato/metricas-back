(() => {
  'use strict';
  const API = '/api/metricas/training/meg/submissions';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const date = value => value ? new Date(value).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : 'Sin fecha';
  const label = status => status === 'expired' ? 'Cerrada por tiempo' : 'Enviada';
  let rows = [], offset = 0, busy = false, detailRequest = 0, hasMore = false, accessDenied = false, accessGeneration = 0;

  function gradeMarkup(grade) {
    if (!grade || !Number.isFinite(grade.percentage) || !Number.isInteger(grade.correctCount)
      || !Number.isInteger(grade.totalQuestions) || grade.totalQuestions < 1 || typeof grade.passed !== 'boolean') {
      return '<div class="meg-grade meg-grade-unavailable"><span>Sin clave disponible</span></div>';
    }
    const percentage = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(grade.percentage);
    return `<div class="meg-grade ${grade.passed ? 'meg-grade-pass' : 'meg-grade-fail'}"><strong class="meg-grade-percentage">${esc(percentage)}%</strong><div><span class="meg-grade-result">${grade.passed ? 'Aprobado' : 'No aprobado'}</span><small>${grade.correctCount} de ${grade.totalQuestions} correctas</small></div></div>`;
  }
  function clearDetail() {
    $('meg-detail').hidden = true;
    for (const id of ['meg-detail-answers', 'meg-detail-grade']) $(id).innerHTML = '';
    for (const id of ['meg-detail-title', 'meg-detail-meta', 'meg-detail-status']) $(id).textContent = '';
  }

  async function get(url) {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) { const error = new Error(data.message || 'No se pudieron cargar las evaluaciones.'); error.status = response.status; throw error; }
    return data;
  }
  function denied(error) {
    if (![401, 403].includes(error.status)) return false;
    accessDenied = true; accessGeneration++; rows = []; detailRequest++; hasMore = false;
    $('meg-submissions').innerHTML = ''; clearDetail();
    $('meg-more').hidden = true; $('meg-search').value = '';
    $('meg-search').disabled = $('meg-refresh').disabled = $('meg-more').disabled = true;
    $('meg-review-status').textContent = error.status === 401 ? 'Tu sesión venció. Volvé a ingresar para consultar las respuestas.' : 'Sólo Leonardo y Matías pueden ver estas respuestas.';
    return true;
  }
  function draw() {
    if (accessDenied) return;
    const query = $('meg-search').value.trim().toLocaleLowerCase('es');
    const visible = rows.filter(row => `${row.name || ''} ${row.email || ''}`.toLocaleLowerCase('es').includes(query));
    $('meg-submissions').innerHTML = visible.map(row => `<article class="meg-submission"><div class="meg-submission-person"><h2>${esc(row.name || row.email)}</h2><p>${esc(row.email)}</p><p><strong>${label(row.status)}</strong> · ${Number(row.answeredCount) || 0} de ${Number(row.questionCount) || 0} respondidas</p><p>${esc(date(row.submittedAt))} · hora Argentina</p></div><div class="meg-submission-actions">${gradeMarkup(row.grade)}<button class="campus-button secondary" type="button" data-submission="${esc(row.id)}">Ver respuestas</button></div></article>`).join('') || '<p class="meg-muted">No hay evaluaciones que coincidan.</p>';
    $('meg-review-status').textContent = `${visible.length} ${visible.length === 1 ? 'evaluación visible' : 'evaluaciones visibles'} de ${rows.length} cargadas.`;
    $('meg-more').hidden = !hasMore;
  }
  async function load(reset = false) {
    if (busy || accessDenied) return;
    const generation = accessGeneration;
    busy = true; $('meg-refresh').disabled = $('meg-more').disabled = true;
    $('meg-review-status').textContent = 'Cargando evaluaciones…';
    if (reset) { detailRequest++; clearDetail(); }
    try {
      const data = await get(`${API}?offset=${reset ? 0 : offset}`);
      if (accessDenied || generation !== accessGeneration) return;
      if (reset) { rows = []; offset = 0; }
      const incoming = Array.isArray(data.rows) ? data.rows : [];
      offset += incoming.length;
      const byId = new Map(rows.map(row => [row.id, row]));
      incoming.forEach(row => byId.set(row.id, row)); rows = [...byId.values()];
      hasMore = data.hasMore === true; draw();
    } catch (error) { if (!accessDenied && generation === accessGeneration && !denied(error)) $('meg-review-status').textContent = error.message; }
    finally { busy = false; $('meg-refresh').disabled = $('meg-more').disabled = accessDenied; }
  }
  async function detail(id) {
    if (accessDenied) return;
    const current = ++detailRequest;
    clearDetail();
    $('meg-detail').hidden = false; $('meg-detail-title').textContent = 'Respuestas de la evaluación';
    $('meg-detail-status').textContent = 'Cargando respuestas…';
    $('meg-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const data = await get(`${API}/${encodeURIComponent(id)}`);
      if (accessDenied || current !== detailRequest) return;
      const row = data.submission;
      $('meg-detail-title').textContent = row.name || row.email;
      $('meg-detail-meta').textContent = `${row.email} · ${label(row.status)} · ${date(row.submittedAt)} · hora Argentina`;
      $('meg-detail-grade').innerHTML = gradeMarkup(row.grade);
      $('meg-detail-status').textContent = `${Number(row.answeredCount) || 0} de ${Number(row.questionCount) || data.questions.length} respondidas. Inicio: ${date(row.startedAt)}.`;
      $('meg-detail-answers').innerHTML = data.questions.map((question, index) => {
        const answer = data.answers?.[question.id] || {};
        const option = question.options.find(item => item.id === answer.option);
        const correction = row.grade ? data.grading?.[question.id] : null;
        const correctOption = correction ? question.options.find(item => item.id === correction.correctOption) : null;
        const result = !option ? 'missing' : correction ? (correction.correct ? 'correct' : 'incorrect') : 'unavailable';
        const resultLabel = { missing: 'Sin respuesta', correct: 'Acierto', incorrect: 'Error', unavailable: 'Sin clave disponible' }[result];
        return `<article class="meg-review-answer meg-answer-${result}" data-question="${esc(question.id)}">${question.section ? `<small>${esc(question.section)}</small>` : ''}<h3>${index + 1}. ${esc(question.prompt)}</h3><span class="meg-answer-result">${resultLabel}</span><p><strong>Respuesta elegida:</strong> ${esc(option?.label || 'Sin responder')}</p>${correctOption ? `<p class="meg-correct-option"><strong>Opción correcta:</strong> ${esc(correctOption.id.toUpperCase())}. ${esc(correctOption.label)}</p>` : ''}${question.allowText ? `<p class="meg-answer-text"><strong>${esc(question.textLabel || 'Explicación')}:</strong> ${esc(answer.text || 'Sin completar')}</p>` : ''}${typeof correction?.referenceText === 'string' && correction.referenceText.trim() ? `<div class="meg-review-reference"><strong>Texto de referencia · revisión manual, no suma puntos</strong><p>${esc(correction.referenceText)}</p></div>` : ''}</article>`;
      }).join('');
      $('meg-detail-title').focus({ preventScroll: true });
    } catch (error) {
      if (accessDenied || denied(error)) return;
      if (current === detailRequest) $('meg-detail-status').textContent = error.message;
    }
  }
  $('meg-search').addEventListener('input', draw);
  $('meg-refresh').addEventListener('click', () => { void load(true); });
  $('meg-more').addEventListener('click', () => { void load(); });
  $('meg-submissions').addEventListener('click', event => { const button = event.target.closest('[data-submission]'); if (button) void detail(button.dataset.submission); });
  $('meg-close-detail').addEventListener('click', () => { detailRequest++; clearDetail(); $('meg-search').focus(); });
  void load(true);
})();
