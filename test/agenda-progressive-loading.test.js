const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const months = Array.from({ length: 12 }, (_, i) => ({ value: i + 1 }));

function setup(closer) {
  const renders = [], loading = [];
  const status = { textContent: '', replaceChildren() {} };
  const rows = [{ mes: 11, closer: 'Patricia', total_agendados: 20 }, { mes: 11, closer: 'Carlos', total_agendados: 10 }];
  const requests = {};
  let filters = { anio: 2026, closer: 'Patricia' };
  const api = {
    fetchAllRows: async () => ({ rows })
  };
  const context = vm.createContext({
    document: { getElementById: () => status }, window: { metricasApi: api, agendaMobile: { loading() {}, error() { throw new Error('Core data should stay visible'); } } },
    MONTHS: months, RESOURCE: 'agenda_detalle_por_origen_closer', AGENDA_RESOURCE: 'agenda_totales', AGENDA_VIEW_VERSION: 'test', AGENDA_ORIGIN_LABEL: 'Origen',
    agendaLoadRevision: 0, lastMatrixArgs: null, preloadedAgendaRows: rows, initialAgendaRows: rows, estrategiaField: null,
    getFilters: () => filters, getYearRange: () => ({ from: '2026-01-01', to: '2026-12-31' }),
    normalizeCloserRows: rows => rows, sanitizeRowsForYear: rows => rows,
    applyLocalFilters: (rows, filter) => filter.closer ? rows.filter(row => row.closer === filter.closer) : rows,
    formatOriginFilterLabel: () => 'Todos', buildKpis() {},
    buildMatrixTable: (rows, filters, aov, investment) => renders.push({ rows, filters, aov, investment }),
    setAgendaLoading: value => loading.push(value),
    runAgendaRequests: tasks => Promise.all(tasks.map(task => task())),
    fetchAovDia1Safely: () => requests.Patricia.aov.promise,
    fetchAovDia1ForFilters: (_, filter) => requests[filter.closer].aov.promise,
    fetchInvestmentForFilters: (_, filter) => requests[filter.closer].investment.promise
  });
  for (const name of ['Patricia', 'Carlos']) requests[name] = { aov: deferred(), investment: deferred() };
  const source = fs.readFileSync(`public/metricas-v2/js/views/agendas${closer ? '-closer' : ''}.page.js`, 'utf8');
  const start = source.indexOf(`async function loadAgenda${closer ? 'Closer' : 'Totales'}`);
  const end = source.indexOf(closer ? 'async function initPage()' : 'let agendaFiltersReady', start);
  vm.runInContext(source.slice(start, end), context);
  return { context, requests, renders, loading, status, changeCloser(name) { filters = { ...filters, closer: name }; } };
}

test('totales muestra agendas antes del AOV y completa el mismo mes sin esperar la consulta secundaria', async () => {
  const state = setup(false);
  const done = state.context.loadAgendaTotales();
  await tick();
  assert.equal(state.renders.length, 1);
  assert.equal(state.renders[0].aov.pending, true);
  assert.equal(state.renders[0].rows[0].total_agendados, 20);
  state.requests.Patricia.aov.resolve({ aovDia1: 900, byMonth: { 11: { aovDia1: 900 } } });
  await done;
  assert.equal(state.renders[1].aov.byMonth[11], 900);
});

test('closer habilita el resumen y los filtros aunque los costos demoren o fallen', async () => {
  const state = setup(true);
  const done = state.context.loadAgendaCloser();
  await tick();
  assert.equal(state.renders.length, 1);
  assert.equal(state.renders[0].investment.pending, true);
  assert.equal(state.loading.at(-1), false);
  state.requests.Patricia.aov.reject(new Error('AOV unavailable'));
  state.requests.Patricia.investment.reject(new Error('Investment unavailable'));
  await done;
  assert.equal(state.renders[1].aov.unavailable, true);
  assert.equal(state.renders[1].investment.unavailable, true);
  assert.equal(state.renders[1].rows[0].total_agendados, 20);
  assert.match(state.status.textContent, /Costos no disponibles/);
});

test('una respuesta secundaria vieja no reemplaza el filtro nuevo', async () => {
  const state = setup(true);
  const first = state.context.loadAgendaCloser();
  await tick();
  state.changeCloser('Carlos');
  const second = state.context.loadAgendaCloser();
  await tick();
  const count = state.renders.length;
  state.requests.Patricia.aov.resolve({ aovDia1: 100 });
  state.requests.Patricia.investment.resolve({ investment: { inversion_realizada: 999 } });
  await first;
  assert.equal(state.renders.length, count);
  assert.equal(state.renders.at(-1).filters.closer, 'Carlos');
  state.requests.Carlos.aov.resolve({ aovDia1: 200 });
  state.requests.Carlos.investment.resolve({ investment: { inversion_realizada: 500 } });
  await second;
  assert.equal(state.renders.at(-1).filters.closer, 'Carlos');
  assert.equal(state.renders.at(-1).aov.total, 200);
});
