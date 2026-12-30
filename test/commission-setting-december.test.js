process.env.SUPABASE_URL = "https://example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const service = require('../modules/metricasv2/services/commissions.service');
const { buildTransactionDetails, buildWebinarReceiptViews } = service._test;
const config = service.normalizeConfig({ ...service.DEFAULT_CONFIG, renewalCommissionsEnabled: true });
const sale = {
  id: 'venta', ghlid: 'contacto', tipo: 'Venta', producto_format: 'MEG 2.1',
  estado: 'Conciliado', f_venta: '2026-12-17', f_acreditacion: '2026-12-17',
  cash_ar: 39500, responsable_venta: 'Patricia Conti', medios_de_pago_format: 'Mercado Pago'
};
const luis = { ...sale, id: '9be3b145-09f6-4034-ade7-a78beaa0248f', ghlid: '5Zg2KYOyXVKZxdCo2wlc',
  producto_format: 'Club', responsable_venta: 'Carola Damato', origen_actual: 'Reservas · /metodomeg' };
const run = (comprobantesRows, callRows = [], monthKey = '2026-12') =>
  buildTransactionDetails({ monthKey, config, comprobantesRows, settersRows: [], callRows });
const setting = rows => rows.filter(d => d.role === 'Setter');

test('la venta de Costos Rentables ocupa un puesto y su cobranza no incrementa la escalera', () => {
  const rows = Array.from({length: 5}, (_, i) => ({...sale, id: 'v'+i, ghlid: 'c'+i,
    producto_format: i === 3 ? 'Costos Rentables' : 'MEG 2.1'}));
  const closers = run([...rows, {...rows[3], id: 'pago', tipo: 'Cobranza', venta_relacionada: 'v3'}])
    .filter(d => d.role === 'Closer' && d.tipo === 'Venta');
  assert.deepEqual(closers.map(d => d.commissionPct), [.08, .08, .08, .08, .09]);
  assert.match(closers[3].sourceRuleNote, /Costos Rentables/);
});

test('Luis conserva una línea para Carola y otra para María Eugenia sin sumar la comisión ajena', () => {
  const details = run([luis]);
  assert.equal(details.length, 2);
  const closer = details.find(d => d.role === 'Closer'), [setter] = setting(details);
  assert.equal(closer.person, 'Carola Damato');
  assert.equal(closer.commissionAmount.toFixed(2), '14724.36');
  assert.equal(setter.person, 'María Eugenia Soliz');
  assert.equal(setter.sector, 'webinar');
  assert.equal(setter.commissionAmount.toFixed(2), '4417.31');
  assert.equal(setter.origin, luis.origen_actual);
  const src = fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js','utf8');
  const summarize = vm.runInNewContext(src.slice(src.indexOf('  function buildCloserPeopleFromDetails('),
    src.indexOf('  function getReconciliationFilterLabel('))+';buildCloserPeopleFromDetails',
    {normalizeText: s => String(s).toLowerCase()});
  const [person] = summarize(details);
  assert.equal(person.totalCommission, closer.commissionAmount);
  assert.equal(person.otherSetterCommission, setter.commissionAmount);
  assert.equal(person.transactionCount, 1);
  assert.equal(setting(run([{...luis,id:'otra'}])).length, 0);
  assert.equal(setting(run([{...luis,estado:'Pendiente'}])).length, 0);
});

test('Club con setter webinar conserva el 15% sobre el neto aunque cambie el origen', () => {
  const club = {...sale, producto_format:'Club', webinarSetters:['Maria Soliz'], origen_actual:'Desafío'};
  const result = setting(run([club, {...club, id:'pago', tipo:'Cobranza', venta_relacionada:club.id}]));
  assert.equal(result.length, 1);
  assert.equal(result[0].commissionPct,.15);
  assert.equal(result[0].counters.agendas,0);
  assert.equal(setting(run([{...club, webinarSetters:['Maria Soliz','Carol Garay']}])).length,0);
  const views = buildWebinarReceiptViews({monthKey:'2026-12',config,comprobantesRows:[{...club,estado:'Pendiente'}]});
  assert.equal(views.webinarPending[0].person,'María Eugenia Soliz');
});

test('se excluyen setters retirados de la liquidación y pendientes sin reasignar ni quitar la venta al closer', () => {
  for (const name of ['Edwin Méndez','Valentina Suares','Valentina Suarez']) {
    const row = {...sale, setter:'Nahuel Iasci', origen_actual:'Webinar', webinarSetters:[name]};
    const details = run([row]);
    assert.deepEqual(details.map(d => d.person), ['Patricia Conti']);
    assert.equal(details[0].setter, '');
    assert.deepEqual(buildWebinarReceiptViews({monthKey:'2026-12',config,
      comprobantesRows:[{...row,estado:null}]}).webinarPending,[]);
    const history = {...row, f_venta:'2026-11-29',f_acreditacion:'2026-11-29'};
    assert.equal(setting(run([history], [], '2026-11')).length, 1);
  }
});

test('recupera una llamada efectuada de otro mes y evita conflictos, ausencias y ventas ajenas', () => {
  const call = {ghlid:sale.ghlid, setter:'Nahuel Iasci', llamada_meg:'Efectuada', fecha_llamada:'2026-11-25'};
  const credited = setting(run([sale],[call, call]));
  assert.equal(credited.length,1);
  assert.equal(credited[0].person,call.setter);
  for (const change of [{llamada_meg:'No show'},{fecha_llamada:'2026-12-18'},{ghlid:'otro'}]) {
    assert.equal(setting(run([sale],[{...call,...change}])).length,0);
  }
  assert.equal(setting(run([sale],[call,{...call,setter:'Otra persona'},call])).length,0);
  assert.equal(setting(run([{...sale,tipo:'Cobranza'}],[call])).length,0);
  assert.equal(setting(run([{...sale,webinarSetters:['Carol Garay']}],[call]))[0].person,'Carol Garay');
});

test('la atribución comparte lecturas en lotes de 200 al pasar de 100 a 1000 ventas', async t => {
  const axios = require('axios');
  const supabase = require('../modules/metricasv2/services/supabase.service');
  const ledger = require('../modules/settlements/service');
  const webinar = require('../modules/metricasv2/services/webinar-nahuel');
  let sales = Array.from({length:100},(_,i) => ({...sale,id:'v'+i,ghlid:'c'+i}));
  const calls = [];
  t.mock.method(supabase, 'listRows', async (resource, options) => resource === 'comprobantes' ? sales.slice(options.offset, options.offset + options.limit) : []);
  t.mock.method(ledger, 'list', async () => []);
  t.mock.method(webinar,'readRates',async()=>({}));
  t.mock.method(axios,'get', async (url,{params})=>{
    calls.push([url.split('/').pop(),params.select]);
    const ids = JSON.parse('[' + params.ghlid.slice(4, -1) + ']');
    assert.ok(ids.length <= 200);
    return {data: url.endsWith('/leads_raw') ? ids.map(ghlid=>({
      ghlid, fecha_llamada:'2026-11-30', llamada_meg:'Efectuada', setter:'Nahuel Iasci'
    })) : []};
  });
  const dashboard = await service.buildCommissionDashboard('2026-12');
  assert.equal(setting(dashboard.details).length,100);
  assert.deepEqual(calls.map(([resource])=>resource),['leads_raw','leads_ghl_contacts']);
  assert.match(calls[0][1],/fecha_llamada/);
  assert.doesNotMatch(calls[0][1],/mail|telefono|\*/);
  calls.length = 0;
  sales = Array.from({length:1000},(_,i) => ({...sale,id:'v'+i,ghlid:'c'+i}));
  const larger = await service.buildCommissionDashboard('2026-12');
  assert.equal(setting(larger.details).length,1000);
  assert.equal(calls.length,10);
  assert.equal(calls.filter(([resource]) => resource === 'leads_raw').length,5);
});
