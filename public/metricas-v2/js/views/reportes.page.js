const EXCLUDED_CLOSERS = ['sin closer', 'nahuel', 'shirlet', 'shirley'];
const DEFAULT_CASH_PREMIO_PCT = 1;
const REPORTES_BLOCK_INFO = {
  'Reporte de Llamadas': {
    title: 'Reporte de Llamadas',
    viewLabel: '"agenda_detalle_diario_closer" + "leads_raw"',
    dateLabel: '"fecha_llamada"',
    logic: 'Las columnas "Agendadas" y "Vendidas" salen de "agenda_detalle_diario_closer". La columna "Asistidas" se recalcula desde "leads_raw" con "agendo"=\'Agendo\', "aplica"=\'Aplica\' y "llamada_meg"=\'Efectuada\', agrupando por "closer" dentro del rango de "fecha_llamada".'
  },
  'Reporte de Agenda': {
    title: 'Reporte de Agenda',
    viewLabel: '"agenda_detalle_diario_closer"',
    dateLabel: '"fecha_llamada"',
    logic: 'Usa la vista "agenda_detalle_diario_closer" y suma por closer las columnas "agendadas" y "aplicables" para el rango diario filtrado.'
  },
  'Ventas Diarias': {
    title: 'Ventas Diarias',
    viewLabel: '"ventas_diario_closer"',
    dateLabel: '"fecha_venta"',
    logic: 'Usa la vista "ventas_diario_closer" y agrupa por closer las ventas cerradas del rango, tomando como fecha de corte "fecha_venta".'
  },
  'Cash Collected Diario': {
    title: 'Cash Collected Diario',
    viewLabel: '"comprobantes"',
    dateLabel: '"fecha_acreditacion"',
    logic: 'Lee "comprobantes" por "f_acreditacion" y agrupa por closer sumando "cash_collected". CC y CCC incluyen sólo comprobantes conciliados y sin rebote. El "% CC" muestra qué porcentaje del CCC total del rango aporta cada closer. La fila "Premio" toma el porcentaje configurable sobre el CCC total y lo reparte según esa participación.'
  },
  Comprobantes: {
    title: 'Comprobantes',
    viewLabel: '"comprobantes"',
    dateLabel: '"f_acreditacion"',
    logic: 'Cuenta comprobantes por closer usando primero "responsable_venta" y, si falta, cae a "creado_por". Los separa por "estado" dentro del rango filtrado de "f_acreditacion". En este bloque se excluyen comprobantes cuyo "producto_format" contiene "Club". Los estados salen directo de la tabla, por ejemplo "Conciliado", "Rectificado", "Rebotado" o sin estado.'
  }
};
const REPORTES_METRIC_INFO = {
  'Reporte de Llamadas|Agendadas': {
    title: 'Reporte de Llamadas · Agendadas',
    viewLabel: '"agenda_detalle_diario_closer"',
    dateLabel: '"fecha_llamada"',
    logic: 'Suma "llamadas_agendadas" en "agenda_detalle_diario_closer", agrupado por closer dentro del rango diario.'
  },
  'Reporte de Llamadas|Asistidas': {
    title: 'Reporte de Llamadas · Asistidas',
    viewLabel: '"leads_raw"',
    dateLabel: '"fecha_llamada"',
    logic: 'Cuenta registros de "leads_raw" donde "agendo"=\'Agendo\', "aplica"=\'Aplica\' y "llamada_meg"=\'Efectuada\', agrupados por "closer" dentro del rango de "fecha_llamada".'
  },
  'Reporte de Llamadas|Vendidas': {
    title: 'Reporte de Llamadas · Vendidas',
    viewLabel: '"agenda_detalle_diario_closer"',
    dateLabel: '"fecha_llamada"',
    logic: 'Suma "llamadas_vendidas" en "agenda_detalle_diario_closer", agrupado por closer dentro del rango diario.'
  },
  'Reporte de Agenda|Agendadas': {
    title: 'Reporte de Agenda · Agendadas',
    viewLabel: '"agenda_detalle_diario_closer"',
    dateLabel: '"fecha_llamada"',
    logic: 'Suma "agendadas" en "agenda_detalle_diario_closer", agrupado por closer en el rango diario.'
  },
  'Reporte de Agenda|Aplicables': {
    title: 'Reporte de Agenda · Aplicables',
    viewLabel: '"agenda_detalle_diario_closer"',
    dateLabel: '"fecha_llamada"',
    logic: 'Suma "aplicables" en "agenda_detalle_diario_closer", agrupado por closer en el rango diario.'
  },
  'Ventas Diarias|Ventas': {
    title: 'Ventas Diarias',
    viewLabel: '"ventas_diario_closer"',
    dateLabel: '"fecha_venta"',
    logic: 'Suma "ventas" en "ventas_diario_closer", agrupado por closer dentro del rango de "fecha_venta".'
  },
  'Cash Collected Diario|CC USD': {
    title: 'Cash Collected Diario · CC USD',
    viewLabel: '"comprobantes"',
    dateLabel: '"fecha_acreditacion"',
    logic: 'Suma el cash neto de IVA de comprobantes conciliados y sin rebote, agrupado por closer dentro del rango de acreditación.'
  },
  'Cash Collected Diario|CC ARS': {
    title: 'Cash Collected Diario · CC ARS',
    viewLabel: '"comprobantes"',
    dateLabel: '"fecha_acreditacion"',
    logic: 'Suma el cash en ARS neto de IVA de comprobantes conciliados y sin rebote, agrupado por closer.'
  },
  'Cash Collected Diario|CCC': {
    title: 'Cash Collected Diario · CCC',
    viewLabel: '"comprobantes"',
    dateLabel: '"fecha_acreditacion"',
    logic: 'Suma "cash_collected" en "comprobantes" solo cuando el estado es "Conciliado", agrupado por closer.'
  },
  'Cash Collected Diario|% CC': {
    title: 'Cash Collected Diario · % CC',
    viewLabel: '"comprobantes"',
    dateLabel: '"fecha_acreditacion"',
    logic: 'Se calcula como ("cash_collected_conciliado" del closer / "cash_collected_conciliado" total del bloque) * 100 dentro del rango filtrado por "fecha_acreditacion".'
  },
  'Cash Collected Diario|Premio': {
    title: 'Cash Collected Diario · Premio',
    viewLabel: '"comprobantes" + "reportes_config"',
    dateLabel: '"fecha_acreditacion"',
    logic: 'Se calcula como ("cash_collected_conciliado" del closer * porcentaje de premio configurado) / 100. Equivale a repartir la bolsa total del premio, calculada sobre el CCC total del bloque, según el "% CC" aportado por cada closer.'
  }
};
function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function normalizeComprobanteState(value) {
  const text = String(value || '').trim();
  return text || 'Sin estado';
}

function buildComprobanteStateKey(state) {
  return `estado_${normalizeText(state).replace(/[^a-z0-9]+/g, '_') || 'sin_estado'}`;
}

function shouldIncludeCloser(name) {
  const normalized = normalizeText(name);
  if (!normalized) return false;
  return !EXCLUDED_CLOSERS.some((term) => normalized.includes(term));
}

function getResponsibleCloser(row) {
  return String(row?.responsable_venta || row?.creado_por || '').trim();
}

function formatInteger(value) {
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Number(value || 0));
}

function formatCurrency(value, currency = 'USD') {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value || 0));
}

function formatPercent(value) {
  return `${Number(value || 0).toFixed(2)}%`;
}

function formatDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(date);
}

function normalizeCashPremioPct(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : DEFAULT_CASH_PREMIO_PCT;
}

function formatEditablePercentValue(value) {
  return Number(normalizeCashPremioPct(value)).toFixed(2).replace(/\.?0+$/, '');
}

async function loadAuthPermissions() {
  if (window.metricasAuthPermissions) return window.metricasAuthPermissions;

  try {
    const response = await window.http.getJson('/api/metricas/auth/session');
    const user = response.user || null;
    window.metricasAuthUser = user;
    window.metricasAuthPermissions = user?.permissions || {};
    return window.metricasAuthPermissions;
  } catch (error) {
    return { canEditReportesPremio: false, canCommentReportes: false };
  }
}

function showMetricInfo(info) {
  if (!info) return;
  const existing = document.getElementById('metricInfoPopup');
  if (existing) existing.remove();

  const popup = document.createElement('div');
  popup.id = 'metricInfoPopup';
  popup.className = 'kpi-popup metric-info-popup';
  popup.innerHTML = `
    <div class="kpi-popup-card metric-info-card">
      <h3>${info.title}</h3>
      <p><strong>Vista que usa:</strong> ${info.viewLabel || 'Depende del bloque'}</p>
      <p><strong>Fecha que usa:</strong> ${info.dateLabel}</p>
      <p><strong>Lógica:</strong> ${info.logic}</p>
      <button id="metricInfoPopupClose" type="button">Cerrar</button>
    </div>
  `;
  document.body.appendChild(popup);
  const close = () => popup.remove();
  popup.addEventListener('click', (event) => {
    if (event.target === popup) close();
  });
  document.getElementById('metricInfoPopupClose').addEventListener('click', close);
}

function setupFilters() {
  const params = new URLSearchParams(window.location.search);
  const queryFrom = params.get('desde') || params.get('from');
  const queryTo = params.get('hasta') || params.get('to');
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  document.getElementById('desde').value = /^\d{4}-\d{2}-\d{2}$/.test(queryFrom || '')
    ? queryFrom
    : from.toISOString().slice(0, 10);
  document.getElementById('hasta').value = /^\d{4}-\d{2}-\d{2}$/.test(queryTo || '')
    ? queryTo
    : to.toISOString().slice(0, 10);
}

function getRange() {
  const from = document.getElementById('desde').value;
  const to = document.getElementById('hasta').value;
  return { from, to };
}

function groupByCloser(rows, metricsByRow) {
  const map = new Map();

  rows.forEach((row) => {
    const closer = String(row.closer || '').trim();
    if (!shouldIncludeCloser(closer)) return;

    const current = map.get(closer) || { closer };
    const metrics = metricsByRow(row);

    Object.entries(metrics).forEach(([key, value]) => {
      current[key] = Number(current[key] || 0) + Number(value || 0);
    });

    map.set(closer, current);
  });

  return [...map.values()];
}

function orderClosers(rows, metricKey) {
  return [...rows].sort((a, b) => {
    const diff = Number(b[metricKey] || 0) - Number(a[metricKey] || 0);
    if (diff !== 0) return diff;
    return String(a.closer || '').localeCompare(String(b.closer || ''));
  });
}

function buildTableBlock({ title, subtitle, rows, metrics, sortKey, formatter = formatInteger, footerHtml = '' }) {
  const ordered = orderClosers(rows, sortKey);

  if (!ordered.length) {
    return `
      <section class="report-block">
        <div class="report-block-head">
          <h3><button type="button" class="metric-info-trigger report-block-title" data-block-key="${title}">${title}</button></h3>
          <p>${subtitle}</p>
        </div>
        <div class="table-wrap report-table-wrap">
          <div class="report-empty">No hay datos para este período.</div>
        </div>
        ${footerHtml}
      </section>
    `;
  }

  const totals = metrics.reduce((acc, metric) => {
    acc[metric.key] = ordered.reduce((sum, row) => sum + Number(row[metric.key] || 0), 0);
    return acc;
  }, {});

  if (typeof formatter.computeTotals === 'function') {
    formatter.computeTotals(totals);
  }

  const head = `
    <tr>
      <th>${metrics[0].leftLabel || 'Closer'}</th>
      ${ordered.map((row) => `<th>${escapeHtml(row.closer)}</th>`).join('')}
      <th class="total-col">Total</th>
    </tr>
  `;

  const body = metrics
    .map((metric) => {
      const cells = ordered
        .map((row) => `<td>${formatter(row[metric.key] || 0, metric)}</td>`)
        .join('');

      return `
        <tr>
          <td><button type="button" class="metric-info-trigger metric-label" data-block-title="${title}" data-metric-label="${metric.label}">${metric.label}</button></td>
          ${cells}
          <td class="total-col">${formatter(totals[metric.key] || 0, metric)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="report-block">
      <div class="report-block-head">
        <h3><button type="button" class="metric-info-trigger report-block-title" data-block-key="${title}">${title}</button></h3>
        <p>${subtitle}</p>
      </div>
      <div class="table-wrap report-table-wrap">
        <table class="report-table">
          <thead>${head}</thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      ${footerHtml}
    </section>
  `;
}

function cashFormatter(value, metric) {
  if (metric.key === 'cash_collected_ars_total') {
    return formatCurrency(value, 'ARS');
  }
  if (
    metric.key === 'cash_collected_usd'
    || metric.key === 'cash_collected_conciliado'
    || metric.key === 'cash_collected_premio'
  ) {
    return formatCurrency(value, 'USD');
  }
  if (metric.key === 'cash_collected_pct') {
    return formatPercent(value);
  }
  return formatInteger(value);
}

cashFormatter.computeTotals = (totals) => {
  const conciliado = Number(totals.cash_collected_conciliado || 0);
  totals.cash_collected_pct = conciliado > 0 ? 100 : 0;
};

function buildCashPremioFooter(config = {}, canEdit = false, cashResumen = []) {
  const premioPct = normalizeCashPremioPct(config.cash_collected_premio_pct);
  const premioTotal = (cashResumen || []).reduce((sum, row) => sum + Number(row.cash_collected_premio || 0), 0);
  const updatedAt = formatDateTime(config.updated_at);
  const updatedBy = String(config.updated_by_email || '').trim();

  return `
    <div class="report-premio-panel">
      <div class="report-premio-summary">
        <span class="report-premio-tag">Premio CCC</span>
        <strong>${formatCurrency(premioTotal, 'USD')}</strong>
        <p>Bolsa total: ${formatPercent(premioPct)} del CCC conciliado, repartida por el aporte de cada closer.</p>
        ${updatedAt ? `<p class="report-premio-meta">Actualizado: ${updatedAt}${updatedBy ? ` · ${updatedBy}` : ''}</p>` : ''}
      </div>
      <form id="cashPremioForm" class="report-premio-form">
        <label for="cashPremioPct">Premio</label>
        <div class="report-premio-input-wrap">
          <input
            id="cashPremioPct"
            name="cashPremioPct"
            type="number"
            min="0"
            max="100"
            step="0.01"
            value="${formatEditablePercentValue(premioPct)}"
            ${canEdit ? '' : 'disabled readonly'}
          />
          <span>%</span>
        </div>
        ${canEdit
          ? '<button type="submit">Guardar</button>'
          : '<span class="report-premio-readonly">Solo acceso total puede editarlo.</span>'}
      </form>
    </div>
  `;
}

function collectReportClosers(data = {}) {
  const names = new Set();

  [
    data.agendaResumen,
    data.ventasResumen,
    data.cashResumen,
    data.comprobantesResumen
  ].forEach((rows) => {
    (rows || []).forEach((row) => {
      const closer = String(row.closer || '').trim();
      if (shouldIncludeCloser(closer)) names.add(closer);
    });
  });

  return [...names].sort((a, b) => a.localeCompare(b, 'es'));
}

function isUnreadForUser(comment, user) {
  const userEmail = normalizeText(user?.email);
  return Boolean(
    userEmail
    && normalizeText(comment.recipient_email) === userEmail
    && !comment.read_at
  );
}

function buildReportCommentsList(comments = [], user = null) {
  if (!comments.length) {
    return '<div class="report-comments-empty">No hay comentarios para este rango.</div>';
  }

  return comments
    .map((comment) => {
      const createdAt = formatDateTime(comment.created_at);
      const author = String(comment.created_by_name || comment.created_by_email || 'Admin').trim();
      const unread = isUnreadForUser(comment, user);
      const readAt = formatDateTime(comment.read_at);

      return `
        <article class="report-comment-card ${unread ? 'is-unread' : ''}">
          <div class="report-comment-head">
            <div>
              <strong>${escapeHtml(comment.closer || 'Sin closer')}</strong>
              <span>${escapeHtml(author)}${createdAt ? ` · ${escapeHtml(createdAt)}` : ''}</span>
            </div>
            ${unread ? '<span class="report-comment-badge">Nuevo</span>' : ''}
          </div>
          <p>${escapeHtml(comment.comment_text || '')}</p>
          <div class="report-comment-foot">
            ${readAt ? `<span>Leído: ${escapeHtml(readAt)}</span>` : '<span>Pendiente de lectura</span>'}
            ${unread ? `<button type="button" class="report-comment-read" data-comment-id="${escapeHtml(comment.id)}">Marcar como leído</button>` : ''}
          </div>
        </article>
      `;
    })
    .join('');
}

function buildReportCommentsPanel(data = {}) {
  const comments = data.comments || [];
  const closers = collectReportClosers(data);
  const user = data.user || null;
  const unreadCount = comments.filter((comment) => isUnreadForUser(comment, user)).length;
  const canComment = data.canCommentReportes === true;

  return `
    <section class="report-comments-panel">
      <div class="report-comments-head">
        <div>
          <span class="report-comments-kicker">Comentarios del reporte</span>
          <h3>Notas de administración${unreadCount ? ` (${formatInteger(unreadCount)} nuevo${unreadCount === 1 ? '' : 's'})` : ''}</h3>
        </div>
        ${unreadCount ? `<span class="report-comments-alert">${formatInteger(unreadCount)} sin leer</span>` : ''}
      </div>

      ${canComment ? `
        <form id="reportCommentForm" class="report-comments-form">
          <label for="reportCommentCloser">Closer</label>
          <select id="reportCommentCloser" name="closer" ${closers.length ? '' : 'disabled'}>
            ${closers.length
              ? closers.map((closer) => `<option value="${escapeHtml(closer)}">${escapeHtml(closer)}</option>`).join('')
              : '<option value="">Sin closers en el rango</option>'}
          </select>
          <label for="reportCommentText">Comentario</label>
          <textarea id="reportCommentText" name="comment_text" rows="3" maxlength="2000" placeholder="Escribí una nota para este reporte"></textarea>
          <button type="submit" ${closers.length ? '' : 'disabled'}>Comentar</button>
        </form>
      ` : ''}

      <div class="report-comments-list">
        ${buildReportCommentsList(comments, user)}
      </div>
    </section>
  `;
}

function buildReportMarkup(data) {
  const comprobantesMetrics = (data.comprobantesStates || []).map((state) => ({
    key: buildComprobanteStateKey(state),
    label: state
  }));

  return [
    buildTableBlock({
      title: 'Reporte de Llamadas',
      subtitle: 'Agendadas, asistidas y vendidas por closer.',
      rows: data.agendaResumen,
      sortKey: 'llamadas_agendadas',
      metrics: [
        { key: 'llamadas_agendadas', label: 'Agendadas' },
        { key: 'llamadas_asistidas', label: 'Asistidas' },
        { key: 'llamadas_vendidas', label: 'Vendidas' }
      ]
    }),
    buildTableBlock({
      title: 'Reporte de Agenda',
      subtitle: 'Agendadas y aplicables del período.',
      rows: data.agendaResumen,
      sortKey: 'agendadas',
      metrics: [
        { key: 'agendadas', label: 'Agendadas' },
        { key: 'aplicables', label: 'Aplicables' }
      ]
    }),
    buildTableBlock({
      title: 'Ventas Diarias',
      subtitle: 'Ventas cerradas por closer en el período.',
      rows: data.ventasResumen,
      sortKey: 'ventas',
      metrics: [
        { key: 'ventas', label: 'Ventas' }
      ]
    }),
    buildTableBlock({
      title: 'Cash Collected Diario',
      subtitle: 'Cash USD, cash conciliado, participación sobre el CCC total y premio distribuido por closer.',
      rows: data.cashResumen,
      sortKey: 'cash_collected_usd',
      metrics: [
        { key: 'cash_collected_usd', label: 'CC USD' },
        { key: 'cash_collected_ars_total', label: 'CC ARS' },
        { key: 'cash_collected_conciliado', label: 'CCC' },
        { key: 'cash_collected_pct', label: '% CC' },
        { key: 'cash_collected_premio', label: 'Premio' }
      ],
      formatter: cashFormatter,
      footerHtml: buildCashPremioFooter(
        data.cashPremioConfig,
        data.canEditReportesPremio,
        data.cashResumen
      )
    }),
    buildTableBlock({
      title: 'Comprobantes',
      subtitle: 'Cantidad de comprobantes por closer, separados por "estado" dentro del rango de acreditación y excluyendo "Club".',
      rows: data.comprobantesResumen,
      sortKey: 'total_comprobantes',
      metrics: comprobantesMetrics.length
        ? comprobantesMetrics
        : [{ key: 'sin_datos', label: 'Sin datos' }]
    })
  ].join('');
}

async function loadAgendaData(range) {
  const [response, leadsResponse] = await Promise.all([
    window.metricasApi.fetchAgendaDetalleDiarioCloser({
      limit: 1000,
      from: range.from,
      to: range.to,
      dateField: 'fecha_llamada'
    }),
    window.metricasApi.fetchAllRows('leads_raw', {
      limit: 1000,
      select: 'closer,agendo,aplica,llamada_meg',
      from: range.from,
      to: range.to,
      dateField: 'fecha_llamada'
    })
  ]);

  const agendaRows = groupByCloser(response.rows || [], (row) => ({
    llamadas_agendadas: row.llamadas_agendadas,
    llamadas_asistidas: row.llamadas_asistidas,
    llamadas_vendidas: row.llamadas_vendidas,
    agendadas: row.agendadas,
    aplicables: row.aplicables
  }));

  const asistidasAplicaRows = groupByCloser(leadsResponse.rows || [], (row) => ({
    llamadas_asistidas:
      normalizeText(row.agendo) === 'agendo'
      && normalizeText(row.aplica) === 'aplica'
      && normalizeText(row.llamada_meg) === 'efectuada'
        ? 1
        : 0
  }));

  const agendaMap = new Map(agendaRows.map((row) => [row.closer, { ...row }]));
  asistidasAplicaRows.forEach((row) => {
    const current = agendaMap.get(row.closer) || {
      closer: row.closer,
      llamadas_agendadas: 0,
      llamadas_asistidas: 0,
      llamadas_vendidas: 0,
      agendadas: 0,
      aplicables: 0
    };

    current.llamadas_asistidas = Number(row.llamadas_asistidas || 0);
    agendaMap.set(row.closer, current);
  });

  return [...agendaMap.values()];
}

async function loadVentasData(range) {
  const response = await window.metricasApi.fetchAllRows('comprobantes', {
    limit: 1000,
    from: range.from,
    to: range.to,
    dateField: 'f_venta',
    select: 'responsable_venta,creado_por,tipo,producto_format,f_venta'
  });

  const rows = (response.rows || [])
    .filter((row) => normalizeText(row.tipo) === 'venta')
    .filter((row) => !normalizeText(row.producto_format).includes('club'))
    .map((row) => ({
      ...row,
      closer: getResponsibleCloser(row)
    }))
    .filter((row) => shouldIncludeCloser(row.closer));

  return groupByCloser(rows, () => ({
    ventas: 1
  }));
}

function fetchAccreditationComprobantes(range) {
  return window.metricasApi.fetchAllRows('comprobantes', {
    limit: 1000,
    from: range.from,
    to: range.to,
    dateField: 'f_acreditacion',
    select: 'responsable_venta,creado_por,producto_format,f_acreditacion,cash_collected_neto,cash_collected_neto_ars,cash_collected,cash_collected_ars,estado,rebotar_pago'
  });
}

async function fetchCashRows(range, responsePromise = fetchAccreditationComprobantes(range)) {
  const response = await responsePromise;

  return (response.rows || [])
    .filter((row) => !normalizeText(row.producto_format).includes('club') && normalizeText(row.estado) === 'conciliado' && !['true','1'].includes(String(row.rebotar_pago).toLowerCase()))
    .map((row) => {
      const effectiveCash = Number(row.cash_collected_neto ?? row.cash_collected ?? 0);
      const normalizedState = normalizeText(row.estado);
      const conciliado = normalizedState === 'conciliado' ? effectiveCash : 0;

      return {
        closer: getResponsibleCloser(row),
        cash_collected_usd: effectiveCash,
        cash_collected_ars_total: Number(row.cash_collected_neto_ars ?? row.cash_collected_ars ?? 0),
        cash_collected_conciliado: conciliado
      };
    })
    .filter((row) => shouldIncludeCloser(row.closer) && Number(row.cash_collected_usd || 0) > 0);
}

function buildCashData(rows, premioPct) {
  const normalizedPremioPct = normalizeCashPremioPct(premioPct);
  const premioFactor = normalizedPremioPct / 100;
  const grouped = groupByCloser(rows || [], (row) => {
    const total = Number(row.cash_collected_usd || 0);
    const conciliado = Number(row.cash_collected_conciliado || 0);

    return {
      cash_collected_usd: total,
      cash_collected_ars_total: Number(row.cash_collected_ars_total || 0),
      cash_collected_conciliado: conciliado
    };
  });

  const totalConciliado = grouped.reduce((sum, row) => sum + Number(row.cash_collected_conciliado || 0), 0);

  return grouped.map((row) => ({
    ...row,
    cash_collected_pct: totalConciliado > 0
      ? (Number(row.cash_collected_conciliado || 0) / totalConciliado) * 100
      : 0,
    cash_collected_premio: Number(row.cash_collected_conciliado || 0) * premioFactor
  }));
}

function orderComprobanteStates(states) {
  const priority = ['Conciliado', 'Rectificado', 'Rebotado', 'Sin estado'];
  return [...states].sort((a, b) => {
    const ai = priority.indexOf(a);
    const bi = priority.indexOf(b);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return a.localeCompare(b, 'es');
  });
}

async function loadComprobantesData(range, responsePromise = fetchAccreditationComprobantes(range)) {
  const response = await responsePromise;

  const map = new Map();
  const states = new Set();

  (response.rows || []).forEach((row) => {
    const closer = getResponsibleCloser(row);
    if (!shouldIncludeCloser(closer)) return;
    if (normalizeText(row.producto_format).includes('club')) return;

    const state = normalizeComprobanteState(row.estado);
    const key = buildComprobanteStateKey(state);
    const current = map.get(closer) || { closer, total_comprobantes: 0 };

    current[key] = Number(current[key] || 0) + 1;
    current.total_comprobantes += 1;

    map.set(closer, current);
    states.add(state);
  });

  return {
    rows: [...map.values()],
    states: orderComprobanteStates(states)
  };
}

function bindReportInfoButtons(container) {
  container.querySelectorAll('.metric-label').forEach((button) => {
    button.addEventListener('click', () => {
      const key = `${button.dataset.blockTitle}|${button.dataset.metricLabel}`;
      if (button.dataset.blockTitle === 'Comprobantes') {
        showMetricInfo({
          title: `Comprobantes · ${button.dataset.metricLabel}`,
          viewLabel: '"comprobantes"',
          dateLabel: '"f_acreditacion"',
          logic: `Cuenta comprobantes donde "estado" = "${button.dataset.metricLabel}" y los agrupa por "responsable_venta" (o "creado_por" si falta) dentro del rango filtrado por "f_acreditacion". En este bloque no se incluyen filas cuyo "producto_format" contiene "Club".`
        });
        return;
      }
      showMetricInfo(REPORTES_METRIC_INFO[key] || {
        title: `${button.dataset.blockTitle} · ${button.dataset.metricLabel}`,
        viewLabel: 'Depende del bloque',
        dateLabel: 'Depende del bloque',
        logic: `Esta métrica se calcula dentro del bloque "${button.dataset.blockTitle}" usando la vista diaria correspondiente.`
      });
    });
  });

  container.querySelectorAll('.report-block-title').forEach((button) => {
    button.addEventListener('click', () => {
      showMetricInfo(REPORTES_BLOCK_INFO[button.dataset.blockKey] || {
        title: button.dataset.blockKey,
        viewLabel: 'Depende del bloque',
        dateLabel: 'Depende del bloque',
        logic: `Este bloque agrupa métricas diarias del reporte "${button.dataset.blockKey}" usando la vista correspondiente.`
      });
    });
  });
}

function bindCashPremioForm() {
  const form = document.getElementById('cashPremioForm');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const status = document.getElementById('status');
    const permissions = await loadAuthPermissions();

    if (permissions.canEditReportesPremio !== true) {
      status.textContent = 'Solo los usuarios con acceso total pueden editar el premio.';
      return;
    }

    const input = document.getElementById('cashPremioPct');
    const saveButton = form.querySelector('button[type="submit"]');
    const premioPct = Number(input?.value);

    if (!Number.isFinite(premioPct) || premioPct < 0 || premioPct > 100) {
      status.textContent = 'El premio debe ser un porcentaje entre 0 y 100.';
      input?.focus();
      return;
    }

    if (saveButton) saveButton.disabled = true;
    status.textContent = 'Guardando premio de Cash Collected...';

    try {
      await window.metricasApi.saveReportesPremioConfig({
        cash_collected_premio_pct: premioPct
      });
      await loadReportes();
      const range = getRange();
      status.textContent = `Rango cargado: ${range.from} a ${range.to} | Premio actualizado a ${formatPercent(premioPct)}.`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      if (saveButton) saveButton.disabled = false;
    }
  });
}

function bindReportComments(container, range) {
  const form = container.querySelector('#reportCommentForm');

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      const status = document.getElementById('status');
      const closer = form.elements.closer?.value || '';
      const commentText = form.elements.comment_text?.value || '';
      const saveButton = form.querySelector('button[type="submit"]');

      if (!closer) {
        status.textContent = 'Elegí un closer para comentar.';
        return;
      }

      if (!commentText.trim()) {
        status.textContent = 'Escribí un comentario antes de guardarlo.';
        form.elements.comment_text?.focus();
        return;
      }

      if (saveButton) saveButton.disabled = true;
      status.textContent = 'Guardando comentario...';

      try {
        await window.metricasApi.saveReportComment({
          from: range.from,
          to: range.to,
          closer,
          comment_text: commentText
        });
        await loadReportes();
        status.textContent = `Rango cargado: ${range.from} a ${range.to} | Comentario guardado.`;
      } catch (error) {
        status.textContent = error.message;
      } finally {
        if (saveButton) saveButton.disabled = false;
      }
    });
  }

  container.querySelectorAll('.report-comment-read').forEach((button) => {
    button.addEventListener('click', async () => {
      const status = document.getElementById('status');
      button.disabled = true;
      status.textContent = 'Marcando comentario como leído...';

      try {
        await window.metricasApi.markReportCommentRead(button.dataset.commentId);
        await loadReportes();
        status.textContent = `Rango cargado: ${range.from} a ${range.to} | Comentario marcado como leído.`;
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
      }
    });
  });
}

async function loadReportes() {
  const status = document.getElementById('status');
  const container = document.getElementById('reportesContainer');
  const range = getRange();

  if (!range.from || !range.to) {
    status.textContent = 'Elegí un rango de fechas válido.';
    container.innerHTML = '';
    return;
  }

  if (range.from > range.to) {
    status.textContent = 'La fecha desde no puede ser mayor a la fecha hasta.';
    container.innerHTML = '';
    return;
  }

  status.textContent = 'Cargando reportes...';

  try {
    // Compartir sólo esta lectura: el conteo conserva todos los estados y el cash
    // aplica por separado sus reglas de conciliación y rebotes.
    const accreditationRequest = fetchAccreditationComprobantes(range);
    const [permissions, cashPremioResponse, agendaResumen, ventasResumen, cashRows, comprobantesData] = await Promise.all([
      loadAuthPermissions(),
      window.metricasApi.fetchReportesPremioConfig(),
      loadAgendaData(range),
      loadVentasData(range),
      fetchCashRows(range, accreditationRequest),
      loadComprobantesData(range, accreditationRequest)
    ]);

    const cashPremioConfig = cashPremioResponse?.config || { cash_collected_premio_pct: DEFAULT_CASH_PREMIO_PCT };
    const cashResumen = buildCashData(cashRows, cashPremioConfig.cash_collected_premio_pct);

    container.innerHTML = buildReportMarkup({
      agendaResumen,
      ventasResumen,
      cashResumen,
      cashPremioConfig,
      canEditReportesPremio: permissions.canEditReportesPremio === true,
      user: window.metricasAuthUser || null,
      comprobantesResumen: comprobantesData.rows,
      comprobantesStates: comprobantesData.states
    });

    bindReportInfoButtons(container);
    bindCashPremioForm();

    status.textContent = `Rango cargado: ${range.from} a ${range.to}`;
  } catch (error) {
    container.innerHTML = '';
    status.textContent = error.message;
  }
}

setupFilters();
document.getElementById('reload').addEventListener('click', loadReportes);
loadReportes();
