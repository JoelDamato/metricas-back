const {test}=require('node:test');const assert=require('node:assert/strict');
const model=require('../modules/commercial-objectives/model');
const api=require('../modules/commercial-objectives/router');
const access=require('../modules/auth/access');
const webinarLive=require('../modules/commercial-objectives/webinar-live');
const mockLive=t=>t.mock.method(webinarLive,'getSnapshot',async()=>({agendas:[],sales:[],crmAvailable:true,docTotals:null,bookingTotals:null,liveTotals:{source:'GoHighLevel'}}));
const row=(closer,a,c,s,b)=>({closer,total_aplica:a,total_efectuadas:c,total_ventas:s,facturacion_f_agenda:b});
test('embudo suma orígenes, unifica alias y pondera tasas y ticket del equipo',()=>{const result=model.aggregate([row('Carlos Tu',100,40,8,24000),row('Carlos Tu',20,10,4,16000),row('Pablo Butera Vie',10,8,2,6000),row('Sin closer',1000,1000,1000,1000000)]);assert.equal(result.actual.agendas,130);assert.equal(result.actual.calls,58);assert.equal(result.actual.sales,14);assert.equal(result.actual.billing,46000);assert.equal(result.actual.attendance,58/130*100);assert.equal(result.actual.closing,14/58*100);assert.equal(result.actual.ticket,46000/14);assert.equal(result.closers.length,2);});
test('sin registros no inventa tasas; datos faltantes no se convierten en cero',()=>{assert.equal(model.aggregate([]).actual.attendance,null);assert.equal(model.aggregate([]).actual.ticket,null);assert.throws(()=>model.aggregate([{closer:'Carlos Tu',total_aplica:1}]),/valor válido/);});
test('valida mes, cifras enteras y porcentajes',()=>{for(const m of ['2026-13','2026-00','../config','2026-1'])assert.throws(()=>model.monthKey(m));const data={agendas:170,calls:77,sales:19,billing:67000,attendance:45,closing:25};assert.deepEqual(model.validate(data),data);for(const invalid of [{sales:1.5},{calls:-1},{attendance:101},{billing:null},{closing:''}])assert.throws(()=>model.validate({...data,...invalid}));});
test('lectura hereda acceso de agendas y edición solo Mati/Leo',()=>{assert.equal(api.canEdit({email:'leonardoalaniz19@gmail.com'}),true);assert.equal(api.canEdit({email:'matirandazzo@gmail.com'}),true);assert.equal(api.canEdit({role:'total',email:'otro@test.com'}),false);assert.equal(api.canRead(null),false);assert.equal(api.canRead({role:'comercial',email:'persona@test.com'}),true);const restricted={role:'comercial',access_config:{useCustomAccess:true,allowedPages:['entrenamiento.html']}};assert.equal(access.canAccessPageForUser(restricted,'objetivos-comerciales.html'),false);});
test('persistencia conserva meses separados y no trata errores de permisos como ausencia',async()=>{const axios=require('axios');const get=axios.get,post=axios.post,store=new Map();axios.post=async(url,data)=>{store.set(url,structuredClone(data));return {data:{}};};axios.get=async(url)=>{if(!store.has(url))throw {response:{status:404}};return {data:store.get(url)};};try{const data={agendas:170,calls:77,sales:19,billing:67000,attendance:45,closing:25};await api.save('2026-11',data,{email:'leonardoalaniz19@gmail.com'});await api.save('2026-12',{...data,agendas:200},{email:'matirandazzo@gmail.com'});assert.equal((await api.read('2026-11')).agendas,170);assert.equal((await api.read('2026-12')).agendas,200);assert.equal(await api.read('2027-01'),null);axios.get=async()=>{throw {response:{status:403}};};await assert.rejects(api.read('2026-11'));}finally{axios.get=get;axios.post=post;}});
test('sesión incluye Objetivos comerciales cuando el acceso personalizado permite Agendas',()=>{const user={role:'comercial',email:'custom@example.com',access_config:{useCustomAccess:true,allowedPages:['mag-sistema-agendas.html']}};assert.equal(access.getUserPermissions(user).allowedPages.includes('objetivos-comerciales.html'),true);});
test('Evergreen y Lanzamiento son excluyentes y reconcilian con el total',()=>{const rows=[{...row('Carlos Tu',10,6,2,7000),origen:'VSL'},{...row('Carlos Tu',5,3,1,3500),origen:'Webinar'},{...row('Mauro Gaitan',2,1,0,0),origen:null}];const e=model.aggregate(model.channelRows(rows,'evergreen')).actual,l=model.aggregate(model.channelRows(rows,'lanzamiento')).actual,t=model.aggregate(rows).actual;for(const k of Object.keys(model.fields))assert.equal(e[k]+l[k],t[k]);assert.equal(l.agendas,5);assert.throws(()=>model.channelKey('../legacy'));assert.throws(()=>model.channelRows([row('Carlos Tu',1,1,1,1)],'evergreen'),/origen/);});
test('metas de ambos canales y meta anterior se conservan sin contaminarse',async()=>{const axios=require('axios'),get=axios.get,post=axios.post,store=new Map();axios.post=async(u,d)=>{store.set(u,structuredClone(d));return {data:{}};};axios.get=async u=>{if(!store.has(u))throw {response:{status:404}};return {data:store.get(u)};};try{const data={agendas:170,calls:77,sales:19,billing:67000,attendance:45,closing:25};const actor={email:'test'};await api.save('2026-11',data,actor);await api.save('2026-11',{...data,agendas:100},actor,'evergreen');await api.save('2026-11',{...data,agendas:70},actor,'lanzamiento');assert.equal((await api.read('2026-11')).agendas,170);assert.equal((await api.read('2026-11','evergreen')).agendas,100);assert.equal((await api.read('2026-11','lanzamiento')).agendas,70);assert.equal(await api.read('2026-12','lanzamiento'),null);}finally{axios.get=get;axios.post=post;}});
test('detalle de llamadas clasifica los estados sin exponer campos ajenos',()=>{const base={origen:'Webinar',closer:'Carlos Tu',nombre:'Ejemplo',fecha_agenda:'2026-11-01',agendo:'Agendo',aplica:'Aplica'};const list=model.leadDetails(['Efectuada','No show','Cancelado','Pendiente',''].map(llamada_meg=>({...base,llamada_meg})).concat({...base,aplica:'No aplica'}),'lanzamiento');assert.deepEqual(list.map(r=>r.status),['Asistió','Ausente','Cancelada','Pendiente','Pendiente','Sin clasificar']);assert.equal(model.leadDetails([base],'evergreen').length,0);});

test('acceso a Agendas sin leads_raw permite ver metas y bloquea el detalle de contactos', async t => {
  const axios = require('axios');
  const service = require('../modules/metricasv2/services/supabase.service');
  t.mock.method(axios, 'get', async () => { throw { response: { status: 404 } }; });
  const calls = [];
  t.mock.method(service, 'listAllRows', async resource => {
    calls.push(resource);
    return [];
  });
  const router = api.createRouter();
  function get(path, authUser) {
    const url = new URL(path, 'http://local');
    return new Promise((resolve, reject) => {
      const response = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { resolve({ status: this.statusCode, body }); }
      };
      router.handle({ method: 'GET', url: path, query: Object.fromEntries(url.searchParams), authUser }, response, reject);
    });
  }
  const restrictedUser = {
    role: 'comercial',
    access_config: { useCustomAccess: true, allowedPages: ['mag-sistema-agendas.html'] }
  };
  const summary = await get('/?month=2026-11', restrictedUser);
  assert.equal(summary.status, 200);
  assert.equal(summary.body.canViewLeads, false);
  assert.equal((await get('/leads?month=2026-11', restrictedUser)).status, 403);
  // El cuadro se calcula por agenda y venta (closer de la cita); el detalle de contactos sigue bloqueado.
  assert.deepEqual(calls.sort(), ['closer_webinar_leads', 'commercial_objectives_sales']);

  const authorizedUser = { role: 'comercial', email: 'comercial@example.com' };
  assert.equal((await get('/?month=2026-11', authorizedUser)).body.canViewLeads, true);
  assert.equal((await get('/leads?month=2026-11', authorizedUser)).status, 200);
  assert(calls.slice(-2).includes('closer_webinar_leads'));
});

test('lanzamientos ignoran el mes y validan su etiqueta y canal',()=>{
 assert.equal(model.scope({channel:'lanzamiento',webinar:'webinar-1',month:'2026-12'}).month,'2026-10');
 assert.equal(model.scope({channel:'lanzamiento',webinar:'webinar-2'}).month,'2026-11');
 assert.throws(()=>model.scope({channel:'evergreen',webinar:'webinar-2',month:'2026-11'}));
 assert.throws(()=>model.webinarKey('../webinar'));
});
test('metas de eventos se mantienen aisladas del acumulado mensual',async t=>{
 const axios=require('axios'),store=new Map();
 t.mock.method(axios,'post',async(u,d)=>{store.set(u,structuredClone(d));return {data:{}};});
 t.mock.method(axios,'get',async u=>{if(!store.has(u))throw {response:{status:404}};return {data:store.get(u)};});
 const data={agendas:48,calls:20,sales:5,billing:17500,attendance:40,closing:25},actor={email:'test'};
 await api.save('2026-11',data,actor,'lanzamiento');
 await api.save('2026-11',{...data,agendas:50},actor,'lanzamiento','webinar-2');
 await api.save('2026-10',{...data,agendas:70},actor,'lanzamiento','webinar-1');
 assert.equal((await api.read('2026-11','lanzamiento')).agendas,48);
 assert.equal((await api.read('2026-11','lanzamiento','webinar-2')).agendas,50);
 assert.equal((await api.read('2026-10','lanzamiento','webinar-1')).agendas,70);
});
test('resumen y detalle cuentan a cada persona una vez aunque tenga reservas en distintos meses',async t=>{
 mockLive(t);
 const axios=require('axios'),bookings=require('../modules/commercial-objectives/webinar-bookings');
 const calls=[];
 t.mock.method(axios,'get',async url=>{
  if(url.includes('/rpc/')){calls.push(url);return {data:{agendas:[],sales:[]}};}
  throw {response:{status:404}};
 });
 const booking={nombre:'Persona A',ghlid:'same-person',origen:'Webinar',closer:'Carlos Tu',aplica:'Aplica',agendo:'Agendo',llamada_meg:'Pendiente'};
 t.mock.method(bookings,'getSnapshot',async()=>({rows:[{...booking,id:'first',fecha_agenda:'2026-11-28'},{...booking,id:'second',fecha_agenda:'2026-12-02'}],verifiedAt:'2026-11-27T01:00Z'}));
 const router=api.createRouter();
 const get=path=>new Promise((resolve,reject)=>{const url=new URL(path,'http://local');router.handle({method:'GET',url:path,query:Object.fromEntries(url.searchParams),authUser:{role:'comercial',email:'test'}},{json:resolve},reject);});
 t.mock.method(bookings,'scopedRows',(legacy,rows)=>rows);
 const data=await get('/?channel=lanzamiento&webinar=webinar-1&month=2026-10');
 assert.equal(data.event.id,'webinar-1');
 const detail=await get('/leads?channel=lanzamiento&webinar=webinar-1');
 assert.equal(detail.leads.length,data.actual.agendas);
 assert.equal(calls.length,1);
});

test('Webinar 2 usa resultados actuales GHL y Actualizar fuerza la lectura; resumen y detalles coinciden',async t=>{
 const axios=require('axios'),calls=[],refreshes=[];
 t.mock.method(axios,'get',async url=>{calls.push(url);throw {response:{status:404}};});
 const base={id:'a',ghlid:'a',nombre:'Persona A',closer:'Carlos Tu',origen:'Webinar',fecha_agenda:'2026-11-27',fecha_llamada:'2026-11-27',agendo:'Agendo',aplica:'Aplica',llamada_meg:'Efectuada',call_result:'Efectuada'};
 const snapshot={agendas:[base,{...base,id:'b',ghlid:'b',llamada_meg:'Pendiente',call_result:'Sin resultado'}],sales:[{id:'a',ghlid:'a',cliente_format:'Persona A',responsable_venta:'Carlos Tu',origen:'Webinar',fecha_de_agendamiento:'2026-11-27',producto_format:'MEG',facturacion:3500}],crmAvailable:true,docTotals:null,bookingTotals:null,liveTotals:{source:'GoHighLevel',people:2,sold:1,club:0,missingAmounts:0,verifiedAt:'2026-12-08T15:00:00Z'}};
 t.mock.method(webinarLive,'getSnapshot',async options=>{refreshes.push(options);return structuredClone(snapshot);});
 const router=api.createRouter();
 const get=path=>new Promise((resolve,reject)=>{const url=new URL(path,'http://local');const res={statusCode:200,status(n){this.statusCode=n;return this;},json:resolve};router.handle({method:'GET',url:path,query:Object.fromEntries(url.searchParams),authUser:{role:'total',email:'test'}},res,reject);});
 const data=await get('/?channel=lanzamiento&webinar=webinar-2&refresh=1');
 assert.deepEqual([data.actual.agendas,data.actual.calls,data.actual.sales,data.actual.billing],[2,1,1,3500]);
 assert.deepEqual(data.liveTotals,snapshot.liveTotals);assert.equal(data.docTotals,null);assert.equal(refreshes[0].refresh,true);
 assert.equal((await get('/leads?channel=lanzamiento&webinar=webinar-2')).leads.length,2);
 for(const stage of ['agendas','calls','sales','billing']) {
  const detail=await get('/details?channel=lanzamiento&webinar=webinar-2&stage='+stage);
  assert.equal(detail.total,data.actual[stage]);
 }
 assert.equal(calls.filter(u=>u.includes('/rpc/')).length,0);
 t.mock.method(webinarLive,'getSnapshot',async()=>{throw Object.assign(Error('GHL no disponible'),{statusCode:503});});
 await assert.rejects(get('/?channel=lanzamiento&webinar=webinar-2&refresh=1'),{statusCode:503});
});

test('comparación Webinar 1 vs Webinar 2 usa las mismas cuentas que la tabla de Jota',()=>{
 const a=(llamada_meg,fecha_llamada='2026-10-29')=>({aplica:'Aplica',llamada_meg,fecha_llamada});
 const agendas=[...Array(12)].map(()=>a('Efectuada')).concat(a('No show'),a('Cancelado'),a('Pendiente','2026-10-30'),a('Pendiente','2026-12-02'),{...a('Efectuada'),aplica:'No aplica'});
 const sales=[{producto_format:'Meg 2.1',facturacion:3500},...[1,2,3].map(()=>({producto_format:'Costos Rentables',facturacion:1500}))];
 const c=model.launchComparison(agendas,sales,'2026-12-01');
 assert.deepEqual([c.agendas,c.calls,c.noShow,c.cancelled,c.pending,c.withoutResult,c.sales,c.billing],[16,12,1,1,1,1,4,8000]);
 assert.equal(Math.round(c.salesOverCalls),33);assert.equal(Math.round(c.lostOverResolved),14);
 assert.deepEqual(c.products,{'Meg 2.1':1,'Costos Rentables':3});
 const doc=model.launchComparison([{aplica:'Aplica',llamada_meg:'Pendiente',call_result:'Sin resultado',fecha_llamada:'2026-12-05'}],[],'2026-12-01');
 assert.equal(doc.withoutResult,1);
});

test('detalle de cada etapa conserva los predicados del embudo y el responsable de venta',()=>{
 const lead={id:'a',fecha_agenda:'2026-11-27',nombre:'Persona A',closer:'Carlos Tu',origen:'Webinar',aplica:'Aplica',agendo:'Agendo',llamada_meg:'Efectuada',ghlid:'contact-a'};
 const leads=[lead,{...lead,id:'b',llamada_meg:'Cancelado'},{...lead,id:'c',aplica:'No aplica'},{...lead,id:'d',closer:'Sin closer'}];
 assert.deepEqual(model.funnelDetails(leads,'lanzamiento','agendas').map(r=>r.id),['a','b']);
 assert.deepEqual(model.funnelDetails(leads,'lanzamiento','calls').map(r=>r.id),['a']);
 const sale={id:'sale-a',cliente_format:'Persona A',ghlid:'contact-a',origen:'Webinar',responsable_venta:'Pablo Butera Vie',creado_por:'Carlos Tu',facturacion:'3500',producto_format:'MEG',fecha_de_agendamiento:'2026-12-02',f_venta:'2026-12-03'};
 const details=model.funnelDetails([sale],'lanzamiento','billing');
 assert.equal(details[0].closer,'Pablo Butera');assert.equal(details[0].name,'Persona A');assert.equal(details[0].amount,3500);assert.equal(details[0].ghlid,'contact-a');
 assert.equal(model.funnelDetails([sale],'evergreen','sales').length,0);
 assert.throws(()=>model.stageKey('cash'));
});
test('detalle del embudo respeta permisos y consulta la selección completa',async t=>{
 mockLive(t);
 const axios=require('axios'),bookings=require('../modules/commercial-objectives/webinar-bookings'),calls=[];
 t.mock.method(axios,'get',async url=>{calls.push(url);return {data:{agendas:[],sales:[]}};});
 t.mock.method(bookings,'getSnapshot',async()=>({rows:[],verifiedAt:'2026-11-27T01:00Z'}));
 const router=api.createRouter();
 const get=(stage,authUser)=>new Promise((resolve,reject)=>{const path='/details?channel=lanzamiento&webinar=webinar-1&stage='+stage;const url=new URL(path,'http://local');const res={statusCode:200,status(n){this.statusCode=n;return this;},json(body){resolve({status:this.statusCode,body});}};router.handle({method:'GET',url:path,query:Object.fromEntries(url.searchParams),authUser},res,reject);});
 const restricted={role:'comercial',access_config:{useCustomAccess:true,allowedPages:['mag-sistema-agendas.html']}};
 assert.equal((await get('agendas',restricted)).status,403);
 assert.equal((await get('sales',restricted)).status,403);
 assert.equal(calls.length,0);
 const full={role:'total',email:'test'};
 for(const stage of ['agendas','calls','sales','billing'])assert.equal((await get(stage,full)).status,200);
 assert.equal(calls.length,1);
 assert.match(calls[0],/commercial_webinar_crm_read$/);
});

test('el CRM de lanzamientos espera tras un fallo y conserva las reservas verificadas', async t => {
  mockLive(t);
  const axios = require('axios');
  const bookings = require('../modules/commercial-objectives/webinar-bookings');
  let now = Date.now();
  let crmRequests = 0;
  let recovered = false;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(axios, 'get', async url => {
    if (!url.includes('/rpc/')) throw { response: { status: 404 } };
    crmRequests++;
    if (!recovered) throw new Error('timeout');
    return { data: { agendas: [], sales: [{
      origen: 'Webinar', responsable_venta: 'Carlos Tu', ghlid: 'contact-a',
      fecha_de_agendamiento: '2026-11-28T12:00:00-03:00', facturacion: 400
    }] } };
  });
  t.mock.method(bookings, 'getSnapshot', async () => ({
    verifiedAt: '2026-11-27T01:00:00Z',
    rows: [{
      id: 'booking-a', nombre: 'Persona A', ghlid: 'contact-a', origen: 'Webinar',
      closer: 'Carlos Tu', aplica: 'Aplica', agendo: 'Agendo',
      llamada_meg: 'Pendiente', fecha_agenda: '2026-11-28'
    }]
  }));

  const router = api.createRouter();
  function get(path) {
    const url = new URL(path, 'http://local');
    const authUser = { role: 'total', email: 'test' };
    const query = Object.fromEntries(url.searchParams);
    return new Promise((resolve, reject) => {
      router.handle({ method: 'GET', url: path, query, authUser }, { json: resolve }, reject);
    });
  }

  t.mock.method(bookings, 'scopedRows', (legacy, rows) => rows);
  t.mock.method(bookings, 'scopedSales', sales => sales);
  const webinar1 = '/?channel=lanzamiento&webinar=webinar-1';
  await assert.rejects(get(webinar1), { statusCode: 503 });
  // Webinar 2 consulta su propia fuente GHL, independiente de este RPC SQL.
  assert.equal((await get('/?channel=lanzamiento&webinar=webinar-2')).crmAvailable, true);

  now += 59_999;
  await assert.rejects(get(webinar1), { statusCode: 503 });
  assert.equal(crmRequests, 1);

  now++;
  recovered = true;
  const summary = await get(webinar1);
  assert.equal(summary.crmAvailable, true);
  assert.equal(summary.actual.agendas, 1);
  assert.equal(summary.actual.sales, 1);
  assert.equal(summary.actual.billing, 400);
  assert.equal((await get(webinar1)).actual.billing, 400);
  assert.equal(crmRequests, 2);
});

test('cohorte viva se excluye una sola vez de otros eventos desde25Nov y conserva sus citas anteriores',async t=>{
 const axios=require('axios'),bookings=require('../modules/commercial-objectives/webinar-bookings');
 const agenda=(id,ghlid,date,webinar_id)=>({id,ghlid,nombre:id,origen:'Webinar',closer:'Carlos Tu',fecha_agenda:date,fecha_llamada:date,agendo:'Agendo',aplica:'Aplica',llamada_meg:'Efectuada',webinar_id});
 const old=agenda('old-w1','baseline','2026-10-29','webinar-1'),unrelated=agenda('only-w1','other','2026-10-29','webinar-1');
 const added=agenda('new-w2','new-person','2026-12-08','unassigned');
 const existing=agenda('baseline-w2','baseline','2026-11-27','unassigned');
 const receipt=(id,ghlid,date,origin='Webinar')=>({id,ghlid,cliente_format:id,origen:origin,responsable_venta:'Carlos Tu',fecha_de_agendamiento:date,f_venta:date,producto_format:'MEG',facturacion:100});
 const raw={agendas:[old,unrelated,added,existing],sales:[receipt('sale-old','baseline','2026-10-29','WEBINAR 28/10'),receipt('sale-new','new-person','2026-12-08'),receipt('sale-base','baseline','2026-11-27')]};
 t.mock.method(axios,'get',async url=>{if(url.includes('/rpc/'))return {data:raw};throw {response:{status:404}};});
 t.mock.method(bookings,'getSnapshot',async()=>({rows:[],verifiedAt:'2026-12-08T15:00:00Z'}));
 t.mock.method(webinarLive,'getSnapshot',async()=>({agendas:[{...existing,call_result:'Efectuada'},{...added,call_result:'Efectuada'}],sales:[receipt('live-base','baseline','2026-11-27'),receipt('live-new','new-person','2026-12-08')],crmAvailable:true,docTotals:null,bookingTotals:null,liveTotals:{source:'GoHighLevel',people:2,sold:2,newPeople:1}}));
 const router=api.createRouter();
 const get=path=>new Promise((resolve,reject)=>{const url=new URL(path,'http://local');router.handle({method:'GET',url:path,query:Object.fromEntries(url.searchParams),authUser:{role:'total',email:'test'}},{json:resolve},reject);});
 const unassigned=await get('/?channel=lanzamiento&webinar=unassigned');
 assert.deepEqual([unassigned.actual.agendas,unassigned.actual.sales],[0,0]);
 const first=await get('/?channel=lanzamiento&webinar=webinar-1');
 assert.deepEqual([first.actual.agendas,first.actual.sales],[2,1]);
 const compared=await get('/comparison');
 assert.equal(compared.webinars[1].source,'ghl');assert.equal(compared.webinars[1].liveTotals.newPeople,1);
 assert.deepEqual(compared.webinars.map(w=>[w.agendas,w.sales]),[[2,1],[2,2]]);
});
test('closer de la cita: toma el usuario asignado en GoHighLevel el día de la llamada (SOL-261221-06)',()=>{
 const closers=require('../modules/commercial-objectives/appointment-closers');
 const index=closers.indexAppointments([
  {contactId:'lorena',assignedUserId:'G5OKD1JQ25SWgQ7LHVGn',startTime:'2026-12-07T10:30:00-03:00',appointmentStatus:'confirmed'},
  {contactId:'mavi',assignedUserId:'7YHYaj99YIpxO57MMp9e',startTime:'2026-12-15T09:00:00-03:00',appointmentStatus:'cancelled'},
  {contactId:'mavi',assignedUserId:'frEN6iKQRyUT96jM4uvw',startTime:'2026-12-15T11:00:00-03:00',appointmentStatus:'showed'},
  {contactId:'tarde',assignedUserId:'JbSkrxtUBLrKst8jFXSY',startTime:'2026-12-09T22:30:00-03:00',appointmentStatus:'noshow'},
  {contactId:'ajeno',assignedUserId:'usuario-no-closer',startTime:'2026-12-10T10:00:00-03:00'}
 ]);
 const rows=closers.applyIndex([
  {ghlid:'lorena',closer:'Carlos Tu',fecha_llamada:'2026-12-07'},
  {ghlid:'mavi',closer:'Walter Alegre',fecha_llamada:'2026-12-15'},
  {ghlid:'tarde',closer:'Carlos Tu',fecha_llamada:'2026-12-09'},
  {ghlid:'ajeno',closer:'Claudio Nicolini',fecha_llamada:'2026-12-10'},
  {ghlid:'lorena',closer:'Carlos Tu',fecha_llamada:'2026-12-20'},
  {ghlid:null,closer:'Mauro Gaitan',fecha_llamada:'2026-12-07'}
 ],index);
 assert.deepEqual(rows.map(r=>[r.closer,r.closer_origen,r.closer_campo]),[
  ['Claudio Nicolini','cita','Carlos Tu'],
  ['Carlos Tu','cita','Walter Alegre'],
  ['Patricia Conti','cita','Carlos Tu'],
  ['Claudio Nicolini','campo','Claudio Nicolini'],
  ['Carlos Tu','campo','Carlos Tu'],
  ['Mauro Gaitan','campo','Mauro Gaitan']
 ]);
 assert.deepEqual(closers.ranges('2026-01-01','2026-03-15').length,3);
});
test('ventas: sin responsable queda «Sin asignar», nunca quien cargó el comprobante',()=>{
 assert.equal(model.saleCloser({responsable_venta:'  ',creado_por:'Patricia Conti'}),'Sin asignar');
 assert.equal(model.saleCloser({responsable_venta:'Carlos Tu',creado_por:'Patricia Conti'}),'Carlos Tu');
});
