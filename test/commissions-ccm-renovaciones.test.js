const test=require('node:test');const assert=require('node:assert/strict');
const service=require('../modules/metricasv2/services/commissions.service');
const {validateConfig}=require('../modules/metricasv2/services/commission-config-validation');
const config=service.normalizeConfig({global:{includeOnlyVerified:false}});
const base={tipo:'Venta',estado:'Conciliado',f_venta:'2026-12-03',f_acreditacion:'2026-12-03',cash_collected_ar:121000,cash_collected_ars:121000,iva:21000,comisiones:0};
const run=(rows,cfg=config)=>service._test.buildTransactionDetails({monthKey:'2026-12',config:cfg,comprobantesRows:rows,settersRows:[],agendaRows:[]});

test('CCM cobra 5% fijo de la renovación y no entra en la escala de closers',()=>{
 const details=run([{...base,id:'r1',producto_format:'Renovacion Meg 2.1',responsable_venta:'Vale Calmet'}]);
 assert.equal(details.length,1);
 const [d]=details;
 assert.equal(d.role,'CCM');assert.equal(d.person,'Vale Calmet');assert.equal(d.baseAmount,100000);
 assert.equal(d.commissionPct,0.05);assert.equal(d.commissionAmount,5000);
});
test('reconoce a Vale escrita como Valeria Calmet y también sus cobranzas',()=>{
 const details=run([{...base,id:'r2',tipo:'Cobranza',producto_format:'Renovacion personalizado',responsable_venta:'Valeria Calmet'}]);
 assert.equal(details.length,1);assert.equal(details[0].role,'CCM');assert.equal(details[0].commissionAmount,5000);
});
test('una renovación de un closer sigue con la lógica de closer',()=>{
 const details=run([{...base,id:'r3',producto_format:'Renovacion Meg 2.1',responsable_venta:'Carlos Tu'}]);
 assert.equal(details.length,1);assert.equal(details[0].role,'Closer');
});
test('áreas: en ventas CCM, CSM 1,6%, Comercial 4% y Marketing nada; el resto igual',()=>{
 const rows=[{...base,id:'ccm',producto_format:'Renovacion Meg 2.1',responsable_venta:'Vale Calmet'},{...base,id:'closer',producto_format:'Meg 2.1',responsable_venta:'Carlos Tu'}];
 const areas=service._test.buildAreaCommissionData([],null,rows,'2026-12',config);
 const by=Object.fromEntries(areas.map(a=>[a.label,a]));
 assert.equal(by.Comercial.gain,100000*0.04+100000*0.04);
 assert.equal(Math.round(by.CSM.gain*100)/100,100000*0.016+100000*0.04);
 assert.equal(by.Marketing.gain,100000*0.05);
 const ccmCsm=by.CSM.details.find(d=>d.transactionId==='ccm');
 assert.equal(ccmCsm.commissionPct,0.016);assert.match(ccmCsm.sourceRule,/CCM/);
 const mk=service._test.buildMarketingAreaSummary({monthKey:'2026-12',config,comprobantesRows:rows});
 assert.equal(mk.gain,100000*0.05);
});
test('los % de CCM se pueden ajustar en la configuración',()=>{
 const cfg=service.normalizeConfig({global:{includeOnlyVerified:false,ccmPct:0.06}});
 assert.equal(run([{...base,id:'r4',producto_format:'Renovacion Meg 2.1',responsable_venta:'Vale Calmet'}],cfg)[0].commissionAmount,6000);
});
test('el rol CCM es válido en la configuración de comisiones',()=>{
 assert.doesNotThrow(()=>validateConfig({personRoles:[{person:'Vale Calmet',role:'CCM'}]}));
 assert.throws(()=>validateConfig({personRoles:[{person:'X',role:'Otro'}]}));
 assert.ok(config.personRoles.some(r=>r.person==='Vale Calmet'&&r.role==='CCM'));
});
test('Valeria y Vale son la misma persona en el detalle',()=>{
 const details=run([{...base,id:'a1',producto_format:'Renovacion Meg 2.1',responsable_venta:'Vale Calmet'},{...base,id:'a2',tipo:'Cobranza',producto_format:'Renovacion personalizado',responsable_venta:'Valeria Calmet'}]);
 assert.deepEqual([...new Set(details.map(d=>d.person))],['Vale Calmet']);
});
