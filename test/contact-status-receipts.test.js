const test=require('node:test'),assert=require('node:assert/strict'),axios=require('axios');
const {listContactReceipts}=require('../modules/metricasv2/services/comprobantes-contacto.service');
const controller=require('../controllers/contactStatus');
test('incluye venta histórica a partir de cobranza directa, sus cobranzas y devoluciones sin duplicar',async()=>{
 const direct={id:'direct',ghlid:'client',tipo:'Cobranza',venta_relacionada:'old-sale'};
 const rows=await listContactReceipts('client',[],{url:'https://example.invalid',key:'test',request:async(url,{params})=>{
  if(params.ghlid)return{data:[direct]};
  if(params.id)return{data:[{id:'old-sale',tipo:'Venta'}]};
  if(params.venta_relacionada)return{data:[direct,{id:'legacy-collection',tipo:'Cobranza'},{id:'refund',tipo:'Devolución'}]};
  throw Error('Consulta inesperada');
 }});
 assert.deepEqual(rows.map(r=>r.id).sort(),['direct','legacy-collection','old-sale','refund']);
});
test('contacto con comprobantes directos sin ficha comercial ni CSM sigue visible',async()=>{
 const get=axios.get;const oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_URL='https://example.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='test';
 axios.get=async url=>({data:url.endsWith('/comprobantes')?[{id:'receipt',ghlid:'client',cliente_format:'Cliente nuevo',tipo:'Cobranza',estado:'No conciliado',cash_collected:150,mail:'cliente@example.invalid'}]:[]});
 try{const contact=await controller._test.fetchContactByGhlId('client');assert.equal(contact.nombre,'Cliente nuevo');assert.equal(contact.comprobantes.length,1);assert.equal(contact.receiptTotals.pendiente,150);assert.equal(contact.cashCollectedTotal,0);}finally{axios.get=get;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;}
});
test('contacto sin datos en ninguna tabla no genera una ficha vacía',async()=>{
 const get=axios.get;const oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_URL='https://example.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='test';axios.get=async()=>({data:[]});
 try{assert.equal(await controller._test.fetchContactByGhlId('missing'),null);}finally{axios.get=get;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;}
});
test('la ficha usa el histórico explícito sin inventar comprobantes ni duplicar totales del lead',async()=>{
 const get=axios.get;const oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.SUPABASE_URL='https://example.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='test';
 axios.get=async(url,{params})=>{
  if(url.endsWith('/leads_raw')){assert(params.select.includes('extra'));return {data:[{id:'lead',ghlid:'client',nombre:'Histórico',facturacion_total:3475,cash_collected_total:3475,extra:{ghl_receipts_managed:true,ghl_opening_balance:{facturacion:1500,cash_collected:1500}}}]};}
  return {data:url.endsWith('/comprobantes')?[{id:'receipt',tipo:'Venta',estado:'Conciliado',facturacion:1975,cash_collected:1975}]:[]};
 };
 try{const c=await controller._test.fetchContactByGhlId('client');assert.equal(c.facturacionTotal,3475);assert.equal(c.cashCollectedTotal,3475);assert.equal(c.receiptTotals.saldo,0);assert.equal(c.comprobantes.length,1);assert.equal(c.historicalOpeningBalance.facturacion,1500);}finally{axios.get=get;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;}
});

test('enlace a carta de rumbo depende de la carta existente y no de la fecha de sesión',async()=>{
 const get=axios.get,oldUrl=process.env.SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 process.env.SUPABASE_URL='https://example.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='test';let hasCard=true;
 axios.get=async(url,{params})=>{
  if(url.endsWith('/csm_diagnosticos')){assert.equal(params.client_ghlid,'eq.client');assert.equal(params.select,'id');return{data:hasCard?[{id:'card'}]:[]};}
  return{data:url.endsWith('/csm')?[{ghlid:'client',nombre:'Cliente',f_diagnostico:hasCard?null:'2026-10-20'}]:[]};
 };
 try{assert.equal((await controller._test.fetchContactByGhlId('client')).diagnosticUrl,'/diagnostico/?ghl_id=client&vista=rumbo');hasCard=false;assert.equal((await controller._test.fetchContactByGhlId('client')).diagnosticUrl,null);}
 finally{axios.get=get;if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;}
});

test('alerta sólo con saldo pendiente y más de 45 días desde el último comprobante',()=>{
 const {collectionAlert}=require('../modules/metricasv2/services/comprobantes-contacto.service');
 const now=new Date('2026-10-29T12:00:00Z');
 assert.equal(collectionAlert([{f_acreditacion:'2026-09-14'}],100,now),null);
 assert.equal(collectionAlert([{f_acreditacion:'2026-09-13'}],100,now).days,46);
 assert.equal(collectionAlert([{f_acreditacion:'2026-09-01'},{fecha_creado:'2026-10-15'}],100,now),null);
 assert.equal(collectionAlert([{f_acreditacion:'2026-09-01'}],0,now),null);
 assert.equal(collectionAlert([{f_acreditacion:'2026-02-30'}],100,now),null);
 assert.equal(collectionAlert([],100,now),null);
});
