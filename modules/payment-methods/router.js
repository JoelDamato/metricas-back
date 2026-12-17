const express=require('express');
const {canAccessAdministrationForUser}=require('../auth/access');
const {createStore}=require('../administration/service');
const {hideOn,isHidden}=require('./validate');
const KINDS=['payment_item','payment_faq','payment_notice'];
const todayAR=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date());
function createRouter(store=createStore()) {
  const router=express.Router();
  router.use((req,res,next)=>{res.set('Cache-Control','no-store');if(!req.authUser)return res.status(401).json({ok:false,message:'Sesión requerida'});if(!['total','comercial','csm'].includes(req.authUser.role))return res.status(403).json({ok:false,message:'Sin permiso para Medios de pago'});next();});
  router.param('kind',(req,res,next,kind)=>KINDS.includes(kind)?next():res.status(404).json({ok:false,message:'Sección no encontrada'}));
  router.get('/:kind',async(req,res,next)=>{try{
    const canEdit=canAccessAdministrationForUser(req.authUser),today=todayAR();
    let rows=await store.list(req.params.kind);
    if(!canEdit)rows=rows.filter(r=>!r.archived&&!(req.params.kind==='payment_item'&&isHidden(r.data,today)));
    rows=rows.map(r=>req.params.kind==='payment_item'&&r.data.status==='baja'?{...r,data:{...r.data,hideOn:hideOn(r.data.bajaDate)}}:r);
    res.json({ok:true,canEdit,rows});
  }catch(e){next(e);}});
  router.put('/:kind/:id',async(req,res,next)=>{try{
    if(!canAccessAdministrationForUser(req.authUser))return res.status(403).json({ok:false,message:'Solo administración puede editar'});
    res.json({ok:true,row:await store.save(req.params.kind,req.params.id,req.body,req.authUser)});
  }catch(e){next(e);}});
  return router;
}
module.exports={createRouter};
