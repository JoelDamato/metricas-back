const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js', 'utf8');

function section(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert(from >= 0 && to > from, `Sección disponible: ${start}`);
  return source.slice(from, to);
}

function harness() {
  const elements = new Map();
  const listeners = new Map();
  const makeElement = (id) => {
    if (!elements.has(id)) elements.set(id, {
      value: '', innerHTML: '', textContent: '', disabled: false, style: {}, attributes: {}, listeners: {},
      classList: { toggle() {} }, dataset: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, callback) { this.listeners[name] = callback; },
      querySelectorAll() { return []; },
      scrollIntoView() {},
    });
    return elements.get(id);
  };
  const tabs = ['overview', 'person', 'agendas', 'webinar', 'rules', 'settlement'].map(tab => {
    const element = makeElement(`tab-${tab}`);
    element.dataset.tab = tab;
    return element;
  });
  const panels = tabs.map(tab => {
    const panel = makeElement(`panel-${tab.dataset.tab}`);
    panel.dataset.panel = tab.dataset.tab;
    return panel;
  });
  const requests = [];
  const request = (type, month) => new Promise((resolve, reject) => requests.push({ type, month, resolve, reject }));
  const rendered = [];
  let state;
  const getDetails = () => (state.dashboard?.details || []).filter(row => !state.clientSearch || row.clientName.includes(state.clientSearch));
  const render = panel => {
    const snapshot = { panel, month: state.month, version: state.dashboard?.version, filter: state.clientSearch, selected: state.selectedPerson };
    if (panel === 'person') snapshot.ids = getDetails().map(row => row.id);
    if (panel === 'agendas') snapshot.ids = state.agendaRows.map(row => row.id);
    if (panel === 'rules') snapshot.version = state.rulesDraft.version;
    rendered.push(snapshot);
    const id = { overview: 'commissionsSheetOverview', person: 'commissionPersonDetails', agendas: 'commissionAgendaDetails', webinar: 'commissionWebinarPanel' }[panel];
    if (id) makeElement(id).innerHTML = JSON.stringify(snapshot);
    if (panel === 'rules') makeElement('rules-grid').style.display = '';
  };
  const context = {
    console: { error() {} },
    ALL_PEOPLE_VALUE: '__ALL__', PIN_NONE_VALUE: '',
    document: {
      getElementById: makeElement,
      querySelectorAll(selector) {
        if (selector === '.comisiones-tab') return tabs;
        if (selector === '.comisiones-panel') return panels;
        if (selector === '#commissionRulesPanel .comisiones-rules-grid') return [makeElement('rules-grid')];
        return [];
      },
      addEventListener() {},
    },
    window: {
      metricasApi: {
        fetchCommissionsDashboard: month => request('dashboard', month),
        fetchCommissionConfig: month => request('rules', month),
      },
      addEventListener: (name, callback) => listeners.set(name, callback),
      requestAnimationFrame: callback => callback(),
    },
    getCurrentMonthValue: () => '2026-11', getMonthLabel: value => value,
    getMonthRange: month => ({ from: `${month}-01`, to: `${month}-30` }),
    normalizeAgendaRows: rows => rows,
    isNahuelSetter: name => name === 'Nahuel Iasci',
    syncAgendaFilterControls() {}, syncAgendaMoreFiltersToggle() {},
    getFilteredCommissionDetails: getDetails,
    buildCloserPeopleFromDetails: details => [...new Set(details.map(row => row.closer))].map(person => ({ person })),
    fillPersonSelect() {}, updateCommissionsStatus() {}, setStatus() {},
    renderSheetOverview: () => render('overview'),
    renderPersonPanel: () => render('person'),
    renderAgendaPanel: () => render('agendas'),
    renderWebinarPanel: () => render('webinar'),
    renderRulesEditor: () => render('rules'),
    resetAgendaFilters() {},
  };
  for (const [name, id] of Object.entries({
    monthInput: 'commissionsMonth', personSelect: 'commissionPersonSelect', clientSearchInput: 'commissionClientSearch',
    pinnedPersonColumnSelect: 'commissionPinnedColumnSelect', reconciliationFilterSelect: 'commissionReconciliationFilter',
    clubFilterSelect: 'commissionClubFilter', typeFilterSelect: 'commissionTypeFilter', agendaSearchInput: 'commissionAgendaSearch',
    pinnedAgendaColumnSelect: 'commissionAgendaPinnedColumnSelect', agendaToggleMoreButton: 'commissionAgendaToggleMore',
  })) context[name] = makeElement(id);
  const script = section('  const state = {', '  const statusNode =')
    + section('  const dirtyCommissionPanels =', '  function fillPinnedColumnSelect(')
    + section('  async function loadRulesConfig()', '  function renderWebinarPanel()')
    + section('  function refreshCommissionViews()', '  async function saveRules(')
    + section("  document.querySelectorAll('.comisiones-tab').forEach((button) => {\n    button.addEventListener", '\n})();')
    + ';({state,loadPage,queueCommissionPanel,setActiveTab,resetCommissionPanelResults,refreshCommissionViews})';
  const api = vm.runInNewContext(script, context);
  state = api.state;
  return {
    ...api, rendered, requests, elements, element: makeElement, listeners,
    open(tab) { makeElement(`tab-${tab}`).listeners.click(); },
    changeMonth(month) { makeElement('commissionsMonth').value = month; makeElement('commissionsMonth').listeners.change(); },
    input(id, value) { makeElement(id).value = value; makeElement(id).listeners.input(); },
    respond(type, month, body) {
      const next = requests.find(req => req.type === type && req.month === month && !req.done);
      assert(next, `Solicitud ${type} ${month}`); next.done = true; next.resolve(body);
    },
  };
}

function dashboard(month = '2026-11', version = 1) {
  return {
    month, version,
    details: [{ id: `ana-${version}`, clientName: 'Ana', closer: 'Patricia', category: 'Venta' },
      { id: `bea-${version}`, clientName: 'Bea', closer: 'Carlos', category: 'Venta' }],
    agendaRows: [{ id: `agenda-${version}`, setter: 'Nahuel Iasci' }],
  };
}
async function finish(h, month = '2026-11', version = 1) {
  h.respond('rules', month, { config: { version }, locked: false });
  h.respond('dashboard', month, dashboard(month, version));
  await h.loadPage();
}

test('la carga inicial dibuja solo Vista general y crea cada tabla cuando se abre', async () => {
  const h = harness();
  await finish(h);
  assert.deepEqual(h.rendered.map(x => x.panel), ['overview']);
  for (const tab of ['person', 'agendas', 'webinar', 'rules']) h.open(tab);
  assert.deepEqual(h.rendered.map(x => x.panel), ['overview', 'person', 'agendas', 'webinar', 'rules']);
  const count = h.rendered.length;
  h.open('person'); h.open('overview'); h.open('webinar');
  assert.equal(h.rendered.length, count, 'Reabrir sin cambios reutiliza el DOM vigente');
  assert.equal(h.requests.length, 2, 'Cambiar de pestaña no agrega consultas');
});

test('abrir una pestaña antes de la respuesta la completa sin dibujar las ocultas', async () => {
  const h = harness();
  h.open('webinar');
  assert.equal(h.rendered.length, 0);
  await finish(h);
  assert.deepEqual(h.rendered.map(x => x.panel), ['webinar']);
  h.open('overview');
  assert.equal(h.rendered.at(-1).panel, 'overview');
});

test('filtrar Comprobantes actualiza esa tabla y deja Vista general pendiente hasta abrirla', async () => {
  const h = harness();
  await finish(h);
  h.open('person');
  h.input('commissionClientSearch', 'Ana');
  assert.deepEqual(Array.from(h.rendered.at(-1).ids), ['ana-1']);
  assert.equal(h.rendered.filter(x => x.panel === 'overview').length, 1);
  h.open('overview');
  assert.equal(h.rendered.at(-1).filter, 'Ana');
  h.input('commissionClientSearch', 'Bea');
  h.open('person');
  assert.deepEqual(Array.from(h.rendered.at(-1).ids), ['bea-1'], 'El filtro pendiente se aplica al volver');
});

test('recargar invalida las pestañas ya visitadas y muestra los nuevos datos al reabrirlas', async () => {
  const h = harness();
  await finish(h);
  for (const tab of ['person', 'agendas', 'webinar', 'rules']) h.open(tab);
  h.open('overview');
  const count = h.rendered.length;
  const pending = h.loadPage();
  await finish(h, '2026-11', 2); await pending;
  assert.deepEqual(h.rendered.slice(count).map(x => x.panel), ['overview']);
  for (const tab of ['person', 'agendas', 'webinar', 'rules']) {
    h.open(tab);
    assert.equal(h.rendered.at(-1).version, 2);
  }
});

test('cambiar mes borra resultados viejos y no permite que una respuesta anterior vuelva a mostrarlos', async () => {
  const h = harness();
  await finish(h);
  h.open('person');
  h.changeMonth('2026-10');
  h.open('agendas');
  assert.equal(h.element('commissionPersonDetails').innerHTML, '');
  assert.equal(h.element('commissionAgendaDetails').innerHTML, '');
  assert.equal(h.element('rules-grid').style.display, 'none');
  h.changeMonth('2026-12');
  const count = h.rendered.length;
  h.respond('rules', '2026-10', { config: { version: 10 } });
  h.respond('dashboard', '2026-10', dashboard('2026-10', 10));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.rendered.length, count);
  await finish(h, '2026-12', 12);
  assert.equal(h.rendered.at(-1).month, '2026-12');
  assert.deepEqual(Array.from(h.rendered.at(-1).ids), ['agenda-12']);
  for (const tab of ['person', 'webinar', 'rules', 'overview']) {
    h.open(tab);
    assert.equal(h.rendered.at(-1).month, '2026-12');
    assert.equal(h.rendered.at(-1).version, 12);
  }
});

test('volver a un mes con una petición anterior pendiente no recupera su configuración ni respuesta vieja', async () => {
  const h = harness();
  // Configuración puede llegar antes del dashboard en cada visita.
  h.respond('rules', '2026-11', { config: { version: 1 } });
  await new Promise(resolve => setImmediate(resolve));
  h.changeMonth('2026-12');
  h.respond('rules', '2026-12', { config: { version: 12 } });
  await new Promise(resolve => setImmediate(resolve));
  h.changeMonth('2026-11');
  h.open('rules');
  assert.equal(h.state.rulesDraft, null);
  assert.equal(h.element('rules-grid').style.display, 'none');
  h.respond('dashboard', '2026-11', dashboard('2026-11', 1));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.state.dashboard, null, 'La primera visita no pisa la recarga del mismo mes');
  await finish(h, '2026-11', 2);
  assert.equal(h.rendered.at(-1).panel, 'rules');
  assert.equal(h.rendered.at(-1).version, 2);
  h.open('person');
  assert.deepEqual(Array.from(h.rendered.at(-1).ids), ['ana-2', 'bea-2']);
  h.respond('dashboard', '2026-12', dashboard('2026-12', 12));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.state.dashboard.version, 2);
});

test('formatos reutilizados conservan exactamente los importes anteriores', () => {
  const functions = vm.runInNewContext(section('  const integerFormatter =', '  function formatSheetInteger(')
    + ';({formatInteger,formatCurrency,formatUsd})');
  const values = [undefined, null, 0, -0, -12.349, .005, 1000, 815000, 123456789.12, '40750', NaN, Infinity];
  const options = {
    formatInteger: { maximumFractionDigits: 0 },
    formatCurrency: { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 },
    formatUsd: { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 },
  };
  for (const [name, config] of Object.entries(options)) for (const value of values) {
    assert.equal(functions[name](value), new Intl.NumberFormat('es-AR', config).format(Number(value || 0)), `${name}: ${value}`);
  }
});
