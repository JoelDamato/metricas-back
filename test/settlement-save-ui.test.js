const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const ledger=require('../modules/settlements/service');

function setup(crypto,postJson){
 const handlers={},messages=[{},{}];
 messages.forEach(node=>node.setAttribute=(key,value)=>node[key]=value);
 const button={disabled:false,textContent:'Guardar'};
 const form={elements:{currency:{addEventListener(){}},exchangeRate:{}},addEventListener:(type,fn)=>handlers[type]=fn,querySelector:()=>button};
 const root={dataset:{month:'month',mode:'admin'},style:{},querySelector:selector=>({'[data-form]':form,'[data-refresh]':{}}[selector]),querySelectorAll:selector=>selector.includes('data-message')?messages:[]};
 const month={value:'2026-10',addEventListener(){}};
 const tab={addEventListener:(type,fn)=>handlers.load=fn};
 const entries=[];
 const row=()=>({email:'walteralegre56@gmail.com',name:'Walter Alegre',...ledger.calculate({summary:{totalCommission:2171564.47}},entries)});
 const context={document:{getElementById:id=>id==='settlementRoot'?root:month,querySelector:()=>tab},window:{http:{getJson:async()=>({rows:[row()],canManage:true,canApprove:false,locked:false}),postJson:async(path,payload)=>{const result=await postJson(path,payload);entries.push({kind:payload.kind,status:'approved',amount_ars:Number(payload.amount)});return result;}},dispatchEvent(){}},crypto,Intl,Date,URLSearchParams,location:{search:''},CustomEvent:class{},FormData:class{constructor(){return new Map(Object.entries({kind:'retiro',amount:'1155000',currency:'ARS',date:'2026-10-09',concept:'pago en efectivo que hizo noelia hernandez'}));}}};
 vm.runInNewContext(fs.readFileSync('public/metricas-v2/js/views/settlements.page.js','utf8'),context);
 return {handlers,messages,button,root,row};
}
test('guarda el retiro sin randomUUID y actualiza el descuento de Walter',async()=>{
 let payload;
 const app=setup({getRandomValues:bytes=>webcrypto.getRandomValues(bytes)},async(path,body)=>{payload=body;});
 await app.handlers.load();await app.handlers.submit({preventDefault(){}});
 assert.match(payload.requestKey,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
 assert.equal(payload.email,'walteralegre56@gmail.com');assert.equal(payload.month,'2026-10');
 assert.equal(app.row().withdrawals,1155000);assert.equal(app.row().total,1016564.47);
 assert.match(app.messages[1].textContent,/Movimiento guardado/);assert.equal(app.button.disabled,false);
});
test('muestra errores previos al envío junto al botón y permite reintentar',async()=>{
 const app=setup({getRandomValues(){throw Error('No se pudo generar el identificador');}},()=>assert.fail('No debe enviar'));
 await app.handlers.load();await app.handlers.submit({preventDefault(){}});
 assert.equal(app.messages[1].textContent,'No se pudo generar el identificador');assert.equal(app.messages[1].role,'alert');assert.equal(app.button.disabled,false);
});
test('conserva la clave en reintentos de red y evita envíos simultáneos',async()=>{
 const keys=[];let reject;
 const app=setup(webcrypto,async(path,body)=>{keys.push(body.requestKey);if(keys.length===1)await new Promise((resolve,r)=>reject=r);});
 await app.handlers.load();const pending=app.handlers.submit({preventDefault(){}});
 await app.handlers.submit({preventDefault(){}});assert.equal(keys.length,1);
 reject(Error('Error de conexión'));await pending;
 assert.equal(app.messages[1].textContent,'Error de conexión');
 await app.handlers.submit({preventDefault(){}});assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);
});
