const {test}=require('node:test');
const assert=require('node:assert/strict');
const axios=require('axios');
process.env.SUPABASE_URL='https://example.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='test';
const service=require('../modules/metricasv2/services/supabase.service');
test('el AOV de agendas toma la misma fecha recuperada del Webinar que sus ventas',async t=>{
 const calls=[];
 t.mock.method(axios,'get',async(url,{params})=>{
  calls.push({url,params});
  return {data:url.endsWith('/agenda_metricas_comprobantes')?[{id:'webinar',ghlid:'contact',tipo:'Venta',producto_format:'MEG',estado:'Conciliado',origen_actual:'Webinar',fecha_de_agendamiento:'2026-11-20',f_acreditacion:'2026-12-01',facturacion:1000,cash_collected_neto:400}]:[]};
 });
 const result=await service.getMarketingAovDia1({from:'2026-01-01',to:'2026-12-31',agendaDates:'webinar'});
 assert.equal(result.ventasDia1,1);assert.equal(result.byMonth[11].aovDia1,400);assert.equal(result.byMonth[12],undefined);
 assert.match(calls[0].url,/\/agenda_metricas_comprobantes$/);
 assert.match(calls[0].params.and,/fecha_de_agendamiento/);
 await service.getMarketingAovDia1({from:'2026-01-01',to:'2026-12-31'});
 assert.equal(calls.filter(call=>call.url.endsWith('/agenda_metricas_comprobantes')).length,2);
});
