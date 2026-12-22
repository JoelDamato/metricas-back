const {test}=require('node:test'),assert=require('node:assert/strict');
const {todayBirthdays,createRouter}=require('../modules/administration/birthdays');
test('cumpleaños usa la fecha argentina y sólo devuelve nombres de fichas no archivadas',()=>{
 const result=todayBirthdays([{archived:false,data:{name:'Ana',birthday:'1990-10-29',email:'private',notes:'private'}},{archived:true,data:{name:'Archivado',birthday:'1991-10-29'}},{data:{name:'Mañana',birthday:'1990-10-30'}},{data:{name:'Sin fecha'}}],new Date('2026-10-30T01:00:00Z'));
 assert.deepEqual(result,{date:'2026-10-29',people:[{name:'Ana',isSelf:false}]});
});
test('endpoint de cumpleaños exige sesión y no expone legajos',async t=>{
 const express=require('express'),app=express();let reads=0;
 app.use((req,res,next)=>{if(req.headers['x-test-user'])req.authUser={email:'user',role:'comercial'};next();});
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date());
 app.use(createRouter({list:async()=>{reads++;return[{data:{name:'Persona',birthday:'1990-'+date.slice(5),notes:'privado'}}];}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url=`http://127.0.0.1:${server.address().port}`;
 assert.equal((await fetch(url)).status,401);assert.equal(reads,0);
 const response=await fetch(url,{headers:{'x-test-user':'user'}});assert.equal(response.status,200);assert.deepEqual(await response.json(),{date,people:[{name:'Persona',isSelf:false}]});
});


test('identifica a quien cumple por el email de su sesión sin publicarlo',()=>{
 const result=todayBirthdays([{data:{name:'Ana',email:' Ana@example.com ',birthday:'1990-10-29'}},{data:{name:'Otra persona',email:'other@example.com',birthday:'1990-10-29'}}],new Date('2026-10-29T12:00:00Z'),'ana@example.com');
 assert.deepEqual(result.people,[{name:'Ana',isSelf:true},{name:'Otra persona',isSelf:false}]);
});

test('quien nació un 29 de febrero saluda el 28 en años no bisiestos y el 29 en bisiestos',()=>{
 const rows=[{data:{name:'Bisiesto',birthday:'1992-02-29'}}];
 assert.deepEqual(todayBirthdays(rows,new Date('2027-02-28T15:00:00Z')).people.map(p=>p.name),['Bisiesto']);
 assert.deepEqual(todayBirthdays(rows,new Date('2028-02-28T15:00:00Z')).people,[]);
 assert.deepEqual(todayBirthdays(rows,new Date('2028-02-29T15:00:00Z')).people.map(p=>p.name),['Bisiesto']);
});
