const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('public/metricas-v2/js/views/dashboard.page.js','utf8');
function setup(people){
 const dialogs=[],storage=new Map();
 const node=tag=>({tag,children:[],textContent:'',setAttribute(){},append(...children){this.children.push(...children);},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;},remove(){}});
 const context=vm.createContext({birthdayNotice:{date:'2026-10-29',people},refs:{welcomeLoader:{hidden:true}},document:{createElement:node,body:{append:d=>dialogs.push(d)}},window:{sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)}}});
 const a=source.indexOf('  function showBirthdays('),b=source.indexOf('  function setLoaderUser(',a);
 vm.runInContext(source.slice(a,b),context);return {context,dialogs};
}
test('el homenajeado recibe felicitación personal y globos; el equipo ve quién cumple',()=>{
 const self=setup([{name:'Ana',isSelf:true}]);self.context.showBirthdays();
 assert.equal(self.dialogs[0].children.find(n=>n.tag==='h2').textContent,'¡Feliz cumpleaños!');
 assert.equal(self.dialogs[0].children[0].children.length,3);
 assert(self.dialogs[0].children.some(n=>n.textContent==='Ana'));
 const colleague=setup([{name:'Ana',isSelf:false}]);colleague.context.showBirthdays();
 assert.equal(colleague.dialogs[0].children.find(n=>n.tag==='h2').textContent,'Hoy es el cumpleaños de');
 assert(colleague.dialogs[0].children.some(n=>n.textContent==='Ana'));
 colleague.context.showBirthdays();assert.equal(colleague.dialogs.length,1);
});
test('espera a que cierre la bienvenida y contempla cumpleaños compartidos',()=>{
 const app=setup([{name:'Ana',isSelf:true},{name:'Belén',isSelf:false}]);app.context.refs.welcomeLoader.hidden=false;
 app.context.showBirthdays();assert.equal(app.dialogs.length,0);
 app.context.refs.welcomeLoader.hidden=true;app.context.showBirthdays();
 assert(app.dialogs[0].children.some(n=>n.textContent==='También cumple hoy: Belén'));
});
