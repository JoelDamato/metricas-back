const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'public/metricas-v2/js/views/csm.page.js'), 'utf8');

function loadInternals() {
  const window = { location: { search: '', pathname: '/views/csm-tiempo.html' } };
  const context = {
    window,
    document: { body: { dataset: { csmPage: 'test' } } },
    Intl,
    Date,
    String,
    Number,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    URLSearchParams,
    console
  };
  vm.runInNewContext(script, context);
  return window.csmPageInternals;
}

function metric(page, key) {
  return page.metrics.find((item) => item.key === key);
}

test('segmentos filtran con/sin dato por dimensión, conservan origen y deduplican',()=>{
 const api=loadInternals();const source=[
  {ghlid:'a',nombre:'Ana',modelo_negocio:'  Reventa  ',rubro:'  '},
  {ghlid:'b',nombre:'Belén',modelo_negocio:'Sin modelo informado',rubro:'Alimentos'},
  {ghlid:'c',nombre:'Carla',modelo_negocio:null,rubro:'Sin rubro'},
  {ghlid:'d',nombre:'Daniel',modelo_negocio:'Servicios',rubro:'Tecnología'},
 ];const before=JSON.stringify(source);
 const rows=api.buildBusinessSegmentRows(source,[{ghlid:'a',rubro:'Textil'}]);
 assert.equal(rows[0].modelo,'Reventa');assert.equal(rows[0].rubro,'Textil');
 assert.equal(api.filterBusinessSegmentRows(rows,{presence:'present'}).length,2);
 assert.equal(api.filterBusinessSegmentRows(rows,{presence:'missing'}).length,2);
 assert.equal(api.filterBusinessSegmentRows(rows,{dimension:'rubro',presence:'missing'})[0].ghlid,'c');
 assert.equal(api.filterBusinessSegmentRows(rows,{dimension:'rubro',presence:'present',query:' BELÉN '})[0].ghlid,'b');
 assert.equal(api.filterBusinessSegmentRows(rows,{selected:'__missing__'}).length,2);
 assert.equal(api.filterBusinessSegmentRows(rows,{selected:'Reventa'})[0].ghlid,'a');
 assert.equal(JSON.stringify(source),before);
 assert.equal(api.buildBusinessSegmentRows([...source,source[0]]).length,4);
});

test('segmentos enlazan estado de contacto sin fabricar enlaces vacíos y escapan contenido',()=>{
 const api=loadInternals();const html=api.renderBusinessSegmentTable([{ghlid:'a/b',nombre:'<img src=x>',modelo:'<b>mal</b>',rubro:''},{nombre:'Sin id'}]);
 assert.match(html,/href="\/contacto-estado\/a%2Fb"/);
 assert.match(html,/Sin ficha vinculada/);assert.match(html,/Sin rubro informado/);
 assert.doesNotMatch(html,/<img|<b>mal/);assert.match(html,/&lt;img/);
 assert.match(api.renderBusinessSegmentTable([]),/Sin clientes con esos filtros/);
});

test('CSM usa acceso = Acceso como estado activo y deduplica por GHL', () => {
  const api = loadInternals();
  const rows = api.enrichRows([
    { id: '1', ghlid: 'same', nombre: 'Duplicado viejo', acceso: 'Sin acceso', updated_at: '2026-01-01', f_pago_con_acceso: '2026-01-05' },
    { id: '2', ghlid: 'same', nombre: 'Duplicado nuevo', support_active:'Vigente', fecha_final:'2099-01-01', acceso: 'Acceso', activos: false, updated_at: '2026-02-01', f_pago_con_acceso: '2026-02-05' },
    { id: '3', ghlid: 'inactive', nombre: 'Sin acceso', acceso: 'Sin acceso', activos: true, f_pago_con_acceso: '2026-03-05' },
    { id: '4', ghlid: 'unknown', nombre: 'Sin dato', acceso: null, activos: true, f_pago_con_acceso: '2026-03-06' }
  ]);

  assert.equal(rows[1].isActive, true);
  assert.equal(rows[2].isActive, false);
  assert.equal(rows[3].supportStatus, 'unknown');
  assert.equal(api.dedupeClientRows(rows).length, 3);

  const page = api.buildSituationPageAudited(
    api.filterRowsByDatePeriod(rows, 'f_pago_con_acceso', { year: '2026', month: '3' }),
    { allRows: rows, filters: { year: '2026', month: '3' } }
  );
  assert.equal(metric(page, 'total_clients').value, '3');
  assert.match(metric(page, 'total_clients').base, /4 filas/);
  assert.match(metric(page, 'active_support').value, /^1 /);
  assert.match(metric(page, 'inactive_support').value, /^1 /);
  assert.match(metric(page, 'unknown_support').value, /^1 /);
});

test('CSM por Tiempo cuenta diagnósticos por f_diagnostico y separa pendientes de cohorte', () => {
  const api = loadInternals();
  const rows = api.enrichRows([
    {
      id: 'a', ghlid: 'a', nombre: 'Diagnóstico demorado', acceso: 'Acceso',
      f_pago_con_acceso: '2026-05-01', f_onboarding: '2026-05-20', f_diagnostico: '2026-06-01',
      f_costos_1: '2026-06-05', f_costos_2: '2026-06-10', f_cashflow: '2026-06-22'
    },
    {
      id: 'b', ghlid: 'b', nombre: 'Diagnóstico rápido', acceso: 'Acceso',
      f_pago_con_acceso: '2026-05-01', f_onboarding: '2026-06-02', f_diagnostico: '2026-06-05',
      f_costos_1: '2026-06-08'
    },
    {
      id: 'c', ghlid: 'c', nombre: 'Pendiente de junio', acceso: 'Acceso',
      f_pago_con_acceso: '2026-05-01', f_onboarding: '2026-06-03'
    },
    {
      id: 'd', ghlid: 'd', nombre: 'Diagnóstico de julio', acceso: 'Acceso',
      f_pago_con_acceso: '2026-06-04', f_onboarding: '2026-06-04', f_diagnostico: '2026-07-01'
    }
  ]);
  const filters = { year: '2026', month: '6' };
  const cohortRows = api.filterRowsByDatePeriod(rows, 'f_pago_con_acceso', filters);
  const page = api.buildTimePageByEvent(cohortRows, { allRows: rows, filters });

  assert.equal(metric(page, 'diagnosis_total').value, '2');
  assert.equal(metric(page, 'diagnosis_under_7').value, '1');
  assert.equal(metric(page, 'diagnosis_over_7').value, '1');
  assert.equal(metric(page, 'diagnosis_unclassified').value, '0');
  assert.equal(metric(page, 'pending_diagnosis').value, '1');
  assert.equal(metric(page, 'session_costs_1').value, '2');
  assert.equal(metric(page, 'session_costs_2'), undefined);
  assert.equal(metric(page, 'session_cashflow').value, '1');
  assert.match(metric(page, 'session_cashflow').info.logic, /f_cashflow/);

  const people = page.sections.find((section) => section.key === 'desglose-persona');
  assert.ok(people);
  assert.ok(Array.isArray(people.totalRow));
  assert.equal(page.sections.every((section) => Array.isArray(section.totalRow)), true);

  const intervals = page.sections.find((section) => section.title === 'Días entre sesiones');
  assert.equal(intervals.rows[0][2], '2');
  assert.equal(intervals.rows[1][2], '0');
});

test('CSM por Estado usa nomenclatura clara y expone cuadros con totales', () => {
  const api = loadInternals();
  const rows = api.enrichRows([
    { id: '1', ghlid: 'one', nombre: 'Con acceso', acceso: 'Acceso', f_pago_con_acceso: '2026-06-01', f_cashflow: '2026-06-10' },
    { id: '2', ghlid: 'two', nombre: 'Pendiente', acceso: '', f_pago_con_acceso: '2026-06-02' }
  ]);
  const page = api.buildSituationPageAudited(rows, { allRows: rows, filters: { year: '2026', month: '6' } });
  assert.equal(metric(page, 'unknown_support').label, 'Clientes con acceso sin informar');
  assert.ok(page.sections.some((section) => section.key === 'desglose-persona' && Array.isArray(section.totalRow)));
  assert.ok(page.sections.some((section) => section.key === 'sesiones-periodo' && Array.isArray(section.totalRow)));
  assert.equal(page.sections.every((section) => Array.isArray(section.totalRow)), true);
});

test('nuevos ingresos mensuales muestran cantidad única y variación mes contra mes', () => {
  const api = loadInternals();
  const rows = api.enrichRows([
    { id: '1', ghlid: 'jan', acceso: 'Acceso', f_pago_con_acceso: '2026-01-05' },
    { id: '2', ghlid: 'feb-1', acceso: 'Acceso', f_pago_con_acceso: '2026-02-05' },
    { id: '3', ghlid: 'feb-2', acceso: 'Sin acceso', f_pago_con_acceso: '2026-02-06' }
  ]);
  const stats = api.buildMonthlyEntryStats(rows, '2026');

  assert.equal(stats[0].count, 1);
  assert.equal(stats[1].count, 2);
  assert.equal(stats[1].variation, 100);
  assert.equal(stats[1].active, 1);
  assert.equal(stats[1].inactive, 1);
});

test('la primera carga toma el mes pedido en la URL después de poblar los selectores', () => {
  const setupIndex = script.indexOf('setupCsmPeriodFilters(enrichedRows);');
  const readFiltersIndex = script.indexOf('filters = getCsmPeriodFilters();', setupIndex);
  const filterRowsIndex = script.indexOf('filterRowsByPayAccessPeriod(enrichedRows, filters)', readFiltersIndex);

  assert.ok(setupIndex >= 0);
  assert.ok(readFiltersIndex > setupIndex);
  assert.ok(filterRowsIndex > readFiltersIndex);
});

test('las portadas de CSM agrupan las métricas sin mostrar filtros ni resultados', () => {
  const tiempo = fs.readFileSync(path.join(root, 'public/metricas-v2/views/csm-tiempo.html'), 'utf8');
  const situacion = fs.readFileSync(path.join(root, 'public/metricas-v2/views/csm-situacion.html'), 'utf8');
  const cuadro = fs.readFileSync(path.join(root, 'public/metricas-v2/views/csm-cuadro.html'), 'utf8');

  for (const html of [tiempo, situacion]) {
    assert.match(html, /id="kpiContainer"[^>]*hidden/);
    assert.match(html, /id="tableContainer"[^>]*hidden/);
    assert.match(html, /class="chart-panel" hidden/);
    assert.match(html, /Elegí qué querés consultar/);
    assert.doesNotMatch(html, /id="csmYear"/);
    assert.doesNotMatch(html, /id="csmMonth"/);
  }

  assert.match(script, /function renderCsmDirectory/);
  assert.match(script, /vista: 'grupo'/);
  assert.match(script, /key: 'diagnosticos'/);
  assert.match(script, /key: 'estado-actual'/);
  assert.match(cuadro, /id="csmYear"/);
  assert.match(cuadro, /id="csmMonth"/);
  assert.match(cuadro, /id="csmPageLoading"/);
  assert.match(cuadro, /Preparando la información/);
  assert.match(script, /function setCsmPageLoading/);
  assert.match(script, /setCsmPageLoading\(false\)/);
  assert.match(cuadro, /chart\.umd\.min\.js/);
});

test('cada categoría CSM construye un gráfico propio excepto Módulos', () => {
  const api = loadInternals();
  const filters = { year: '2026', month: '9' };
  const timePage = api.buildTimePageByEvent([], { allRows: [], filters });
  const situationPage = api.buildSituationPageAudited([], { allRows: [], filters });

  const timeGroups = api.getCsmDirectoryGroups('tiempo');
  const situationGroups = api.getCsmDirectoryGroups('situacion');
  assert.equal(timeGroups.length, 6);
  assert.equal(situationGroups.length, 6);
  assert.equal(timeGroups.filter((group) => group.key !== 'modulos').every((group) => group.chart && api.buildCsmGroupChart(timePage, group)), true);
  assert.equal(timeGroups.find((group) => group.key === 'modulos')?.chart, undefined);
  assert.equal(situationGroups.every((group) => group.chart && api.buildCsmGroupChart(situationPage, group)), true);
});

test('Módulos muestra sólo el último módulo cargado y cuenta sus días de forma inclusiva', () => {
  const api = loadInternals();
  const today = new Date(2026, 8, 20);
  const rows = api.enrichRows([
    {
      id: 'amarillo-m2', ghlid: 'amarillo-m2', nombre: 'Amarillo M2',
      acceso: 'Acceso', modulo_1: '2026-08-20', modulo_2: '2026-09-01'
    },
    {
      id: 'rojo-m1', ghlid: 'rojo-m1', nombre: 'Rojo M1',
      acceso: 'Acceso', modulo_1: '2026-09-07'
    },
    {
      id: 'amarillo-curso', ghlid: 'amarillo-curso', nombre: 'Amarillo en curso',
      acceso: 'Acceso', modulo_1: '2026-09-14'
    },
    {
      id: 'en-termino', ghlid: 'en-termino', nombre: 'En término',
      acceso: 'Acceso', modulo_1: '2026-09-16'
    },
    {
      id: 'sin-inicio-m1', ghlid: 'sin-inicio-m1', nombre: 'Sin inicio M1',
      acceso: 'Acceso', f_pago_con_acceso: '2024-12-10'
    },
    {
      id: 'sin-inicio-m2', ghlid: 'sin-inicio-m2', nombre: 'Sin inicio M2',
      acceso: 'Acceso', f_onboarding: '2026-08-01', modulo_2: null
    }
  ]);

  const modules = api.buildModuleTraffic(rows, today);
  const m1 = modules.find((module) => module.key === 'm1');
  const m2 = modules.find((module) => module.key === 'm2');
  const m5 = modules.find((module) => module.key === 'm5');

  assert.equal(m1.yellowDays, 7);
  assert.equal(m1.redDays, 14);
  assert.deepEqual(Array.from(m1.yellow, (client) => client.nombre), ['Amarillo en curso']);
  assert.deepEqual(Array.from(m1.red, (client) => client.nombre), ['Rojo M1']);
  assert.deepEqual(Array.from(m1.onTrack, (client) => client.nombre), ['En término']);
  assert.equal(m1.clients.some((client) => client.nombre === 'Sin inicio M1'), false);
  assert.equal(m2.yellowDays, 14);
  assert.equal(m2.redDays, 21);
  assert.equal(m2.yellow[0].nombre, 'Amarillo M2');
  assert.equal(m2.yellow[0].days, 20);
  assert.equal(m2.clients.some((client) => client.nombre === 'Sin inicio M2'), false);
  assert.equal(m5.hasTrafficLight, false);
});

test('Módulos usa una foto global y excluye Sin acceso, En Pausa y abandonos', () => {
  const api = loadInternals();
  const rows = api.enrichRows([
    { id: 'septiembre', ghlid: 'septiembre', nombre: 'Ingreso septiembre', acceso: 'Acceso', f_pago_con_acceso: '2026-09-02', modulo_1: '2026-09-10' },
    { id: 'anterior', ghlid: 'anterior', nombre: 'Ingreso anterior', acceso: 'Acceso', f_pago_con_acceso: '2026-05-02', modulo_1: '2026-05-10' },
    { id: 'pausa', ghlid: 'pausa', nombre: 'En pausa', acceso: 'Acceso', pausa: 'En Pausa', f_pago_con_acceso: '2026-04-02', modulo_1: '2026-04-10' },
    { id: 'pausa-vencida', ghlid: 'pausa-vencida', nombre: 'Pausa vencida', acceso: 'Acceso', pausa: 'Pausa vencida', f_pago_con_acceso: '2026-03-02', modulo_1: '2026-03-10' },
    { id: 'sin-acceso', ghlid: 'sin-acceso', nombre: 'Sin acceso', acceso: 'Sin acceso', f_pago_con_acceso: '2026-02-02', modulo_1: '2026-02-10' },
    { id: 'abandono', ghlid: 'abandono', nombre: 'Abandono', acceso: 'Acceso', abandono: 'Abandono', f_pago_con_acceso: '2026-01-02', modulo_1: '2026-01-10' }
  ]);
  const filters = { year: '2026', month: '9' };
  const cohortRows = api.filterRowsByDatePeriod(rows, 'f_pago_con_acceso', filters);
  const page = api.buildTimePageByEvent(cohortRows, { allRows: rows, filters });
  const m1Names = Array.from(page.moduleTraffic.find((module) => module.key === 'm1').clients, (client) => client.nombre).sort();

  assert.deepEqual(m1Names, ['Ingreso anterior', 'Ingreso septiembre', 'Pausa vencida']);
  assert.equal(page.moduleTrafficBaseCount, 3);
  assert.equal(api.isInCurrentModuleCircuit(rows[2]), false);
  assert.equal(api.isInCurrentModuleCircuit(rows[3]), true);
});

test('Ravasio permanece en M2 hasta que exista una fecha de M3', () => {
  const api = loadInternals();
  const rows = api.enrichRows([{
    id: 'ravasio',
    ghlid: 'ravasio',
    nombre: 'Fernando Ravasio',
    acceso: 'Acceso',
    modulo_1: '2026-02-05',
    modulo_2: '2026-02-11',
    modulo_3: null
  }]);
  const modules = api.buildModuleTraffic(rows, new Date(2026, 8, 24));
  const m2 = modules.find((module) => module.key === 'm2');
  const m3 = modules.find((module) => module.key === 'm3');

  assert.equal(m2.clients[0].nombre, 'Fernando Ravasio');
  assert.equal(m2.clients[0].days, 226);
  assert.equal(m3.clients.length, 0);
});

test('la portada Por Tiempo expone Módulos y la subvista renderiza pestañas amarillas y rojas', () => {
  const api = loadInternals();
  const modulesGroup = api.getCsmDirectoryGroups('tiempo').find((group) => group.key === 'modulos');
  assert.ok(modulesGroup);
  assert.equal(modulesGroup.chart, undefined);
  assert.match(script, /function renderModuleTraffic/);
  assert.match(script, /data-csm-module-tab/);
  assert.match(script, /Amarillo desde/);
  assert.match(script, /Rojo desde/);
  assert.match(script, /class="csm-module-ghl-link"/);
  assert.match(script, /Abrir en GHL/);
  assert.match(script, /selectedGroup\.key === 'modulos'/);
  assert.match(script, /isModuleSnapshotView/);
  assert.match(script, /hideFilters: isModuleSnapshotView/);
  assert.match(script, /hideStatus: isModuleSnapshotView/);
});

test('diagnósticos clasifican día 7, separan fechas inválidas y muestran CCM sin duplicados',()=>{
 const api=loadInternals(),filters={year:'2026',month:'10'};
 const rows=api.enrichRows([
 {ghlid:'a',nombre:'Dentro',f_onboarding:'2026-10-01',f_diagnostico:'2026-10-08',ccm:'Valeria Calmet',updated_at:'2026-10-10'},
 {ghlid:'a',nombre:'Duplicado viejo',f_onboarding:'2026-10-01',f_diagnostico:'2026-10-09',updated_at:'2026-10-01'},
 {ghlid:'b',f_onboarding:'2026-10-01',f_diagnostico:'2026-10-09'},
 {ghlid:'c',f_diagnostico:'2026-10-10'},
 {ghlid:'d',f_onboarding:'2026-10-11',f_diagnostico:'2026-10-10'}
 ]);
 const page=api.buildTimePageByEvent(rows,{allRows:rows,filters});
 assert.equal(metric(page,'diagnosis_total').value,'4');assert.equal(metric(page,'diagnosis_under_7').value,'1');assert.equal(metric(page,'diagnosis_over_7').value,'1');assert.equal(metric(page,'diagnosis_unclassified').value,'2');
 const info=metric(page,'diagnosis_total').info;assert(info.detailColumns.includes('CCM'));assert.equal(info.detailRows[0][1],'Valeria Calmet');
});


test('NPS vacío no es cero; Club solo se excluye y soporte exige vigencia sin pausa',()=>{
 const api=loadInternals();
 const rows=api.enrichRows([{nps_1:null,nps_2:'',nps_3:'0',nps_4:'9',acceso:'Acceso',support_active:'Vigente',fecha_final:'2099-01-01'}]);
 assert.equal(rows[0].npsValues[0],null);assert.equal(rows[0].npsValues[1],null);assert.equal(rows[0].npsValues[2],0);
 assert.equal(api.hasCurrentSupport(rows[0]),true);
 assert.equal(api.hasCurrentSupport({...rows[0],fecha_final:'2020-01-01'}),false);
 assert.equal(api.hasCurrentSupport({...rows[0],fecha_final:null}),false);
 assert.equal(api.hasCurrentSupport({...rows[0],pausa:'En pausa'}),false);
 assert.equal(api.hasCurrentSupport({...rows[0],support_active:'Vencido'}),false);
 assert.equal(api.isCsmProduct({productos_adquiridos:'Club'}),false);
 assert.equal(api.isCsmProduct({productos_adquiridos:'Club, MEG 2.1'}),true);
 for (const nombre of ['Prueba Claude 2026-11-18 Upgrade','Nadia Prueba Limpia 0412','Walter Alegre EVE (prueba)','Prueba Séryio 30k+','test']) assert.equal(api.isCsmProduct({nombre,productos_adquiridos:'Meg 2.1'}),false,nombre);
 for (const nombre of ['Nadia Cavallini','Prudencia Pérez','Testa Rossi']) assert.equal(api.isCsmProduct({nombre,productos_adquiridos:'Meg 2.1'}),true,nombre);
});


test('NPS del mes incluye ingresados antes, usa fin del módulo y no imputa respuestas sin fecha',()=>{
 const api=loadInternals(),allRows=api.enrichRows([
 {ghlid:'a',f_pago_con_acceso:'2026-09-01',modulo_1_fin:'2026-10-02',nps_1:10},
 {ghlid:'b',f_pago_con_acceso:'2026-10-01',modulo_1_fin:'2026-10-03',nps_1:0},
 {ghlid:'c',f_pago_con_acceso:'2026-10-01',modulo_1_fin:'2026-10-03',nps_1:null},
 {ghlid:'d',f_pago_con_acceso:'2026-10-01',nps_1:2}]);
 const page=api.buildSituationPageAudited(allRows.filter(r=>r.ghlid!=='a'),{allRows,filters:{year:'2026',month:'10'}});
 const unit=page.sections.find(s=>s.title==='NPS Promedio por Unidad').rows[0];
 assert.equal(unit[1],'5,0');assert.equal(unit[2],'2');
});

test('sesiones por mes apila tipos con total y porcentaje y conserva el detalle de cashflow', () => {
  const api = loadInternals();
  const rows = api.enrichRows([
    { id: 'a', ghlid: 'a', nombre: 'Ana', f_cashflow: '2026-06-10', f_diagnostico: '2026-06-01' },
    { id: 'b', ghlid: 'b', nombre: 'Beto', f_cashflow: '2026-07-10' },
    { id: 'c', ghlid: 'c', nombre: 'Otro año', f_cashflow: '2025-06-10' }
  ]);
  const page = api.buildTimePageByEvent([], { allRows: rows, filters: { year: '2026', month: '6' } });
  assert.equal(page.chart.type, 'bar');
  assert.equal(page.chart.scales.x.stacked, true);
  const datasets = page.chart.datasets;
  assert.equal(datasets.reduce((sum, d) => sum + d.data[5], 0), 2);
  assert.equal(datasets.reduce((sum, d) => sum + d.data[6], 0), 1);
  const tooltipItems = datasets.map(dataset => ({ chart: { data: { datasets } }, dataset, dataIndex: 5, raw: dataset.data[5] }));
  assert.match(page.chart.tooltip.callbacks.label(tooltipItems.find(item => item.raw === 1)), /1 \(50.0%\)/);
  assert.equal(page.chart.tooltip.callbacks.footer(tooltipItems), 'Total: 2 sesiones');
  const cashflow = metric(page, 'session_cashflow');
  assert.equal(cashflow.info.detailRows.length, 1);
  assert.match(JSON.stringify(cashflow.info.detailRows), /Ana/);
  assert.doesNotMatch(JSON.stringify(cashflow.info.detailRows), /Beto|Otro año/);
});
