const express=require('express'),ledger=require('./service'),auth=require('../auth/service');
const commissions=require('../metricasv2/services/commissions.service');
const bonuses=require('./agenda-bonuses');
const monthlyClose=require('./monthly-close');
const pendingBonuses=require('./pending-bonuses');
const {commissionRecipients}=require('./recipients');
const administration=require('../administration/service');
// Datos bancarios desde la ficha de equipo. Sólo se devuelven a quien administra liquidaciones.
async function bankDetails(people,store=administration.createStore()){
 let legajos=[];try{legajos=(await store.list('team')).filter(r=>!r.archived);}catch(e){console.error('[settlements] ficha de equipo:',e.message);return {};}
 const out={};
 for(const p of people){
  const l=legajos.find(r=>String(r.data?.email||'').trim().toLowerCase()===p.email)||legajos.find(r=>norm(r.data?.name)&&[p.nombre,p.raw?.nombre].some(n=>norm(n)===norm(r.data.name)));
  if(l)out[p.email]={name:l.data.name||p.nombre||'',bankAccount:l.data.bankAccount||'',taxId:l.data.taxId||''};
 }
 return out;
}
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
async function users(dashboard,allUsers){return commissionRecipients(allUsers===undefined?await auth.listUsers():allUsers,dashboard).map(u=>({email:ledger.email(u),nombre:u.nombre,role:u.role,raw:u}));}
const personForName=bonuses.personForName;
async function bonusData(month,dashboard,all){
 const closure=month<'2026-11'?{status:'legacy',reviews:[]}:await monthlyClose.state(month);
 let awards=closure.awards||[];
 if(closure.status!=='closed'&&month<=monthlyClose.currentMonth()){
  const live=bonuses.calculate(month,await bonuses.loadInputs(month),all);
  awards=live.awards;closure.reviews=live.reviews;
 }
 const ready=['closed','legacy'].includes(closure.status);
 const rows=awards.map(row=>({...row,ready}));
 for(const r of dashboard.bonusCandidates||[]){
  const u=personForName(all,r.person);const amount=Number(r.bonusUsd||r.commissionAmount);
  if(u&&amount>0)rows.push({person_email:u.email,person_name:u.nombre||r.person,source_key:'agendas-setter:'+r.id,concept:r.sourceRule||'Bono por agendas',amount:Math.round(amount*100)/100,currency:r.bonusUsd?'USD':'ARS',ready:true});
 }
 return {closure:{status:closure.status,captured_at:closure.captured_at,closed_at:closure.closed_at,available_on:closure.available_on,reviews:closure.reviews},candidates:bonuses.withMovements(rows,dashboard.movementRows)};
}
async function candidates(month,dashboard,all){return(await bonusData(month,dashboard,all)).candidates;}
const router=express.Router();router.use((req,res,next)=>{res.set('Cache-Control','no-store');if(!req.authUser)return res.status(401).json({message:'Sesión requerida'});next();});
router.get('/agenda-bonuses',wrap(async(req,res)=>{
 const month=ledger.month(req.query.month);
 const [configuration,movementRows]=await Promise.all([commissions.getCommissionConfig(month),ledger.list(month)]);
 const dashboard={...configuration,movementRows,details:[],bonusCandidates:[]};
 const all=await users(dashboard),approve=ledger.canApprove(req.authUser);
 const data=await bonusData(month,dashboard,all),canReview=approve||ledger.email(req.authUser)==='leonardoalaniz19@gmail.com';
 const visible=r=>canReview||r.person_email===ledger.email(req.authUser);
 res.json({month,locked:dashboard.locked,canApprove:approve,closure:{...data.closure,reviews:data.closure.reviews.filter(visible)},candidates:data.candidates.filter(r=>!r.source_key.startsWith('agendas-setter:')&&visible(r))});
}));
router.get('/pending-bonuses',wrap(async(req,res)=>{
 if(!ledger.canApprove(req.authUser))return res.status(403).json({message:'Sólo Nadia o Mati revisan los bonos pendientes'});
 res.json(await pendingBonuses.list());
}));
router.get('/',wrap(async(req,res)=>{
 const month=ledger.month(req.query.month),manage=ledger.canManage(req.authUser),approve=ledger.canApprove(req.authUser);
 const [dashboard,allUsers,firstMonth]=await Promise.all([
  commissions.buildCommissionDashboard(month,{includeSourceRows:true}),
  auth.listUsers(),
  ledger.firstWithdrawalMonth(month,manage?null:ledger.email(req.authUser))
 ]);
 const all=await users(dashboard,allUsers);
 const selected=manage?all:all.filter(u=>u.email===ledger.email(req.authUser));
 const [balances,data,banks]=await Promise.all([
  ledger.openingBalances(month,selected,firstMonth,commissions.buildCommissionDashboard,commissions.buildUserCommercialArea),
  approve?bonusData(month,dashboard,all):{candidates:[],closure:null},
  manage?bankDetails(selected):{}
 ]);
 const rows=selected.map(u=>{const personal=commissions.buildUserCommercialArea(dashboard,u.raw);return {email:u.email,name:u.nombre,...(manage?{bank:banks[u.email]||null}:{}),...ledger.calculate(personal,dashboard.movementRows.filter(e=>e.person_email===u.email),balances[u.email])};});
 res.json({month,locked:dashboard.locked,canManage:manage,canApprove:approve,rows,...data});
}));
router.post('/',wrap(async(req,res)=>{
 if(!ledger.canManage(req.authUser))return res.status(403).json({message:'Sólo Nadia o Mati cargan movimientos manuales'});
 const b=req.body,month=ledger.month(b.month),dashboard=await commissions.buildCommissionDashboard(month),all=await users(dashboard),u=all.find(u=>u.email===String(b.email||'').trim().toLowerCase());
 const amount=Number(b.amount),tc=b.currency==='ARS'?1:Number(b.exchangeRate);
 if(!u||!['retiro','adelanto','bono'].includes(b.kind)||!['ARS','USD'].includes(b.currency)||!Number.isFinite(amount)||amount<=0||!Number.isFinite(tc)||tc<=0||!/^\d{4}-\d{2}-\d{2}$/.test(b.date||'')||!String(b.concept||'').trim()||String(b.concept).length>500)return res.status(400).json({message:'Completá persona, importe, moneda, TC, fecha y concepto válidos'});
 res.json(await ledger.write('create',req.authUser,{request_key:b.requestKey,month_key:month,person_email:u.email,person_name:u.nombre||u.email,kind:b.kind,...(b.kind==='bono'?{source_key:'manual:'+b.requestKey}:{}),amount,currency:b.currency,exchange_rate:tc,effective_date:b.date,concept:String(b.concept).trim()}));
}));
router.post('/approve',wrap(async(req,res)=>{
 if(!ledger.canApprove(req.authUser))return res.status(403).json({message:'Sólo Nadia o Mati aprueban bonos'});
 const b=req.body,month=ledger.month(b.month),dashboard=await commissions.buildCommissionDashboard(month),all=await users(dashboard);
 if(dashboard.locked)return res.status(409).json({message:'El mes está bloqueado'});
 const candidate=(await candidates(month,dashboard,all)).find(c=>c.person_email===b.email&&c.source_key===b.sourceKey);
 if(!candidate)return res.status(409).json({message:'No existe ese bono en el cierre mensual.'});
 if(!candidate.ready)return res.status(409).json({message:'El bono estará disponible al cerrar el mes. Sólo se aprueban importes del cierre guardado.'});
 if(Math.abs(Number(b.expectedAmount)-candidate.amount)>0.005||!Number.isFinite(Number(b.expectedAmount)))return res.status(409).json({message:'El importe del bono cambió. Actualizá y revisalo antes de aprobar.'});
 if(candidate.movement)return res.status(409).json({message:'Este bono ya fue registrado. Revisá su historial.'});
 const tc=candidate.currency==='ARS'?1:Number(b.exchangeRate);if(!(tc>0)||!Number.isFinite(tc))return res.status(400).json({message:'Indicá un tipo de cambio válido'});
 res.json(await ledger.write('create',req.authUser,{...candidate,movement:undefined,request_key:b.requestKey,month_key:month,kind:'bono',exchange_rate:tc,effective_date:new Date().toISOString().slice(0,10)}));
}));
router.post('/:id/void',wrap(async(req,res)=>{
 if(!ledger.canManage(req.authUser)&&!ledger.canApprove(req.authUser))return res.status(403).json({message:'Tu liquidación es de sólo lectura'});
 res.json(await ledger.write('void',req.authUser,{id:req.params.id,reason:req.body.reason}));}));
module.exports=router;
module.exports._test={users,candidates,personForName,bankDetails};
