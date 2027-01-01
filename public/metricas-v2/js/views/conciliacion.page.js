(function initConciliacionPage() {
  const api = window.metricasApi;
  if (!api) return;

  const state = {
    rows: [],
    canEditOthers: false,
    baseFilteredRows: [],
    filteredRows: [],
    statusFilter: 'not_conciliated',
    dataSource: 'notion_sync',
    savingIds: new Set()
  };

  const refs = {
    kind: document.getElementById('conciliacionKind'),
    chequeScope: document.getElementById('chequeScope'),
    chequeScopeLabel: document.getElementById('chequeScopeLabel'),
    chequeFrom: document.getElementById('chequeFrom'),
    chequeFromLabel: document.getElementById('chequeFromLabel'),
    chequeTo: document.getElementById('chequeTo'),
    chequeToLabel: document.getElementById('chequeToLabel'),
    totalChip: document.getElementById('conciliacionTotalChip'),
    tabs: document.getElementById('conciliacionTabs'),
    hint: document.getElementById('conciliacionHint'),
    status: document.getElementById('conciliacionStatus'),
    summary: document.getElementById('conciliacionSummary'),
    table: document.getElementById('conciliacionTable'),
    responsible: document.getElementById('conciliacionResponsibleFilter'),
    month: document.getElementById('conciliacionMonth'),
    club: document.getElementById('conciliacionClubFilter'),
    search: document.getElementById('conciliacionSearch'),
    reload: document.getElementById('reloadConciliacion'),
    writeSourceChip: document.getElementById('conciliacionWriteSourceChip')
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  function parseNumber(value) {
    const number = Number(value || 0);
    return Number.isFinite(number) ? number : 0;
  }

  function resolveCashAr(row) {
    return parseNumber(row?.cash_ar ?? row?.cash_collected_ar ?? row?.cash_collected_ars);
  }

  function resolveCashUsd(row) {
    const tc = parseNumber(row?.tc);
    const cashAr = resolveCashAr(row);
    if (cashAr > 0 && tc > 0) return cashAr / tc;
    return parseNumber(row?.cash_collected);
  }

  function formatCurrency(value, currency = 'USD') {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2
    }).format(parseNumber(value));
  }

  function formatDate(value) {
    const date = String(value || '').slice(0, 10);
    const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
  }

  function reconciliationState(row) {
    const status = normalizeText(row?.estado);
    if (status.includes('rebot')) return 'bounced';
    if (status.includes('concili') && !status.includes('sin conciliar')) return 'conciliated';
    return 'not_conciliated';
  }

  function stateLabel(value) {
    if (value === 'conciliated') return 'Conciliado';
    if (value === 'bounced') return 'Rebotado';
    return 'No conciliado';
  }

  function stateBadge(value) {
    return `<span class="conciliacion-state-badge is-${escapeHtml(value)}">${escapeHtml(stateLabel(value))}</span>`;
  }

  function currentMonthValue(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function rowMonth(row) {
    const date = String(row?.f_acreditacion || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(0, 7) : '';
  }

  function isCheque(row) {
    // «E-cheq» no contiene «cheque»: se reconoce aparte para que no se escape del listado.
    return ['true', '1'].includes(String(row.cheque).toLowerCase()) || /cheque|e-?cheq/i.test(row.medios_de_pago_format || '');
  }

  function argentinaToday() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }

  function dateOnly(value) {
    const date = String(value || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
  }

  function shiftDay(isoDate, days) {
    const [year, month, day] = isoDate.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + days));
    return date.toISOString().slice(0, 10);
  }

  function lastDayOfMonth(isoDate) {
    const [year, month] = isoDate.split('-').map(Number);
    return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  }

  // Los atajos completan Desde / Hasta; el rango es lo único que filtra (ambos extremos incluidos).
  function applyChequePreset() {
    const today = argentinaToday();
    const scope = refs.chequeScope?.value;
    if (!refs.chequeFrom || !refs.chequeTo || scope === 'range') return;
    if (scope === 'upcoming') { refs.chequeFrom.value = today; refs.chequeTo.value = ''; }
    else if (scope === 'overdue') { refs.chequeFrom.value = ''; refs.chequeTo.value = shiftDay(today, -1); }
    else if (scope === 'month') { refs.chequeFrom.value = `${today.slice(0, 7)}-01`; refs.chequeTo.value = lastDayOfMonth(today); }
    else { refs.chequeFrom.value = ''; refs.chequeTo.value = ''; }
  }

  function chequeRange() {
    let from = refs.chequeFrom?.value || '';
    let to = refs.chequeTo?.value || '';
    if (from && to && from > to) [from, to] = [to, from];
    return { from, to };
  }

  // Cheque con acreditación más de 30 días antes de la venta: casi siempre es el año mal cargado (2026 en vez de 2027).
  function suspiciousChequeYear(row) {
    const acreditacion = dateOnly(row.f_acreditacion);
    const venta = dateOnly(row.f_venta);
    return Boolean(acreditacion && venta && acreditacion < shiftDay(venta, -30));
  }

  function isClubRow(row) {
    return normalizeText(row?.producto_format).includes('club');
  }

  function renderContact(row) {
    const name = row.cliente_format || 'Sin nombre';
    return window.metricasGhl?.renderContactCell(name, row.ghlid || '') || escapeHtml(name);
  }

  function populateResponsibleFilter() {
    const selected = refs.responsible.value;
    const names = [...new Set(
      state.rows
        .map((row) => String(row.responsable_venta || row.creado_por || '').trim())
        .filter(Boolean)
    )].sort((left, right) => left.localeCompare(right, 'es'));
    refs.responsible.innerHTML = [
      '<option value="">Todos los responsables</option>',
      ...names.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
    ].join('');
    refs.responsible.value = names.includes(selected) ? selected : '';
  }

  function filteredStatusCounts(rows) {
    return rows.reduce((counts, row) => {
      counts.all += 1;
      counts[reconciliationState(row)] += 1;
      return counts;
    }, { all: 0, conciliated: 0, not_conciliated: 0, bounced: 0 });
  }

  function applyFilters() {
    const query = normalizeText(refs.search.value);
    const cheques = refs.kind?.value === 'cheques';
    const month = cheques ? '' : refs.month.value;
    const range = chequeRange();
    const responsible = normalizeText(refs.responsible.value);
    const clubMode = refs.club.value;

    state.baseFilteredRows = state.rows.filter((row) => {
      if (month && rowMonth(row) !== month) return false;
      if (cheques) {
        if (!isCheque(row)) return false;
        const date = dateOnly(row.f_acreditacion);
        if ((range.from || range.to) && !date) return false;
        if (range.from && date < range.from) return false;
        if (range.to && date > range.to) return false;
      }
      if (responsible && normalizeText(row.responsable_venta || row.creado_por) !== responsible) return false;
      if (clubMode === 'only' && !isClubRow(row)) return false;
      if (clubMode === 'exclude' && isClubRow(row)) return false;
      if (!query) return true;
      return [
        row.cliente_format,
        row.mail,
        row.ghlid,
        row.producto_format,
        row.responsable_venta,
        row.creado_por,
        row.setter,
        row.tipo,
        row.medios_de_pago_format
      ].some((value) => normalizeText(value).includes(query));
    });

    state.filteredRows = state.statusFilter === 'all'
      ? state.baseFilteredRows
      : state.baseFilteredRows.filter((row) => reconciliationState(row) === state.statusFilter);
  }

  function renderTabs() {
    const counts = filteredStatusCounts(state.baseFilteredRows);
    refs.tabs.querySelectorAll('[data-status-filter]').forEach((button) => {
      const value = button.dataset.statusFilter;
      const active = value === state.statusFilter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
      const count = button.querySelector('[data-status-count]');
      if (count) count.textContent = String(counts[value] || 0);
    });
  }

  function renderSummary() {
    const counts = filteredStatusCounts(state.baseFilteredRows);
    refs.summary.hidden = false;
    refs.summary.innerHTML = `
      <article class="mis-comprobantes-summary-card"><span>Total</span><strong>${counts.all}</strong></article>
      <article class="mis-comprobantes-summary-card"><span>Conciliados</span><strong>${counts.conciliated}</strong></article>
      <article class="mis-comprobantes-summary-card"><span>No conciliados</span><strong>${counts.not_conciliated}</strong></article>
      <article class="mis-comprobantes-summary-card"><span>Rebotados</span><strong>${counts.bounced}</strong></article>
    `;
  }

  function stateOptions(selected, cheque = false) {
    return [
      ['not_conciliated', 'No conciliado'],
      ['conciliated', cheque ? 'Acreditado / conciliado' : 'Conciliado'],
      ['bounced', 'Rebotado']
    ].map(([value, label]) => (
      `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`
    )).join('');
  }

  function renderTable() {
    if (!state.filteredRows.length) {
      refs.table.innerHTML = '<div class="table-wrap csm-table-wrap"><div class="report-empty">No hay comprobantes para los filtros elegidos.</div></div>';
      return;
    }

    refs.table.innerHTML = `
      <div class="table-wrap csm-table-wrap conciliacion-table-wrap" tabindex="0" role="region" aria-label="Listado de conciliación, desplazamiento horizontal">
        <table class="csm-table mis-comprobantes-table conciliacion-table">
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Comprobante</th>
              <th>DNI / CUIT</th>
              <th>Mail comprador</th>
              <th>Responsable</th>
              <th>Tipo</th>
              <th>Producto</th>
              <th>Acreditación</th>
              <th>Medio</th>
              <th>Facturación USD</th>
              <th>Cash collected USD</th>
              <th>Cash collected ARS</th>
              <th>TC (ARS / USD)</th>
              <th>Estado actual</th>
              <th>Observaciones del closer</th>
              <th>Nota para el closer</th>
              <th>Cambiar estado</th>
              <th>Origen</th>
            </tr>
          </thead>
          <tbody>
            ${state.filteredRows.map((row) => {
              const currentState = reconciliationState(row);
              const saving = state.savingIds.has(row.id);
              return `
                <tr data-conciliacion-row="${escapeHtml(row.id)}">
                  <td>${renderContact(row)}</td>
                  <td><div class="conciliacion-row-actions"><button type="button" class="metricas-secondary-button conciliacion-open-file" data-open-files="${escapeHtml(row.id)}" aria-label="Ver comprobante de ${escapeHtml(row.cliente_format || 'cliente')}">Ver comprobante</button>${state.canEditOthers ? `<a class="metricas-secondary-button" href="/views/mis-comprobantes.html?editar=${encodeURIComponent(row.id)}&desde=conciliacion">Editar</a>` : ''}${state.canEditOthers && ['venta', 'cobranza'].includes(String(row.tipo).toLowerCase()) ? `<button type="button" class="metricas-secondary-button" data-sale-commission="${escapeHtml(row.id)}">Comisión especial</button>` : ''}</div></td>
                  <td>${escapeHtml(row.dni_cuit || 'Sin informar')}</td>
                  <td>${row.mail ? `<a href="mailto:${escapeHtml(row.mail)}">${escapeHtml(row.mail)}</a>` : '—'}</td>
                  <td>${escapeHtml(row.responsable_venta || row.creado_por || '—')}<br><small>${row.setter ? `Setter: ${escapeHtml(row.setter)}` : '⚠ Comprobante sin setter'}</small></td>
                  <td>${escapeHtml(row.tipo || '—')}</td>
                  <td>${escapeHtml(row.producto_format || '—')}</td>
                  <td>${escapeHtml(formatDate(row.f_acreditacion))}</td>
                  <td>${isCheque(row) ? '<strong>Cheque</strong><br>' : ''}${isCheque(row) && suspiciousChequeYear(row) ? '<span class="conciliacion-state-badge is-bounced" title="La fecha de acreditación es anterior a la venta: revisá el año">Revisar año</span><br>' : ''}${escapeHtml(row.medios_de_pago_format || '—')}</td>
                  <td>${row.facturacion ? escapeHtml(formatCurrency(row.facturacion)) : '—'}</td>
                  <td>${resolveCashUsd(row) ? escapeHtml(formatCurrency(resolveCashUsd(row))) : '—'}</td>
                  <td>${resolveCashAr(row) ? escapeHtml(formatCurrency(resolveCashAr(row), 'ARS')) : '—'}</td>
                  <td>${parseNumber(row.tc) > 0 ? escapeHtml(new Intl.NumberFormat('es-AR', { maximumFractionDigits: 6 }).format(parseNumber(row.tc))) : 'Sin informar'}</td>
                  <td>${stateBadge(currentState)}${row.motivo_rebote ? `<p style="white-space:pre-wrap;max-width:280px">${escapeHtml(row.motivo_rebote)}</p>` : ''}</td>
                  <td class="conciliacion-observaciones"><p style="white-space:pre-wrap;min-width:200px;max-width:280px;margin:0">${escapeHtml(row.observaciones_closer || '—')}</p></td>
                  <td class="conciliacion-note-cell">
                    <label for="note-${escapeHtml(row.id)}">Visible para el closer</label>
                      <textarea id="note-${escapeHtml(row.id)}" data-note="${escapeHtml(row.id)}" maxlength="4000" rows="3">${escapeHtml(row.nota_conciliacion || '')}</textarea>
                      <button type="button" class="metricas-primary-button" data-save-note="${escapeHtml(row.id)}">Guardar nota</button>
                      ${row.nota_conciliacion_autor ? `<small>${escapeHtml(row.nota_conciliacion_autor)}</small>` : ''}
                  </td><td>
                    <div class="conciliacion-state-control">
                      <select aria-label="Estado de ${escapeHtml(row.cliente_format || 'comprobante')}" data-state-select="${escapeHtml(row.id)}" data-original-state="${currentState}" ${saving ? 'disabled' : ''}>
                        ${stateOptions(currentState, isCheque(row))}
                      </select>
                      <button type="button" class="metricas-primary-button" data-save-state="${escapeHtml(row.id)}" disabled>${saving ? 'Guardando...' : 'Guardar'}</button>
                    </div>
                  </td>
                  <td>${row.source_system === 'supabase_direct'
                    ? '<span class="conciliacion-state-badge">Supabase directo</span>'
                    : `<a class="conciliacion-notion-link" href="https://www.notion.so/${escapeHtml(String(row.id || '').replace(/-/g, ''))}" target="_blank" rel="noreferrer">Abrir origen</a>`}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderAll() {
    applyFilters();
    renderTabs();
    renderSummary();
    renderTable();
    const selectedMonth = refs.month.value ? refs.month.value.split('-').reverse().join('/') : '';
    refs.totalChip.textContent = `${state.rows.length} comprobantes`;
    refs.status.hidden = true;
    const listTitle = document.getElementById('conciliacionListTitle');
    if (listTitle) listTitle.textContent = refs.kind?.value === 'cheques' ? 'Gestión de cheques' : 'Revisión de comprobantes';
    if (refs.kind?.value === 'cheques') {
      const { from, to } = chequeRange();
      const rangeText = from && to ? ` con acreditación del ${formatDate(from)} al ${formatDate(to)}`
        : from ? ` con acreditación desde el ${formatDate(from)}`
        : to ? ` con acreditación hasta el ${formatDate(to)}` : '';
      const undated = (from || to) ? state.rows.filter((row) => isCheque(row) && !dateOnly(row.f_acreditacion)).length : 0;
      const suspicious = state.filteredRows.filter(suspiciousChequeYear).length;
      refs.hint.textContent = `${state.filteredRows.length} cheques${rangeText}.`
        + (undated ? ` ${undated} sin fecha de acreditación no entran en el rango (elegí «Todas las fechas» para verlos).` : '')
        + (suspicious ? ` ${suspicious} con «Revisar año»: la acreditación es anterior a la venta.` : '')
        + ' Elegí Acreditado / conciliado y Guardar al confirmar el ingreso. Los pendientes no suman al cash conciliado.';
      return;
    }
    refs.hint.textContent = `${state.filteredRows.length} comprobantes visibles de ${state.rows.length} totales.${selectedMonth ? ` Mes de acreditación: ${selectedMonth}.` : ''}`;
  }

  function setStatus(message, mode = '') {
    refs.status.hidden = false;
    refs.status.className = `carga-comprobantes-status${mode ? ` is-${mode}` : ''}`;
    refs.status.innerHTML = `<span>${escapeHtml(message)}</span>`;
  }

  async function loadRows() {
    setStatus('Cargando comprobantes…', 'loading');
    refs.reload.disabled = true;
    try {
      const response = await api.fetchReconciliationComprobantes();
      state.canEditOthers = response.canEditOthers === true;
      state.rows = Array.isArray(response.rows) ? response.rows : [];
      state.dataSource = response.dataSource || 'notion_sync';
      if (refs.writeSourceChip) {
        refs.writeSourceChip.textContent = state.dataSource === 'supabase_direct'
          ? 'Cambios directos en Supabase'
          : 'Destino: sistema actual';
      }
      populateResponsibleFilter();
      renderAll();
    } catch (error) {
      setStatus(error.message || 'No pude cargar los comprobantes.', 'error');
      refs.summary.hidden = true;
      refs.table.innerHTML = '<div class="table-wrap csm-table-wrap"><div class="report-empty">No se pudo cargar la conciliación.</div></div>';
    } finally {
      refs.reload.disabled = false;
    }
  }

  const filesDialog = document.getElementById('conciliacionFiles');
  const filesBody = document.getElementById('conciliacionFilesBody');
  let filesRequest = 0;

  async function openFiles(id, clientName = '') {
    const request = ++filesRequest;
    const row = state.rows.find(row => row.id === id);
    document.getElementById('conciliacionFilesClient').textContent = row?.cliente_format || clientName || 'Cliente';
    filesBody.innerHTML = '<p role="status">Cargando adjuntos…</p>';
    if (!filesDialog.open) filesDialog.showModal();
    try {
      const response = await api.fetchComprobanteFiles(id);
      if (request !== filesRequest || !filesDialog.open) return;
      const files = Array.isArray(response.files) ? response.files : [];
      if (!files.length) {
        filesBody.innerHTML = '<p>No hay archivos adjuntos guardados para este comprobante.</p>';
        return;
      }
      filesBody.innerHTML = `<div class="conciliacion-files-grid">${files.map((file, index) => {
        const name = file.name || `Comprobante ${index + 1}`;
        let url = '';
        try { const parsed = new URL(file.url); if (['https:', 'http:'].includes(parsed.protocol)) url = parsed.href; } catch (_) { /* Archivo sin enlace válido. */ }
        if (!url) return `<article class="conciliacion-file"><strong>${escapeHtml(name)}</strong><p>El enlace no está disponible.</p></article>`;
        const isImage = /^image\/(jpeg|png|webp|gif|avif)$/i.test(file.mimeType || '');
        return `<article class="conciliacion-file">
          ${isImage ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${escapeHtml(name)}"><img src="${escapeHtml(url)}" alt="Vista previa de ${escapeHtml(name)}" loading="lazy" /></a>` : '<div class="conciliacion-file-icon" aria-hidden="true">▤</div>'}
          <strong>${escapeHtml(name)}</strong>
          <a class="metricas-primary-button" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Abrir archivo ${index + 1}</a>
        </article>`;
      }).join('')}</div><p class="conciliacion-files-hint">Los archivos se abren en una pestaña nueva. Si un enlace vence, cerrá y volvé a abrir los adjuntos.</p>`;
    } catch (error) {
      if (request !== filesRequest || !filesDialog.open) return;
      filesBody.innerHTML = `<p role="alert">${escapeHtml(error.message || 'No pude cargar los adjuntos.')}</p><button type="button" class="metricas-secondary-button" data-retry-files="${escapeHtml(id)}">Reintentar</button>`;
    }
  }

  // La solapa Facturación ARCA reusa el mismo visor de adjuntos.
  window.conciliacionOpenFiles = openFiles;

  document.getElementById('closeConciliacionFiles').addEventListener('click', () => filesDialog.close());
  filesDialog.addEventListener('close', () => { filesRequest += 1; filesBody.innerHTML = ''; });
  filesBody.addEventListener('click', event => {
    const retry = event.target.closest('[data-retry-files]');
    if (retry) openFiles(retry.dataset.retryFiles);
  });

  async function saveState(id) {
    const select = refs.table.querySelector(`[data-state-select="${CSS.escape(id)}"]`);
    const nextState = select?.value;
    const originalState = select?.dataset.originalState;
    if (!select || !nextState || nextState === originalState || state.savingIds.has(id)) return;

    let reason = '';
    if (nextState === 'bounced') {
      reason = window.prompt('Motivo del rebote (lo verá el closer, hasta 1000 caracteres):', '')?.trim();
      if (reason == null) return;
      if (!reason || reason.length > 1000) {setStatus('Indicá un motivo de entre 1 y 1000 caracteres.', 'error');return;}
    }
    state.savingIds.add(id);
    renderTable();
    setStatus(`Actualizando como ${stateLabel(nextState)}...`, 'loading');
    try {
      const response = await api.updateReconciliationComprobante(id, nextState, reason);
      state.rows = state.rows.map((row) => (
        row.id === id ? { ...row, ...(response.row || {}) } : row
      ));
      refs.hint.textContent = response.message || 'Estado actualizado.';
      state.savingIds.delete(id);
      renderAll();
    } catch (error) {
      state.savingIds.delete(id);
      renderAll();
      setStatus(error.message || 'No pude actualizar el estado.', 'error');
    }
  }

  refs.tabs?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-status-filter]');
    if (!button) return;
    state.statusFilter = button.dataset.statusFilter || 'all';
    renderAll();
  });

  refs.kind?.addEventListener('change', () => {
    const cheques = refs.kind.value === 'cheques';
    refs.month.disabled = cheques;
    refs.month.hidden = cheques;
    const monthLabel = document.getElementById('conciliacionMonthLabel');
    if (monthLabel) monthLabel.hidden = cheques;
    refs.chequeScopeLabel.hidden = !cheques;
    if (refs.chequeFromLabel) refs.chequeFromLabel.hidden = !cheques;
    if (refs.chequeToLabel) refs.chequeToLabel.hidden = !cheques;
    if (cheques) applyChequePreset();
    // En cheques se arranca en «Todos» para que el rango muestre todos los cheques, conciliados o no.
    state.statusFilter = cheques ? 'all' : 'not_conciliated';
    renderAll();
  });
  refs.chequeScope?.addEventListener('change', () => { applyChequePreset(); renderAll(); });
  [refs.chequeFrom, refs.chequeTo].forEach((node) => node?.addEventListener('change', () => {
    if (refs.chequeScope) refs.chequeScope.value = 'range';
    renderAll();
  }));
  [refs.responsible, refs.month, refs.club].forEach((node) => node?.addEventListener('change', renderAll));
  refs.search?.addEventListener('input', renderAll);
  refs.reload?.addEventListener('click', loadRows);
  refs.table?.addEventListener('change', (event) => {
    const select = event.target.closest('[data-state-select]');
    if (!select) return;
    const button = refs.table.querySelector(`[data-save-state="${CSS.escape(select.dataset.stateSelect)}"]`);
    if (button) button.disabled = select.value === select.dataset.originalState;
  });
  refs.table?.addEventListener('click', (event) => {
    const filesButton = event.target.closest('[data-open-files]');
    if (filesButton) { openFiles(filesButton.dataset.openFiles); return; }
    const noteButton=event.target.closest('[data-save-note]');
    if(noteButton){
      const id=noteButton.dataset.saveNote,row=state.rows.find(row=>row.id===id),textarea=refs.table.querySelector(`[data-note="${CSS.escape(id)}"]`);
      noteButton.disabled=true;
      fetch(`/api/metricas/comprobantes-reconciliation/${encodeURIComponent(id)}/note`,{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({note:textarea.value,revision:row.nota_conciliacion_revision||0})})
        .then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.message||'No pude guardar la nota');Object.assign(row,data.row);setStatus(data.message,'');})
        .catch(error=>setStatus(error.message,'error')).finally(()=>{noteButton.disabled=false;});
      return;
    }
    const button = event.target.closest('[data-save-state]');
    if (button) saveState(button.dataset.saveState);
  });

  refs.month.value = currentMonthValue();
  loadRows();
})();
