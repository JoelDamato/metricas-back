(() => {
  'use strict';
  const API = '/api/metricas/training/meg/submissions';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const date = value => value ? new Date(value).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : 'Sin fecha';
  const label = status => status === 'expired' ? 'Cerrada por tiempo' : 'Enviada';
  let rows = [], offset = 0, busy = false, detailRequest = 0, hasMore = false;

  async function get(url) {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) { const error = new Error(data.message || 'No se pudieron cargar las evaluaciones.'); error.status = response.status; throw error; }
    return data;
  }
  function denied(error) {
    if (![401, 403].includes(error.status)) return false;
    rows = []; detailRequest++; $('meg-submissions').innerHTML = $('meg-detail-answers').innerHTML = '';
    $('meg-detail').hidden = $('meg-more').hidden = true;
    $('meg-review-status').textContent = error.status === 401 ? 'Tu sesión venció. Volvé a ingresar para consultar las respuestas.' : 'Sólo Leonardo y Matías pueden ver estas respuestas.';
    return true;
  }
  function draw() {
    const query = $('meg-search').value.trim().toLocaleLowerCase('es');
    const visible = rows.filter(row => `${row.name || ''} ${row.email || ''}`.toLocaleLowerCase('es').includes(query));
    $('meg-submissions').innerHTML = visible.map(row => `<article class="meg-submission"><div><h2>${esc(row.name || row.email)}</h2><p>${esc(row.email)}</p><p><strong>${label(row.status)}</strong> · ${Number(row.answeredCount) || 0} de ${Number(row.questionCount) || 0} respondidas</p><p>${esc(date(row.submittedAt))} · hora Argentina</p></div><button class="campus-button secondary" type="button" data-submission="${esc(row.id)}">Ver respuestas</button></article>`).join('') || '<p class="meg-muted">No hay evaluaciones que coincidan.</p>';
    $('meg-review-status').textContent = `${visible.length} ${visible.length === 1 ? 'evaluación visible' : 'evaluaciones visibles'} de ${rows.length} cargadas.`;
    $('meg-more').hidden = !hasMore;
  }
  async function load(reset = false) {
    if (busy) return;
    busy = true; $('meg-refresh').disabled = $('meg-more').disabled = true;
    $('meg-review-status').textContent = 'Cargando evaluaciones…';
    if (reset) { detailRequest++; $('meg-detail').hidden = true; $('meg-detail-answers').innerHTML = ''; }
    try {
      const data = await get(`${API}?offset=${reset ? 0 : offset}`);
      if (reset) { rows = []; offset = 0; }
      const incoming = Array.isArray(data.rows) ? data.rows : [];
      offset += incoming.length;
      const byId = new Map(rows.map(row => [row.id, row]));
      incoming.forEach(row => byId.set(row.id, row)); rows = [...byId.values()];
      hasMore = data.hasMore === true; draw();
    } catch (error) { if (!denied(error)) $('meg-review-status').textContent = error.message; }
    finally { busy = false; $('meg-refresh').disabled = $('meg-more').disabled = false; }
  }
  async function detail(id) {
    const current = ++detailRequest;
    $('meg-detail').hidden = false; $('meg-detail-title').textContent = 'Respuestas de la evaluación';
    $('meg-detail-meta').textContent = ''; $('meg-detail-answers').innerHTML = '';
    $('meg-detail-status').textContent = 'Cargando respuestas…';
    $('meg-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const data = await get(`${API}/${encodeURIComponent(id)}`);
      if (current !== detailRequest) return;
      const row = data.submission;
      $('meg-detail-title').textContent = row.name || row.email;
      $('meg-detail-meta').textContent = `${row.email} · ${label(row.status)} · ${date(row.submittedAt)} · hora Argentina`;
      $('meg-detail-status').textContent = `${Number(row.answeredCount) || 0} de ${Number(row.questionCount) || data.questions.length} respondidas. Inicio: ${date(row.startedAt)}.`;
      $('meg-detail-answers').innerHTML = data.questions.map((question, index) => {
        const answer = data.answers?.[question.id] || {};
        const option = question.options.find(item => item.id === answer.option);
        return `<article class="meg-review-answer">${question.section ? `<small>${esc(question.section)}</small>` : ''}<h3>${index + 1}. ${esc(question.prompt)}</h3><p><strong>Respuesta:</strong> ${esc(option?.label || 'Sin responder')}</p>${question.allowText ? `<p class="meg-answer-text"><strong>${esc(question.textLabel || 'Explicación')}:</strong> ${esc(answer.text || 'Sin completar')}</p>` : ''}</article>`;
      }).join('');
      $('meg-detail-title').focus({ preventScroll: true });
    } catch (error) { if (current === detailRequest && !denied(error)) $('meg-detail-status').textContent = error.message; }
  }
  $('meg-search').addEventListener('input', draw);
  $('meg-refresh').addEventListener('click', () => { void load(true); });
  $('meg-more').addEventListener('click', () => { void load(); });
  $('meg-submissions').addEventListener('click', event => { const button = event.target.closest('[data-submission]'); if (button) void detail(button.dataset.submission); });
  $('meg-close-detail').addEventListener('click', () => { detailRequest++; $('meg-detail').hidden = true; $('meg-detail-answers').innerHTML = ''; $('meg-search').focus(); });
  void load(true);
})();
