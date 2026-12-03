const test=require('node:test'),assert=require('node:assert/strict');
const service=require('../modules/metricasv2/services/commissions.service');
const {extractWebinarSetters,enrichComprobanteOrigins,buildTransactionDetails}=service._test;
const config=service.normalizeConfig({global:{includeOnlyVerified:false}});
const base={tipo:'Venta',producto_format:'MEG 2.1',estado:'Conciliado',f_venta:'2026-10-28',f_acreditacion:'2026-10-28',setter:'Nahuel Iasci',responsable_venta:'Patricia Conti',origen_actual:'VSL',cash_ar:100000,tc:1000,facturacion:1000};
const run=rows=>buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:rows,settersRows:[]});
test('lee Setter webinar sin confundirlo con el turno o asesor de WhatsApp',()=>{
 assert.deepEqual(extractWebinarSetters({'Setter':{value:'Nahuel Iasci'},'Webinar 28/10 Setter':{value:'Valentina Suarez'},'Webinar 28/10 - Turno setter':{value:'3'},'Webinar WhatsApp asesor':{value:'Nahuel Iasci'}}),['Valentina Suarez']);
 assert.deepEqual(extractWebinarSetters({abc:{label:'Setter Webinar',value:' Nahuel Iasci '}}),['Nahuel Iasci']);
 assert.deepEqual(extractWebinarSetters({'Webinar 28/10 Setter':{value:''}}),[]);
 assert.deepEqual(extractWebinarSetters({setting:{label:'Setting webinar',value:'Nahuel Iasci'}}),['Nahuel Iasci']);
});
test('Nahuel sólo cobra setting cuando el setter webinar está vacío o es él; closer sigue igual',()=>{
 const rows=[{...base,id:'foreign',ghlid:'foreign'},{...base,id:'own',ghlid:'own',origen_actual:'Webinar'},{...base,id:'empty',ghlid:'empty'}];
 const enriched=enrichComprobanteOrigins(rows,[{ghlid:'foreign',webinarSetters:['Valentina Suarez']},{ghlid:'own',webinarSetters:['Nahuel Iasci']},{ghlid:'empty',webinarSetters:[]}]);
 const details=run(enriched);
 assert.deepEqual(details.filter(d=>d.role==='Setter'&&d.person==='Nahuel Iasci').map(d=>d.transactionId).sort(),['empty','own']);
 assert.equal(details.filter(d=>d.role==='Closer').length,3);
});
test('las cobranzas heredan la exclusión de la venta vinculada cuando falta el contacto',()=>{
 const details=run([{...base,id:'sale',webinarSetters:['Otra persona']},{...base,id:'payment',tipo:'Cobranza',venta_relacionada:'sale',webinarSetters:[]}]);
 assert.equal(details.filter(d=>d.role==='Setter'&&d.person==='Nahuel Iasci').length,0);
 assert.equal(details.filter(d=>d.role==='Closer').length,2);
});
test('una venta Club de otro setter webinar no cuenta en la escalera Club de Nahuel',()=>{
 const rows=Array.from({length:6},(_,i)=>({...base,id:`club-${i}`,producto_format:'Club',medios_de_pago:'Mercado Pago',webinarSetters:i<5?['Otra persona']:['Nahuel Iasci']}));
 const details=run(rows).filter(d=>d.role==='Setter'&&d.person==='Nahuel Iasci');
 assert.equal(details.length,1);
 assert.equal(details[0].counters.clubSalesSequential,1);
 assert.equal(details[0].commissionPct,.5);
});


test('asigna a Nahuel el setting webinar aunque el setter común esté vacío o sea otro, sin duplicarlo',()=>{
 const details=run([
  {...base,id:'empty',setter:'',origen_actual:'Webinar',webinarSetters:['Nahuel Iasci']},
  {...base,id:'other',setter:'Otro Setter',origen_actual:'Webinar',webinarSetters:['Nahuel Iasci']},
  {...base,id:'same',setter:'Nahuel Iasci',webinarSetters:['Nahuel']},
  {...base,id:'foreign',setter:'Nahuel Iasci',webinarSetters:['Otra persona']}
 ]);
 const setting=details.filter(d=>d.role==='Setter'&&d.person==='Nahuel Iasci');
 assert.deepEqual(setting.map(d=>d.transactionId).sort(),['empty','other','same']);
 assert(setting.every(d=>d.person==='Nahuel Iasci'&&d.commissionAmount===d.baseAmount*d.commissionPct));
 assert.equal(details.filter(d=>d.role==='Closer').length,4);
});

test('la cobranza hereda el setter webinar de la venta y conserva el porcentaje especial',()=>{
 const saleId='10000000-0000-4000-8000-000000000001';
 const rows=[{...base,id:saleId,cliente:'client',setter:'',webinarSetters:['Nahuel Iasci']},{...base,id:'payment',cliente:'client',tipo:'Cobranza',setter:'',origen_actual:'Webinar',venta_relacionada:saleId}];
 const details=buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:rows,settersRows:[],commissionOverrides:[{sale_id:saleId,setter_pct:.07}]});
 const setting=details.filter(d=>d.role==='Setter'&&d.person==='Nahuel Iasci');
 assert.equal(setting.length,2);
 assert(setting.every(d=>d.person==='Nahuel Iasci'&&d.commissionPct===.07));
});

test('la agenda de Brenda no cuenta para Nahuel y elimina el contador histórico residual',()=>{
 const agenda={setter:'Nahuel Iasci',fecha_agenda:'2026-10-28',agendo:'Agendo',aplica:'Aplica',origen_actual:'APSET',webinarSetters:['Brenda Damato']};
 const counts=service._test.buildLiveAgendaCountMap([agenda],'2026-10');
 assert.equal(counts.has('nahuel iasci'),false);
 assert.equal(counts.get('brenda damato').agendo,1);
 const details=buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:[{...base,id:'own'}],agendaRows:[agenda],settersRows:[{anio:2026,mes:10,setter:'Nahuel Iasci',agendo:80}]});
 assert.equal(details.find(d=>d.role==='Setter').counters.agendas,0);
 assert.equal(details.some(d=>d.isBonus),false);
});
test('Brenda recibe la comisión de su lead con sus reglas configuradas',()=>{
 const rules=service.normalizeConfig({...config,personRoles:[...config.personRoles,{person:'Brenda Damato',role:'Setter'}]});
 const details=buildTransactionDetails({monthKey:'2026-10',config:rules,comprobantesRows:[{...base,id:'juan',webinarSetters:['Brenda Damato']}],settersRows:[]});
 assert.equal(details.find(d=>d.role==='Setter').person,'Brenda Damato');
 assert.equal(details.some(d=>d.person==='Nahuel Iasci'),false);
});
test('el histórico Club personal tampoco incluye leads de otro setter webinar',()=>{
 const rows=[{...base,id:'foreign',producto_format:'Club',webinarSetters:['Brenda Damato']},{...base,id:'own',producto_format:'Club',setter:'',webinarSetters:['Nahuel Iasci']}];
 const months=service._test.buildPersonalClubMonthly(rows,{email:'iascinahuel@gmail.com'},2026,false);
 assert.equal(months[9].sales,1);
});

test('sector Webinar: sólo agendas vendidas, 11 al 3% y 12 al 3,5%; sin contar cobranzas ni agendas sin venta',()=>{
 const sales=Array.from({length:12},(_,i)=>({...base,id:`sale${i}`,ghlid:`g${i}`,webinarSetters:['Brenda Damato']}));
 const agendas=Array.from({length:50},(_,i)=>({id:`agenda${i}`,fecha_agenda:'2026-10-28',agendo:'Agendo',webinarSetters:['Brenda Damato']}));
 for(const [count,pct] of [[11,.03],[12,.035]]){
  const rows=[...sales.slice(0,count),{...base,id:'payment',ghlid:'g0',tipo:'Cobranza',webinarSetters:['Brenda Damato']},{...base,id:'nahuel',webinarSetters:['Nahuel Iasci']}];
  const details=buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:rows,agendaRows:agendas,settersRows:[]});
  const webinar=details.filter(d=>d.sector==='webinar');
  assert.equal(webinar.length,count+1);
  assert(webinar.every(d=>d.commissionPct===pct&&d.counters.agendas===count));
  assert.equal(details.find(d=>d.transactionId==='nahuel'&&d.role==='Setter').commissionPct,.045);
 }
});
test('el resumen webinar omite setters sin ventas ni cobranzas y cuenta a Juan Pablo sin fecha de agenda',()=>{
 const {buildWebinarSummary,webinarSoldAgendaCounts}=require('../modules/metricasv2/services/webinar-commissions');
 const rows=[{...base,id:'juan',ghlid:'juan',webinarSetters:['Brenda Damato']},{...base,id:'second',ghlid:'juan',webinarSetters:['Brenda Damato']}];
 assert.equal(webinarSoldAgendaCounts(rows).get('brenda damato').agendas,1);
 const details=buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:rows,agendaRows:[{fecha_agenda:'2026-10-28',agendo:'Agendo',webinarSetters:['Otra Setter']}],settersRows:[]});
 const summary=buildWebinarSummary(details);
 assert.equal(summary.length,1);assert.equal(summary[0].person,'Brenda Damato');assert.equal(summary[0].agendas,1);
});
test('Webinar: cobra cada acreditación del mes y respeta el porcentaje especial de la venta',()=>{
 const sale='10000000-0000-4000-8000-000000000004';
 const rows=[{...base,ghlid:'same-client',id:sale,f_acreditacion:'2026-09-28',webinarSetters:['Brenda Damato']},{...base,ghlid:'same-client',id:'payment',tipo:'Cobranza',venta_relacionada:sale}];
 const details=buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:rows,settersRows:[],commissionOverrides:[{sale_id:sale,setter_pct:.04}]});
 const webinar=details.filter(d=>d.sector==='webinar');assert.equal(webinar.length,1);assert.equal(webinar[0].person,'Brenda Damato');assert.equal(webinar[0].commissionPct,.04);
});

test('Club no cobra el porcentaje webinar ni aumenta su tramo; cobranzas de Club vinculadas quedan fuera',()=>{
 const clubId='10000000-0000-4000-8000-000000000099';
 const sales=Array.from({length:11},(_,i)=>({...base,id:`meg-${i}`,ghlid:`g-${i}`,webinarSetters:['Brenda Damato']}));
 const club={...base,id:clubId,ghlid:'club',producto_format:'Club',webinarSetters:['Brenda Damato']};
 const payment={...club,id:'club-payment',tipo:'Cobranza',producto_format:'',venta_relacionada:clubId};
 const details=run([...sales,club,payment]);
 const webinar=details.filter(d=>d.sector==='webinar');
 assert.equal(webinar.length,11);assert(webinar.every(d=>d.commissionPct===.03&&d.counters.agendas===11));
 assert(details.some(d=>d.transactionId===clubId&&d.role==='Closer'));
});
test('Paula: suma una agenda APSET manual sin duplicar, cobra sólo el 3% especial y lo heredan las cobranzas',()=>{
 const sale='10000000-0000-4000-8000-000000000098';
 const rows=[{...base,id:sale,ghlid:'paula',origen_actual:'Webinar',primer_origen:'Instagram'},{...base,id:'payment',ghlid:'paula',tipo:'Cobranza',venta_relacionada:sale,origen_actual:'Webinar',primer_origen:'Instagram'}];
 const override={sale_id:sale,setter_pct:.03,setter_eligible:true,agenda_month:'2026-10'};
 for(const origen_actual of ['Webinar','APSET']){
  const details=buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:rows,commissionOverrides:[override],settersRows:[],agendaRows:[{id:'lead',ghlid:'paula',setter:'Nahuel Iasci',fecha_agenda:'2026-10-23',agendo:'Agendo',aplica:'Aplica',origen_actual}]});
  const setting=details.filter(d=>d.role==='Setter');assert.equal(setting.length,2);assert(setting.every(d=>d.commissionPct===.03&&d.counters.agendas===1));
 }
 assert.equal(run(rows).filter(d=>d.role==='Setter').length,0);
});
test('Sebastián: aparece en setting de Nahuel por webinar y respeta 3% especial',()=>{
 const sale='10000000-0000-4000-8000-000000000097';
 const details=buildTransactionDetails({monthKey:'2026-10',config,comprobantesRows:[{...base,id:sale,setter:'',origen_actual:'Webinar',primer_origen:'WEBINAR 28/10',webinarSetters:['Nahuel Iasci']}],settersRows:[],commissionOverrides:[{sale_id:sale,setter_pct:.03}]});
 const setting=details.filter(d=>d.role==='Setter');assert.equal(setting.length,1);assert.equal(setting[0].person,'Nahuel Iasci');assert.equal(setting[0].commissionPct,.03);
 const fs=require('fs'),vm=require('vm');const source=fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js','utf8');const start=source.indexOf('  function qualifiesForSettingCount('),end=source.indexOf('  function getSettingComprobantesForPerson(',start);
 const qualifies=vm.runInNewContext(source.slice(start,end)+';qualifiesForSettingCount',{normalizeText:v=>String(v||'').toLowerCase()});assert.equal(qualifies(setting[0]),true);
});

test('distingue campaña de venta y mes de cobro aunque el contacto se haya reasignado', () => {
  const { extractWebinarContact } = require('../modules/metricasv2/services/webinar-setter.service');
  const contact = extractWebinarContact({
    'Webinar 28/10 Setter': { value: 'María Eugenia Soliz' },
    'Setter webinar': { value: 'Carol Garay' },
    'Webinar 26/11 - Comunidad': { value: 'Grupo 1' }
  });
  const sale = '10000000-0000-4000-8000-000000000101';
  const rows = [
    { ...base, id: sale, ghlid: 'shared', primer_origen: 'WEBINAR 28/10', webinarSetters: contact.names, webinarContact: contact },
    { ...base, id: 'nov-collection', ghlid: 'shared', tipo: 'Cobranza', venta_relacionada: sale,
      f_acreditacion: '2026-11-29', primer_origen: 'WEBINAR 26/11', webinarSetters: contact.names, webinarContact: contact },
    { ...base, id: 'nov-sale', ghlid: 'shared', f_venta: '2026-11-28', f_acreditacion: '2026-11-28',
      primer_origen: 'WEBINAR 26/11', webinarSetters: contact.names, webinarContact: contact }
  ];
  const details = buildTransactionDetails({ monthKey: '2026-11', config, comprobantesRows: rows, settersRows: [] })
    .filter(d => d.sector === 'webinar');
  assert.deepEqual(details.map(d => [d.transactionId, d.person, d.webinarCampaign]), [
    ['nov-collection', 'María Eugenia Soliz', '2026-10-28'],
    ['nov-sale', 'Carol Garay', '2026-11-26']
  ]);
});

test('muestra una venta webinar registrada y sin conciliación sin convertirla en comisión', () => {
  const november = { ...base, f_venta: '2026-11-28', f_acreditacion: '2026-11-28',
    primer_origen: 'WEBINAR 26/11', estado: null, webinarSetters: ['María Eugenia Soliz'] };
  const rows = [{ ...november, id: 'pending' }, { ...november, id: 'club', producto_format: 'Club' }];
  const details = buildTransactionDetails({ monthKey: '2026-11', config, comprobantesRows: rows, settersRows: [] });
  const views = service._test.buildWebinarReceiptViews({ monthKey: '2026-11', config, comprobantesRows: rows });
  assert.deepEqual(details, []);
  assert.deepEqual(views.webinarPending.map(r => [r.transactionId, r.setter, r.webinarCampaign, r.reason, r.baseAmount]), [
    ['pending', 'María Eugenia Soliz', '2026-11-26', 'Pendiente de conciliación', 0]
  ]);
});

test('Nahuel figura como referencia webinar sin otra comisión ni atribuir ventas APSET por el setter', () => {
  const november = { ...base, f_venta: '2026-11-28', f_acreditacion: '2026-11-28',
    origen_actual: 'Webinar', primer_origen: 'WEBINAR 26/11', webinarSetters: ['Nahuel Iasci'] };
  const rows = [
    { ...november, id: 'own' },
    { ...november, id: 'apset', origen_actual: 'APSET', primer_origen: 'Instagram' },
    { ...november, id: 'foreign', webinarSetters: ['Carol Garay'] }
  ];
  const details = buildTransactionDetails({ monthKey: '2026-11', config, comprobantesRows: rows, settersRows: [] });
  const views = service._test.buildWebinarReceiptViews({ monthKey: '2026-11', config, comprobantesRows: rows });
  assert.deepEqual(views.webinarReferenceDetails.map(r => [r.transactionId, r.person, r.commissionPct, r.commissionAmount]), [
    ['own', 'Nahuel Iasci', null, 0]
  ]);
  const paid = details.filter(r => r.role === 'Setter' && r.person === 'Nahuel Iasci');
  assert.equal(paid.length, 2);
  assert(paid.every(r => !r.sector && r.commissionPct === .045));
});

test('una venta etiquetada octubre puede corresponder a noviembre si hay reserva efectuada del contacto ese día', () => {
  const { extractWebinarContact } = require('../modules/metricasv2/services/webinar-setter.service');
  const { withVerifiedNovemberBookings, webinarReceiptCredit } = require('../modules/metricasv2/services/webinar-commissions');
  const webinarContact = extractWebinarContact({
    'Webinar 28/10 Setter': { value: 'Brenda Damato' },
    'Setter webinar': { value: 'María Eugenia Soliz' },
    'Webinar 26/11 - Comunidad': { value: 'Grupo 3' }
  });
  const olderOrigin = { ...base, ghlid: 'same', tipo: 'Venta', f_venta_only: '2026-11-30',
    origen_actual: 'Webinar', primer_origen: 'WEBINAR 28/10', webinarContact, webinarSetters: webinarContact.names };
  const bookings = [
    { ghlid: 'same', fecha_llamada: '2026-11-29', llamada_meg: 'Efectuada' },
    { ghlid: 'same', fecha_llamada: '2026-11-30', llamada_meg: 'Cancelado' }
  ];
  assert.equal(webinarReceiptCredit(withVerifiedNovemberBookings([olderOrigin], bookings)[0]).campaign, '2026-10-28');
  const [matched] = withVerifiedNovemberBookings([olderOrigin], [...bookings,
    { ghlid: 'same', fecha_llamada: '2026-11-30', llamada_meg: 'Efectuada' }]);
  assert.equal(webinarReceiptCredit(matched).campaign, '2026-11-26');
  assert.equal(webinarReceiptCredit(matched).setter, 'María Eugenia Soliz');
});

test('ventas del webinar del doc: cruza cada una con su comprobante y avisa qué le falta',()=>{
 const doc=require('../modules/commercial-objectives/webinar-doc').doc.rows.filter(r=>r.venta==='Vendido');
 const club=doc.find(r=>r.club&&r.nombre.startsWith('Laura'));
 const becq=doc.find(r=>r.nombre==='Cesar Becq');
 const rows=[
  {...base,id:'club1',ghlid:club.ghlid,producto_format:'Club',setter:'',origen_actual:'Webinar',f_venta:'2026-11-28',f_acreditacion:'2026-11-28'},
  {...base,id:'becq1',ghlid:becq.ghlid,setter:'Nahuel Iasci',origen_actual:'Postulación MEG - RT',f_venta:'2026-11-27',f_acreditacion:'2026-11-27'}
 ];
 const out=service._test.buildWebinarDocSales({monthKey:'2026-11',comprobantesRows:rows,details:[{transactionId:'becq1',role:'Setter',sector:'comercial',area:'Comercial',commissionAmount:22500}],pending:[],reference:[]});
 assert.equal(out.length,doc.length);
 assert.match(out.find(r=>r.clientName===club.nombre).status,/no tiene setter asignado/);
 const b=out.find(r=>r.clientName==='Cesar Becq');assert.match(b.status,/Aparte: Nahuel Iasci/);assert.equal(b.aparte,true);assert.equal(b.commissionAmount,null);assert.equal(out.find(r=>r.clientName===club.nombre).aparte,false);
 assert.match(out.find(r=>r.clientName==='Facundo Santomé').status,/Sin comprobante/);
 assert.deepEqual(service._test.buildWebinarDocSales({monthKey:'2026-10',comprobantesRows:rows,details:[],pending:[],reference:[]}),[]);
});

test('Club vendido en webinar: el setter cobra 15% de la venta; sin origen webinar o en cobranzas no cobra (SOL-261202-18)',()=>{
 const clubId='10000000-0000-4000-8000-000000000150';
 const club={...base,id:clubId,ghlid:'clubw',producto_format:'Club',origen_actual:'Webinar',webinarSetters:['Brenda Damato']};
 const payment={...club,id:'club-pay',tipo:'Cobranza',producto_format:'',venta_relacionada:clubId};
 const noWebinar={...base,id:'club-no',ghlid:'clubn',producto_format:'Club',origen_actual:'Instagram',webinarSetters:['Brenda Damato']};
 const details=run([club,payment,noWebinar]);
 const setter=details.filter(d=>d.sector==='webinar');
 assert.equal(setter.length,1);
 assert.equal(setter[0].transactionId,clubId);assert.equal(setter[0].person,'Brenda Damato');
 assert.equal(setter[0].commissionPct,.15);
 assert.equal(setter[0].commissionAmount,setter[0].baseAmount*.15);
 assert(setter[0].baseAmount>0);
 assert(details.some(d=>d.transactionId===clubId&&d.role==='Closer'));
});

test('Club Webinar usa los mismos descuentos que Nahuel y aplica 15% al neto, sin descontarlos dos veces', () => {
 const cents=value=>Math.round(value*100)/100;
 for(const medios_de_pago of ['Mercado Pago','Transferencia']) {
  for(const [cash_ar,net,commission] of [[39500,29448.72,4417.31],[25000,18638.43,2795.76]]) {
   const sale={...base,producto_format:'Club',origen_actual:'Webinar',medios_de_pago,cash_ar,
    source_system:'supabase_direct',iva:999,comisiones:0,neto_club:1};
   const details=run([
    {...sale,id:'webinar',webinarSetters:['Brenda Damato']},
    {...sale,id:'nahuel',webinarSetters:['Nahuel Iasci']}
   ]);
   const setter=details.find(d=>d.transactionId==='webinar'&&d.role==='Setter');
   const nahuel=details.find(d=>d.transactionId==='nahuel'&&d.person==='Nahuel Iasci');
   for(const field of ['grossArs','ivaArs','iibbArs','paymentFeesArs','externalCommissionsArs','totalDeductionsArs','netTotalArs','baseAmount']) {
    assert.equal(setter[field],nahuel[field],field);
   }
   assert.equal(setter.commissionPct,.15);
   assert.equal(nahuel.commissionPct,medios_de_pago==='Transferencia'?.4:.5);
   assert.equal(cents(setter.baseAmount),net);
   assert.equal(cents(setter.commissionAmount),commission);
   assert.equal(cents(setter.grossArs-setter.totalDeductionsArs),net);
   if(cash_ar===39500) {
    assert.equal(cents(setter.ivaArs),6855.37);
    assert.equal(cents(setter.iibbArs),1142.56);
    assert.equal(cents(setter.paymentFeesArs),2053.35);
   }
  }
 }
});

test('el documento Webinar muestra el neto y los gastos del comprobante que genera la comisión Club', () => {
 const club=require('../modules/commercial-objectives/webinar-doc').doc.rows.find(r=>r.club&&r.nombre.startsWith('Laura'));
 const rows=[
  {...base,id:'other-receipt',ghlid:club.ghlid,producto_format:'Club',cash_ar:25000},
  {...base,id:'club-paid',ghlid:club.ghlid,producto_format:'Club',cash_ar:39500,origen_actual:'Webinar',
   webinarSetters:[club.setter],f_acreditacion:'2026-11-28',f_venta:'2026-11-28'}
 ];
 const details=buildTransactionDetails({monthKey:'2026-11',config,comprobantesRows:rows,settersRows:[]});
 const out=service._test.buildWebinarDocSales({monthKey:'2026-11',comprobantesRows:rows,details,pending:[],reference:[]});
 const sale=out.find(r=>r.ghlid===club.ghlid),setter=details.find(r=>r.role==='Setter');
 assert.equal(sale.receiptId,'club-paid');
 assert.equal(sale.receiptCashArs,39500);
 assert.equal(sale.commissionPct,.15);
 assert.equal(sale.commissionBaseArs,setter.baseAmount);
 assert.equal(sale.commissionAmount,setter.commissionAmount);
 assert.equal(sale.receiptFinancials.netTotalArs,setter.baseAmount);
 assert.equal(sale.receiptFinancials.totalDeductionsArs,setter.totalDeductionsArs);
 const missing=out.find(r=>r.clientName==='Facundo Santomé');
 assert.equal(missing.receiptFinancials,null);
 assert.equal(missing.commissionAmount,null);
 assert.equal(missing.commissionBaseArs,null);
 assert.equal(missing.commissionPct,null);
});
