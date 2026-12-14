const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const service=require('../modules/metricasv2/services/commissions.service');
const auth=require('../modules/auth/service');
const retargeting=require('../modules/retargeting/router');
const user={email:'brendacarolaalbornoz659@gmail.com',nombre:'Carola Damato',role:'comercial'};
const setting={transactionId:'assisted',person:'Brenda Damato',role:'Setter',tipo:'Venta',category:'MEG',closer:'Claudio Nicolini',commissionAmount:3000,baseAmount:100000,cashArs:100000,cashUsd:60.06,facturacionUsd:3500};
const build=details=>service._test.buildPersonalCommercialArea({month:'2026-12',details},user);

test('Carola conserva setting histórico sin convertir las ventas de Claudio en cierres propios',()=>{
 const data=build([setting,{...setting,transactionId:'other',person:'Carol Garay'}]);
 assert.equal(data.person,'Carola Damato');
 assert.equal(data.details.length,1);
 assert.equal(data.summary.totalCommission,3000);
 assert.equal(data.activityBreakdown.closing.facturacionUsd,0);
 assert.equal(data.activityBreakdown.closing.salesCount,0);
 assert.equal(data.activityBreakdown.closing.cashUsd,0);
 assert.equal(data.activityBreakdown.setting.salesCount,1);
 assert.equal(data.activityBreakdown.setting.facturacionUsd,3500);
 assert.equal(data.activityBreakdown.setting.totalCommission,3000);
 assert(retargeting.puedeUsar(user));
});

test('separa cierres y setting, deduplica operaciones compartidas y conserva las comisiones',()=>{
 const own={...setting,transactionId:'own',person:'Carola Damato',closer:'Carola Damato',role:'Closer',commissionAmount:8000,facturacionUsd:2000};
 const both={...own,person:'Brenda Damato',role:'Setter',commissionAmount:2000};
 const data=build([setting,own,both]);
 assert.equal(data.activityBreakdown.closing.salesCount,1);
 assert.equal(data.activityBreakdown.closing.facturacionUsd,2000);
 assert.equal(data.activityBreakdown.closing.totalCommission,10000);
 assert.equal(data.activityBreakdown.setting.salesCount,1);
 assert.equal(data.summary.totalCommission,13000);
});

test('el inicio muestra cero ventas propias aunque exista facturación del equipo y de setting',()=>{
 const source=fs.readFileSync('public/metricas-v2/js/views/dashboard.page.js','utf8');
 const start=source.indexOf('  function commercialKpis('),end=source.indexOf('\n  function ',start+1);
 const {commercialKpis}=vm.runInNewContext(source.slice(start,end)+';({commercialKpis})',{
  normalize:v=>String(v||'').toLowerCase(),safeNumber:v=>Number(v)||0,
  formatUsd:String,formatArs:String,formatInteger:String,buildComparison:()=>({}),period:{key:'2026-12'}
 });
 const data=build([setting]);
 const cards=commercialKpis([{closer:'Claudio Nicolini',facturacion_total:3500,total_ventas:1}],data);
 assert.deepEqual(Array.from(cards.slice(0,3),c=>c.numericValue),[0,0,0]);
 assert.equal(cards.find(c=>c.label==='Ventas asistidas · Setting').numericValue,1);
 assert.equal(cards.find(c=>c.label==='Comisión de Setting').numericValue,3000);
});

test('la voz habilitada se conserva en sesión y puede reproducirse tras cerrar la bienvenida',()=>{
 assert.equal(auth.toSessionUser({...user,access_config:{welcomeVoiceEnabled:true}}).access_config.welcomeVoiceEnabled,true);
 const source=fs.readFileSync('public/metricas-v2/js/views/dashboard.page.js','utf8');
 const start=source.indexOf('  function speakWelcome('),end=source.indexOf('\n  function ',start+1);
 let spoken;
 const {speakWelcome}=vm.runInNewContext(source.slice(start,end)+';({speakWelcome})',{
  refs:{welcomeLoader:{hidden:true}},welcomeFirstName:'Carola',welcomeSpeechState:'finished',welcomeSpeechTimeout:null,
  chooseWelcomeVoice:()=>null,setWelcomeSoundState(){},finishWelcomeLoaderWhenReady(){},
  window:{clearTimeout(){},setTimeout(){},SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
   speechSynthesis:{getVoices:()=>[],cancel(){},resume(){},speak(utterance){spoken=utterance;}}}
 });
 assert.equal(speakWelcome({force:true}),true);
 assert.match(spoken.text,/bienvenida, Carola,/);
 assert.equal(spoken.volume,.9);
});
