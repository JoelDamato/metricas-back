const {test} = require('node:test');
const assert = require('node:assert/strict');
const access = require('../modules/auth/access');
const auth = require('../modules/auth/service');
const {metricasApiGuard, metricasPageGuard} = require('../modules/auth/middleware');

const student = {
  id: 101, email: 'student@example.com', role: 'comercial',
  access_config: {useCustomAccess: true, homePath: '/views/entrenamiento.html',
    allowedPages: ['entrenamiento.html', 'guion-meg.html', 'grabaciones.html'], allowedResources: []}
};

test('MEG hereda el campus para cuentas de capacitación sin habilitar respuestas privadas', () => {
  for (const user of [student, {email:'persona@example.com',role:'comercial'}, {email:'nadia.cavallini@gmail.com',role:'total'}, {email:'valecalmet@gmail.com',role:'csm'}]) {
    assert.equal(access.canAccessPageForUser(user, 'evaluacion-meg.html'), true);
    assert.equal(access.canAccessPageForUser(user, 'evaluacion-meg-respuestas.html'), false);
    const permissions = access.getUserPermissions(user);
    assert.equal(permissions.canReviewMeg, false);
    if (permissions.allowedPages) {
      assert.ok(permissions.allowedPages.includes('evaluacion-meg.html'));
      assert.ok(!permissions.allowedPages.includes('evaluacion-meg-respuestas.html'));
    }
  }
  assert.equal(access.canAccessPageForUser(null, 'evaluacion-meg.html'), false);
  assert.equal(access.canAccessPageForUser(null, 'evaluacion-meg-respuestas.html'), false);
  const recordingsOnly = {...student,access_config:{...student.access_config,allowedPages:['grabaciones.html']}};
  assert.equal(access.canAccessPageForUser(recordingsOnly, 'evaluacion-meg.html'), true);
});

test('sólo las cuentas de Leo y Mati reciben página y permiso de revisión MEG', () => {
  for (const email of ['leonardoalaniz19@gmail.com', 'matirandazzo@gmail.com']) {
    const user = {email,role:'comercial'};
    assert.equal(access.canAccessPageForUser(user, 'evaluacion-meg-respuestas.html'), true);
    assert.equal(access.getUserPermissions(user).canReviewMeg, true);
  }
  for (const email of ['otra@example.com','matirandazzo@gmail.com.evil','leonardoalaniz19+alias@gmail.com']) {
    assert.equal(access.canAccessPageForUser({email,role:'total'}, 'evaluacion-meg-respuestas.html'), false);
  }
});

test('trainingOnly permite sólo métodos y rutas del intento propio, nunca revisión, reinicio ni borrado', async t => {
  t.mock.method(auth, 'getActiveUserByEmail', async () => student);
  for (const [method,path,allowed] of [
    ['GET','/training/meg/status',true], ['POST','/training/meg/start',true],
    ['POST','/training/meg/save',true], ['POST','/training/meg/submit',true],
    ['GET','/training/meg/start',false], ['POST','/training/meg/status',false],
    ['DELETE','/training/meg/submit',false], ['POST','/training/meg/restart',false],
    ['GET','/training/meg/submissions',false], ['GET','/training/meg/submissions/123',false],
    ['GET','/training/meg-other/status',false], ['GET','/training',false],
    ['POST','/training/meg/status/anything',false], ['GET','/settlements',false]
  ]) {
    let status, passed = false;
    const req = {method,path,authUser:{email:student.email}};
    await metricasApiGuard(req,{status(code){status=code;return this;},json(){}},error=>{
      if(error)throw error;
      passed=true;
    });
    assert.equal(passed,allowed,method+' '+path);
    if(!allowed)assert.equal(status,403);
  }
});

test('las APIs MEG requieren cuenta activa y conservan el campus ante listas incompletas', async t => {
  let fresh = null;
  t.mock.method(auth,'getActiveUserByEmail',async()=>fresh);
  for (const active of [false,true]) {
    fresh=active?{...student,access_config:{...student.access_config,allowedPages:['grabaciones.html']}}:null;
    let status;
    let passed=false;
    await metricasApiGuard({method:'POST',path:'/training/meg/start',authUser:{email:student.email}},
      {status(code){status=code;return this;},json(){}},()=>{passed=true;});
    assert.equal(passed,active);
    assert.equal(status,active?undefined:401);
  }
});

test('la ruta de evaluación redirige sin sesión y protege la página de respuestas de alumnos', async t => {
  t.mock.method(auth,'getActiveUserByEmail',async()=>student);
  for (const [path,authUser,expected] of [
    ['/views/evaluacion-meg.html',null,'/login.html'],
    ['/views/evaluacion-meg-respuestas.html',{email:student.email},'/unauthorized.html']
  ]) {
    let redirect;
    await metricasPageGuard({path,authUser},{redirect(value){redirect=value;}},()=>assert.fail('No debe mostrar la página'));
    assert.equal(redirect,expected);
  }
  let passed=false;
  await metricasPageGuard({path:'/views/evaluacion-meg.html',authUser:{email:student.email}},
    {redirect(){assert.fail('Debe heredar campus');}},()=>{passed=true;});
  assert.equal(passed,true);
});
