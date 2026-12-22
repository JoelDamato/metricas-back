const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),express=require('express');
const {validate,hideOn,isHidden}=require('../modules/payment-methods/validate');
const {createRouter}=require('../modules/payment-methods/router');
const access=require('../modules/auth/access');
const item={section:'own',name:'Banco Francés',rows:[{label:'Alias',value:'A.B.C'}],tags:['CHEQUES'],priority:false,status:'active'};
test('valida cuentas, links y dudas',()=>{
 assert.equal(validate('payment_item',item).name,'Banco Francés');
 assert.equal(validate('payment_item',{...item,section:'club'}).section,'club');
 assert.throws(()=>validate('payment_item',{...item,section:'x'}),/Tipo/);
 assert.throws(()=>validate('payment_item',{...item,status:'baja'}),/Fecha de baja/);
 assert.throws(()=>validate('payment_item',{...item,color:'rojo'}),/Color/);
 assert.throws(()=>validate('payment_item',{...item,pct:150}),/Porcentaje/);
 assert.equal(validate('payment_faq',{question:'¿Q?',answer:'R'}).answer,'R');
 assert.throws(()=>validate('payment_faq',{question:'',answer:'R'}),/Pregunta/);
 assert.throws(()=>validate('payment_x',{}),/no encontrada/);
});
test('la cuenta dada de baja se oculta a los 30 días',()=>{
 assert.equal(hideOn('2026-12-17'),'2027-01-16');
 const d={status:'baja',bajaDate:'2026-12-17'};
 assert.equal(isHidden(d,'2027-01-15'),false);assert.equal(isHidden(d,'2027-01-16'),true);
 assert.equal(isHidden({status:'active'},'2030-01-01'),false);
});
test('medios de pago: todos leen, solo administración edita, el closer no ve lo oculto',async()=>{
 const rows=[{id:'1',kind:'payment_item',archived:false,version:1,data:{...item,name:'Vieja',status:'baja',bajaDate:'2020-01-01'}},{id:'2',kind:'payment_item',archived:false,version:1,data:item},{id:'3',kind:'payment_item',archived:true,version:2,data:{...item,name:'Archivada'}}];
 const saved=[];const store={async list(){return rows;},async save(k,id,b){saved.push(id);return {id};}};
 let user;const app=express();app.use(express.json());app.use((req,res,next)=>{req.authUser=user;next();});app.use('/pm',createRouter(store));
 const server=http.createServer(app).listen(0);const base=`http://127.0.0.1:${server.address().port}/pm`;
 try{
  const get=async u=>{user=u;const r=await fetch(base+'/payment_item');return {status:r.status,body:await r.json()};};
  const closer={email:'closer@example.com',role:'comercial'},admin={email:'nadia.cavallini@gmail.com',role:'total'};
  let r=await get(closer);assert.equal(r.status,200);assert.equal(r.body.canEdit,false);assert.deepEqual(r.body.rows.map(x=>x.id),['2']);
  r=await get(admin);assert.equal(r.body.canEdit,true);assert.deepEqual(r.body.rows.map(x=>x.id).sort(),['1','2','3']);
  assert.equal(r.body.rows.find(x=>x.id==='1').data.hideOn,'2020-01-31');
  user=closer;let put=await fetch(base+'/payment_item/2',{method:'PUT',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(put.status,403);assert.equal(saved.length,0);
  user=admin;put=await fetch(base+'/payment_item/2',{method:'PUT',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(put.status,200);
  user=null;assert.equal((await fetch(base+'/payment_item')).status,401);
  user={email:'x@example.com',role:'otro'};assert.equal((await fetch(base+'/payment_item')).status,403);
  user=closer;assert.equal((await fetch(base+'/team')).status,404);
 }finally{server.close();}
});
test('la página es accesible para todos los roles con sesión',()=>{
 for(const role of ['total','comercial','csm'])assert.equal(access.canAccessPageForUser({email:'a@example.com',role},'medios-de-pago.html'),true,role);
 assert.equal(access.canAccessPageForUser(null,'medios-de-pago.html'),false);
});
