(function initComisionesPage() {
  const ALL_PEOPLE_VALUE = '__ALL__';
  const PIN_NONE_VALUE = '';
  const state = {
    month: '',
    activeTab: 'overview',
    loadVersion: 0,
    dashboardRequest: 0,
    configRequest: 0,
    dashboard: null,
    agendaRows: [],
    selectedPerson: '',
    webinarCampaign: '',
    webinarPerson: '',
    webinarType: '',
    clientSearch: '',
    reconciliationFilter: '',
    clubFilter: '',
    typeFilter: '',
    comprobanteSort: {
      key: 'date',
      direction: 'asc'
    },
    pinnedPersonColumn: '',
    pinnedAgendaColumn: '',
    agendaFilters: {
      search: '',
      setter: '',
      from: '',
      to: '',
      currentOrigin: [],
      quality: [],
      aplica: '',
      showMore: false
    },
    configMeta: null,
    rulesDraft: null,
    rolePeopleOptions: []
  };

  const statusNode = document.getElementById('commissionsStatus');
  const monthInput = document.getElementById('commissionsMonth');
  const personSelect = document.getElementById('commissionPersonSelect');
  const clientSearchInput = document.getElementById('commissionClientSearch');
  const pinnedPersonColumnSelect = document.getElementById('commissionPinnedColumnSelect');
  const reconciliationFilterSelect = document.getElementById('commissionReconciliationFilter');
  const clubFilterSelect = document.getElementById('commissionClubFilter');
  const typeFilterSelect = document.getElementById('commissionTypeFilter');
  const agendaSearchInput = document.getElementById('commissionAgendaSearch');
  const agendaDateFromInput = document.getElementById('commissionAgendaDateFrom');
  const agendaDateToInput = document.getElementById('commissionAgendaDateTo');
  const pinnedAgendaColumnSelect = document.getElementById('commissionAgendaPinnedColumnSelect');
  const agendaMoreFiltersNode = document.getElementById('commissionAgendaMoreFilters');
  const agendaToggleMoreButton = document.getElementById('commissionAgendaToggleMore');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderGhlIdCell(ghlId) {
    const normalizedId = String(ghlId || '').trim();
    if (!normalizedId) return '-';
    if (window.metricasGhl?.buildContactUrl) {
      const url = window.metricasGhl.buildContactUrl(normalizedId);
      if (url) {
        return `<a class="comisiones-external-link" href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(normalizedId)}</a>`;
      }
    }
    return escapeHtml(normalizedId);
  }

  function normalizeText(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function matchesApsetOrRt(value) {
    const normalized = normalizeText(value);
    if (!normalized) return false;
    return normalized.includes('apset') || /(^|[^a-z])rt([^a-z]|$)/.test(normalized);
  }

  function matchesApset(value) {
    return normalizeText(value).includes('apset');
  }

  function matchesVsl(value) {
    return normalizeText(value).includes('vsl');
  }

  function matchesAgendaCommissionChannel(value, setterName) {
    return isNahuelSetter(setterName) ? matchesApset(value) : matchesApsetOrRt(value);
  }

  function matchesCommissionOrigins(currentOrigin, firstOrigin, setterName) {
    const origins = [currentOrigin, firstOrigin];
    if (isNahuelSetter(setterName)) {
      return origins.some((value) => matchesApsetOrRt(value) || matchesVsl(value));
    }
    return origins.some(matchesApsetOrRt);
  }

  const integerFormatter = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  const currencyFormatter = new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const usdFormatter = new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2
  });

  function formatInteger(value) {
    return integerFormatter.format(Number(value || 0));
  }

  function formatPercent(value) {
    return `${(Number(value || 0) * 100).toFixed(2).replace('.', ',')}%`;
  }

  function formatCurrency(value) {
    return currencyFormatter.format(Number(value || 0));
  }

  function formatUsd(value) {
    return usdFormatter.format(Number(value || 0));
  }

  function formatSheetInteger(value) {
    return Number(value || 0) === 0 ? '' : formatInteger(value);
  }

  function formatSheetCurrency(value) {
    return Number(value || 0) === 0 ? '' : formatCurrency(value);
  }

  function formatSheetUsd(value) {
    return Number(value || 0) === 0 ? '' : formatUsd(value);
  }

  function formatSheetPercent(value) {
    return Number(value || 0) === 0 ? '' : formatPercent(value);
  }

  function formatDetailDate(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const [year, month, day] = raw.slice(0, 10).split('-');
    if (!year || !month || !day) return raw;
    return `${day}/${month}/${year}`;
  }

  function formatDetailDateTime(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (raw.includes('T')) {
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) {
        const parts = new Intl.DateTimeFormat('es-AR', {
          timeZone: 'America/Argentina/Buenos_Aires',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        }).formatToParts(parsed).reduce((acc, part) => {
          acc[part.type] = part.value;
          return acc;
        }, {});
        const date = `${parts.day}/${parts.month}/${parts.year}`;
        const time = `${parts.hour}:${parts.minute}`;
        return time === '00:00' ? date : `${date} ${time}`;
      }
    }
    const date = formatDetailDate(raw);
    const timeMatch = raw.match(/[T\s](\d{2}):(\d{2})/);
    if (!timeMatch) return date;
    const time = `${timeMatch[1]}:${timeMatch[2]}`;
    if (time === '00:00' || time === '03:00') return date;
    return `${date} ${time}`;
  }

  function formatDetailUsd(value) {
    return Number(value || 0) === 0 ? '' : formatUsd(value);
  }

  function formatDetailCurrency(value) {
    return Number(value || 0) === 0 ? '' : formatCurrency(value);
  }

  function formatDetailPercent(value) {
    return Number(value || 0) === 0 ? '' : formatPercent(value);
  }

  function formatDetailBoolean(value) {
    return value ? 'TRUE' : '';
  }

  function renderChequeBadge(value) {
    if (!value) return '';
    return '<span class="comisiones-cheque-badge" aria-label="Cheque" title="Cheque"><span aria-hidden="true">▭</span></span>';
  }

  function formatDetailText(value) {
    return String(value || '').trim();
  }

  function formatComprobanteProduct(detail) {
    if (normalizeText(detail?.tipo) === 'cobranza') return '-';
    return formatDetailText(detail?.product) || '-';
  }

  function renderComprobanteStatusBadge(value) {
    const status = normalizeText(value);
    if (status.includes('bono')) {
      return '<span class="comisiones-status-badge" aria-label="Bono" title="Bono">Bono</span>';
    }
    if (status.includes('rebot')) {
      return '<span class="comisiones-status-badge is-rejected" aria-label="Rebotado" title="Rebotado"><span aria-hidden="true">●</span></span>';
    }
    if (status.includes('concili')) {
      return '<span class="comisiones-status-badge is-ok" aria-label="Conciliado" title="Conciliado"><span aria-hidden="true">✓</span></span>';
    }
    return '<span class="comisiones-status-badge is-pending" aria-label="Pendiente" title="Pendiente"><span aria-hidden="true">◷</span></span>';
  }

  function buildDisplayComprobanteRows(details, isAllView) {
    if (!isAllView) return details;

    const groups = new Map();
    details.forEach((detail) => {
      const key = String(detail.transactionId || detail.id || '').trim();
      if (!key) return;
      const current = groups.get(key) || { primary: null, setter: null, renewals: [] };
      if (detail.isRenewal) current.renewals.push(detail);
      if (detail.role === 'Setter') {
        current.setter = detail;
      } else if (!current.primary || current.primary.role === 'Setter') {
        current.primary = detail;
      }
      if (!current.primary) current.primary = detail;
      groups.set(key, current);
    });

    return details.reduce((acc, detail) => {
      const key = String(detail.transactionId || detail.id || '').trim();
      if (!key) {
        acc.push(detail);
        return acc;
      }

      const group = groups.get(key);
      if (!group || group.primary !== detail) return acc;

      if (group.renewals.length) {
        acc.push({ ...detail,
          commissionPct: group.renewals.reduce((sum, row) => sum + Number(row.commissionPct || 0), 0),
          commissionAmount: group.renewals.reduce((sum, row) => sum + Number(row.commissionAmount || 0), 0),
          renewalBreakdown: group.renewals.map(row => ({ person: row.person, pct: row.commissionPct, amount: row.commissionAmount })),
          setter: '', setterPctDisplay: 0, setterCommissionDisplay: 0
        });
        return acc;
      }

      acc.push({
        ...detail,
        setter: group.setter?.person || detail.setter || '',
        setterPctDisplay: Number(group.setter?.commissionPct || 0),
        setterCommissionDisplay: Number(group.setter?.commissionAmount || 0)
      });
      return acc;
    }, []);
  }

  function getDetailSetterPct(detail) {
    return detail?.role === 'Setter'
      ? Number(detail.commissionPct || 0)
      : Number(detail?.setterPctDisplay || 0);
  }

  function getDetailSetterCommission(detail) {
    return detail?.role === 'Setter'
      ? Number(detail.commissionAmount || 0)
      : Number(detail?.setterCommissionDisplay || 0);
  }

  function sumDetailRows(rows, fieldName) {
    return (rows || []).reduce((sum, row) => sum + Number(row?.[fieldName] || 0), 0);
  }

  function isClubDetail(detail) {
    return normalizeText(detail?.category) === 'club' || normalizeText(detail?.product).includes('club');
  }

  function isClubOnlyView(rows) {
    return state.clubFilter === 'only' || (rows.length > 0 && rows.every(isClubDetail));
  }

  function displayedCashArs(detail) {
    return Number((isClubDetail(detail) ? (detail.grossArs ?? detail.grossCashArs ?? detail.cashArs) : detail.cashArs) || 0);
  }

  function displayedSalesArs(detail) {
    return isClubDetail(detail) ? displayedCashArs(detail) : Number(detail.facturacionArs || 0);
  }

  function buildComprobantesFooterRow(rows) {
    const visibleRows = rows || [];
    const clubOnly = isClubOnlyView(visibleRows);
    const usdRows = visibleRows.filter(detail => !isClubDetail(detail));
    return `
      <tfoot>
        <tr class="comisiones-detail-total-row">
          <td colspan="9">Totales visibles (${escapeHtml(formatInteger(visibleRows.length))})</td>
          <td>${formatCurrency(visibleRows.reduce((sum, detail) => sum + displayedSalesArs(detail), 0))}</td>
          <td>${formatCurrency(visibleRows.reduce((sum, detail) => sum + displayedCashArs(detail), 0))}</td>
          ${clubOnly ? '' : `<td>${formatUsd(sumDetailRows(usdRows, 'cashUsd'))}</td><td>${formatUsd(sumDetailRows(usdRows, 'facturacionUsd'))}</td>`}
          <td></td>
          ${clubOnly ? '' : '<td></td>'}
          <td></td>
          <td></td>
          <td>${formatCurrency(sumDetailRows(visibleRows, 'ivaArs'))}</td>
          <td>${formatCurrency(sumDetailRows(visibleRows, 'externalCommissionsArs'))}</td>
          <td>${formatCurrency(sumDetailRows(visibleRows, 'netTotalArs'))}</td>
          <td>${formatCurrency(sumDetailRows(visibleRows, 'commissionAmount'))}</td>
          <td></td>
          <td></td>
          <td>${formatCurrency(visibleRows.reduce((sum, detail) => sum + getDetailSetterCommission(detail), 0))}</td>
          <td></td>
        </tr>
      </tfoot>
    `;
  }

  function getComprobanteSortValue(detail, key) {
    switch (key) {
      case 'status': return normalizeText(detail?.status);
      case 'date': return String(detail?.dateTime || detail?.date || '');
      case 'tipo': return normalizeText(detail?.tipo);
      case 'cheque': return detail?.cheque ? 1 : 0;
      case 'acreditacionDate': return String(detail?.acreditacionDateTime || detail?.acreditacionDate || '');
      case 'product': return normalizeText(formatComprobanteProduct(detail));
      case 'paymentMethod': return normalizeText(detail?.paymentMethod);
      case 'clientName': return normalizeText(detail?.clientName);
      case 'closer': return normalizeText(detail?.closer);
      case 'cashArs': return displayedCashArs(detail);
      case 'facturacionArs': return displayedSalesArs(detail);
      case 'cashUsd': return Number(detail?.cashUsd || 0);
      case 'facturacionUsd': return Number(detail?.facturacionUsd || 0);
      case 'commissionPct': return Number(detail?.commissionPct || 0);
      case 'tc': return Number(detail?.tc || 0);
      case 'origin': return normalizeText(detail?.origin);
      case 'firstOrigin': return normalizeText(detail?.firstOrigin);
      case 'ivaArs': return Number(detail?.ivaArs || 0);
      case 'externalCommissionsArs': return Number(detail?.externalCommissionsArs || 0);
      case 'netTotalArs': return Number(detail?.netTotalArs || 0);
      case 'commissionAmount': return Number(detail?.commissionAmount || 0);
      case 'setter': return normalizeText(detail?.setter);
      case 'setterPct': return getDetailSetterPct(detail);
      case 'setterCommission': return getDetailSetterCommission(detail);
      case 'transactionId': return normalizeText(detail?.transactionId);
      default: return '';
    }
  }

  function compareComprobanteValues(aValue, bValue) {
    if (typeof aValue === 'number' || typeof bValue === 'number') {
      return Number(aValue || 0) - Number(bValue || 0);
    }
    return String(aValue || '').localeCompare(String(bValue || ''), 'es', { numeric: true, sensitivity: 'base' });
  }

  function sortComprobanteRows(rows) {
    const sortKey = state.comprobanteSort?.key;
    const direction = state.comprobanteSort?.direction === 'asc' ? 1 : -1;
    if (!sortKey) return rows || [];
    return [...(rows || [])].sort((a, b) => {
      const primary = compareComprobanteValues(
        getComprobanteSortValue(a, sortKey),
        getComprobanteSortValue(b, sortKey)
      );
      if (primary !== 0) return primary * direction;
      const fallbackDate = compareComprobanteValues(
        getComprobanteSortValue(a, 'acreditacionDate'),
        getComprobanteSortValue(b, 'acreditacionDate')
      );
      if (fallbackDate !== 0) return fallbackDate * -1;
      return compareComprobanteValues(a?.transactionId, b?.transactionId);
    });
  }

  function renderComprobanteSortHeader(label, key) {
    const isActive = state.comprobanteSort?.key === key;
    const direction = isActive ? state.comprobanteSort.direction : '';
    return `
      <button class="comisiones-sort-button${isActive ? ' is-active' : ''}" type="button" data-comprobante-sort="${escapeHtml(key)}">
        <span>${escapeHtml(label)}</span>
        <small>${isActive ? (direction === 'asc' ? 'Asc' : 'Desc') : ''}</small>
      </button>
    `;
  }

  function buildNotionPageUrl(pageId) {
    const id = String(pageId || '').trim();
    if (!id) return '';
    return `https://www.notion.so/${id.replace(/-/g, '')}`;
  }

  function getCurrentMonthValue() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  function getMonthLabel(monthValue) {
    const [year, month] = String(monthValue || '').split('-').map(Number);
    if (!year || !month) return 'sin mes';
    return new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
  }

  function getMonthRange(monthValue) {
    const [year, month] = String(monthValue || '').split('-').map(Number);
    if (!year || !month) return { from: '', to: '' };
    const from = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0);
    const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay.getDate()).padStart(2, '0')}`;
    return { from, to };
  }

  function addDays(dateValue, days) {
    const [year, month, day] = String(dateValue || '').split('-').map(Number);
    if (!year || !month || !day) return '';
    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() + Number(days || 0));
    return date.toISOString().slice(0, 10);
  }

  function setStatus(message, tone = '') {
    statusNode.textContent = message;
    statusNode.dataset.tone = tone;
  }

  const dirtyCommissionPanels = new Set(['overview', 'person', 'agendas', 'webinar', 'rules']);

  function renderActiveCommissionPanel() {
    const tab = state.activeTab;
    if (!dirtyCommissionPanels.has(tab)) return;
    if (tab === 'rules') {
      if (!state.rulesDraft) return;
      renderRulesEditor();
    } else {
      if (!state.dashboard) return;
      if (tab === 'overview') renderSheetOverview(state.dashboard);
      else if (tab === 'person') renderPersonPanel();
      else if (tab === 'agendas') renderAgendaPanel();
      else if (tab === 'webinar') renderWebinarPanel();
    }
    dirtyCommissionPanels.delete(tab);
  }

  function queueCommissionPanel(tab) {
    dirtyCommissionPanels.add(tab);
    if (state.activeTab === tab) renderActiveCommissionPanel();
  }

  function resetCommissionPanelResults() {
    state.loadVersion += 1;
    state.dashboardRequest += 1;
    state.configRequest += 1;
    state.rulesDraft = null;
    state.configMeta = null;
    pendingPageLoads.delete(state.month);
    state.dashboard = null;
    state.agendaRows = [];
    const loading = '<div class="card" role="status">Cargando el mes seleccionado…</div>';
    for (const [tab, ids] of Object.entries({
      overview: ['commissionsSheetOverview'],
      person: ['commissionPersonSummary', 'commissionPersonDetails'],
      agendas: ['commissionAgendaSummary', 'commissionAgendaDetails'],
      webinar: ['commissionWebinarPanel']
    })) {
      dirtyCommissionPanels.add(tab);
      ids.forEach((id, index) => { document.getElementById(id).innerHTML = index === 0 ? loading : ''; });
    }
  }

  function setActiveTab(tabKey) {
    state.activeTab = tabKey;
    document.querySelectorAll('.comisiones-tab').forEach((button) => {
      const isActive = button.dataset.tab === tabKey;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.comisiones-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.dataset.panel === tabKey);
    });
    renderActiveCommissionPanel();
  }

  function fillPinnedColumnSelect(selectNode, options, selectedValue) {
    if (!selectNode) return;
    selectNode.innerHTML = (options || [])
      .map((option) => `<option value="${escapeHtml(option.value)}"${String(option.value) === String(selectedValue || '') ? ' selected' : ''}>${escapeHtml(option.label)}</option>`)
      .join('');
  }

  function buildPinnedOptionsFromTable(tableRoot) {
    const headers = Array.from(tableRoot?.querySelectorAll('thead th') || []);
    return [
      { value: PIN_NONE_VALUE, label: 'Ninguna' },
      ...headers.map((header, index) => ({
        value: String(index + 1),
        label: header.querySelector('.comisiones-sort-button > span')?.textContent.trim()
          || header.textContent.trim()
          || `Columna ${index + 1}`
      }))
    ];
  }

  function applyPinnedColumn(tableRoot, columnValue) {
    if (!tableRoot) return;
    const columnIndex = Number(columnValue || 0);
    tableRoot.querySelectorAll('.comisiones-pinned-cell').forEach((cell) => {
      cell.classList.remove('comisiones-pinned-cell', 'is-header');
    });
    if (!Number.isInteger(columnIndex) || columnIndex < 1) return;

    tableRoot.querySelectorAll(`tr > *:nth-child(${columnIndex})`).forEach((cell) => {
      cell.classList.add('comisiones-pinned-cell');
      if (cell.tagName === 'TH') cell.classList.add('is-header');
    });
  }

  function bindPinnedColumnHeaders(tableRoot, selectNode, stateKey) {
    if (!tableRoot) return;
    tableRoot.querySelectorAll('thead th').forEach((header, index) => {
      const columnValue = String(index + 1);
      header.classList.add('comisiones-pin-header');
      header.title = 'Click para inmovilizar esta columna';
      header.addEventListener('click', (event) => {
        if (event.target.closest('[data-comprobante-sort]')) return;
        state[stateKey] = state[stateKey] === columnValue ? PIN_NONE_VALUE : columnValue;
        fillPinnedColumnSelect(selectNode, buildPinnedOptionsFromTable(tableRoot), state[stateKey]);
        applyPinnedColumn(tableRoot, state[stateKey]);
      });
    });
  }

  function cloneConfig(config) {
    return JSON.parse(JSON.stringify(config || {}));
  }

  function collectRolePeopleOptions() {
    const names = new Set();
    (state.dashboard?.details || []).forEach((detail) => {
      [detail.person, detail.closer, detail.setter].forEach((name) => {
        const trimmed = String(name || '').trim();
        if (trimmed) names.add(trimmed);
      });
    });
    (state.rulesDraft?.personRoles || []).forEach((row) => {
      const trimmed = String(row?.person || '').trim();
      if (trimmed) names.add(trimmed);
    });
    return [...names].sort((a, b) => a.localeCompare(b, 'es'));
  }

  function ensureRoleRows(config) {
    const names = collectRolePeopleOptions();
    state.rolePeopleOptions = names;
    const current = Array.isArray(config.personRoles) ? config.personRoles : [];
    const byPerson = new Map(current.map((row) => [String(row.person || '').trim().toLowerCase(), row]));
    config.personRoles = names.map((person) => byPerson.get(person.toLowerCase()) || { person, role: 'Closer' });
  }

  function getMonthParts(monthValue) {
    const [year, month] = String(monthValue || '').split('-').map(Number);
    return {
      year: Number.isFinite(year) ? year : '',
      month: Number.isFinite(month) ? month : ''
    };
  }

  function formatRoleLabel(role) {
    const normalized = String(role || '').trim().toLowerCase();
    if (normalized === 'closer') return 'Closers';
    if (normalized === 'setter') return 'Setters';
    return role || '-';
  }

  function buildAgendaCountButton(person, count) {
    const safeCount = Number(count || 0);
    if (safeCount <= 0) return formatSheetInteger(safeCount);
    const preset = isNahuelSetter(person) ? ' data-agenda-preset="nahuel"' : '';
    return `<button class="comisiones-inline-link comisiones-agenda-link" type="button" data-agenda-person="${escapeHtml(person)}"${preset}>${formatInteger(safeCount)}</button>`;
  }

  function getAgendaRowsCountForPerson(person) {
    const webinar = state.dashboard?.webinarSetters?.find(row => normalizeText(row.person) === normalizeText(person));
    if (webinar) return webinar.agendas;
    const normalizedPerson = normalizeText(person);
    if (!normalizedPerson) return 0;
    return state.agendaRows.filter((row) => normalizeText(row.setter) === normalizedPerson && row.commissionQualified).length
      + (state.dashboard?.agendaCredits || []).filter(row => normalizeText(row.person) === normalizedPerson).reduce((sum,row) => sum + row.additionalCount, 0);
  }

  function isNahuelSetter(value) {
    const normalized = normalizeText(value);
    return normalized === 'nahuel iasci' || normalized === 'nahue' || normalized === 'nahuel';
  }

  function isQualifiedAgendaRow(row) {
    if (!row?.setter || !row?.agendaDate) return false;
    return hasCommissionAgendaSignals(row);
  }

  function hasCommissionAgendaSignals(row) {
    if (normalizeText(row.agendo) !== 'agendo') return false;
    if (normalizeText(row.aplica) !== 'aplica') return false;

    if (isNahuelSetter(row.setter)) {
      return matchesApset(row.currentOrigin);
    }

    return matchesCommissionOrigins(row.currentOrigin, row.firstOrigin, row.setter);
  }

  function fillSimpleSelect(selectNode, values, selectedValue = '') {
    if (!selectNode) return;
    const options = ['<option value="">Todos</option>'];
    (values || []).forEach((value) => {
      const text = String(value || '').trim();
      if (!text) return;
      options.push(`<option value="${escapeHtml(text)}">${escapeHtml(text)}</option>`);
    });
    selectNode.innerHTML = options.join('');
    selectNode.value = selectedValue || '';
  }

  function renderAgendaQualityChecks() {
    renderAgendaCheckgroup({
      containerId: 'commissionAgendaQualityChecks',
      values: uniqueSortedValues(state.agendaRows, 'quality'),
      selectedValues: state.agendaFilters.quality,
      emptyLabel: 'Sin calidades',
      onChange: (values) => {
        state.agendaFilters.quality = values;
        queueCommissionPanel('agendas');
      }
    });
  }

  function renderAgendaCurrentOriginChecks() {
    renderAgendaCheckgroup({
      containerId: 'commissionAgendaCurrentOriginChecks',
      values: uniqueSortedAgendaOrigins(state.agendaRows),
      selectedValues: state.agendaFilters.currentOrigin,
      emptyLabel: 'Sin primeros orígenes ni orígenes actuales',
      onChange: (values) => {
        state.agendaFilters.currentOrigin = values;
        queueCommissionPanel('agendas');
      }
    });
  }

  function renderAgendaCheckgroup({ containerId, values, selectedValues, emptyLabel, onChange }) {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (!(values || []).length) {
      container.innerHTML = `<span class="comisiones-checkgroup-empty">${escapeHtml(emptyLabel || 'Sin opciones')}</span>`;
      return;
    }

    const selected = new Set((selectedValues || []).map((value) => normalizeText(value)));
    const selectedCount = (selectedValues || []).length;
    container.innerHTML = `
      <details class="comisiones-filter-dropdown">
        <summary>
          <span class="comisiones-filter-dropdown-label" data-dropdown-label>${selectedCount ? `${selectedCount} seleccionados` : 'Todos'}</span>
          <span class="comisiones-filter-dropdown-caret" aria-hidden="true">⌄</span>
        </summary>
        <div class="comisiones-filter-dropdown-menu">
          <button class="comisiones-filter-dropdown-clear" type="button">Limpiar selección</button>
          <div class="comisiones-filter-dropdown-options">
            ${values.map((value) => `
              <label class="comisiones-checkpill">
                <input type="checkbox" value="${escapeHtml(value)}" ${selected.has(normalizeText(value)) ? 'checked' : ''} />
                <span>${escapeHtml(value)}</span>
              </label>
            `).join('')}
          </div>
        </div>
      </details>
    `;

    const updateDropdownLabel = () => {
      const checkedCount = container.querySelectorAll('input[type="checkbox"]:checked').length;
      const label = container.querySelector('[data-dropdown-label]');
      if (label) label.textContent = checkedCount ? `${checkedCount} seleccionados` : 'Todos';
    };
    const emitChange = () => {
      onChange?.([...container.querySelectorAll('input[type="checkbox"]:checked')].map((node) => node.value || ''));
      updateDropdownLabel();
    };

    const dropdown = container.querySelector('.comisiones-filter-dropdown');
    dropdown?.addEventListener('toggle', () => {
      if (!dropdown.open) return;
      document.querySelectorAll('.comisiones-filter-dropdown[open]').forEach((node) => {
        if (node !== dropdown) node.removeAttribute('open');
      });
    });

    container.querySelector('.comisiones-filter-dropdown-clear')?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      container.querySelectorAll('input[type="checkbox"]').forEach((input) => {
        input.checked = false;
      });
      emitChange();
    });

    container.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      input.addEventListener('change', () => {
        emitChange();
      });
    });
  }

  function isConciliatedDetail(detail) {
    const statusValues = [
      detail?.conciliado,
      detail?.status
    ].map((value) => normalizeText(value)).filter(Boolean);

    if (statusValues.some((value) => value.includes('sin conciliar'))) return false;
    return statusValues.some((value) => value.includes('concili'));
  }

  function getAllCommissionDetails() {
    return state.dashboard?.details || [];
  }

  function getFilteredCommissionDetails() {
    const details = getAllCommissionDetails();
    const reconciliationFiltered = state.reconciliationFilter === 'conciliated'
      ? details.filter(isConciliatedDetail)
      : state.reconciliationFilter === 'not_conciliated'
        ? details.filter((detail) => !isConciliatedDetail(detail))
        : details;
    const clubFiltered = state.clubFilter === 'only'
      ? reconciliationFiltered.filter((detail) => normalizeText(detail.category) === 'club')
      : state.clubFilter === 'exclude'
        ? reconciliationFiltered.filter((detail) => normalizeText(detail.category) !== 'club')
        : reconciliationFiltered;
    const typeFiltered = state.typeFilter
      ? clubFiltered.filter((detail) => normalizeText(detail.tipo) === state.typeFilter)
      : clubFiltered;

    const search = normalizeText(state.clientSearch);
    if (!search) return typeFiltered;
    return typeFiltered.filter((detail) => normalizeText(detail.clientName).includes(search));
  }

  function buildPeopleFromDetails(details) {
    const peopleMap = new Map();

    (details || []).forEach((detail) => {
      const key = `${normalizeText(detail.area)}|${normalizeText(detail.person)}|${normalizeText(detail.role)}`;
      const current = peopleMap.get(key) || {
        area: detail.area,
        person: detail.person,
        role: detail.role,
        totalCommission: 0,
        totalBase: 0,
        transactionCount: 0,
        agendas: 0,
        clubSalesSequential: 0
      };

      current.totalCommission += Number(detail.commissionAmount || 0);
      current.totalBase += Number(detail.baseAmount || 0);
      current.transactionCount += 1;
      current.agendas = Math.max(current.agendas, Number(detail.counters?.agendas || 0));
      if (detail.role === 'Setter') {
        current.agendas = Math.max(current.agendas, getAgendaRowsCountForPerson(detail.person));
      }
      current.clubSalesSequential = Math.max(current.clubSalesSequential, Number(detail.counters?.clubSalesSequential || 0));
      peopleMap.set(key, current);
    });

    return [...peopleMap.values()].sort((a, b) => b.totalCommission - a.totalCommission || a.person.localeCompare(b.person, 'es'));
  }

  function buildCloserPeopleFromDetails(details) {
    const peopleMap = new Map();

    (details || []).forEach((detail) => {
      const closerName = String((detail.isRenewal ? detail.person : detail.closer) || '').trim();
      if (!closerName) return;

      const key = normalizeText(closerName);
      const current = peopleMap.get(key) || {
        area: detail.area || 'Comercial',
        person: closerName,
        role: detail.isRenewal ? 'Renovaciones' : 'Responsable de venta',
        totalCommission: 0,
        otherSetterCommission: 0,
        totalBase: 0,
        transactionCount: 0,
        agendas: 0,
        clubSalesSequential: 0,
        seenTransactions: new Set()
      };

      if (detail.role === 'Setter' && normalizeText(detail.person) !== key) {
        current.otherSetterCommission += Number(detail.commissionAmount || 0);
      } else {
        current.totalCommission += Number(detail.commissionAmount || 0);
      }
      const transactionKey = String(detail.transactionId || detail.id || '').trim();
      if (transactionKey && !current.seenTransactions.has(transactionKey)) {
        current.seenTransactions.add(transactionKey);
        current.totalBase += Number(detail.baseAmount || 0);
        current.transactionCount += 1;
      }
      current.clubSalesSequential = Math.max(current.clubSalesSequential, Number(detail.counters?.clubSalesSequential || 0));
      peopleMap.set(key, current);
    });

    return [...peopleMap.values()]
      .map((person) => ({
        area: person.area,
        person: person.person,
        role: person.role,
        totalCommission: person.totalCommission,
        otherSetterCommission: person.otherSetterCommission,
        totalBase: person.totalBase,
        transactionCount: person.transactionCount,
        agendas: person.agendas,
        clubSalesSequential: person.clubSalesSequential
      }))
      .sort((a, b) => b.totalCommission - a.totalCommission || a.person.localeCompare(b.person, 'es'));
  }

  function getReconciliationFilterLabel() {
    if (state.reconciliationFilter === 'conciliated') return 'conciliados';
    if (state.reconciliationFilter === 'not_conciliated') return 'no conciliados';
    return 'todos';
  }

  function getClubFilterLabel() {
    if (state.clubFilter === 'only') return 'solo club';
    if (state.clubFilter === 'exclude') return 'sin club';
    return 'todo';
  }

  function getTypeFilterLabel() {
    if (state.typeFilter === 'venta') return 'venta';
    if (state.typeFilter === 'cobranza') return 'cobranza';
    return 'todo';
  }

  function updateCommissionsStatus() {
    const details = getAllCommissionDetails();
    setStatus(`Comisiones cargadas para ${getMonthLabel(state.month)}. ${formatInteger(new Set(details.map((detail) => detail.transactionId).filter(Boolean)).size)} transacciones y ${formatInteger(details.length)} líneas de comisión.`);
  }

  function uniqueSortedValues(rows, field) {
    return [...new Set(
      (rows || [])
        .map((row) => String(row?.[field] || '').trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, 'es'));
  }

  function uniqueSortedAgendaOrigins(rows) {
    return [...new Set(
      (rows || [])
        .flatMap((row) => [row?.firstOrigin, row?.currentOrigin])
        .map((value) => String(value || '').trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, 'es'));
  }

  function resolveAgendaDateForMonth(rawDate, bounds, row) {
    const raw = String(rawDate || '').trim();
    const datePart = raw.slice(0, 10);
    if (!datePart) return '';
    if (bounds?.from && bounds?.to && datePart >= bounds.from && datePart <= bounds.to) return datePart;

    const nextMonthBoundary = addDays(bounds?.to, 1);
    const isMidnightBoundary = nextMonthBoundary
      && datePart === nextMonthBoundary
      && /^T?00:00:00(?:\\.000)?(?:Z)?$/.test(raw.slice(10));

    if (isMidnightBoundary && hasCommissionAgendaSignals(row)) return bounds.to;
    return datePart;
  }

  function normalizeAgendaRows(rows, bounds = {}) {
    return (rows || [])
      .map((row) => {
        const normalized = {
          id: String(row.id || '').trim(),
          clientName: String(row.nombre || '').trim() || 'Sin nombre',
          ghlid: String(row.ghlid || '').trim(),
          setter: String(row.setter || '').trim(),
          closer: String(row.closer || '').trim(),
          agendaDate: '',
          callDate: String(row.fecha_llamada || '').trim().slice(0, 10),
          currentOrigin: String(row.origen_actual || '').trim(),
          firstOrigin: String(row.primer_origen || '').trim(),
          quality: String(row.calidad_lead || '').trim(),
          strategy: String(row.estrategia_a || '').trim(),
          agendo: String(row.agendo || '').trim(),
          aplica: String(row.aplica || '').trim(),
          llamada: String(row.llamada_meg || '').trim(),
          productInterest: String(row.producto_de_interes || '').trim(),
          productSold: String(row.producto_adq || '').trim(),
          megStage: String(row.embudo_meg || '').trim(),
          clubStage: String(row.embudo_club || '').trim(),
          settingFollowup: String(row.seguimiento_setting || '').trim(),
          mail: String(row.mail || '').trim(),
          phone: String(row.telefono || row.whatsapp || '').trim(),
          commissionQualified: false
        };
        normalized.agendaDate = resolveAgendaDateForMonth(row.fecha_agenda, bounds, normalized);
        return normalized;
      })
      .filter((row) => row.agendaDate && (!bounds.from || row.agendaDate >= bounds.from) && (!bounds.to || row.agendaDate <= bounds.to))
      .map((row) => ({
        ...row,
        commissionQualified: isQualifiedAgendaRow(row)
      }))
      .sort((a, b) => String(b.agendaDate || '').localeCompare(String(a.agendaDate || '')) || a.clientName.localeCompare(b.clientName, 'es'));
  }

  function filterAgendaRows(rows, filters) {
    return (rows || []).filter((row) => {
      const search = normalizeText(filters.search);
      const digits = search.replace(/\D/g, '');
      const isPhoneSearch = digits.length >= 4 && /^[+\d\s().-]+$/.test(search);
      if (search && !(isPhoneSearch
        ? String(row.phone || '').replace(/\D/g, '').endsWith(digits)
        : search.split(/\s+/).every((part) => normalizeText(row.clientName).includes(part)))) return false;
      if (filters.setter && normalizeText(row.setter) !== normalizeText(filters.setter)) return false;
      if (filters.from && row.agendaDate && row.agendaDate < filters.from) return false;
      if (filters.to && row.agendaDate && row.agendaDate > filters.to) return false;
      if (Array.isArray(filters.quality) && filters.quality.length) {
        const allowedQualities = filters.quality.map((value) => normalizeText(value));
        if (!allowedQualities.includes(normalizeText(row.quality))) return false;
      }
      if (filters.aplica && normalizeText(row.aplica) !== normalizeText(filters.aplica)) return false;
      const allowedCurrentOrigins = Array.isArray(filters.currentOrigin) ? filters.currentOrigin.map((value) => normalizeText(value)) : [];
      if (allowedCurrentOrigins.length
        && !allowedCurrentOrigins.includes(normalizeText(row.currentOrigin))
        && !allowedCurrentOrigins.includes(normalizeText(row.firstOrigin))) return false;
      return true;
    });
  }

  function getCommissionCurrentOriginFilterValuesForPerson(person) {
    const values = state.agendaRows.flatMap((row) => [row.currentOrigin, row.firstOrigin]);
    return [...new Set(values
      .filter((value) => matchesAgendaCommissionChannel(value, person))
      .map((value) => String(value || '').trim())
      .filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  }

  function groupPeopleByRole(people) {
    const groups = new Map();
    (people || []).forEach((person) => {
      const key = formatRoleLabel(person.role);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(person);
    });

    return [...groups.entries()].map(([role, rows]) => ({ role, rows }));
  }

  function qualifiesForSettingCount(detail, setterName = detail?.person) {
    return detail?.role === 'Setter' && normalizeText(detail.person) === normalizeText(setterName) && detail.category === 'MEG';
  }

  function commissionConcept(line) {
    if (line.isBonus || line.category === 'Bono') return 'Bono';
    if (line.isRenewal || line.role === 'Renovaciones') return 'Renovaciones';
    if (line.role === 'Setter') return line.sector === 'webinar' ? 'Setting Webinar' : 'Setting';
    return 'Cierre';
  }

  function renderMemberLine(line) {
    const bonus = commissionConcept(line) === 'Bono';
    const url = window.metricasGhl?.buildContactUrl?.(line.ghlid);
    const client = escapeHtml(line.clientName || (bonus ? 'Bono aprobado' : 'Sin nombre'));
    const label = url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${client}</a>` : client;
    const campaign = line.sector === 'webinar' ? webinarCampaignLabel(getWebinarCampaign(line)) : '';
    const counterpart = line.role === 'Setter' ? line.closer : line.setter;
    const role = line.role === 'Setter' ? 'Closer' : 'Setter';
    return `<tr>
      <td><strong>${label}</strong><small>${escapeHtml([line.tipo, line.product].filter(Boolean).join(' · '))}</small>
        ${bonus ? '' : renderWebinarReceiptLink(line)}</td>
      <td><strong>${formatCurrency(line.commissionAmount)}</strong><small>${line.commissionPct == null || bonus ? '' : formatPercent(line.commissionPct)}</small></td>
      <td>${commissionConcept(line)}<small>${escapeHtml(sheetDisplayName(line.person))}</small>
        ${counterpart ? `<small>${role} · ${escapeHtml(sheetDisplayName(counterpart))}</small>` : ''}
        ${campaign ? `<small>${escapeHtml(campaign)}</small>` : ''}</td>
      <td>${escapeHtml(formatDetailDate(line.acreditacionDate || line.date) || '—')}
        ${line.date ? `<small>Venta · ${escapeHtml(formatDetailDate(line.date))}</small>` : ''}
        <small>${escapeHtml(line.status || '')}</small></td>
      <td>${bonus ? '—' : formatCurrency(line.grossArs ?? line.grossCashArs ?? line.cashArs)}${renderWebinarClubDeductions(line)}</td>
      <td>${bonus ? '—' : formatCurrency(line.baseAmount)}</td>
    </tr>`;
  }

  function renderNahuelItem(detail) {
    if (detail.isBonus || detail.category === 'Bono') {
      return `<li>${escapeHtml(detail.sourceRule || 'Bono aprobado')} · <strong>${formatCurrency(detail.commissionAmount)}</strong></li>`;
    }
    const type = normalizeText(detail.tipo);
    const isCollection = type === 'cobranza';
    const contactUrl = window.metricasGhl?.buildContactUrl?.(detail.ghlid);
    const clientLabel = escapeHtml(detail.clientName || 'Sin nombre');
    const clientHtml = contactUrl
      ? `<a class="comisiones-external-link" href="${escapeHtml(contactUrl)}" target="_blank" rel="noreferrer">${clientLabel}</a>`
      : clientLabel;
    const accreditationDate = formatDetailDate(detail.acreditacionDate || detail.date);
    const saleDate = formatDetailDate(detail.date);
    const dateLabel = isCollection
      ? `Acreditada: ${escapeHtml(accreditationDate || '-')}${saleDate && saleDate !== accreditationDate ? ` · Venta original: ${escapeHtml(saleDate)}` : ''}`
      : escapeHtml(saleDate || accreditationDate || '-');

    return `
      <li>
        <div class="comisiones-setting-item-head">
          <strong>${clientHtml}</strong>
          <span class="comisiones-setting-badge ${isCollection ? 'is-collection' : 'is-sale'}">${isCollection ? 'Cobranza' : 'Venta'}</span>
        </div>
        <span class="sales-analysis-detail-meta">
          ${dateLabel} · ${escapeHtml(detail.product || (isCollection ? 'Cobranza' : '-'))} · Closer: ${escapeHtml(sheetDisplayName(detail.closer) || '-')}
        </span>
        <span class="sales-analysis-detail-meta">
          Primer origen: ${escapeHtml(detail.firstOrigin || '-')} · Origen actual: ${escapeHtml(detail.origin || '-')}
          ${detail.sourceRule ? ` · ${escapeHtml(detail.sourceRule)}` : ''}
        </span>
        <span class="sales-analysis-detail-meta">
          Cash collected neto: ${escapeHtml(formatDetailCurrency(detail.baseAmount) || '$ 0,00')} · Comisión ${escapeHtml(detail.person)}: ${escapeHtml(formatDetailPercent(detail.commissionPct) || '0,00%')} · <strong>${escapeHtml(formatDetailCurrency(detail.commissionAmount) || '$ 0,00')}</strong>
        </span>
      </li>
    `;
  }

  function nahuelSection(line) {
    if (line.isBonus || line.category === 'Bono') return 'Bonos';
    if (line.category === 'Club') return 'Ventas de Club';
    if (qualifiesForSettingCount(line)) {
      return normalizeText(line.tipo) === 'cobranza' ? 'Cobranzas de setting' : 'Ventas de setting';
    }
    return commissionConcept(line);
  }

  function renderNahuelSections(lines) {
    const sections = new Map([['Ventas de setting', []], ['Cobranzas de setting', []]]);
    for (const line of lines) {
      const label = nahuelSection(line);
      if (!sections.has(label)) sections.set(label, []);
      sections.get(label).push(line);
    }
    return `<div class="comisiones-setting-detail-body">${[...sections].map(([label, items]) => {
      const subtotal = items.reduce((sum, item) => sum + Number(item.commissionAmount || 0), 0);
      return `<section class="comisiones-setting-detail-section">
        <h4>${label} (${items.length}) · ${formatCurrency(subtotal)}</h4>
        ${items.length ? `<ol class="sales-analysis-detail-list">${items.map(renderNahuelItem).join('')}</ol>`
          : '<p>Sin movimientos este mes.</p>'}
      </section>`;
    }).join('')}</div>`;
  }

  function showMemberCommissions(row, settingOnly = false) {
    const nahuel = isNahuelSetter(row.person);
    const selected = nahuel && settingOnly ? row.lines.filter(line => qualifiesForSettingCount(line)) : row.lines;
    const lines = [...selected].sort((a,b) => String(b.acreditacionDate || b.date || '').localeCompare(String(a.acreditacionDate || a.date || '')));
    const groups = new Map();
    const receipts = new Set();
    for (const line of lines) {
      const concept = nahuel ? nahuelSection(line) : commissionConcept(line);
      if (line.transactionId) receipts.add(line.transactionId);
      groups.set(concept, (groups.get(concept) || 0) + Number(line.commissionAmount || 0));
    }
    const total = selected.reduce((sum, line) => sum + Number(line.commissionAmount || 0), 0);
    const dialog = document.createElement('dialog');
    dialog.className = 'commission-area-audit commission-member';
    dialog.setAttribute('aria-labelledby', 'commission-member-name');
    dialog.innerHTML = `
      <header><div><h2 id="commission-member-name">${escapeHtml(row.person)}</h2>
        <small>${escapeHtml(getMonthLabel(state.month))} · ${receipts.size} ${receipts.size === 1 ? 'comprobante' : 'comprobantes'}</small></div>
        <button type="button" class="button-secondary" data-close-member autofocus>Cerrar</button></header>
      <div class="commission-member-totals">
        <div>${nahuel && settingOnly ? 'Total de setting' : 'Total a cobrar'}<strong>${formatCurrency(total)}</strong></div>
        ${[...groups].map(([label,amount]) => `<div>${label}<strong>${formatCurrency(amount)}</strong></div>`).join('')}
      </div>
      ${nahuel ? renderNahuelSections(lines) : `<div class="commission-area-audit-table" tabindex="0" role="region" aria-label="Desglose de comisiones">
        <table><thead><tr><th>Cliente / comprobante</th><th>Comisión ARS</th><th>Concepto</th><th>Acreditación</th>
          <th>Cobrado ARS</th><th>Base comisionable ARS</th></tr></thead>
          <tbody>${lines.map(renderMemberLine).join('')}</tbody>
          <tfoot><tr><td>Total a cobrar</td><td colspan="5">${formatCurrency(row.total)}</td></tr></tfoot>
        </table>
      </div>`}`;
    const trigger = document.activeElement;
    dialog.querySelector('[data-close-member]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); trigger?.focus(); }, { once: true });
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function renderSettingCountButton(person, count) {
    const safeCount = Number(count || 0);
    if (safeCount <= 0) return '';
    return `<button class="comisiones-inline-link comisiones-setting-link" type="button" data-person="${escapeHtml(person)}">${formatInteger(safeCount)}</button>`;
  }

  function renderSettingCommissionButton(person, amount) {
    const safeAmount = Number(amount || 0);
    if (safeAmount <= 0) return '';
    return `<button class="comisiones-inline-link comisiones-setting-link" type="button" data-person="${escapeHtml(person)}">${escapeHtml(formatCurrency(safeAmount))}</button>`;
  }

  function getSetterSummaryPct(person, agendas, fallback) {
    const webinar = state.dashboard?.webinarSetters?.find(row => normalizeText(row.person) === normalizeText(person));
    if (webinar) return webinar.pct;
    if (!isNahuelSetter(person) || !state.dashboard?.config) return fallback;
    const config = state.dashboard.config;
    const fixed = (config.setterFixedOverrides || []).find(row => row.enabled && normalizeText(row.person) === normalizeText(person));
    if (fixed) return Number(fixed.pct);
    let pct = Number(config.global?.minimumSetterPct ?? fallback);
    [...(config.agendaScale || [])].sort((a,b) => Number(a.min) - Number(b.min)).forEach(tier => {
      if (agendas >= Number(tier.min)) pct = Number(tier.pct);
    });
    return pct;
  }

  function buildSheetRows(details) {
    const rowsMap = new Map();

    (details || []).forEach((detail) => {
      // La cuenta de Brenda figura como Carola en los cierres. Agrupar sólo en la vista general.
      const person = normalizeText(detail.person) === 'carola damato' ? 'Brenda Damato' : (detail.person || '-');
      const key = normalizeText(person) || person;
      const current = rowsMap.get(key) || {
        type: 'setters',
        role: 'Setters',
        person,
        lines: [],
        hasCloserRole: false,
        hasSetterRole: false,
        hasRenewalRole: false,
        ventasMeg: 0,
        ventasClub: 0,
        ventasSetting: 0,
        agendas: 0,
        settingPct: null,
        facturacion: 0,
        cc: 0,
        comisionMegUsd: 0,
        comisionMegArs: 0,
        comisionClubArs: 0,
        comisionSetting: 0,
        comisionBono: 0,
        bonoUsd: 0,
        total: 0
      };

      current.lines.push(detail);
      if (detail.role === 'Renovaciones') current.hasRenewalRole = true;
      if (detail.role === 'Closer') current.hasCloserRole = true;
      if (detail.role === 'Setter') current.hasSetterRole = true;

      const type = String(detail.tipo || '').trim().toLowerCase();
      const isSale = type === 'venta';
      const isOwnCloserTransaction = normalizeText(detail.closer) === normalizeText(detail.person);

      if (detail.category === 'Bono') {
        current.agendas = Math.max(current.agendas, Number(detail.counters?.agendas || 0));
        current.comisionBono += Number(detail.commissionAmount || 0);
        current.bonoUsd += Number(detail.bonusUsd || 0);
        current.total += Number(detail.commissionAmount || 0);
        rowsMap.set(key, current);
        return;
      }

      if (['Closer', 'Renovaciones'].includes(detail.role) && detail.category === 'MEG' && isSale) current.ventasMeg += 1;
      if (detail.role === 'Closer' && detail.category === 'Club' && isSale) current.ventasClub += 1;
      if (
        detail.role === 'Setter'
        && detail.category === 'Club'
        && isSale
        && isOwnCloserTransaction
      ) current.ventasClub += 1;
      if (detail.role === 'Setter' && detail.category === 'MEG' && isSale && qualifiesForSettingCount(detail)) {
        current.ventasSetting += 1;
      }

      if (['Closer', 'Renovaciones'].includes(detail.role) && detail.category === 'MEG') {
        if (isSale) current.facturacion += Number(detail.facturacionArs || 0);
        current.cc += Number(detail.cashArs || 0);
        current.comisionMegArs += Number(detail.commissionAmount || 0);
      }

      if (detail.role === 'Setter' && detail.category === 'MEG') {
        if (isOwnCloserTransaction && isSale) current.facturacion += Number(detail.facturacionArs || 0);
        if (isOwnCloserTransaction) current.cc += Number(detail.cashArs || 0);
        current.comisionSetting += Number(detail.commissionAmount || 0);
        if (current.settingPct === null && Number(detail.commissionPct || 0) > 0) {
          current.settingPct = Number(detail.commissionPct || 0);
        }
      }

      if (detail.category === 'Club') {
        if (detail.role === 'Setter') {
          if (isOwnCloserTransaction && isSale) current.facturacion += Number(detail.facturacionArs || 0);
          if (isOwnCloserTransaction) current.cc += Number(detail.cashArs || 0);
        }
        if (detail.role === 'Closer') {
          if (isSale) current.facturacion += Number(detail.facturacionArs || 0);
          current.cc += Number(detail.cashArs || 0);
        }
        current.comisionClubArs += Number(detail.commissionAmount || 0);
      }

      if (detail.role === 'Setter') {
        current.agendas = Math.max(current.agendas, getAgendaRowsCountForPerson(person));
      }

      current.total += Number(detail.commissionAmount || 0);
      rowsMap.set(key, current);
    });

    rowsMap.forEach((row) => {
      if (row.hasSetterRole) row.settingPct = getSetterSummaryPct(row.person, row.agendas, row.settingPct);
      row.person = sheetDisplayName(row.person);
      if (row.hasRenewalRole && !row.hasCloserRole && !row.hasSetterRole) {
        row.type = 'renewals';
        row.role = 'Renovaciones';
      } else if (row.hasCloserRole) {
        row.type = 'closers';
        row.role = 'Closers';
      } else {
        row.type = 'setters';
        row.role = 'Setters';
      }
    });

    const roleOrder = { Closers: 0, Setters: 1, Renovaciones: 2 };
    return [...rowsMap.values()].sort((a, b) => {
      const aIsNahuel = isNahuelSetter(a.person);
      const bIsNahuel = isNahuelSetter(b.person);
      if (aIsNahuel !== bIsNahuel) return aIsNahuel ? 1 : -1;
      const roleDiff = (roleOrder[a.role] ?? 99) - (roleOrder[b.role] ?? 99);
      if (roleDiff) return roleDiff;
      return a.person.localeCompare(b.person, 'es');
    });
  }

  function sheetDisplayName(name) {
    return normalizeText(name) === 'brenda damato' ? 'Carola Damato' : name;
  }

  function renderAreaAuditRows(area, query = '') {
    const search = normalizeText(query);
    const rows = (area.details || []).filter(row => !search || normalizeText([
      row.clientName, row.transactionId, row.ghlid, row.tipo, row.product, row.closer, row.paymentMethod
    ].join(' ')).includes(search)).sort((a,b) => String(b.acreditacionDate || '').localeCompare(String(a.acreditacionDate || '')) || String(a.clientName || '').localeCompare(String(b.clientName || ''), 'es'));
    const sum = key => rows.reduce((total,row) => total + Number(row[key] || 0), 0);
    return `<p role="status">${formatInteger(rows.length)} de ${formatInteger((area.details || []).length)} comprobantes mostrados</p>
      <div class="commission-area-audit-table" tabindex="0" role="region" aria-label="Comprobantes del área">
      <table class="csm-table"><thead><tr><th>Acreditación</th><th>Cliente / comprobante</th><th>Tipo / producto</th><th>Medio de pago</th><th>Cash collected ARS</th><th>Descuentos ARS</th><th>Cash collected neto ARS</th><th>%</th><th>Comisión ARS</th></tr></thead>
      <tbody>${rows.map(row => {
        const url = window.metricasGhl?.buildContactUrl?.(row.ghlid);
        const client = url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(row.clientName || '-')}</a>` : escapeHtml(row.clientName || '-');
        return `<tr><td>${escapeHtml(formatDetailDate(row.acreditacionDate) || '-')}</td>
          <td>${client}<small>Comprobante: ${escapeHtml(row.transactionId)}</small><small>Closer: ${escapeHtml(row.closer || '-')}</small></td>
          <td>${escapeHtml(row.tipo || '-')}<small>${escapeHtml(row.product || '-')}</small><small>${escapeHtml(row.status || 'Conciliado')}</small></td>
          <td>${escapeHtml(row.paymentMethod || '-')}</td><td>${formatCurrency(row.grossCashArs ?? row.grossArs)}</td>
          <td>${formatCurrency(row.totalDeductionsArs)}<small>IVA: ${formatCurrency(row.ivaArs)}</small><small>IIBB: ${formatCurrency(row.iibbArs)}</small><small>Medio de pago: ${formatCurrency(row.paymentFeesArs)}</small></td>
          <td>${formatCurrency(row.cashArs)}</td><td>${formatPercent(row.commissionPct)}</td><td>${formatCurrency(row.commissionAmount)}</td></tr>`;
      }).join('') || '<tr><td colspan="9">No hay comprobantes para esta búsqueda.</td></tr>'}</tbody>
      <tfoot><tr><td colspan="4">Totales mostrados</td><td>${formatCurrency(sum('grossCashArs'))}</td><td>${formatCurrency(sum('totalDeductionsArs'))}</td><td>${formatCurrency(sum('cashArs'))}</td><td></td><td>${formatCurrency(sum('commissionAmount'))}</td></tr></tfoot></table></div>`;
  }

  function showAreaAudit(areaName) {
    const area = state.dashboard?.areaCommissions?.find(row => row.label === areaName);
    if (!area) return;
    document.getElementById('commissionAreaAudit')?.close();
    const returnFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.id = 'commissionAreaAudit';
    dialog.className = 'commission-area-audit';
    dialog.setAttribute('aria-labelledby', 'commissionAreaAuditTitle');
    dialog.innerHTML = `<header><div><h2 id="commissionAreaAuditTitle">Comprobantes · ${escapeHtml(area.label)}</h2><p>${escapeHtml(getMonthLabel(state.dashboard.month))}</p></div><button type="button" data-close-area>Cerrar</button></header>
      <div class="comisiones-setting-summary"><span>Cash collected neto: <strong>${formatCurrency(area.cc)}</strong></span><span>Comisión ${formatPercent(area.percentage)}: <strong>${formatCurrency(area.gain)}</strong></span></div>
      <p>Ventas y cobranzas conciliadas incluidas en este total. ${area.label === 'Marketing' ? 'Sin Club ni renovaciones.' : 'Sin Club' + (area.label === 'CSM' ? ' ni Consultoría' : '') + ', salvo renovaciones con regla propia.'} Cada comprobante se cuenta una sola vez.</p>
      <label class="commission-area-audit-search">Buscar cliente, comprobante, producto o closer<input type="search" data-area-search placeholder="Nombre o ID" /></label>
      <div data-area-receipts>${renderAreaAuditRows(area)}</div>`;
    dialog.querySelector('[data-area-search]').addEventListener('input', event => {
      dialog.querySelector('[data-area-receipts]').innerHTML = renderAreaAuditRows(area, event.target.value);
    });
    dialog.querySelector('[data-close-area]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); if (returnFocus?.isConnected) returnFocus.focus(); }, { once: true });
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function renderSheetOverview(dashboard) {
    const node = document.getElementById('commissionsSheetOverview');
    const filteredDetails = getAllCommissionDetails();
    const rows = buildSheetRows(filteredDetails);
    const commercialSummaryRows = (dashboard?.areaCommissions || []);
    const uniqueTransactions = new Map();
    filteredDetails.forEach((detail) => {
      const transactionId = String(detail.transactionId || '').trim();
      if (!transactionId || uniqueTransactions.has(transactionId)) return;
      uniqueTransactions.set(transactionId, detail);
    });
    const summary = {
      transactionCount: new Set(filteredDetails.map((detail) => detail.transactionId).filter(Boolean)).size,
      commissionLineCount: filteredDetails.length
    };
    if (!rows.length) {
      node.innerHTML = '<div class="card comisiones-empty">No encontré comisiones calculables para este mes.</div>';
      return;
    }

    const { year, month } = getMonthParts(state.month);
    const totalClubCommission = rows.reduce((sum, row) => sum + Number(row.comisionClubArs || 0), 0);
    const totalMegCommission = rows.reduce((sum, row) => sum + Number(row.comisionMegArs || 0) + Number(row.comisionSetting || 0), 0);
    const totalCommission = rows.reduce((sum, row) => sum + Number(row.total || 0), 0);
    const nahuelSheetAgendaCount = rows.find((row) => isNahuelSetter(row.person))?.agendas || 0;
    const nahuelAgendaCount = Math.max(
      Number(nahuelSheetAgendaCount || 0),
      getAgendaRowsCountForPerson("Nahuel Iasci")
    );
    const uniqueTransactionRows = [...uniqueTransactions.values()];
    const clubOnly = isClubOnlyView(uniqueTransactionRows);
    const totalFacturacionUsd = uniqueTransactionRows
      .filter((detail) => !isClubDetail(detail) && String(detail.tipo || '').trim().toLowerCase() === 'venta')
      .reduce((sum, detail) => sum + Number(detail.facturacionUsd || 0), 0);
    const totalFacturacionArs = uniqueTransactionRows
      .filter((detail) => String(detail.tipo || '').trim().toLowerCase() === 'venta')
      .reduce((sum, detail) => sum + Number(detail.facturacionArs || 0), 0);
    const totalCashUsd = uniqueTransactionRows.filter(detail => !isClubDetail(detail)).reduce((sum, detail) => sum + Number(detail.cashUsd || 0), 0);
    const totalCashArs = uniqueTransactionRows.reduce((sum, detail) => sum + Number(detail.cashArs || 0), 0);

    node.innerHTML = `
      <section class="card comisiones-sheet-card">
        <div class="comisiones-sheet-grid" aria-hidden="true"></div>
        ${dashboard.config?.renewalCommissionsEnabled ? '<p class="card" role="note"><strong>Renovaciones:</strong> Vale 6,5% (5% + 1,5%), Gaby 1,5%, Belén (CSM) 4% y Leo (Ventas) 4%. Marketing y Setter no comisionan. Se calcula sobre cash collected neto conciliado, también en las cobranzas vinculadas.</p>' : ''}
        <div class="comisiones-sheet-layout">
          <div class="comisiones-sheet-main">
            <section class="comisiones-overview-hero">
              <div class="comisiones-overview-hero-icon" aria-hidden="true">$</div>
              <div class="comisiones-overview-hero-copy">
                <h3>Resumen de ${escapeHtml(getMonthLabel(state.month))}</h3>
              </div>
              <div class="comisiones-overview-kpis">
                <article class="comisiones-overview-kpi is-club">
                  <span>Comisiones Club</span>
                  <strong>${formatCurrency(totalClubCommission)}</strong>
                  <p>Total club del mes</p>
                </article>
                <article class="comisiones-overview-kpi is-meg">
                  <span>Comisiones MEG</span>
                  <strong>${formatCurrency(totalMegCommission)}</strong>
                  <p>MEG + setting del mes</p>
                </article>
                <article class="comisiones-overview-kpi is-total">
                  <span>Total</span>
                  <strong>${formatCurrency(totalCommission)}</strong>
                  <p>Total a cobrar</p>
                </article>
                <article class="comisiones-overview-kpi is-agendas">
                  <span>Facturación</span>
                  <strong>${clubOnly ? formatCurrency(totalFacturacionArs) : formatUsd(totalFacturacionUsd)}</strong>
                  <p>${formatCurrency(totalFacturacionArs)} total facturado</p>
                </article>
                <article class="comisiones-overview-kpi is-meg">
                  <span>Cash collected</span>
                  <strong>${clubOnly ? formatCurrency(totalCashArs) : formatUsd(totalCashUsd)}</strong>
                  <p>${formatCurrency(totalCashArs)} cash del mes</p>
                </article>
                <article class="comisiones-overview-kpi is-agendas">
                  <span>Agendas Nahuel</span>
                  <strong>${nahuelAgendaCount > 0 ? `<button class="comisiones-inline-link comisiones-agenda-link" type="button" data-agenda-person="Nahuel Iasci" data-agenda-preset="nahuel">${formatInteger(nahuelAgendaCount)}</button>` : formatInteger(nahuelAgendaCount)}</strong>
                  <p>Agendo + Aplica con Origen actual APSET</p>
                </article>
              </div>
            </section>

            <div class="comisiones-sheet-meta">
              <table class="comisiones-sheet-mini">
                <tbody>
                  <tr>
                    <th>Periodo</th>
                    <th>Año</th>
                  </tr>
                  <tr>
                    <td>${escapeHtml(month)}</td>
                    <td>${escapeHtml(year)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <small class="commission-member-hint">Tocá el nombre o el total para ver cierres, setting, Webinar y bonos por comprobante.</small>
            <div class="comisiones-sheet-table-wrap">
              <table class="comisiones-sheet-table">
                <thead>
                  <tr>
                    <th>Integrante</th>
                    <th>MEG y Costos Rentables</th>
                    <th>Club</th>
                    <th title="Para Nahuel también se incluyen sus asignaciones de Setting / Setter webinar.">Setting</th>
                    <th>Agendas</th>
                    <th>% Setting</th>
                    <th>Facturación</th>
                    <th>Cash collected neto</th>
                    <th>Comisión<br>MEG y Costos Rentables</th>
                    <th>Comisión<br>Club</th>
                    <th>Comisión<br>Setting</th>
                    <th>Bono<br>USD</th>
                    <th>Total a cobrar</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map((row) => `
                    <tr>
                      <td>
                        <button class="comisiones-inline-link comisiones-sheet-link" type="button" data-person="${escapeHtml(row.person)}" aria-haspopup="dialog">
                          ${escapeHtml(row.person)}
                          <span class="commission-member-compact-total">${formatCurrency(row.total)}</span>
                        </button>
                      </td>
                      <td>${formatSheetInteger(row.ventasMeg)}</td>
                      <td>${formatSheetInteger(row.ventasClub)}</td>
                      <td>${renderSettingCountButton(row.person, row.ventasSetting) || formatSheetInteger(row.ventasSetting)}</td>
                      <td>${isNahuelSetter(row.person) ? buildAgendaCountButton(row.person, row.agendas) : ""}</td>
                      <td title="Porcentaje general del mes. Cada comprobante conserva su regla o porcentaje especial.">${row.settingPct !== null ? formatSheetPercent(row.settingPct) : ''}</td>
                      <td>${formatSheetCurrency(row.facturacion)}</td>
                      <td>${formatSheetCurrency(row.cc)}</td>
                      <td>${formatSheetCurrency(row.comisionMegArs)}</td>
                      <td>${formatSheetCurrency(row.comisionClubArs)}</td>
                      <td>${renderSettingCommissionButton(row.person, row.comisionSetting) || formatSheetCurrency(row.comisionSetting)}</td>
                      <td>${formatSheetUsd(row.bonoUsd)}</td>
                      <td><button type="button" class="comisiones-inline-link" data-person="${escapeHtml(row.person)}" aria-label="Ver total y detalle de ${escapeHtml(row.person)}">${formatCurrency(row.total)}</button></td>
                    </tr>
                  `).join('')}
                  <tr class="comisiones-sheet-total-row">
                    <td>Totales</td>
                    <td>${formatInteger(rows.reduce((sum, row) => sum + row.ventasMeg, 0))}</td>
                    <td>${formatInteger(rows.reduce((sum, row) => sum + row.ventasClub, 0))}</td>
                    <td>${formatInteger(rows.reduce((sum, row) => sum + row.ventasSetting, 0))}</td>
                    <td>${formatInteger(rows.filter(row => isNahuelSetter(row.person)).reduce((sum, row) => sum + row.agendas, 0))}</td>
                    <td></td>
                    <td>${formatCurrency(rows.reduce((sum, row) => sum + row.facturacion, 0))}</td>
                    <td>${formatCurrency(rows.reduce((sum, row) => sum + row.cc, 0))}</td>
                    <td>${formatCurrency(rows.reduce((sum, row) => sum + row.comisionMegArs, 0))}</td>
                    <td>${formatCurrency(rows.reduce((sum, row) => sum + row.comisionClubArs, 0))}</td>
                    <td>${formatCurrency(rows.reduce((sum, row) => sum + row.comisionSetting, 0))}</td>
                    <td>${formatUsd(rows.reduce((sum, row) => sum + row.bonoUsd, 0))}</td>
                    <td>${formatCurrency(rows.reduce((sum, row) => sum + row.total, 0))}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="comisiones-sheet-bottom">
              <table class="comisiones-sheet-summary comisiones-sheet-summary-commercial">
                <thead><tr><th>Área</th><th>Cash collected neto ARS</th><th>% comisión</th><th>Comisión del área ARS</th></tr></thead>
                <tbody>
                  ${commercialSummaryRows.map(row => `<tr><td><button type="button" class="comisiones-inline-link" data-area-audit="${escapeHtml(row.label)}" aria-label="Ver comprobantes de ${escapeHtml(row.label)}">${escapeHtml(row.label)}</button></td><td>${formatSheetCurrency(row.cc)}</td><td>${formatPercent(row.percentage)}</td><td>${formatCurrency(row.gain)}</td></tr>`).join('')}
                </tbody>
              </table>
              <p>Sin Club en todas las áreas. CSM también excluye Consultoría. Incluye ventas y cobranzas conciliadas del mes, independientemente del setter.</p>

            </div>
          </div>
        </div>
      </section>
    `;

    node.querySelectorAll('[data-area-audit]').forEach(button => {
      button.addEventListener('click', () => showAreaAudit(button.dataset.areaAudit));
    });

    const members = new Map(rows.map(row => [row.person, row]));
    node.querySelectorAll('[data-person]').forEach(button => {
      button.addEventListener('click', () => showMemberCommissions(members.get(button.dataset.person), button.classList.contains('comisiones-setting-link')));
    });

    node.querySelectorAll('[data-agenda-person]').forEach((button) => {
      button.addEventListener('click', () => openAgendaPanel(button.dataset.agendaPerson, button.dataset.agendaPreset));
    });
  }

  function fillPersonSelect(people) {
    const options = [
      `<option value="${ALL_PEOPLE_VALUE}">Total comprobantes</option>`,
      '<option value="">Seleccioná una persona</option>'
    ];
    (people || []).forEach((person) => {
      options.push(`<option value="${escapeHtml(person.person)}">${escapeHtml(person.person)} · ${escapeHtml(person.area)}</option>`);
    });
    personSelect.innerHTML = options.join('');
    if (state.selectedPerson) personSelect.value = state.selectedPerson;
  }

  function renderPersonPanel() {
    const summaryNode = document.getElementById('commissionPersonSummary');
    const detailNode = document.getElementById('commissionPersonDetails');
    const allDetails = getFilteredCommissionDetails().filter((detail) => detail.category !== 'Bono');
    const filteredPeople = buildCloserPeopleFromDetails(allDetails);
    const isAllView = state.selectedPerson === ALL_PEOPLE_VALUE;
    const person = filteredPeople.find((row) => row.person === state.selectedPerson) || null;
    const details = isAllView
      ? allDetails
      : allDetails.filter((row) => normalizeText(row.isRenewal ? row.person : row.closer) === normalizeText(state.selectedPerson));
    const displayDetails = buildDisplayComprobanteRows(details, true);
    const sortedDisplayDetails = sortComprobanteRows(displayDetails);
    const clubOnly = isClubOnlyView(displayDetails);
    const uniqueTransactionCount = new Set(details.map((detail) => String(detail.transactionId || '').trim()).filter(Boolean)).size || displayDetails.length;

    if (isAllView) {
      summaryNode.innerHTML = `
        <div class="card comisiones-person-card">
          <h3>Total comprobantes</h3>
          <p>Vista consolidada de todas las líneas del mes</p>
          <div class="comisiones-person-kpis">
            <span><strong>${formatCurrency(details.reduce((sum, detail) => sum + Number(detail.commissionAmount || 0), 0))}</strong> comisión total</span>
            <span><strong>${formatCurrency(displayDetails.reduce((sum, detail) => sum + Number(detail.baseAmount || 0), 0))}</strong> CC tomado</span>
            <span><strong>${formatInteger(uniqueTransactionCount)}</strong> comprobantes únicos</span>
            <span><strong>${formatInteger(displayDetails.length)}</strong> filas visibles</span>
            <span><strong>${formatInteger(filteredPeople.length)}</strong> responsables de venta</span>
          </div>
        </div>
      `;
    } else if (!state.selectedPerson || !person) {
      summaryNode.innerHTML = '<div class="card comisiones-empty">Seleccioná una persona para ver su detalle.</div>';
      detailNode.innerHTML = '';
      return;
    } else {
      const agendaCountMarkup = !isNahuelSetter(person.person) ? '' : person.agendas > 0
        ? `<button class="comisiones-inline-link comisiones-agenda-kpi-link" type="button" data-agenda-person="${escapeHtml(person.person)}"><strong>${formatInteger(person.agendas)}</strong> agendas del mes</button>`
        : `<span><strong>${formatInteger(person.agendas)}</strong> agendas del mes</span>`;
      summaryNode.innerHTML = `
        <div class="card comisiones-person-card">
          <h3>${escapeHtml(person.person)}</h3>
          <p>${escapeHtml(person.area)} · ${escapeHtml(person.role)}</p>
          <div class="comisiones-person-kpis">
            <span><strong>${formatCurrency(person.totalCommission)}</strong> comisión propia</span>
            ${person.otherSetterCommission ? `<span><strong>${formatCurrency(person.otherSetterCommission)}</strong> comisión de otros setters</span>` : ''}
            <span><strong>${formatCurrency(person.totalBase)}</strong> CC tomado</span>
            <span><strong>${formatInteger(uniqueTransactionCount)}</strong> transacciones</span>
            ${agendaCountMarkup}
            <span><strong>${formatInteger(person.clubSalesSequential)}</strong> ventas Club</span>
          </div>
        </div>
      `;
    }

    detailNode.innerHTML = `
        ${clubOnly ? '<p>Club: el monto comisionable descuenta IVA y cargos de Club una sola vez del importe bruto.</p>' : ''}
        <table class="csm-table comisiones-table">
          <thead>
            <tr>
              <th>${renderComprobanteSortHeader('Estado', 'status')}</th>
              <th>${renderComprobanteSortHeader('Fecha de venta', 'date')}</th>
              <th>${renderComprobanteSortHeader('Tipo', 'tipo')}</th>
              <th>${renderComprobanteSortHeader('Cheque', 'cheque')}</th>
              <th>${renderComprobanteSortHeader('F.acreditación', 'acreditacionDate')}</th>
              <th>${renderComprobanteSortHeader('Producto', 'product')}</th>
              <th>${renderComprobanteSortHeader('Medio de pago', 'paymentMethod')}</th>
              <th>${renderComprobanteSortHeader('Nombre cliente', 'clientName')}</th>
              <th>${renderComprobanteSortHeader('Responsable venta', 'closer')}</th>
              <th>${renderComprobanteSortHeader('Facturación ARS', 'facturacionArs')}</th>
              <th>${renderComprobanteSortHeader('Cash collected ARS', 'cashArs')}</th>
              ${clubOnly ? '' : `<th>${renderComprobanteSortHeader('Cash collected neto USD (sin Club)', 'cashUsd')}</th><th>${renderComprobanteSortHeader('Facturación USD (sin Club)', 'facturacionUsd')}</th>`}
              <th>${renderComprobanteSortHeader('Porcentaje', 'commissionPct')}</th>
              ${clubOnly ? '' : `<th>${renderComprobanteSortHeader('TC', 'tc')}</th>`}
              <th>${renderComprobanteSortHeader('Primer origen', 'firstOrigin')}</th>
              <th>${renderComprobanteSortHeader('Origen actual', 'origin')}</th>
              <th>${renderComprobanteSortHeader('IVA ARS', 'ivaArs')}</th>
              <th>${renderComprobanteSortHeader('Comisiones medio de pago ARS', 'externalCommissionsArs')}</th>
              <th>${renderComprobanteSortHeader('Monto comisionable ARS', 'netTotalArs')}</th>
              <th>${renderComprobanteSortHeader('Comisión final ARS', 'commissionAmount')}</th>
              <th>${renderComprobanteSortHeader('Setter', 'setter')}</th>
              <th>${renderComprobanteSortHeader('% Setter', 'setterPct')}</th>
              <th>${renderComprobanteSortHeader('Comisión Setter', 'setterCommission')}</th>
              <th>${renderComprobanteSortHeader('ID', 'transactionId')}</th>
            </tr>
          </thead>
          <tbody>
            ${sortedDisplayDetails.length ? sortedDisplayDetails.map((detail) => {
              const notionUrl = buildNotionPageUrl(detail.transactionId);
              const setterPct = getDetailSetterPct(detail);
              const setterCommission = getDetailSetterCommission(detail);
              return `
                <tr>
                  <td>${renderComprobanteStatusBadge(detail.status)}</td>
                  <td>${escapeHtml(formatDetailDateTime(detail.dateTime || detail.date))}</td>
                  <td>${escapeHtml(formatDetailText(detail.tipo))}</td>
                  <td>${renderChequeBadge(detail.cheque)}</td>
                  <td>${escapeHtml(formatDetailDateTime(detail.acreditacionDateTime || detail.acreditacionDate))}</td>
                  <td>${escapeHtml(formatComprobanteProduct(detail))}</td>
                  <td>${escapeHtml(formatDetailText(detail.paymentMethod))}</td>
                  <td>${escapeHtml(formatDetailText(detail.clientName))}</td>
                  <td>${escapeHtml(formatDetailText(detail.closer))}</td>
                  <td>${formatDetailCurrency(displayedSalesArs(detail))}</td>
                  <td>${formatDetailCurrency(displayedCashArs(detail))}</td>
                  ${clubOnly ? '' : `<td>${isClubDetail(detail) ? '—' : formatDetailUsd(detail.cashUsd)}</td><td>${isClubDetail(detail) ? '—' : formatDetailUsd(detail.facturacionUsd)}</td>`}
                  <td>${formatDetailPercent(detail.commissionPct)}</td>
                  ${clubOnly ? '' : `<td>${isClubDetail(detail) ? '—' : formatDetailCurrency(detail.tc)}</td>`}
                  <td>${escapeHtml(formatDetailText(detail.firstOrigin))}</td>
                  <td>${escapeHtml(formatDetailText(detail.origin))}</td>
                  <td>${formatDetailCurrency(detail.ivaArs)}</td>
                  <td>${formatDetailCurrency(detail.externalCommissionsArs)}</td>
                  <td>${formatDetailCurrency(detail.netTotalArs)}</td>
                  <td>${formatDetailCurrency(detail.commissionAmount)}${(detail.renewalBreakdown || []).map(row => `<small style="display:block">${escapeHtml(row.person)} · ${formatDetailPercent(row.pct)} · ${formatDetailCurrency(row.amount)}</small>`).join('')}</td>
                  <td>${escapeHtml(formatDetailText(detail.setter))}</td>
                  <td>${formatDetailPercent(setterPct)}</td>
                  <td>${formatDetailCurrency(setterCommission)}</td>
                  <td>${notionUrl ? `<a class="comisiones-external-link" href="${escapeHtml(notionUrl)}" target="_blank" rel="noreferrer">${escapeHtml(detail.transactionId || '')}</a>` : ''}</td>
                </tr>
              `;
            }).join('') : `<tr><td colspan="${clubOnly ? 22 : 25}">${isAllView ? 'No hay comprobantes para este mes.' : 'No hay transacciones para esta persona.'}</td></tr>`}
          </tbody>
          ${buildComprobantesFooterRow(sortedDisplayDetails)}
        </table>
    `;

    const personTable = detailNode.querySelector('table');
    detailNode.querySelectorAll('[data-comprobante-sort]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const key = button.dataset.comprobanteSort || '';
        if (!key) return;
        const isSameKey = state.comprobanteSort?.key === key;
        state.comprobanteSort = {
          key,
          direction: isSameKey && state.comprobanteSort.direction === 'asc' ? 'desc' : 'asc'
        };
        queueCommissionPanel('person');
      });
    });
    fillPinnedColumnSelect(pinnedPersonColumnSelect, buildPinnedOptionsFromTable(personTable), state.pinnedPersonColumn);
    applyPinnedColumn(personTable, state.pinnedPersonColumn);
    bindPinnedColumnHeaders(personTable, pinnedPersonColumnSelect, 'pinnedPersonColumn');

    summaryNode.querySelectorAll('[data-agenda-person]').forEach((button) => {
      button.addEventListener('click', () => openAgendaPanel(button.dataset.agendaPerson, button.dataset.agendaPreset));
    });
    detailNode.querySelectorAll('[data-agenda-person]').forEach((button) => {
      button.addEventListener('click', () => openAgendaPanel(button.dataset.agendaPerson, button.dataset.agendaPreset));
    });
  }

  function renderAgendaPanel() {
    const summaryNode = document.getElementById('commissionAgendaSummary');
    const detailNode = document.getElementById('commissionAgendaDetails');
    const filteredRows = filterAgendaRows(state.agendaRows, state.agendaFilters);
    const setterLabel = state.agendaFilters.setter || 'Todos los setters';
    const commissionChannelsLabel = isNahuelSetter(state.agendaFilters.setter)
      ? 'Origen actual APSET'
      : 'Primer origen u Origen actual APSET / RT';
    const originValues = filteredRows.flatMap((row) => [row.firstOrigin, row.currentOrigin]).filter(Boolean);
    const uniqueOrigins = new Set(originValues);
    const uniqueQualities = new Set(filteredRows.map((row) => row.quality).filter(Boolean));
    const qualifiedRows = filteredRows.filter((row) => row.commissionQualified);
    const topOriginEntry = [...originValues.reduce((map, origin) => {
      const key = origin || 'Sin origen';
      map.set(key, Number(map.get(key) || 0) + 1);
      return map;
    }, new Map()).entries()].sort((a, b) => b[1] - a[1])[0] || null;

    summaryNode.innerHTML = `
      <div class="card comisiones-person-card comisiones-agendas-card">
        <div class="comisiones-agendas-head">
          <div>
            <h3>${escapeHtml(setterLabel)}</h3>
            <p>Agendas de Nahuel del mes por <strong>fecha_agenda</strong>. El panel marca cuántas suman para la escala.</p>
            ${(state.dashboard?.agendaCredits || []).map(credit => `<p>Ajuste APSET del mes: ${escapeHtml(credit.clientName)} · +${formatInteger(credit.additionalCount)} agenda. La venta conserva su porcentaje especial.</p>`).join('')}
          </div>
          <div class="comisiones-agendas-period">
            <span>${escapeHtml(state.agendaFilters.from || '-')}</span>
            <span>${escapeHtml(state.agendaFilters.to || '-')}</span>
          </div>
        </div>
        <div class="comisiones-agendas-kpis">
          <article class="comisiones-summary-card">
            <span>Agendas filtradas</span>
            <strong>${formatInteger(filteredRows.length)}</strong>
            <p>Total del recorte actual.</p>
          </article>
          <article class="comisiones-summary-card">
            <span>Comisionables</span>
            <strong>${formatInteger(qualifiedRows.length)}</strong>
            <p>Agendo + Aplica con ${escapeHtml(commissionChannelsLabel)}.</p>
          </article>
          <article class="comisiones-summary-card">
            <span>Orígenes</span>
            <strong>${formatInteger(uniqueOrigins.size)}</strong>
            <p>${topOriginEntry ? `Principal: ${escapeHtml(topOriginEntry[0])}` : 'Sin origen dominante.'}</p>
          </article>
          <article class="comisiones-summary-card">
            <span>Calidades</span>
            <strong>${formatInteger(uniqueQualities.size)}</strong>
            <p>Calidades activas en el filtro.</p>
          </article>
        </div>
      </div>
    `;

    detailNode.innerHTML = `
      <div class="comisiones-table-wrap">
        <table class="csm-table comisiones-table">
          <thead>
            <tr>
              <th>Fecha agenda</th>
              <th>Cliente</th>
              <th>Setter</th>
              <th>Closer</th>
              <th>Primer origen</th>
              <th>Origen actual</th>
              <th>Calidad</th>
              <th>Aplica</th>
              <th>Interés</th>
              <th>Embudo MEG</th>
              <th>Embudo Club</th>
              <th>Fecha llamada</th>
              <th>Venta</th>
              <th>Comisionable</th>
              <th>GHL ID</th>
            </tr>
          </thead>
          <tbody>
            ${filteredRows.length ? filteredRows.map((row) => `
              <tr>
                <td>${escapeHtml(formatDetailDate(row.agendaDate))}</td>
                <td>${escapeHtml(row.clientName)}</td>
                <td>${escapeHtml(row.setter || '-')}</td>
                <td>${escapeHtml(row.closer || '-')}</td>
                <td>${escapeHtml(row.firstOrigin || '-')}</td>
                <td>${escapeHtml(row.currentOrigin || '-')}</td>
                <td>${escapeHtml(row.quality || '-')}</td>
                <td>${escapeHtml(row.aplica || '-')}</td>
                <td>${escapeHtml(row.productInterest || '-')}</td>
                <td>${escapeHtml(row.megStage || '-')}</td>
                <td>${escapeHtml(row.clubStage || '-')}</td>
                <td>${escapeHtml(formatDetailDate(row.callDate))}</td>
                <td>${escapeHtml(row.productSold || '-')}</td>
                <td>${row.commissionQualified ? 'Si' : 'No'}</td>
                <td>${renderGhlIdCell(row.ghlid)}</td>
              </tr>
            `).join('') : '<tr><td colspan="15">No hay agendas para los filtros seleccionados.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    const agendaTable = detailNode.querySelector('table');
    fillPinnedColumnSelect(pinnedAgendaColumnSelect, buildPinnedOptionsFromTable(agendaTable), state.pinnedAgendaColumn);
    applyPinnedColumn(agendaTable, state.pinnedAgendaColumn);
    bindPinnedColumnHeaders(agendaTable, pinnedAgendaColumnSelect, 'pinnedAgendaColumn');
  }

  function syncAgendaMoreFiltersToggle() {
    if (!agendaMoreFiltersNode || !agendaToggleMoreButton) return;
    agendaMoreFiltersNode.hidden = !state.agendaFilters.showMore;
    agendaToggleMoreButton.textContent = state.agendaFilters.showMore ? 'Mostrar menos filtros' : 'Mostrar más filtros';
  }

  function syncAgendaFilterControls() {
    const setterSelect = document.getElementById('commissionAgendaSetterSelect');
    const aplicaSelect = document.getElementById('commissionAgendaAplicaSelect');

    fillSimpleSelect(setterSelect, uniqueSortedValues(state.agendaRows, 'setter'), state.agendaFilters.setter);
    renderAgendaCurrentOriginChecks();
    renderAgendaQualityChecks();
    fillSimpleSelect(aplicaSelect, uniqueSortedValues(state.agendaRows, 'aplica'), state.agendaFilters.aplica);
    if (agendaSearchInput) agendaSearchInput.value = state.agendaFilters.search || '';
    if (agendaDateFromInput) agendaDateFromInput.value = state.agendaFilters.from || '';
    if (agendaDateToInput) agendaDateToInput.value = state.agendaFilters.to || '';
    syncAgendaMoreFiltersToggle();
  }

  function resetAgendaFilters() {
    const { from, to } = getMonthRange(state.month);
    state.agendaFilters.search = '';
    state.agendaFilters.setter = '';
    state.agendaFilters.from = from;
    state.agendaFilters.to = to;
    state.agendaFilters.currentOrigin = [];
    state.agendaFilters.quality = [];
    state.agendaFilters.aplica = '';
    state.pinnedAgendaColumn = PIN_NONE_VALUE;
    if (pinnedAgendaColumnSelect) pinnedAgendaColumnSelect.value = PIN_NONE_VALUE;
    syncAgendaFilterControls();
    queueCommissionPanel('agendas');
  }

  function openAgendaPanel(person = '', preset = '') {
    state.agendaFilters.setter = person || '';
    if (preset === 'nahuel') {
      state.agendaFilters.aplica = 'Aplica';
      state.agendaFilters.currentOrigin = getCommissionCurrentOriginFilterValuesForPerson(person);
    }
    syncAgendaFilterControls();
    queueCommissionPanel('agendas');
    setActiveTab('agendas');
    window.requestAnimationFrame(() => {
      document.getElementById('commissionAgendaDetails')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    });
  }

  function createScaleRowMarkup(type, index, row) {
    return `
      <div class="comisiones-scale-row" data-scale-type="${escapeHtml(type)}" data-index="${index}">
        <label>
          <span>${type === 'agendaScale' ? 'Desde agendas' : type === 'setterSalesScale' ? 'Desde ventas' : 'Desde'}</span>
          <input type="number" data-field="min" min="0" step="1" required value="${escapeHtml(row.min)}" />
        </label>
        <label>
          <span>Porcentaje (%)</span>
          <input type="number" data-field="pct" min="0" max="100" step="0.001" required value="${escapeHtml(displayPct(row.pct))}" />
        </label>
        ${type === 'agendaScale' ? `
          <label>
            <span>Bono USD</span>
            <input type="number" data-field="bonusUsd" min="0" step="0.01" required value="${escapeHtml(row.bonusUsd || 0)}" />
          </label>
        ` : ''}
        <button type="button" class="button-secondary" data-remove-scale="${escapeHtml(type)}" data-index="${index}">Quitar</button>
      </div>
    `;
  }

  function createOverrideRowMarkup(index, row) {
    return `
      <div class="comisiones-scale-row" data-override-index="${index}">
        <label>
          <span>Persona</span>
          <input type="text" required data-field="person" value="${escapeHtml(row.person || '')}" />
        </label>
        <label>
          <span>Porcentaje (%)</span>
          <input type="number" data-field="pct" min="0" max="100" step="0.001" required value="${escapeHtml(displayPct(row.pct))}" />
        </label>
        <label class="comisiones-checkbox-inline">
          <input type="checkbox" data-field="enabled" ${row.enabled !== false ? 'checked' : ''} />
          <span>Activo</span>
        </label>
        <button type="button" class="button-secondary" data-remove-override="${index}">Quitar</button>
      </div>
    `;
  }

  function createAreaRowMarkup(index, row) {
    return `
      <div class="comisiones-scale-row" data-area-index="${index}">
        <label>
          <span>Persona</span>
          <input type="text" required data-field="person" value="${escapeHtml(row.person || '')}" />
        </label>
        <label>
          <span>Área</span>
          <select data-field="area">
            <option value="Comercial" ${row.area === 'Comercial' ? 'selected' : ''}>Comercial</option>
            <option value="Marketing" ${row.area === 'Marketing' ? 'selected' : ''}>Marketing</option>
            <option value="CSM" ${row.area === 'CSM' ? 'selected' : ''}>CSM</option>
            <option value="Administración" ${row.area === 'Administración' ? 'selected' : ''}>Administración</option>
          </select>
        </label>
        <button type="button" class="button-secondary" data-remove-area="${index}">Quitar</button>
      </div>
    `;
  }

  function createRoleRowMarkup(index, row) {
    const options = state.rolePeopleOptions.map((person) => `
      <option value="${escapeHtml(person)}" ${row.person === person ? 'selected' : ''}>${escapeHtml(person)}</option>
    `).join('');
    return `
      <div class="comisiones-scale-row comisiones-role-row" data-role-index="${index}">
        <label>
          <span>Persona</span>
          <select data-field="person" disabled>
            ${options}
          </select>
        </label>
        <label>
          <span>Rol</span>
          <select data-field="role">
            <option value="Closer" ${row.role === 'Closer' ? 'selected' : ''}>Closer</option>
            <option value="Setter" ${row.role === 'Setter' ? 'selected' : ''}>Setter</option>
            <option value="Ambos" ${row.role === 'Ambos' ? 'selected' : ''}>Ambos</option>
          </select>
        </label>
      </div>
    `;
  }

  function attachRulesHandlers() {
    document.querySelectorAll('[data-remove-scale]').forEach((button) => {
      button.addEventListener('click', () => {
        const type = button.dataset.removeScale;
        const index = Number(button.dataset.index);
        state.rulesDraft[type].splice(index, 1);
        queueCommissionPanel('rules');
      });
    });

    document.querySelectorAll('[data-remove-override]').forEach((button) => {
      button.addEventListener('click', () => {
        state.rulesDraft.fixedOverrides.splice(Number(button.dataset.removeOverride), 1);
        queueCommissionPanel('rules');
      });
    });

    document.querySelectorAll('[data-remove-area]').forEach((button) => {
      button.addEventListener('click', () => {
        state.rulesDraft.personAreas.splice(Number(button.dataset.removeArea), 1);
        queueCommissionPanel('rules');
      });
    });

  }

  function renderRulesEditor() {
    const config = state.rulesDraft;
    if (!config) return;
    document.querySelectorAll('#commissionRulesPanel .comisiones-rules-grid').forEach(el => { el.style.display = ''; });

    document.getElementById('commissionMinimumSetterPct').value = displayPct(config.global.minimumSetterPct);
    document.getElementById('commissionClubTransferPct').value = displayPct(config.global.clubTransferPct);
    document.getElementById('commissionClubMercadoPagoPct').value = displayPct(config.global.clubMercadoPagoPct);
    document.getElementById('commissionDefaultCloserPct').value = displayPct(config.global.defaultCloserPct);
    document.getElementById('commissionPersonalizedCloserPct').value = displayPct(config.global.personalizedCloserPct);
    document.getElementById('commissionVslFirstOriginSetterPct').value = displayPct(config.global.vslFirstOriginSetterPct);
    document.getElementById('commissionOnlyVerified').checked = config.global.includeOnlyVerified !== false;
    ensureRoleRows(config);
    document.getElementById('commissionSpecificRules').innerHTML = (config.closerRules || []).filter(r => r.enabled !== false).map(r => `<li>${escapeHtml([r.person || 'Todas las personas', r.product, r.type, r.originIncludes && 'Origen: ' + r.originIncludes, r.firstOriginIncludes && 'Primer origen: ' + r.firstOriginIncludes].filter(Boolean).join(' · '))} — ${displayPct(r.pct)}%</li>`).join('') || '<li>No hay excepciones específicas activas.</li>';

    document.getElementById('commissionAgendaScaleRows').innerHTML = (config.agendaScale || [])
      .map((row, index) => createScaleRowMarkup('agendaScale', index, row)).join('');
    document.getElementById('commissionSetterSalesScaleRows').innerHTML = (config.setterSalesScale || [])
      .map((row, index) => createScaleRowMarkup('setterSalesScale', index, row)).join('');
    document.getElementById('commissionClubScaleRows').innerHTML = (config.clubScale || [])
      .map((row, index) => createScaleRowMarkup('clubScale', index, row)).join('');
    document.getElementById('commissionOverrideRows').innerHTML = (config.fixedOverrides || [])
      .map((row, index) => createOverrideRowMarkup(index, row)).join('');
    document.getElementById('commissionRoleRows').innerHTML = (config.personRoles || [])
      .map((row, index) => createRoleRowMarkup(index, row)).join('');
    document.getElementById('commissionAreaRows').innerHTML = (config.personAreas || [])
      .map((row, index) => createAreaRowMarkup(index, row)).join('');

    const lockNode = document.getElementById('commissionRulesLockState');
    lockNode.textContent = state.configMeta?.locked
      ? `Mes bloqueado: ${getMonthLabel(state.month)}. Las reglas ya no se pueden editar desde el panel.`
      : `Mes editable: ${getMonthLabel(state.month)}. Los cambios se guardan sólo en este mes.`;

    document.querySelectorAll('#commissionRulesPanel input, #commissionRulesPanel select, #commissionRulesPanel button').forEach(el => { el.disabled = Boolean(state.configMeta?.locked); });
    document.querySelectorAll('#commissionRoleRows [data-field="person"]').forEach(el => {el.disabled = true;});
    attachRulesHandlers();
  }

  function readScaleRows(containerId) {
    return Array.from(document.querySelectorAll(`#${containerId} .comisiones-scale-row`)).map((row) => ({
      min: Number(row.querySelector('[data-field="min"]').value || 0),
      pct: Number(row.querySelector('[data-field="pct"]').value) / 100,
      bonusUsd: Number(row.querySelector('[data-field="bonusUsd"]')?.value || 0)
    })).filter((row) => Number.isFinite(row.min) && Number.isFinite(row.pct));
  }

  function readOverrideRows() {
    return Array.from(document.querySelectorAll('#commissionOverrideRows .comisiones-scale-row')).map((row) => ({
      person: row.querySelector('[data-field="person"]').value.trim(),
      pct: Number(row.querySelector('[data-field="pct"]').value) / 100,
      enabled: row.querySelector('[data-field="enabled"]').checked
    }));
  }

  function readAreaRows() {
    return Array.from(document.querySelectorAll('#commissionAreaRows .comisiones-scale-row')).map((row) => ({
      person: row.querySelector('[data-field="person"]').value.trim(),
      area: row.querySelector('[data-field="area"]').value
    }));
  }

  function readRoleRows() {
    return Array.from(document.querySelectorAll('#commissionRoleRows .comisiones-scale-row')).map((row) => ({
      person: row.querySelector('[data-field="person"]').value.trim(),
      role: row.querySelector('[data-field="role"]').value
    }));
  }

  function collectRulesPayload() {
    return {
      ...state.rulesDraft,
      global: {
        ...state.rulesDraft.global,
        minimumSetterPct: Number(document.getElementById('commissionMinimumSetterPct').value) / 100,
        clubTransferPct: Number(document.getElementById('commissionClubTransferPct').value) / 100,
        clubMercadoPagoPct: Number(document.getElementById('commissionClubMercadoPagoPct').value) / 100,
        defaultCloserPct: Number(document.getElementById('commissionDefaultCloserPct').value) / 100,
        personalizedCloserPct: Number(document.getElementById('commissionPersonalizedCloserPct').value) / 100,
        vslFirstOriginSetterPct: Number(document.getElementById('commissionVslFirstOriginSetterPct').value) / 100,
        includeOnlyVerified: document.getElementById('commissionOnlyVerified').checked
      },
      agendaScale: readScaleRows('commissionAgendaScaleRows'),
      setterSalesScale: readScaleRows('commissionSetterSalesScaleRows'),
      clubScale: readScaleRows('commissionClubScaleRows'),
      fixedOverrides: readOverrideRows(),
      closerRules: Array.isArray(state.rulesDraft?.closerRules) ? state.rulesDraft.closerRules : [],
      personRoles: readRoleRows(),
      personAreas: readAreaRows(),
      notes: Array.isArray(state.rulesDraft?.notes) ? state.rulesDraft.notes : []
    };
  }

  async function loadRulesConfig() {
    state.rulesDraft = null;
    dirtyCommissionPanels.add('rules');
    document.getElementById('commissionRulesLockState').textContent = 'Cargando configuración…';
    document.querySelectorAll('#commissionRulesPanel .comisiones-rules-grid').forEach(el => { el.style.display = 'none'; });
    document.querySelectorAll('#commissionRulesPanel input, #commissionRulesPanel select, #commissionRulesPanel button').forEach(el => el.disabled = true);
    const requestedMonth = state.month;
    const request = ++state.configRequest;
    const response = await window.metricasApi.fetchCommissionConfig(requestedMonth);
    if (requestedMonth !== state.month || request !== state.configRequest) return;
    document.getElementById('commissionRulesFeedback').textContent = '';
    state.configMeta = response;
    state.rulesDraft = JSON.parse(JSON.stringify(response.config || {}));
    queueCommissionPanel('rules');
  }

  function loadAgendaRows(rows) {
    const { from, to } = getMonthRange(state.month);
    state.agendaRows = normalizeAgendaRows(rows || [], { from, to }).filter(row => isNahuelSetter(row.setter));
    state.agendaFilters.from = from;
    state.agendaFilters.to = to;
    syncAgendaFilterControls();
    queueCommissionPanel('agendas');
  }

  function renderWebinarPanel() {
    const details = getWebinarMonthDetails();
    const monthly = summarizeWebinarDetails(details);
    const pending = (state.dashboard?.webinarPending || []).filter(isWebinarPanelRow);
    const campaigns = [...new Set([...details, ...pending].map(getWebinarCampaign))].sort();
    if (state.webinarCampaign && !campaigns.includes(state.webinarCampaign)) state.webinarCampaign = '';
    const people = [...new Set([...details, ...pending, ...(state.dashboard?.webinarSetters || [])].filter(isWebinarPanelRow)
      .map(row => row.person || row.setter).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    if (state.webinarPerson && !people.includes(state.webinarPerson)) state.webinarPerson = '';
    const nahuel = state.dashboard?.webinarNahuel || { cashArs: 0, pct: 0, commissionAmount: 0 };
    const disabled = state.dashboard?.locked ? 'disabled' : '';
    document.getElementById('commissionWebinarPanel').innerHTML = `
      <section class="card"><h2>Setters Webinar</h2>
        <p><strong>${escapeHtml(getMonthLabel(state.month))}</strong> · Cash por fecha de acreditación. La campaña identifica el webinar de origen; una cobranza de octubre acreditada en noviembre aparece en noviembre.</p>
        <div class="comisiones-webinar-kpis" aria-label="Totales mensuales de setters Webinar">
          <div><span>Ventas acreditadas del mes</span><strong>${formatInteger(monthly.sales)}</strong></div>
          <div><span>Cobranzas del mes</span><strong>${formatInteger(monthly.collections)}</strong></div>
          <div><span>Cash cobrado ARS del mes</span><strong>${formatCurrency(monthly.cashArs)}</strong></div>
          <div><span>Comisión Webinar del mes</span><strong>${renderWebinarCommission(monthly)}</strong></div>
        </div>
        <p>Estos totales mensuales se mantienen al filtrar. Cada comprobante se cuenta una sola vez en el cash.</p>
        <div class="comisiones-detail-toolbar comisiones-webinar-toolbar">
          <label><span>Campaña del webinar</span><select id="commissionWebinarCampaign"><option value="">Todas las campañas</option>${campaigns.map(campaign => `<option value="${escapeHtml(campaign)}" ${state.webinarCampaign === campaign ? 'selected' : ''}>${escapeHtml(webinarCampaignLabel(campaign))}</option>`).join('')}</select></label>
          <label><span>Persona del detalle</span><select id="commissionWebinarPerson"><option value="">Todas las personas</option>${people.map(person => `<option value="${escapeHtml(person)}" ${state.webinarPerson === person ? 'selected' : ''}>${escapeHtml(person)}</option>`).join('')}</select></label>
          <label><span>Tipo del detalle</span><select id="commissionWebinarType"><option value="">Ventas y cobranzas</option><option value="venta" ${state.webinarType === 'venta' ? 'selected' : ''}>Ventas</option><option value="cobranza" ${state.webinarType === 'cobranza' ? 'selected' : ''}>Cobranzas</option></select></label>
        </div>
        <div id="commissionWebinarBreakdown"></div>
      </section>
      ${renderNahuelWebinarSummary(nahuel, disabled)}`;
    renderWebinarBreakdown();
    [['commissionWebinarCampaign', 'webinarCampaign'], ['commissionWebinarPerson', 'webinarPerson'], ['commissionWebinarType', 'webinarType']].forEach(([id, key]) => {
      document.getElementById(id).addEventListener('change', event => {
        state[key] = event.target.value;
        renderWebinarBreakdown();
      });
    });
    document.querySelectorAll('[data-nahuel-save]').forEach(button => {
      const campaign = button.dataset.nahuelSave;
      const input = document.querySelector(`[data-nahuel-pct="${campaign}"]`);
      const feedback = document.querySelector(`[data-nahuel-feedback="${campaign}"]`);
      input.addEventListener('input', () => { feedback.textContent = 'Cambios sin guardar'; });
      button.addEventListener('click', async () => {
        if (state.dashboard?.locked || state.dashboard?.month !== state.month || button.disabled || !input.reportValidity()) return;
        const group = nahuel.campaigns.find(row => row.campaign === campaign);
        button.disabled = input.disabled = monthInput.disabled = true;
        feedback.textContent = 'Guardando…';
        try {
          await window.http.postJson('/api/metricas/commissions/config/webinar-nahuel', {
            month: state.month, campaign, pct: Number(input.value) / 100, revision: group.revision
          });
          await loadPage();
          const current = document.querySelector(`[data-nahuel-feedback="${campaign}"]`);
          if (current) current.textContent = 'Porcentaje guardado para este webinar.';
        } catch (error) {
          feedback.textContent = error.message || 'No pude guardar el porcentaje.';
        } finally {
          button.disabled = input.disabled = Boolean(state.dashboard?.locked);
          monthInput.disabled = false;
        }
      });
    });
  }

  function isWebinarPanelRow(row) {
    return !row.referenceOnly && !row.aparte && !isNahuelSetter(row.person || row.setter);
  }

  function renderNahuelWebinarSummary(nahuel, disabled) {
    const money = value => value == null ? 'Pendiente' : formatCurrency(value);
    const campaigns = nahuel.campaigns || [];
    const details = nahuel.details || [];
    const pending = Number(nahuel.pendingTransactions || 0);
    const rowInput = row => row.campaign === 'undated' ? 'Falta identificar webinar'
      : disabled ? (row.pct == null ? 'Sin porcentaje' : formatPercent(row.pct))
      : `<input data-nahuel-pct="${escapeHtml(row.campaign)}" aria-label="Porcentaje de Nahuel para ${escapeHtml(webinarCampaignLabel(row.campaign))}" type="number" min="0" max="100" step="0.01" required value="${row.pct == null ? '' : Number((row.pct * 100).toFixed(6))}" placeholder="Sin definir">`;
    return `<section class="card comisiones-webinar-marketing"><h2>Nahuel Randazzo · Comisiones por webinar</h2>
      <p>Importes cobrados en ${escapeHtml(getMonthLabel(state.month))}, separados por webinar. Cada venta y cobranza conserva el porcentaje de su webinar de origen.</p>
      <p>Base: importe cobrado de cada comprobante conciliado, en pesos y por fecha de acreditación. Se excluyen las ventas de Club y sus cobranzas. El porcentaje se guarda para ese webinar y se aplica también a sus cobranzas de otros meses. Los meses cerrados conservan sus porcentajes.</p>
      ${pending ? `<p class="nahuel-pending" role="status">Falta completar el cálculo de ${formatInteger(pending)} comprobantes. Revisá los porcentajes o el webinar indicado en el detalle.</p>` : ''}
      ${disabled ? '<p>Mes cerrado: los porcentajes no se pueden modificar desde este mes.</p>' : ''}
      <div class="comisiones-webinar-table" tabindex="0" role="region" aria-label="Comisiones de Nahuel por webinar"><table><thead><tr>
        <th>Webinar</th><th>% del webinar</th><th>Cobrado por ventas</th><th>Comisión ventas</th><th>Cobrado por cobranzas</th><th>Comisión cobranzas</th><th>Total comisión</th><th></th>
      </tr></thead><tbody>${campaigns.map(row => `<tr>
        <td>${escapeHtml(webinarCampaignLabel(row.campaign))}</td><td>${rowInput(row)}</td>
        <td>${formatCurrency(row.salesCashArs)}<small>${formatInteger(row.sales)} ventas</small></td><td>${money(row.salesCommissionArs)}</td>
        <td>${formatCurrency(row.collectionsCashArs)}<small>${formatInteger(row.collections)} cobranzas</small></td><td>${money(row.collectionsCommissionArs)}</td>
        <td>${money(row.commissionAmount)}</td><td>${!disabled && row.campaign !== 'undated' ? `<button type="button" class="button-secondary" data-nahuel-save="${escapeHtml(row.campaign)}">Guardar %</button><small role="status" data-nahuel-feedback="${escapeHtml(row.campaign)}"></small>` : ''}</td>
      </tr>`).join('') || '<tr><td colspan="8">No hay ventas ni cobranzas de webinar conciliadas en este mes.</td></tr>'}</tbody>
      <tfoot><tr><th>${pending ? 'Subtotal calculado del mes' : 'Total del mes'}</th><td></td><td>${formatCurrency(nahuel.salesCashArs || 0)}</td><td>${money(nahuel.salesCommissionArs)}</td><td>${formatCurrency(nahuel.collectionsCashArs || 0)}</td><td>${money(nahuel.collectionsCommissionArs)}</td><td>${formatCurrency(nahuel.knownCommissionArs ?? nahuel.commissionAmount ?? 0)}</td><td></td></tr></tfoot></table></div>
      ${details.length ? `<details class="nahuel-receipts"><summary>Ver ${formatInteger(details.length)} comprobantes del mes</summary><div class="comisiones-webinar-table" tabindex="0" role="region" aria-label="Detalle de comisiones de Nahuel"><table><thead><tr><th>Webinar</th><th>Cliente</th><th>Tipo</th><th>Acreditación</th><th>Importe cobrado</th><th>Porcentaje</th><th>Comisión</th></tr></thead><tbody>${details.map(row => `<tr><td>${escapeHtml(webinarCampaignLabel(row.campaign))}</td><td>${escapeHtml(row.clientName)}</td><td>${escapeHtml(row.tipo)}</td><td>${formatDetailDate(row.date)}</td><td>${formatCurrency(row.cashArs)}</td><td>${row.pct == null ? 'Sin definir' : formatPercent(row.pct)}</td><td>${money(row.commissionAmount)}${row.pendingReason ? `<small>${escapeHtml(row.pendingReason)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    </section>`;
  }

  function getWebinarCampaign(row) {
    const campaign = String(row?.webinarCampaign || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(campaign) ? campaign : 'undated';
  }

  function webinarCampaignLabel(campaign) {
    return campaign && campaign !== 'undated' ? `Webinar ${formatDetailDate(campaign)}` : 'Sin campaña identificada';
  }

  function getWebinarMonthDetails(referenceOnly = false) {
    if (state.dashboard?.month && state.dashboard.month !== state.month) return [];
    const source = referenceOnly ? state.dashboard?.webinarReferenceDetails : state.dashboard?.details;
    return (source || []).filter(row => {
      if (!referenceOnly && (row.sector !== 'webinar' || !isWebinarPanelRow(row))) return false;
      const accreditation = String(row.acreditacionDate || row.acreditacionDateTime || row.date || '').slice(0, 7);
      return !accreditation || accreditation === state.month;
    });
  }

  function uniqueWebinarDetails(details, perPerson = false) {
    const rows = new Map();
    details.forEach((row, index) => {
      const id = row.transactionId || row.id || `row-${index}`;
      const key = `${perPerson ? `${normalizeText(row.person)}:` : ''}${id}`;
      if (!rows.has(key)) rows.set(key, row);
    });
    return [...rows.values()];
  }

  function summarizeWebinarDetails(details) {
    const unique = uniqueWebinarDetails(details);
    const commissions = uniqueWebinarDetails(details, true).filter(row => !row.referenceOnly && !isNahuelSetter(row.person));
    const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    const pending = row => row.pendingCommission || row.commissionPct === null;
    return {
      sales: unique.filter(row => normalizeText(row.tipo) === 'venta').length,
      collections: unique.filter(row => normalizeText(row.tipo) === 'cobranza').length,
      transactions: unique.length,
      cashArs: unique.reduce((sum, row) => sum + number(row.cashArs ?? row.baseAmount), 0),
      baseAmount: unique.reduce((sum, row) => sum + number(row.baseAmount), 0),
      commissionAmount: commissions.filter(row => !pending(row)).reduce((sum, row) => sum + number(row.commissionAmount), 0),
      pendingCount: commissions.filter(pending).length,
      rates: [...new Set(commissions.filter(row => !pending(row) && row.commissionPct !== undefined)
        .map(row => number(row.commissionPct)))].sort((a, b) => a - b)
    };
  }

  function buildWebinarPersonRows(details, includeEmptyPeople = false, additionalPeople = []) {
    const groups = new Map();
    [...(includeEmptyPeople ? state.dashboard?.webinarSetters || [] : []), ...additionalPeople].forEach(row => {
      const person = row.person || row.setter;
      if (person && isWebinarPanelRow(row)) groups.set(normalizeText(person), { person, details: [] });
    });
    uniqueWebinarDetails(details.filter(isWebinarPanelRow), true).forEach(row => {
      const person = row.person || 'Sin setter identificado';
      const key = normalizeText(person);
      if (!groups.has(key)) groups.set(key, { person, details: [] });
      groups.get(key).details.push(row);
    });
    return [...groups.values()].map(row => ({ ...row, ...summarizeWebinarDetails(row.details),
      agendas: Number((state.dashboard?.webinarSetters || []).find(person => normalizeText(person.person) === normalizeText(row.person))?.agendas || 0)
    }))
      .sort((a, b) => a.person.localeCompare(b.person, 'es'));
  }

  function renderWebinarCommission(row) {
    const amount = formatCurrency(row.commissionAmount);
    return row.pendingCount ? `${amount}<small>${formatInteger(row.pendingCount)} ${row.pendingCount === 1 ? 'comprobante pendiente' : 'comprobantes pendientes'} de comisión</small>` : amount;
  }

  function renderWebinarReceiptLink(row) {
    const id = String(row.transactionId || '').trim();
    const url = id ? buildNotionPageUrl(id) : '';
    return url ? `<a class="comisiones-external-link" href="${escapeHtml(url)}" target="_blank" rel="noreferrer">Ver comprobante</a><small>${escapeHtml(id)}</small>` : '<small>Sin comprobante vinculado</small>';
  }

  function renderWebinarClubDeductions(row) {
    if (!normalizeText(row.product).includes('club') || row.ivaArs == null || row.iibbArs == null || row.paymentFeesArs == null) return '';
    return `<small>IVA: ${formatCurrency(row.ivaArs)}</small><small>IIBB: ${formatCurrency(row.iibbArs)}</small><small>Gastos de cobro: ${formatCurrency(row.paymentFeesArs)}</small>`;
  }

  function renderWebinarDocCommission(row) {
    if (row.commissionAmount == null) return '—';
    const base = row.club && row.commissionPct != null && row.commissionBaseArs != null
      ? `<small>${formatPercent(row.commissionPct)} sobre ${formatCurrency(row.commissionBaseArs)} netos</small>` : '';
    return formatCurrency(row.commissionAmount) + base;
  }

  function renderWebinarReceipts(details, referenceOnly = false) {
    const rows = uniqueWebinarDetails(details, true).sort((a, b) => String(b.acreditacionDate || b.date || '').localeCompare(String(a.acreditacionDate || a.date || '')) || String(a.clientName || '').localeCompare(String(b.clientName || ''), 'es'));
    const totals = summarizeWebinarDetails(rows);
    return `<div class="table-wrap comisiones-webinar-table" tabindex="0" role="region" aria-label="Detalle de comprobantes ${referenceOnly ? 'informativos' : 'Webinar'}">
      <table class="csm-table"><thead><tr><th>Acreditación / venta</th><th>Cliente / comprobante</th><th>Setter / closer</th><th>Campaña</th><th>Tipo / producto</th><th>Cash cobrado ARS</th>${referenceOnly ? '' : '<th>Base comisionable ARS</th><th>% aplicado</th><th>Comisión ARS</th>'}</tr></thead>
      <tbody>${rows.map(row => {
        const url = window.metricasGhl?.buildContactUrl?.(row.ghlid);
        const client = escapeHtml(row.clientName || 'Sin nombre');
        const clientHtml = url ? `<a class="comisiones-external-link" href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${client}</a>` : client;
        const isPending = row.pendingCommission || row.commissionPct === null;
        return `<tr><td>${escapeHtml(formatDetailDate(row.acreditacionDate || row.acreditacionDateTime) || 'Sin fecha')}<small>Venta: ${escapeHtml(formatDetailDate(row.date) || 'Sin fecha')}</small></td>
          <td>${clientHtml}<small>${renderWebinarReceiptLink(row)}</small></td><td>${escapeHtml(row.person || '-')}<small>Closer: ${escapeHtml(row.closer || '-')}</small></td>
          <td>${escapeHtml(webinarCampaignLabel(getWebinarCampaign(row)))}</td><td>${escapeHtml(row.tipo || '-')}<small>${escapeHtml(row.product || '-')}</small><small>${escapeHtml(row.status || '')}</small></td>
          <td>${formatCurrency(row.cashArs ?? row.baseAmount)}${renderWebinarClubDeductions(row)}</td>${referenceOnly ? '' : `<td>${formatCurrency(row.baseAmount)}</td><td>${isPending ? 'Pendiente' : formatPercent(row.commissionPct)}</td><td>${isPending ? 'Pendiente' : formatCurrency(row.commissionAmount)}</td>`}</tr>`;
      }).join('') || `<tr><td colspan="${referenceOnly ? 6 : 9}">Sin comprobantes para estos filtros.</td></tr>`}</tbody>
      <tfoot><tr><td colspan="5">${formatInteger(totals.transactions)} comprobantes únicos mostrados</td><td>${formatCurrency(totals.cashArs)}</td>${referenceOnly ? '' : `<td>${formatCurrency(totals.baseAmount)}</td><td></td><td>${renderWebinarCommission(totals)}</td>`}</tr></tfoot></table></div>`;
  }

  function renderWebinarDocSales() {
    const sales = (state.dashboard?.webinarDocSales || []).filter(isWebinarPanelRow).filter(row => !state.webinarCampaign || state.webinarCampaign === '2026-11-26')
      .filter(row => !state.webinarPerson || normalizeText(row.setter) === normalizeText(state.webinarPerson));
    if (!sales.length) return '';
    const table = (sales, label) => {
      const withAmount = sales.filter(row => row.docAmountUsd);
      return `<div class="table-wrap comisiones-webinar-table" tabindex="0" role="region" aria-label="${label}"><table class="csm-table"><thead><tr><th>Setter</th><th>Cliente</th><th>Producto</th><th>Monto</th><th>Cash del comprobante ARS</th><th>Situación de la comisión</th><th>Comisión ARS</th></tr></thead>
      <tbody>${sales.map(row => `<tr><td>${escapeHtml(row.setter)}<small>Closer: ${escapeHtml(row.closer || '-')}</small></td><td>${escapeHtml(row.clientName)}<small>Llamada ${escapeHtml(row.callDate)}</small></td><td>${escapeHtml(row.product || '-')}</td><td>${row.docAmountUsd ? `USD ${formatInteger(row.docAmountUsd)}` : 'Sin monto'}</td><td>${row.receiptCashArs === null || row.receiptCashArs === undefined ? '—' : formatCurrency(row.receiptCashArs)}<small>${escapeHtml(row.receiptStatus || 'Sin comprobante')}</small>${renderWebinarClubDeductions({ product: row.product, ...row.receiptFinancials })}</td><td>${escapeHtml(row.status)}</td><td>${renderWebinarDocCommission(row)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td>USD ${formatInteger(withAmount.reduce((sum, row) => sum + row.docAmountUsd, 0))}</td><td colspan="3"></td></tr></tfoot></table></div>`;
    };
    return `<section class="comisiones-webinar-doc"><h3>Ventas del webinar por setter · ${formatInteger(sales.length)} ventas</h3>
      <p>Ventas del Webinar 2 (corte 30/11), cada una con la situación de su comprobante. Club paga al setter el 15% sobre el neto: al importe cobrado se le descuentan IVA, IIBB y gastos de cobro una sola vez. Los importes de Club se toman del comprobante.</p>
      ${table(sales, 'Ventas del webinar por setter')}</section>`;
  }

  function renderWebinarBreakdown() {
    const monthDetails = getWebinarMonthDetails();
    const campaignMatch = row => !state.webinarCampaign || getWebinarCampaign(row) === state.webinarCampaign;
    const detailMatch = row => (!state.webinarPerson || normalizeText(row.person || row.setter) === normalizeText(state.webinarPerson))
      && (!state.webinarType || normalizeText(row.tipo) === state.webinarType);
    const details = monthDetails.filter(campaignMatch);
    const monthlyPeople = buildWebinarPersonRows(monthDetails, true);
    const docSalesAll = (state.dashboard?.webinarDocSales || []).filter(isWebinarPanelRow).filter(row => !state.webinarCampaign || state.webinarCampaign === '2026-11-26');
    const campaignPending = (state.dashboard?.webinarPending || []).filter(isWebinarPanelRow).filter(campaignMatch);
    const people = buildWebinarPersonRows(details, !state.webinarCampaign, [...campaignPending, ...docSalesAll]);
    const totals = summarizeWebinarDetails(details);
    const docSalesOf = person => docSalesAll.filter(row => normalizeText(row.setter) === normalizeText(person)).length;
    const pending = campaignPending.filter(detailMatch);
    document.getElementById('commissionWebinarBreakdown').innerHTML = `
      <h3>Por persona · ${state.webinarCampaign ? escapeHtml(webinarCampaignLabel(state.webinarCampaign)) : 'Todas las campañas'}</h3>
      <p>Las agendas vendidas del mes determinan la escala y se mantienen al filtrar la campaña. Ventas, cobranzas y cash corresponden a esta selección, acreditados en ${escapeHtml(getMonthLabel(state.month))}. Cada comprobante conserva su porcentaje; las cobranzas no suman ventas nuevas.</p>
      <div class="table-wrap comisiones-webinar-table" tabindex="0" role="region" aria-label="Resumen por setter y campaña"><table class="csm-table"><thead><tr><th>Setter</th><th>Agendas vendidas del mes</th><th>Ventas del webinar</th><th>Ventas acreditadas</th><th>Cobranzas</th><th>Cash cobrado ARS</th><th>Base comisionable ARS</th><th>% aplicados</th><th>Comisión ARS</th><th>Detalle</th></tr></thead>
        <tbody>${people.map(row => {
          const month = monthlyPeople.find(person => normalizeText(person.person) === normalizeText(row.person));
          return `<tr><td>${escapeHtml(row.person)}${state.webinarCampaign && month ? `<small>Total del mes: ${formatCurrency(month.cashArs)} cash · ${renderWebinarCommission(month)} comisión</small>` : ''}</td><td data-webinar-month-agendas>${formatInteger(row.agendas)}</td><td data-webinar-sales-count>${formatInteger(docSalesOf(row.person))}</td><td>${formatInteger(row.sales)}</td><td>${formatInteger(row.collections)}</td><td>${formatCurrency(row.cashArs)}</td><td>${formatCurrency(row.baseAmount)}</td><td>${row.rates.length ? row.rates.map(formatPercent).join(' / ') : '—'}${row.pendingCount ? '<small>Con comisión pendiente</small>' : ''}</td><td>${renderWebinarCommission(row)}</td><td><button type="button" class="comisiones-inline-link" data-webinar-person="${escapeHtml(row.person)}">Ver detalle</button></td></tr>`;
        }).join('') || '<tr><td colspan="10">Sin movimientos de setters para esta campaña en el mes.</td></tr>'}</tbody>
        <tfoot><tr><td>Total de la campaña</td><td>—</td><td>${formatInteger(docSalesAll.length)}</td><td>${formatInteger(totals.sales)}</td><td>${formatInteger(totals.collections)}</td><td>${formatCurrency(totals.cashArs)}</td><td>${formatCurrency(totals.baseAmount)}</td><td></td><td>${renderWebinarCommission(totals)}</td><td></td></tr></tfoot></table></div>
      ${renderWebinarDocSales()}
      <h3 id="commissionWebinarReceiptsHeading" tabindex="-1">Comprobantes · ${escapeHtml(state.webinarPerson || 'Todas las personas')}</h3>
      ${renderWebinarReceipts(details.filter(detailMatch))}
      ${pending.length ? `<details class="comisiones-webinar-pending" open><summary>Comprobantes por revisar · ${formatInteger(pending.length)} comprobantes</summary><p>Fuera del total liquidable hasta resolver el motivo indicado.</p><div class="table-wrap comisiones-webinar-table" tabindex="0" role="region" aria-label="Comprobantes por revisar"><table class="csm-table"><thead><tr><th>Fecha</th><th>Cliente / comprobante</th><th>Persona / campaña</th><th>Producto / estado</th><th>Monto registrado ARS</th><th>Motivo</th></tr></thead><tbody>${pending.map(row => `<tr><td>${escapeHtml(formatDetailDate(row.date))}</td><td>${escapeHtml(row.clientName || 'Sin nombre')}<small>${renderWebinarReceiptLink(row)}</small></td><td>${escapeHtml(row.person || row.setter || 'Sin asignar')}<small>${escapeHtml(webinarCampaignLabel(getWebinarCampaign(row)))}</small>${row.referenceOnly ? '<small>Informativo · se liquida en Setting</small>' : ''}</td><td>${escapeHtml(row.product || '-')}<small>${escapeHtml(row.status || '-')}</small></td><td>${row.recordedCashArs === undefined || row.recordedCashArs === null ? '—' : formatCurrency(row.recordedCashArs)}</td><td>${escapeHtml(row.reason || 'Pendiente de revisión')}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
    document.querySelectorAll('#commissionWebinarBreakdown [data-webinar-person]').forEach(button => {
      button.addEventListener('click', () => {
        state.webinarPerson = button.dataset.webinarPerson;
        document.getElementById('commissionWebinarPerson').value = state.webinarPerson;
        renderWebinarBreakdown();
        document.getElementById('commissionWebinarReceiptsHeading').focus();
      });
    });
  }

  function refreshCommissionViews() {
    const filteredPeople = buildCloserPeopleFromDetails(getFilteredCommissionDetails().filter((detail) => detail.category !== 'Bono'));
    queueCommissionPanel('overview');
    fillPersonSelect(filteredPeople);
    if (
      state.selectedPerson
      && state.selectedPerson !== ALL_PEOPLE_VALUE
      && !filteredPeople.some((person) => person.person === state.selectedPerson)
    ) {
      state.selectedPerson = ALL_PEOPLE_VALUE;
      personSelect.value = state.selectedPerson;
    }
    if (!state.selectedPerson) {
      state.selectedPerson = filteredPeople.length ? ALL_PEOPLE_VALUE : '';
      if (state.selectedPerson) personSelect.value = state.selectedPerson;
    }
    queueCommissionPanel('person');
  }

  async function loadDashboard() {
    setStatus(`Cargando comisiones de ${getMonthLabel(state.month)}...`);
    const requestedMonth = state.month;
    const request = ++state.dashboardRequest;
    const response = await window.metricasApi.fetchCommissionsDashboard(requestedMonth);
    if (requestedMonth !== state.month || request !== state.dashboardRequest) return;
    state.dashboard = response;
    queueCommissionPanel('webinar');
    loadAgendaRows(response.agendaRows);
    refreshCommissionViews();
    if (state.rulesDraft) queueCommissionPanel('rules');
    updateCommissionsStatus();
  }

  const pendingPageLoads = new Map();
  async function loadPage() {
    const month = state.month;
    if (pendingPageLoads.has(month)) return pendingPageLoads.get(month);
    const pending = loadPageForMonth(month);
    pendingPageLoads.set(month, pending);
    try { await pending; } finally {
      if (pendingPageLoads.get(month) === pending) pendingPageLoads.delete(month);
    }
  }

  async function loadPageForMonth(month) {
    const loadVersion = state.loadVersion;
    try {
      await Promise.all([loadDashboard(), loadRulesConfig().catch(error => {
        if (state.month !== month || state.loadVersion !== loadVersion) return;
        document.getElementById('commissionRulesFeedback').textContent = error.message || 'No pude cargar la configuración.';
      })]);
    } catch (error) {
      console.error(error);
      if (state.month === month && state.loadVersion === loadVersion) setStatus(error.message || 'No pude cargar las comisiones.');
    }
  }

  async function saveRules(mode) {
    const button = document.getElementById('saveCommissionRules');
    const feedback = document.getElementById('commissionRulesFeedback');
    if (!state.rulesDraft || state.configMeta?.locked || button.disabled) return;
    for (const input of document.querySelectorAll('#commissionRulesPanel input:not(:disabled)')) { if (!input.reportValidity()) return; }
    button.disabled = true; monthInput.disabled = true; feedback.textContent = 'Guardando…';
    try {
      const config = collectRulesPayload();
      if (mode === 'default') {
        await window.metricasApi.saveDefaultCommissionConfig({ config });
        setStatus('La base futura de comisiones quedó guardada.');
      } else {
        await window.metricasApi.saveCommissionConfig({ month: state.month, config });
        setStatus(`Las reglas de ${getMonthLabel(state.month)} quedaron guardadas.`);
      }
      await loadPage();
      feedback.textContent = `Cambios guardados para ${getMonthLabel(state.month)}.`;
    } catch (error) {
      feedback.textContent = error.message || 'No pude guardar las reglas.';
    } finally { button.disabled = Boolean(state.configMeta?.locked); monthInput.disabled = false; }
  }

  document.querySelectorAll('.comisiones-tab').forEach((button) => {
    button.addEventListener('click', () => setActiveTab(button.dataset.tab));
  });

  document.getElementById('reloadCommissions').addEventListener('click', loadPage);
  document.getElementById('commissionRulesPanel').addEventListener('input', () => {
    if (state.rulesDraft && !state.configMeta?.locked) { state.rulesDraft = collectRulesPayload(); document.getElementById('commissionRulesFeedback').textContent = 'Cambios sin guardar'; }
  });
  document.getElementById('addCloserScaleRow').addEventListener('click', () => {
    state.rulesDraft.setterSalesScale.push({min: Math.max(-1, ...state.rulesDraft.setterSalesScale.map(r => r.min)) + 1, pct: 0});
    queueCommissionPanel('rules');
  });
  document.getElementById('saveCommissionRules').addEventListener('click', () => saveRules('month'));
  document.getElementById('addAgendaScaleRow').addEventListener('click', () => {
    state.rulesDraft.agendaScale.push({ min: Math.max(-1, ...state.rulesDraft.agendaScale.map(r => r.min)) + 1, pct: 0, bonusUsd: 0 });
    queueCommissionPanel('rules');
  });
  document.getElementById('commissionSetterSalesScaleRows')?.addEventListener('change', () => {
    state.rulesDraft.setterSalesScale = readScaleRows('commissionSetterSalesScaleRows');
  });
  document.getElementById('addClubScaleRow').addEventListener('click', () => {
    state.rulesDraft.clubScale.push({ min: Math.max(-1, ...state.rulesDraft.clubScale.map(r => r.min)) + 1, pct: 0 });
    queueCommissionPanel('rules');
  });
  document.getElementById('addCommissionOverrideRow').addEventListener('click', () => {
    state.rulesDraft.fixedOverrides.push({ person: '', pct: 0, enabled: true });
    queueCommissionPanel('rules');
  });
  document.getElementById('addCommissionAreaRow').addEventListener('click', () => {
    state.rulesDraft.personAreas.push({ person: '', area: 'Comercial' });
    queueCommissionPanel('rules');
  });

  personSelect.addEventListener('change', () => {
    state.selectedPerson = personSelect.value;
    queueCommissionPanel('person');
  });

  agendaSearchInput?.addEventListener('input', () => {
    state.agendaFilters.search = agendaSearchInput.value || '';
    queueCommissionPanel('agendas');
  });

  clientSearchInput?.addEventListener('input', () => {
    state.clientSearch = clientSearchInput.value || '';
    refreshCommissionViews();
    updateCommissionsStatus();
  });

  pinnedPersonColumnSelect?.addEventListener('change', () => {
    state.pinnedPersonColumn = pinnedPersonColumnSelect.value || PIN_NONE_VALUE;
    queueCommissionPanel('person');
  });

  reconciliationFilterSelect?.addEventListener('change', () => {
    state.reconciliationFilter = reconciliationFilterSelect.value || '';
    refreshCommissionViews();
    updateCommissionsStatus();
  });

  clubFilterSelect?.addEventListener('change', () => {
    state.clubFilter = clubFilterSelect.value || '';
    refreshCommissionViews();
    updateCommissionsStatus();
  });

  typeFilterSelect?.addEventListener('change', () => {
    state.typeFilter = typeFilterSelect.value || '';
    refreshCommissionViews();
    updateCommissionsStatus();
  });

  [
    ['commissionAgendaSetterSelect', 'setter'],
    ['commissionAgendaDateFrom', 'from'],
    ['commissionAgendaDateTo', 'to'],
    ['commissionAgendaAplicaSelect', 'aplica']
  ].forEach(([id, key]) => {
    document.getElementById(id)?.addEventListener('change', (event) => {
      state.agendaFilters[key] = event.target.value || '';
      queueCommissionPanel('agendas');
    });
  });

  pinnedAgendaColumnSelect?.addEventListener('change', () => {
    state.pinnedAgendaColumn = pinnedAgendaColumnSelect.value || PIN_NONE_VALUE;
    queueCommissionPanel('agendas');
  });

  document.getElementById('commissionAgendaClearFilters')?.addEventListener('click', () => {
    resetAgendaFilters();
  });

  document.addEventListener('click', (event) => {
    document.querySelectorAll('.comisiones-filter-dropdown[open]').forEach((dropdown) => {
      if (!dropdown.contains(event.target)) dropdown.removeAttribute('open');
    });
  });

  agendaToggleMoreButton?.addEventListener('click', () => {
    state.agendaFilters.showMore = !state.agendaFilters.showMore;
    syncAgendaMoreFiltersToggle();
  });

  monthInput.value = getCurrentMonthValue();
  state.month = monthInput.value;
  monthInput.addEventListener('change', () => {
    state.month = monthInput.value;
    resetCommissionPanelResults();
    loadPage();
  });

  window.addEventListener('settlement-updated', loadPage);
  resetCommissionPanelResults();
  loadPage();
})();
