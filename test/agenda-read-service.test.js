const {test}=require('node:test');const assert=require('node:assert/strict');const axios=require('axios');
process.env.SUPABASE_URL='https://example.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='test';
const service=require('../modules/metricasv2/services/supabase.service');
test('agenda_totales (copia materializada) conserva filtros, orden y paginación sin afectar otras vistas',async()=>{
 const original=axios.get;const calls=[];
 axios.get=async(url,config)=>{calls.push({url,config});return {data:[{total_agendados:4}]};};
 try{
  const result=await service.listRows('agenda_totales',{limit:250,offset:500,orderBy:'mes',orderDir:'asc',eqFilters:{anio:2026,estrategia_a:'A'}});
  assert.equal(result[0].total_agendados,4);assert.match(calls[0].url,/\/mv_agenda_totales$/);
  assert.equal(calls[0].config.timeout,30000);
  assert.deepEqual(calls[0].config.params,{select:'*',limit:250,offset:500,order:'mes.asc',anio:'eq.2026',estrategia_a:'eq.A'});
  await service.listRows('csm');assert.match(calls[1].url,/\/csm$/);assert.equal(calls[1].config.timeout,undefined);
  await service.listRows('agenda_detalle_por_origen_closer',{limit:1000,eqFilters:{anio:2026,origen:'Webinar'}});
  assert.match(calls[2].url,/\/mv_agenda_detalle_por_origen_closer$/);
  assert.equal(calls[2].config.timeout,30000);
  assert.deepEqual(calls[2].config.params,{select:'*',limit:1000,offset:0,anio:'eq.2026',origen:'eq.Webinar'});
  await service.listRows('agenda_totales_ultimo_origen',{eqFilters:{anio:2026,mes:11}});
  assert.match(calls[3].url,/\/mv_agenda_totales_ultimo_origen$/);
  assert.deepEqual(calls[3].config.params,{select:'*',limit:100,offset:0,anio:'eq.2026',mes:'eq.11'});
 }finally{axios.get=original;}
});
