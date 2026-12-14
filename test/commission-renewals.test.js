const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const service = require('../modules/metricasv2/services/commissions.service');
const supabase = require('../modules/metricasv2/services/supabase.service');
const webinar = require('../modules/metricasv2/services/webinar-nahuel');
const ledger = require('../modules/settlements/service');
const { commissionRecipients } = require('../modules/settlements/recipients');

const config = service.normalizeConfig({ renewalCommissionsEnabled: true });
const sale = {
  id: '10000000-0000-4000-8000-000000000001', tipo: 'Venta', ghlid: 'client',
  producto_format: 'Renovación - MEG 2.1', estado: 'Conciliado', f_acreditacion: '2026-12-05',
  f_venta: '2026-12-05', responsable_venta: 'Walter Alegre', setter: 'Nahuel Iasci',
  origen_actual: 'Postulación MEG - APSET', cash_ar: 121000, iva: 21000, comisiones: 10000, tc: 1000
};
const run = (rows, rules = config, overrides = []) => service._test.buildTransactionDetails({
  monthKey: '2026-12', config: rules, comprobantesRows: rows, settersRows: [], commissionOverrides: overrides
});
const areas = rows => service._test.buildAreaCommissionData([], null, rows, '2026-12', config);

test('renovaciones reparten 16% neto entre Vale, Gaby, Belén y Leo y llegan a liquidaciones', () => {
  const details = run([sale, sale]);
  assert.deepEqual(details.map(d => [d.person, d.commissionPct, d.commissionAmount]).sort(), [
    ['Gabriela Costarelli', .015, 1350], ['Valeria Calmet', .065, 5850]
  ]);
  assert(details.every(d => d.role === 'Renovaciones' && d.baseAmount === 90000));
  const areaCommissions = areas([sale, sale]);
  assert.deepEqual(areaCommissions.map(a => [a.label, a.gain]), [['Comercial', 3600], ['CSM', 3600], ['Marketing', 0]]);
  assert.equal(service._test.buildMarketingAreaSummary({monthKey:'2026-12', config, comprobantesRows:[sale]}).gain, 0);
  const users = [
    {nombre:'Vale',email:'valecalmet@gmail.com',role:'csm'},
    {nombre:'Gl Costa',email:'glcosta.gc11@gmail.com',role:'csm'},
    {nombre:'Belén',email:'belenherrera.gestion@gmail.com',role:'csm'},
    {nombre:'Leo',email:'leonardoalaniz19@gmail.com',role:'comercial'}
  ];
  const dashboard = {month:'2026-12',config,details,areaCommissions};
  assert.equal(commissionRecipients(users,dashboard).length, 4);
  const payments = users.map(user => ledger.calculate(service.buildUserCommercialArea(dashboard,user),[]).commission);
  assert.deepEqual(payments,[5850,1350,3600,3600]);
  assert.equal(payments.reduce((a,b)=>a+b,0),14400);
  const personal = service.buildUserCommercialArea(dashboard,users[0]);
  assert.equal(ledger.calculate(personal,[{status:'approved',kind:'retiro',amount_ars:1000}]).total,4850);
});

test('las cobranzas heredan renovación por la venta vinculada, incluso de otro mes y a través de otra cobranza', () => {
  const prior = {...sale,f_acreditacion:'2026-11-01'};
  const payment = {...sale,id:'payment',tipo:'Cobranza',producto_format:'',venta_relacionada:sale.id,cash_ar:60500,iva:10500,comisiones:5000};
  const next = {...payment,id:'next',venta_relacionada:'',cobranza_relacionada:'payment'};
  const details = run([prior,payment,next]);
  assert.equal(details.length,4);
  assert(details.every(d => d.isRenewal && d.baseAmount===45000));
  assert.equal(details.reduce((n,d)=>n+d.commissionAmount,0),7200);
  assert.equal(areas([prior,payment,next]).find(a=>a.label==='Marketing').gain,0);
  assert.equal(run([{...sale,producto_format:'MEG'},prior]).filter(d=>d.isRenewal).length,0);
});

test('no comisiona pagos pendientes, rebotados, sin neto o con error de verificación', () => {
  for (const patch of [{estado:'Pendiente'},{rebotar_pago:true},{cash_ar:0},{verificacion_comisiones:'Error'}]) {
    const row = {...sale,...patch};
    assert.equal(run([row]).length,0);
    assert(areas([row]).every(a=>a.gain===0));
  }
});

test('los porcentajes especiales de closer y setter no reemplazan el reparto de renovaciones', () => {
  const details=run([sale],config,[{sale_id:sale.id,closer_pct:.5,setter_pct:.5,setter_eligible:true}]);
  assert.equal(details.length,2);
  assert.equal(details.reduce((sum,d)=>sum+d.commissionAmount,0),7200);
});

test('una renovación con origen webinar tampoco genera comisión a sus setters ni a Randazzo', () => {
  const row={...sale,origen_actual:'Webinar 01/12/2026',webinarSetters:['Brenda']};
  const rules={...config,global:{...config.global,webinarNahuelRandazzoPct:.03}};
  assert(run([row],rules).every(d=>d.role==='Renovaciones'));
  assert.equal(service._test.buildWebinarNahuelSummary({monthKey:'2026-12',config:rules,comprobantesRows:[row]}).commissionAmount,0);
  const views=service._test.buildWebinarReceiptViews({monthKey:'2026-12',config:rules,comprobantesRows:[row]});
  assert.equal(views.webinarReferenceDetails.length,0);
  assert.equal(views.webinarPending.length,0);
});

test('ventas normales conservan su cálculo y la configuración activa la regla sólo desde diciembre', async t => {
  const regular={...sale,producto_format:'MEG 2.1'};
  const legacy={...config,renewalCommissionsEnabled:false};
  assert.deepEqual(run([regular]),run([regular],legacy));
  assert(run([sale],legacy).some(d=>d.role==='Closer'));
  t.mock.method(supabase,'listRows',async()=>[]);
  t.mock.method(webinar,'readRates',async()=>({}));
  for (const month of ['2026-10','2026-11','2026-12','2027-01']) {
    assert.equal((await service.getCommissionConfig(month)).config.renewalCommissionsEnabled,month>='2026-12');
  }
});

test('el resumen de Administración muestra renovación, base y comisión de cada persona', () => {
  const source=fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js','utf8');
  const start=source.indexOf('  function buildSheetRows('),end=source.indexOf('  function renderAreaAuditRows(',start);
  const {buildSheetRows}=vm.runInNewContext(source.slice(start,end)+';({buildSheetRows})',{
    normalizeText:value=>String(value||'').toLowerCase(),isNahuelSetter:()=>false
  });
  const rows=JSON.parse(JSON.stringify(buildSheetRows(run([sale]))));
  assert(rows.every(row=>row.role==='Renovaciones'&&row.ventasMeg===1&&row.cc===121000));
  assert.equal(rows.reduce((n,row)=>n+row.comisionMegArs,0),7200);
  assert.equal(rows.reduce((n,row)=>n+row.total,0),7200);
});

test('el detalle consolida ambos porcentajes sin duplicar cash y permite consultar a cada beneficiaria', () => {
  const source=fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js','utf8');
  const displayStart=source.indexOf('  function buildDisplayComprobanteRows(');
  const displayEnd=source.indexOf('  function getDetailSetterPct(',displayStart);
  const peopleStart=source.indexOf('  function buildCloserPeopleFromDetails(');
  const peopleEnd=source.indexOf('  function getReconciliationFilterLabel(',peopleStart);
  const {buildDisplayComprobanteRows,buildCloserPeopleFromDetails}=vm.runInNewContext(
    source.slice(displayStart,displayEnd)+source.slice(peopleStart,peopleEnd)+';({buildDisplayComprobanteRows,buildCloserPeopleFromDetails})',
    {normalizeText:value=>String(value||'').toLowerCase()});
  const details=run([sale]);
  const displayed=buildDisplayComprobanteRows(details,true);
  assert.equal(displayed.length,1);
  assert.equal(displayed[0].commissionPct,.08);
  assert.equal(displayed[0].commissionAmount,7200);
  assert.equal(displayed[0].baseAmount,90000);
  assert.equal(displayed[0].setterCommissionDisplay,0);
  assert.equal(displayed[0].renewalBreakdown.length,2);
  const people=buildCloserPeopleFromDetails(details);
  assert.deepEqual(Array.from(people,p=>p.person).sort(),['Gabriela Costarelli','Valeria Calmet']);
  assert.deepEqual(Array.from(people,p=>p.totalCommission).sort((a,b)=>a-b),[1350,5850]);
});
