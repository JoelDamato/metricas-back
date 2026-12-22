const express=require('express');
const axios=require('axios');
const env=require('../metricasv2/config/env');
const service=require('../metricasv2/services/supabase.service');
const access=require('../auth/access');
const model=require('./model');
const bookings=require('./webinar-bookings');
const webinarDoc=require('./webinar-doc');
const webinarLive=require('./webinar-live');
const cash=require('./cash-collected');
const appointmentClosers=require('./appointment-closers');
const CRM_CACHE_MS = 30_000;
const CRM_RETRY_COOLDOWN_MS = 60_000;

function crmUnavailable() {
  return Object.assign(new Error('El CRM de lanzamientos no está disponible. Volvé a intentarlo en un minuto.'), {
    statusCode: 503
  });
}

function createEventFunnelReader() {
  let crmCache;
  let crmRequest;
  let crmRetryAt = 0;
  const readReceipts = cash.createReceiptReader();
  const readCohortSales = cash.createCohortSalesReader();

  async function cashDetails(sales, agendas, bookingRows, webinar, cohortRows, refresh) {
    const receipts = await readReceipts(sales, {refresh});
    return cash.details(receipts, sales, agendas, bookingRows, webinar, new Date(), cohortRows);
  }

  async function readEventCrm() {
    const now = Date.now();
    if (crmCache && now - crmCache.fetchedAt < CRM_CACHE_MS) return crmCache.records;
    if (now < crmRetryAt) throw crmUnavailable();
    if (crmRequest) return crmRequest;

    crmRequest = axios.get(env.supabaseUrl + '/rest/v1/rpc/commercial_webinar_crm_read', {
      headers: headers(), timeout: 33000
    }).then(({ data }) => {
      if (!Array.isArray(data?.agendas) || !Array.isArray(data?.sales)) {
        throw new Error('La consulta del CRM devolvió datos incompletos.');
      }
      crmCache = { records: data, fetchedAt: Date.now() };
      return data;
    }).catch(() => {
      crmRetryAt = Date.now() + CRM_RETRY_COOLDOWN_MS;
      throw crmUnavailable();
    }).finally(() => {
      crmRequest = null;
    });
    return crmRequest;
  }

  async function liveSales() {
    return (await optionalRead(readEventCrm(), 4000))?.sales || null;
  }

  readEventFunnel.liveSales = liveSales;
  return readEventFunnel;

  async function readEventFunnel(webinar, requireCrm=false, {refresh=false,includeCash=false}={}) {
    if (webinar===webinarDoc.WEBINAR) {
      const current = await webinarLive.getSnapshot({refresh});
      if (!includeCash) return current;
      // Live GHL sales are person summaries, so cash independently reads the
      // real sale IDs. A cash outage must not erase the current live funnel.
      const pendingCash = readCohortSales(current.agendas, {refresh}).then(sales =>
        cashDetails(sales, current.agendas, current.agendas, webinar, current.agendas, refresh));
      return {...current, cashDetails: requireCrm ? await pendingCash : await optionalRead(pendingCash, 4000)};
    }
    const [crm,snapshot,currentWebinar2]=await Promise.all([
      readEventCrm(),bookings.getSnapshot(),webinarLive.getSnapshot({refresh})
    ]);
    // The verified cohort belongs to Webinar 2 once, including new explicitly
    // attributed people. Earlier appointments of the same person remain intact.
    const cohort=new Set(currentWebinar2.agendas.map(row=>row.ghlid));
    const inCurrentCohort=(ghlid,date)=>cohort.has(ghlid)&&String(date||'').slice(0,10)>='2026-11-25';
    const pendingCash = includeCash
      ? cashDetails(crm.sales, crm.agendas, snapshot.rows, webinar, currentWebinar2.agendas, refresh) : null;
    const scoped=bookings.scopedRows(crm.agendas,snapshot.rows,webinar)
      .filter(row=>!inCurrentCohort(row.ghlid,row.fecha_llamada || row.fecha_agenda));
    // Closer = usuario asignado a la cita del día de la llamada (SOL-261221-06).
    const assigned=await appointmentClosers.withAppointmentClosers(scoped);
    return {
      agendas:assigned.rows,appointmentsAvailable:assigned.appointmentsAvailable,
      sales:bookings.scopedSales(crm.sales,crm.agendas,snapshot.rows,webinar)
        .filter(row=>!inCurrentCohort(row.ghlid,row.fecha_de_agendamiento)),
      crmAvailable:true,bookingTotals:null,docTotals:null,liveTotals:null,
      ...(includeCash ? {cashDetails: requireCrm ? await pendingCash : await optionalRead(pendingCash, 4000)} : {})
    };
  }

}

function optionalRead(promise, timeout) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).catch(()=>null),
    new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeout);})
  ]).finally(()=>clearTimeout(timer));
}

function eventSummary({sales,agendas}) {
  return agendas.map(row=>({
    origen:row.origen, closer:row.closer,
    total_aplica:Number(row.aplica==='Aplica'),
    total_efectuadas:Number(row.aplica==='Aplica' && row.agendo==='Agendo' && row.llamada_meg==='Efectuada'),
    total_ventas:0, facturacion_f_agenda:0
  })).concat(sales.map(row=>({
    origen:row.origen,closer:model.saleCloser(row),
    total_aplica:0,total_efectuadas:0,total_ventas:1,facturacion_f_agenda:row.facturacion ?? 0
  })));
}
const editors=new Set(['matirandazzo@gmail.com','leonardoalaniz19@gmail.com']);
const canEdit=user=>editors.has(String(user?.email||'').trim().toLowerCase());
const canRead=user=>Boolean(user)&&access.canAccessPageForUser(user,'objetivos-comerciales.html');
const canViewSales = user => access.canAccessResourceForUser(user, 'comprobantes');
const canViewLeads = user => access.canAccessResourceForUser(user, 'leads_raw');
function url(month,channel,webinar='all'){if(model.webinarKey(webinar)!=='all')return `${env.supabaseUrl}/storage/v1/object/${env.reportesPersonalesDataBucket}/config/commercial-objectives/events/${webinar}.json`;return `${env.supabaseUrl}/storage/v1/object/${env.reportesPersonalesDataBucket}/config/commercial-objectives/${channel?model.channelKey(channel)+'/':''}${model.monthKey(month)}.json`;}
function headers(){return {apikey:env.supabaseKey,Authorization:`Bearer ${env.supabaseKey}`};}
async function read(month,channel,webinar='all'){try{const {data}=await axios.get(url(month,channel,webinar),{headers:headers(),timeout:15000});if(!data||data.month!==month||(channel&&data.channel!==channel)||(webinar!=='all'&&data.webinar!==webinar))throw new Error('El objetivo guardado no corresponde al mes solicitado.');return {...data,...model.validate(data)};}catch(e){const d=e.response?.data;if(e.response?.status===404 || (e.response?.status===400 && /object not found/i.test(String(d?.message||d?.error||''))))return null;throw e;}}
async function save(month,input,user,channel,webinar='all'){model.webinarKey(webinar);const row={month,...(webinar!=='all'?{webinar}:{}),...(channel?{channel:model.channelKey(channel)}:{}),...model.validate(input),updatedAt:new Date().toISOString(),updatedBy:user.email};await axios.post(url(month,channel,webinar),row,{headers:{...headers(),'Content-Type':'application/json','x-upsert':'true','cache-control':'0'},timeout:15000});return row;}
// Cuadro mensual calculado por agenda y por venta (mismo criterio que agenda_detalle_por_origen_closer,
// verificado igual para 2026-10/11/12), para poder usar el closer asignado a la cita.
async function monthFunnel(month){
  const [year,m]=month.split('-').map(Number);
  return periodFunnel(month+'-01',month+'-'+new Date(Date.UTC(year,m,0)).getUTCDate());
}
async function periodFunnel(from,to){
  const range={from,to,limit:1000};
  const [leads,sales]=await Promise.all([
    service.listAllRows('closer_webinar_leads',{...range,dateField:'fecha_agenda',orderBy:'fecha_agenda',orderDir:'asc',
      select:'id,nombre,ghlid,origen,closer,fecha_agenda,fecha_llamada,llamada_meg,aplica,agendo'}),
    service.listAllRows('commercial_objectives_sales',{...range,dateField:'fecha_de_agendamiento',orderBy:'fecha_de_agendamiento',orderDir:'asc',
      select:'id,cliente_format,ghlid,origen,responsable_venta,creado_por,fecha_de_agendamiento,f_venta,producto_format,facturacion'})
  ]);
  const assigned=await appointmentClosers.withAppointmentClosers(leads);
  return {agendas:assigned.rows,sales,appointmentsAvailable:assigned.appointmentsAvailable};
}
function createRouter(){const router=express.Router();const readEventFunnel=createEventFunnelReader();router.use((req,res,next)=>{if(!req.authUser)return res.status(401).json({ok:false,message:'Sesión requerida'});if(!canRead(req.authUser))return res.status(403).json({ok:false,message:'Sin permiso para Objetivos comerciales'});next();});router.get('/details', async(req,res,next)=>{
  try {
    const stage=model.stageKey(req.query.stage);
    const isCash=stage==='cashCollected';
    const sale=stage==='sales'||stage==='billing'||isCash;
    if(!(sale?canViewSales(req.authUser):canViewLeads(req.authUser)))
      return res.status(403).json({ok:false,message:'Sin permiso para ver este detalle.'});
    const {month,channel,webinar,event}=model.scope(req.query);
    if(isCash) {
      if(!event)throw Object.assign(new Error('Elegí un lanzamiento para consultar sus cobros.'),{statusCode:400});
      const details=(await readEventFunnel(webinar,true,{includeCash:true,refresh:req.query.refresh==='1'})).cashDetails;
      return res.json({ok:true,stage,details,count:details.length,
        total:cash.roundTotal(details.reduce((sum,row)=>sum+row.amount,0))});
    }
    const funnel=event?await readEventFunnel(webinar,sale):await monthFunnel(month);
    const records=funnel[sale?'sales':'agendas'];
    const details=model.funnelDetails(records,channel,stage);
    res.json({ok:true,stage,details,count:details.length,appointmentClosers:funnel.appointmentsAvailable!==false,
      total:stage==='billing'?details.reduce((sum,r)=>sum+r.amount,0):details.length});
  } catch(e){next(e);}
});router.get('/leads', async (req, res, next) => {
  if (!canViewLeads(req.authUser)) {
    return res.status(403).json({ ok: false, message: 'Sin permiso para ver el detalle de leads' });
  }
  try {
    const {month,channel,webinar,event} = model.scope(req.query);
    const funnel = event ? await readEventFunnel(webinar) : await monthFunnel(month);
    res.json({ ok: true, leads: model.leadDetails(funnel.agendas, channel), appointmentClosers: funnel.appointmentsAvailable !== false });
  } catch (error) {
    next(error);
  }
});router.get('/webinar-agendas',async(req,res,next)=>{try{
  if(!canViewLeads(req.authUser))return res.status(403).json({ok:false,message:'Sin permiso para ver el detalle de agendas.'});
  const live=await readEventFunnel.liveSales();
  const rows=webinarDoc.agendaTable(live).sort((a,b)=>String(a.inicio).localeCompare(String(b.inicio)));
  res.json({ok:true,label:model.WEBINARS.find(w=>w.id===webinarDoc.WEBINAR).label,cutoff:webinarDoc.doc.corte,
    liveSales:Boolean(live),rows,consultedAt:new Date().toISOString()});
}catch(e){next(e);}});router.get('/comparison',async(req,res,next)=>{try{
  if(!canViewLeads(req.authUser))return res.status(403).json({ok:false,message:'Sin permiso para ver el detalle de agendas.'});
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date());
  const ids=['webinar-1',webinarDoc.WEBINAR];
  const funnels=await Promise.all(ids.map(id=>readEventFunnel(id,true,{refresh:req.query.refresh==='1'})));
  res.json({ok:true,webinars:ids.map((id,i)=>({id,label:model.WEBINARS.find(w=>w.id===id).label,
    source:id===webinarDoc.WEBINAR?'ghl':'crm',docTotals:funnels[i].docTotals||null,liveTotals:funnels[i].liveTotals||null,
    ...model.launchComparison(model.channelRows(funnels[i].agendas,'lanzamiento'),model.channelRows(funnels[i].sales,'lanzamiento'),today)})),
    consultedAt:new Date().toISOString()});
}catch(e){next(e);}});router.get('/closer-report',async(req,res,next)=>{try{
  if(!canViewLeads(req.authUser)||!canViewSales(req.authUser))return res.status(403).json({ok:false,message:'Sin permiso para ver este reporte.'});
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date());
  const data=await require('./closer-report-data').load({from:String(req.query.from||''),to:String(req.query.to||''),today});
  res.json({ok:true,...data,consultedAt:new Date().toISOString()});
}catch(e){next(e);}});router.get('/history',async(req,res,next)=>{try{const channel=model.channelKey(req.query.channel);if(model.webinarKey(req.query.webinar)!=='all')throw Object.assign(new Error('La comparación mensual corresponde al acumulado, no a un lanzamiento.'),{statusCode:400});const year=Number(req.query.year);model.monthKey(`${year}-01`);const funnel=await periodFunnel(`${year}-01-01`,`${year}-12-31`);const inMonth=(rows,field,month)=>rows.filter(r=>String(r[field]||'').slice(0,7)===month);const months=await Promise.all(Array.from({length:12},async(_,i)=>{const month=`${year}-${String(i+1).padStart(2,'0')}`;return {month,target:await read(month,channel),...model.aggregate(model.channelRows(eventSummary({agendas:inMonth(funnel.agendas,'fecha_agenda',month),sales:inMonth(funnel.sales,'fecha_de_agendamiento',month)}),channel))};}));res.json({ok:true,months,appointmentClosers:funnel.appointmentsAvailable!==false});}catch(e){next(e);}});router.get('/',async(req,res,next)=>{try{
  const {channel,month,webinar,event}=model.scope(req.query);
  // Total tiene metas mensuales propias; nunca hereda metas de otro canal o evento.
  const targetRead=webinar==='unassigned'?null:read(month,channel,webinar);
  const [target,eventFunnel]=await Promise.all([
    webinar===bookings.WEBINAR?optionalRead(targetRead,4000):targetRead,
    event?readEventFunnel(webinar,false,{refresh:req.query.refresh==='1',includeCash:true}):monthFunnel(month)
  ]);
  const result=model.aggregate(model.channelRows(eventSummary(eventFunnel),channel));
  if(event)cash.addSummary(result,eventFunnel.cashDetails);
  const crmAvailable=eventFunnel.crmAvailable!==false;
  if(!crmAvailable) {
    for(const item of [result.actual,...result.closers]){
      Object.assign(item,{sales:null,billing:null,closing:null,ticket:null});
    }
  }
  res.json({ok:true,month,channel,webinar,event,webinars:model.WEBINARS,target,bookingTotals:eventFunnel.bookingTotals || null,docTotals:eventFunnel.docTotals || null,liveTotals:eventFunnel.liveTotals || null,crmAvailable,appointmentClosers:eventFunnel.appointmentsAvailable!==false,
    ...(event ? {cashAvailable:Array.isArray(eventFunnel.cashDetails)} : {}),
    legacyTarget:event||channel==='total'?null:target||await read(month,channel==='evergreen'?'lanzamiento':'evergreen')?null:await read(month),
    ...result,
    canEdit:crmAvailable&&canEdit(req.authUser)&&webinar!=='unassigned',canViewLeads:canViewLeads(req.authUser),
    canViewStages:{agendas:canViewLeads(req.authUser),calls:canViewLeads(req.authUser),sales:crmAvailable&&canViewSales(req.authUser),billing:crmAvailable&&canViewSales(req.authUser),
      ...(event ? {cashCollected:Array.isArray(eventFunnel.cashDetails)&&canViewSales(req.authUser)} : {})},
    team:model.TEAM,consultedAt:new Date().toISOString()});
}catch(e){next(e);}});
router.post('/',async(req,res,next)=>{try{
  if(!canEdit(req.authUser))return res.status(403).json({ok:false,message:'Solo Mati y Leo pueden editar objetivos.'});
  const {month,channel,webinar}=model.scope(req.body||{});
  if(webinar==='unassigned')return res.status(400).json({ok:false,message:'Elegí un webinar identificado para guardar objetivos.'});
  const target=await save(month,req.body,req.authUser,channel,webinar);
  res.json({ok:true,target});
}catch(e){next(e);}});return router;}
module.exports={createRouter,read,save,canRead,canEdit};
