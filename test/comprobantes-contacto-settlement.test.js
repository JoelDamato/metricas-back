const test=require('node:test');const assert=require('node:assert/strict');
const {listContactReceipts,totals}=require('../modules/metricasv2/services/comprobantes-contacto.service');
const commissions=require('../modules/metricasv2/services/commissions.service');
test('estado de contacto pagina todo el histórico e incluye cobranzas sin GHL por venta relacionada',async()=>{
 const calls=[];const rows=Array.from({length:500},(_,i)=>({id:String(i).padStart(5,'0'),tipo:i===0?'Venta':'Cobranza',ghlid:'contact',f_acreditacion:'2026-01-01'}));
 const result=await listContactReceipts('contact',['lead'],{url:'https://test.invalid',key:'test',request:async(_url,{params})=>{calls.push(params);if(params.venta_relacionada)return{data:[rows[1],{id:'orphan',tipo:'Cobranza',venta_relacionada:'00000',f_acreditacion:'2026-10-03'}]};return {data:params.id?[{id:'new-direct',tipo:'Cobranza',f_acreditacion:'2026-10-03'}]:rows};}});
 assert.equal(result.length,502);assert.equal(calls[1].id,'gt.00499');assert.ok(result.some(r=>r.id==='orphan'));assert.ok(result.some(r=>r.id==='new-direct'));assert.ok(calls.some(call=>call.cliente?.startsWith('in.')));
});
test('saldos separan cobrado conciliado, pendiente y rebotado',()=>{
 assert.deepEqual(totals([{tipo:'Venta',facturacion:1000,cash_collected:100,estado:'Conciliado'},{tipo:'Cobranza',cash_collected:200,estado:null},{tipo:'Cobranza',cash_collected:300,estado:'Rebotado'}]),{facturacion:1000,cobrado:100,pendiente:200,rebotado:300,cobradoBruto:100,cobradoAplicado:100,saldo:900});
});
test('únicamente conciliado genera comisión, incluso al desactivar el filtro de verificación',()=>{
 for(const includeOnlyVerified of [true,false])for(const estado of [null,'No conciliado','Rebotado','Conciliado']){
  const row={id:'r',tipo:'Venta',producto_format:'Meg 2.1',responsable_venta:'Patricia Conti',estado,verificacion_comisiones:'🟢 Verificado',f_venta:'2026-10-01',f_acreditacion:'2026-10-01',cash_collected_ar:100000,cash_collected_ars:100000,iva:10000,comisiones:5000};
  const details=commissions._test.buildTransactionDetails({monthKey:'2026-10',config:commissions.normalizeConfig({global:{includeOnlyVerified}}),comprobantesRows:[row],settersRows:[],agendaRows:[]});
  assert.equal(details.length>0,estado==='Conciliado');if(details.length)assert.equal(details[0].baseAmount,85000);
 }
});
test('saldo usa el recibido completo; el indicador sin IVA conserva su desglose',()=>{
 const result=totals([{tipo:'Venta',facturacion:1210,cash_collected:1210,cash_ar:1210000,iva:210000,tc:1000,comisiones:50000,estado:'Conciliado',cash_amount_basis:'gross'}]);
 assert.equal(result.cobrado,1000);assert.equal(result.saldo,0);
 const historical=totals([{tipo:'Venta',facturacion:1210,cash_collected:1210,cash_ar:1210000,iva:210000,estado:'Conciliado'}]);assert.equal(historical.saldo,0);
 const pending=totals([{tipo:'Venta',facturacion:1210,cash_collected:1210,iva:210000,tc:1000,estado:'No conciliado',cash_amount_basis:'gross'}]);assert.equal(pending.cobrado,0);assert.equal(pending.pendiente,1000);assert.equal(pending.saldo,1210);
});
test('histórico preservado se suma una sola vez; pendientes y rebotes no alteran el saldo inicial',()=>{
 const {openingBalance}=require('../modules/metricasv2/services/comprobantes-contacto.service');
 const opening=openingBalance({ghl_opening_balance:{facturacion:1500,cash_collected:1500}});
 const rows=[{tipo:'Venta',facturacion:1975,cash_collected:1975,estado:'Conciliado'},{tipo:'Cobranza',cash_collected:100,estado:null}];
 assert.deepEqual(totals(rows,opening),{facturacion:3475,cobrado:3475,pendiente:100,rebotado:0,cobradoBruto:3475,cobradoAplicado:3475,saldo:0});
 assert.equal(totals(rows,opening).facturacion,3475);
 assert.deepEqual(totals([],opening),{facturacion:1500,cobrado:1500,pendiente:0,rebotado:0,cobradoBruto:1500,cobradoAplicado:1500,saldo:0});
 assert.equal(openingBalance({}),null);
 assert.throws(()=>openingBalance({ghl_opening_balance:{facturacion:100,cash_collected:200}}));
});

 test('IVA no genera deuda en los casos de Martín y María; respeta devoluciones y sobrepagos',()=>{
 const martin=totals([{tipo:'Venta',estado:'Conciliado',facturacion:3450,cash_collected:3450,iva:838264.46,tc:1400}]);
 // cash_collected sin marca ya viene sin IVA: no se vuelve a descontar (Nadia, 12-11, caso María Madroñero).
 assert.equal(martin.cobrado,3450);assert.equal(martin.cobradoBruto,3450);assert.equal(martin.saldo,0);
 const maria=totals([{tipo:'Venta',estado:'Conciliado',facturacion:3550,cash_collected:330.57},{tipo:'Cobranza',estado:'Conciliado',cash_collected:3219.42,cash_ar:4555479.30,iva:790620.37,tc:1415}]);
 assert.equal(maria.cobrado,3549.99);assert.equal(maria.saldo,.01);
 const refund=totals([{tipo:'Venta',estado:'Conciliado',facturacion:100,cash_collected:121},{tipo:'Devolución',estado:'Conciliado',facturacion:50,cash_collected:60.5,iva:10.5,tc:1}]);
 assert.equal(refund.saldo,-10.5);assert.equal(refund.cobradoBruto,60.5);
 const gross=totals([{tipo:'Cobranza',estado:'Conciliado',cash_collected:3450,iva:838264.46,tc:1400,cash_amount_basis:'gross'}]);assert.equal(gross.cobrado,2851.24);
});

test('cash explícitamente neto no vuelve a descontar IVA y distingue el recibido real',()=>{
 const {cashWithoutIva,receivedCashArs,receivedCashUsd}=require('../modules/metricasv2/services/comprobantes-contacto.service');
 const row={tipo:'Venta',estado:'Conciliado',facturacion:3450,cash_collected:3450,cash_ar:4830000,iva:838264.46,tc:1400,cash_amount_basis:'net_of_iva',received_gross_ars:5844300};
 assert.equal(cashWithoutIva(row),3450);assert.equal(receivedCashArs(row),5844300);assert.equal(receivedCashUsd(row),4174.5);
 const t=totals([row]);assert.equal(t.cobrado,3450);assert.equal(t.cobradoBruto,4174.5);assert.equal(t.saldo,0);
 const unknown={...row,received_gross_ars:null};assert.equal(receivedCashArs(unknown),null);assert.equal(receivedCashUsd(unknown),null);assert.equal(totals([unknown]).cobradoBruto,null);
 const gross={...row,cash_amount_basis:'gross',cash_ar:5844300,cash_collected:4174.5,iva:1014300};assert.equal(cashWithoutIva(gross),3450);
});

test('sin marca: recibido con IVA = cash_ar + iva (caso María Madroñero)', () => {
 const assert=require('node:assert/strict');
 const {cashWithoutIva,receivedCashArs,receivedCashUsd}=require('../modules/metricasv2/services/comprobantes-contacto.service');
 const row={cash_collected:3219.42,cash_ar:4555479.3,iva:790620.37,tc:null,cash_amount_basis:null};
 assert.equal(cashWithoutIva(row),3219.42);
 assert.equal(Math.round(receivedCashArs(row)*100)/100,5346099.67);
 assert.equal(Math.round(receivedCashUsd(row)*100)/100,3778.16);
});

test('formulario directo (desde 21-09) sin marca: el cash ya trae el IVA (caso María Silvina Duran, SOL-261223-20)', () => {
 const assert=require('node:assert/strict');
 const {amountBasis,cashWithoutIva,receivedCashArs,receivedCashUsd,totals}=require('../modules/metricasv2/services/comprobantes-contacto.service');
 const row={tipo:'Venta',estado:'Conciliado',rebotar_pago:'false',facturacion:3500,cash_collected:4235,cash_ar:7199500,cash_collected_ar:7199500,cash_collected_ars:7199500,iva:1249500,tc:'1700',cash_amount_basis:null,received_gross_ars:null,created_at:'2026-11-26T12:48:15.272107+00:00'};
 assert.equal(amountBasis(row),'gross');
 assert.equal(cashWithoutIva(row),3500);
 assert.equal(receivedCashArs(row),7199500);
 assert.equal(receivedCashUsd(row),4235);
 const t=totals([row]);
 assert.equal(t.facturacion,3500);assert.equal(t.cobrado,3500);assert.equal(t.cobradoBruto,4235);assert.equal(t.saldo,0);
 // Un histórico (antes del 21-09) sin marca sigue tomándose sin IVA.
 const old={...row,created_at:'2026-05-11T19:31:30Z'};
 assert.equal(amountBasis(old),null);assert.equal(cashWithoutIva(old),4235);
 // Una seña real de más sigue mostrando saldo a favor.
 assert.equal(totals([{...row,cash_collected:4840,cash_ar:8228000,cash_collected_ar:8228000,cash_collected_ars:8228000,iva:1428000}]).saldo,-500);
});
