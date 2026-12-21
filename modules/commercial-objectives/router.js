const express=require('express');
const axios=require('axios');
const env=require('../metricasv2/config/env');
const service=require('../metricasv2/services/supabase.service');
const access=require('../auth/access');
const model=require('./model');
const bookings=require('./webinar-bookings');
const webinarDoc=require('./webinar-doc');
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

  return async function readEventFunnel(webinar, requireCrm=false) {
    if (webinar===webinarDoc.WEBINAR) {
      return {agendas:webinarDoc.agendas(),sales:webinarDoc.sales(),crmAvailable:true,bookingTotals:null,docTotals:webinarDoc.totals()};
    }
    const crmPromise=readEventCrm();
    const crmRead=webinar===bookings.WEBINAR&&!requireCrm
      ? optionalRead(crmPromise,4000) : crmPromise;
    const [crm,snapshot]=await Promise.all([crmRead,bookings.getSnapshot()]);
    const scoped=bookings.scopedRows(crm?.agendas || [],snapshot.rows,webinar)
      .filter(row=>!webinarDoc.inDoc(row.ghlid,row.fecha_llamada || row.fecha_agenda));
    // Webinar 2 ya sale de las reservas del calendario; el resto toma el closer de la cita.
    const assigned=webinar===bookings.WEBINAR
      ? {rows:scoped.map(row=>({...row,closer_origen:'cita'})),appointmentsAvailable:true}
      : await appointmentClosers.withAppointmentClosers(scoped);
    return {
      agendas:assigned.rows,appointmentsAvailable:assigned.appointmentsAvailable,
      sales:bookings.scopedSales(crm?.sales || [],crm?.agendas || [],snapshot.rows,webinar)
        .filter(row=>!webinarDoc.inDoc(row.ghlid,row.fecha_de_agendamiento)),
      crmAvailable:Boolean(crm),
      bookingTotals:webinar===bookings.WEBINAR
        ? {confirmed_at_cutoff:bookings.LIVE_CUTOFF.confirmed,
          reservation_count:snapshot.rows.filter(row=>row.aplica==='Aplica').length,verified_at:snapshot.verifiedAt} : null
    };
  };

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
    const sale=stage==='sales'||stage==='billing';
    if(!(sale?canViewSales(req.authUser):canViewLeads(req.authUser)))
      return res.status(403).json({ok:false,message:'Sin permiso para ver este detalle.'});
    const {month,channel,webinar,event}=model.scope(req.query);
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
});router.get('/comparison',async(req,res,next)=>{try{
  if(!canViewLeads(req.authUser))return res.status(403).json({ok:false,message:'Sin permiso para ver el detalle de agendas.'});
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date());
  const ids=['webinar-1',webinarDoc.WEBINAR];
  const funnels=await Promise.all(ids.map(id=>readEventFunnel(id,true)));
  res.json({ok:true,webinars:ids.map((id,i)=>({id,label:model.WEBINARS.find(w=>w.id===id).label,
    source:id===webinarDoc.WEBINAR?'doc':'crm',docTotals:funnels[i].docTotals||null,
    ...model.launchComparison(model.channelRows(funnels[i].agendas,'lanzamiento'),model.channelRows(funnels[i].sales,'lanzamiento'),today)})),
    consultedAt:new Date().toISOString()});
}catch(e){next(e);}});router.get('/history',async(req,res,next)=>{try{const channel=model.channelKey(req.query.channel);if(model.webinarKey(req.query.webinar)!=='all')throw Object.assign(new Error('La comparación mensual corresponde al acumulado, no a un lanzamiento.'),{statusCode:400});const year=Number(req.query.year);model.monthKey(`${year}-01`);const funnel=await periodFunnel(`${year}-01-01`,`${year}-12-31`);const inMonth=(rows,field,month)=>rows.filter(r=>String(r[field]||'').slice(0,7)===month);const months=await Promise.all(Array.from({length:12},async(_,i)=>{const month=`${year}-${String(i+1).padStart(2,'0')}`;return {month,target:await read(month,channel),...model.aggregate(model.channelRows(eventSummary({agendas:inMonth(funnel.agendas,'fecha_agenda',month),sales:inMonth(funnel.sales,'fecha_de_agendamiento',month)}),channel))};}));res.json({ok:true,months,appointmentClosers:funnel.appointmentsAvailable!==false});}catch(e){next(e);}});router.get('/',async(req,res,next)=>{try{
  const {channel,month,webinar,event}=model.scope(req.query);
  // Total tiene metas mensuales propias; nunca hereda metas de otro canal o evento.
  const targetRead=webinar==='unassigned'?null:read(month,channel,webinar);
  const [target,eventFunnel]=await Promise.all([
    webinar===bookings.WEBINAR?optionalRead(targetRead,4000):targetRead,
    event?readEventFunnel(webinar):monthFunnel(month)
  ]);
  const result=model.aggregate(model.channelRows(eventSummary(eventFunnel),channel));
  const crmAvailable=eventFunnel.crmAvailable!==false;
  if(!crmAvailable) {
    for(const item of [result.actual,...result.closers]){
      Object.assign(item,{sales:null,billing:null,closing:null,ticket:null});
    }
  }
  res.json({ok:true,month,channel,webinar,event,webinars:model.WEBINARS,target,bookingTotals:eventFunnel.bookingTotals || null,docTotals:eventFunnel.docTotals || null,crmAvailable,appointmentClosers:eventFunnel.appointmentsAvailable!==false,
    legacyTarget:event||channel==='total'?null:target||await read(month,channel==='evergreen'?'lanzamiento':'evergreen')?null:await read(month),
    ...result,
    canEdit:crmAvailable&&canEdit(req.authUser)&&webinar!=='unassigned',canViewLeads:canViewLeads(req.authUser),
    canViewStages:{agendas:canViewLeads(req.authUser),calls:canViewLeads(req.authUser),sales:crmAvailable&&canViewSales(req.authUser),billing:crmAvailable&&canViewSales(req.authUser)},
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
