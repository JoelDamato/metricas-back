const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../public/diagnostico/diagnostico-core');
test('diferencias en pp, incluidas bajas, cero y datos faltantes', () => {
 const data = core.emptyData(); const metric=core.ROUTE_METRICS[0];
 data.checkpoints.inicial.areas.resultados.nums.margenContribucion='30%';
 data.checkpoints.medio.areas.resultados.nums.margenContribucion='25%';
 assert.deepEqual(core.routeMetricChanges(data,metric).map(x=>x.value),['-5 pp','Pendiente','Pendiente']);
 data.checkpoints.final.areas.resultados.nums.margenContribucion='30%';
 assert.deepEqual(core.routeMetricChanges(data,metric).map(x=>x.value),['-5 pp','+5 pp','0 pp']);
 data.checkpoints.inicial.areas.resultados.nums.margenContribucion='0%';
 assert.equal(core.routeMetricChanges(data,metric)[0].value,'+25 pp');
});
test('no convierte importes monetarios en porcentajes ni inventa diferencias', () => {
 const data=core.emptyData();const metric=core.ROUTE_METRICS.find(x=>x.key==='facturacionPromedio');
 assert.equal(core.routeMetricChanges(data,metric)[0].value,'Pendiente');
 data.checkpoints.inicial.areas.resultados.nums.facturacionPromedio='1.000';
 data.checkpoints.medio.areas.resultados.nums.facturacionPromedio='1.500';
 assert.equal(core.routeMetricChanges(data,metric)[0].value,'+$ 500');
});
test('rentabilidad a igual contexto: margen neto de cada etapa sobre facturación y costos fijos iniciales (caso Delanuk, SOL-261218-17)', () => {
 const data=core.emptyData();
 const ini=data.checkpoints.inicial.areas, med=data.checkpoints.medio.areas;
 Object.assign(ini.resultados.nums,{margenContribucion:'49.5%',facturacionPromedio:'34.800.000',costosFijos:'20.208.000'});
 Object.assign(ini.costos.nums,{costosFinancieros:'1.2%',impuestosVariables:'6.45%'});
 Object.assign(ini.costos.selects,{trasladoFinanciero:'No traslada pero sabe el impacto en su rentabilidad',trasladoImpositivo:'No traslada pero sabe el impacto en su rentabilidad'});
 Object.assign(med.resultados.nums,{margenContribucion:'73.8%',facturacionPromedio:'45.700.000',costosFijos:'22.370.000'});
 Object.assign(med.costos.nums,{costosFinancieros:'6%',impuestosVariables:'6.5%'});
 Object.assign(med.costos.selects,{trasladoFinanciero:'Sí, con fórmula correcta (PV ÷ (1−%))',trasladoImpositivo:'Sí, con fórmula correcta (PV ÷ (1−%))'});
 const real=core.ROUTE_METRICS.find(m=>m.key==='netProfitPercent');
 const metric=core.ROUTE_METRICS.find(m=>m.key==='sameContextProfitPercent');
 // La inicial descuenta 1,2 + 6,45 pp no trasladados al precio: −16,2 %, no −8,6 %.
 assert.equal(core.routeMetricValue(data,'inicial',real),'-16,2 %');
 assert.equal(core.routeMetricValue(data,'medio',real),'24,9 %');
 assert.equal(core.routeMetricValue(data,'inicial',metric),'-16,2 %');
 assert.equal(core.routeMetricValue(data,'medio',metric),'15,7 %');
 assert.equal(core.routeMetricValue(data,'final',metric),'—');
 assert.deepEqual(core.routeMetricChanges(data,metric).map(x=>x.value),['+31,9 pp','Pendiente','Pendiente']);
 // Sin facturación inicial no se inventa el valor.
 ini.resultados.nums.facturacionPromedio='';
 assert.equal(core.routeMetricValue(data,'medio',metric),'—');
});
test('la carta muestra porcentajes con coma y montos con $ (pedido de Belu, SOL-261218-17)', () => {
 assert.equal(core.formatDisplay('margenContribucion','49.5'),'49,5 %');
 assert.equal(core.formatDisplay('margenMarcacion','98'),'98,0 %');
 assert.equal(core.formatDisplay('facturacionPromedio','34.800.000'),'$ 34.800.000');
 assert.equal(core.formatDisplay('costosFijos',''),'—');
 assert.equal(core.formatDisplay('impuestosVariables','6.45'),'6,45 %');
 assert.equal(core.formatMoney(-5644200),'-$ 5.644.200');
 const data=core.emptyData();
 data.checkpoints.inicial.areas.resultados.nums.margenContribucion='49.5';
 assert.equal(core.routeMetricValue(data,'inicial',core.ROUTE_METRICS[0]),'49,5 %');
 data.checkpoints.inicial.areas.resultados.nums.costosFijos='20.208.000';
 assert.equal(core.routeMetricValue(data,'inicial',core.ROUTE_METRICS.find(m=>m.key==='costosFijos')),'$ 20.208.000');
});
