const {test}=require('node:test'),assert=require('node:assert/strict'),access=require('../modules/auth/access'),{canRead}=require('../modules/training/router');
test('Capacitaciones y guion para todos los usuarios; DISC privado sólo Leo/Mati',()=>{
 for(const user of [{email:'matirandazzo@gmail.com',role:'total'},{email:'leonardoalaniz19@gmail.com',role:'comercial'},{email:'walteralegre56@gmail.com',role:'comercial'},{email:'iascinahuel@gmail.com',role:'comercial'},{email:'valecalmet@gmail.com',role:'csm'},{email:'sofiangallardod@gmail.com',role:'csm'},{email:'juanma@romsconsultora.com',role:'comercial'},{email:'nadia.cavallini@gmail.com',role:'total'}]){
  const permissions=access.getUserPermissions(user);
  for(const page of ['entrenamiento.html','guion-meg.html']){assert.equal(access.canAccessPageForUser(user,page),true,user.email);if(permissions.allowedPages)assert(permissions.allowedPages.includes(page),user.email+' '+page);}
  const review=['matirandazzo@gmail.com','leonardoalaniz19@gmail.com'].includes(user.email);assert.equal(access.canAccessPageForUser(user,'entrenamiento-disc.html'),review);assert.equal(permissions.canReviewDisc,review);assert.equal(canRead(user),review);
 }
 for(const page of ['entrenamiento.html','guion-meg.html','entrenamiento-disc.html'])assert.equal(access.canAccessPageForUser(null,page),false);
});

test('el entrenamiento permanece para todos, incluso con listas de acceso personalizadas incompletas',()=>{
 for(const role of ['total','comercial','csm']){
  for(const allowedPages of [[],['grabaciones.html'],['area-comercial.html']]){
   const user={email:'custom@example.com',role,access_config:{useCustomAccess:true,homePath:'/views/entrenamiento.html',allowedPages}};
   const permissions=access.getUserPermissions(user);
   for(const page of ['entrenamiento.html','guion-meg.html','evaluacion-meg.html']){
    assert.equal(access.canAccessPageForUser(user,page),true);
    assert(permissions.allowedPages.includes(page));
   }
   assert.equal(access.canAccessPageForUser(user,'evaluacion-meg-respuestas.html'),false);
   assert.equal(access.canAccessPageForUser(user,'entrenamiento-disc.html'),false);
  }
 }
});

test('el perfil closer conserva entrenamiento y no accede a administración',()=>{
 for(const email of ['closer@example.com','ignacioirusta85@gmail.com']){
  const user={email,role:'comercial',access_config:{useCustomAccess:false,restrictedCommercial:true}};
  assert.equal(access.isTrainingOnlyUser(user),false);
  for(const page of ['dashboard.html','agendas-detalle-closer.html','carga-comprobantes.html','area-comercial.html','entrenamiento.html','guion-meg.html','grabaciones.html'])assert(access.canAccessPageForUser(user,page),page);
  for(const page of ['administracion.html','admin-usuarios.html','comisiones.html','marketing.html'])assert.equal(access.canAccessPageForUser(user,page),false,page);
  assert(access.canAccessFeatureForUser(user,'commercial_area',{method:'GET'}));
 }
});
