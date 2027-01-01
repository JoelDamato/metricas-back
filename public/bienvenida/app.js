// Ticket de bienvenida. El avance vive en el servidor: si el cliente se va, el mismo link lo retoma.
(() => {
const $=q=>document.querySelector(q),app=$('#app'),API='/api/onboarding/'+encodeURIComponent(location.pathname.split('/')[2]||'');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let s=null,F=null,volvio=false,reloj=null;
const pila=()=>s.nombre.trim().split(' ')[0]||'Hola';

// --- servidor
async function pedir(metodo,ruta='',cuerpo,extra){
 let r,j;
 try{r=await fetch(API+ruta,{method:metodo,headers:{'Content-Type':'application/json'},body:cuerpo&&JSON.stringify(cuerpo),...extra});j=await r.json()}
 catch{throw Object.assign(new Error('No hay conexión. Probá de nuevo en un momento.'),{red:true})}
 if(!r.ok)throw Object.assign(new Error(j.message||'Algo falló. Probá de nuevo.'),{status:r.status,sub:j.sub});
 return j;
}
// Los guardados van en fila para que uno viejo no pise a uno nuevo.
let fila=Promise.resolve(),espera=null;
const foto=()=>({paso:s.paso,sub:s.sub,datos:s.d});
const guardar=(extra={})=>{clearTimeout(espera);espera=null;const cuerpo={...JSON.parse(JSON.stringify(foto())),...extra};
 const p=fila.then(()=>pedir('PUT','',cuerpo));fila=p.catch(()=>{});
 p.then(()=>aviso('Guardado',1800),e=>e.status===400||aviso('Sin guardar: revisá tu conexión'));return p};
const luego=()=>{clearTimeout(espera);espera=setTimeout(()=>guardar().catch(()=>{}),500)};
let tm;const aviso=(t,ms)=>{$('#saved').textContent=t;clearTimeout(tm);if(ms)tm=setTimeout(()=>$('#saved').textContent='',ms)};
addEventListener('pagehide',()=>{if(espera)pedir('PUT','',foto(),{keepalive:true}).catch(()=>{})});
const recibir=e=>{const {datos,...r}=e;s={...r,d:datos}};

// --- formulario
const P=[['Jujuy','JUJ',1,2],['Salta','SAL',2,2],['Formosa','FOR',2,4],['Catamarca','CAT',3,1],['Tucumán','TUC',3,2],['Santiago del Estero','SGO',3,3],['Chaco','CHA',3,4],['Misiones','MIS',3,5],['La Rioja','LRJ',4,1],['Córdoba','CBA',4,2],['Santa Fe','SFE',4,3],['Corrientes','CTE',4,4],['San Juan','SJN',5,1],['San Luis','SLU',5,2],['Entre Ríos','ERI',5,4],['Mendoza','MZA',6,1],['La Pampa','LPA',6,2],['Buenos Aires','BUE',6,3],['Ciudad Autónoma de Buenos Aires','CABA',6,4],['Neuquén','NQN',7,1],['Río Negro','RNE',7,2],['Chubut','CHU',8,2],['Santa Cruz','SCR',9,2],['Tierra del Fuego','TDF',10,2]];
const nivel=p=>p==='Buenos Aires'?'partido':p==='Ciudad Autónoma de Buenos Aires'?'comuna':'departamento';
const sel=(k,l,o,ph)=>`<label for="i-${k}">${l}<select id="i-${k}" data-k="${k}"><option value="">${ph}</option>${o.map(x=>`<option${s.d[k]===x?' selected':''}>${esc(x)}</option>`).join('')}</select></label>`;
const pick=(k,l,o)=>`<div class="q"><span id="q-${k}">${l}</span><div class="pick" role="group" aria-labelledby="q-${k}">${o.map(x=>`<button type="button" data-pk="${k}" data-v="${esc(x)}" aria-pressed="${s.d[k]===x}">${esc(x)}</button>`).join('')}</div></div>`;
const inp=(k,l,h='',a='')=>`<label for="i-${k}">${l}${h?`<small>${h}</small>`:''}<input id="i-${k}" data-k="${k}" value="${esc(s.d[k])}" ${a}></label>`;
const subs=[
 {t:()=>`${esc(pila())}, empecemos por tus datos`,p:'Con este formulario busco conocerte un poco más y poder ayudarte de la mejor manera en la transformación de tu negocio.',h:()=>`${inp('empresa','Nombre empresa')}<div class="f2">${inp('cuit','CUIT de la empresa','','inputmode="numeric"')}${inp('dni','Tu DNI','','inputmode="numeric"')}</div>${inp('mail','Correo principal','Va a ser tu usuario: ahí recibís los accesos y las notificaciones. Fijate que esté bien escrito.','type="email"')}${inp('tel','Teléfono','Si usás otro número, no vamos a poder responderte.','type="tel"')}`},
 {t:()=>s.d.pais==='Argentina'?(s.d.prov?`Sos de ${esc(s.d.prov)}`:'¿De qué provincia sos?'):'¿De dónde sos?',p:'Con esto completamos tu domicilio en el contrato.',h:()=>{const d=s.d;return sel('pais','¿De qué país sos?',F.paises,'Elegí tu país')+(d.pais==='Argentina'?`<div class="q"><span>Tocá tu provincia en el mapa</span><div class="map">${P.map(([n,c,r,k])=>`<button type="button" data-prov="${n}" aria-label="${n}" aria-pressed="${d.prov===n}" style="grid-area:${r}/${k}"><span>${c==='CABA'?c:n}</span><i>${c}</i></button>`).join('')}</div></div>${d.prov?sel('dep',`¿De qué ${nivel(d.prov)} sos?`,F.deps[d.prov],`Elegí tu ${nivel(d.prov)}`):''}`:d.pais?`<div class="f2">${inp('region','¿De qué provincia, estado o región sos?')}${inp('loc','¿De qué localidad o ciudad sos?')}</div>`:'')},},
 {t:()=>'¿A qué se dedica tu empresa?',p:'El rubro cambia según el modelo de negocio que elijas.',h:()=>`${inp('ig','Instagram de la marca')}${pick('modelo','¿Cuál es tu modelo de negocio?',Object.keys(F.rubros))}${s.d.modelo?sel('rubro','¿A qué rubro pertenece tu negocio?',F.rubros[s.d.modelo],'Elegí tu rubro'):''}`},
 {t:()=>'¿Cómo vendés hoy?',p:'Son las últimas preguntas sobre tu negocio.',h:()=>`${pick('canal','¿A través de qué canales comercializás tus productos o servicios?',F.canal)}${pick('fiscal','Condición fiscal',F.fiscal)}<label for="i-desc">Breve descripción de tu modelo de negocio<textarea id="i-desc" data-k="desc" rows="4">${esc(s.d.desc)}</textarea></label>`},
 {t:()=>'¿Querés sumar colaboradores?',p:'Hasta 5 personas. Usamos su WhatsApp para sumarlas al grupo. A la plataforma se entra siempre con tu mail.',h:()=>`<div class="pick num" role="group" aria-label="Cantidad de colaboradores">${[0,1,2,3,4,5].map(n=>`<button type="button" data-n="${n}" aria-pressed="${s.d.n===n}">${n||'No'}</button>`).join('')}</div>${Array.from({length:s.d.n},(_,i)=>`<div class="col"><label for="c${i}n">Colaborador ${i+1}<input id="c${i}n" data-c="${i}" data-f="nombre" placeholder="Nombre y apellido" value="${esc(s.d.cols[i]?.nombre)}"></label><label for="c${i}t">WhatsApp<input id="c${i}t" type="tel" data-c="${i}" data-f="tel" placeholder="+54 9 …" value="${esc(s.d.cols[i]?.tel)}"></label></div>`).join('')}`,}
];
const nav=()=>$('#steps').innerHTML=['Tu ticket','Tus datos','Contrato','Accesos'].map((t,i)=>`<li class="${i<=s.paso?'on':''}" ${i===s.paso?'aria-current="step"':''}>${t}</li>`).join('');
const mostrar=()=>{volvio=false;draw();scrollTo(0,0);const h=app.querySelector('h1');if(h){h.tabIndex=-1;h.focus({preventScroll:true});h.style.outline='none'}};
const ir=(a,b=0)=>{s.paso=a;s.sub=b;guardar().catch(()=>{});mostrar()};
const fallo=e=>{const m=$('#err');if(m)m.textContent=e.message};
async function ocupado(b,fn){if(b.disabled)return;b.disabled=true;try{await fn()}catch(e){fallo(e)}finally{b.disabled=false}}

function sobre(){
 app.innerHTML=`<div class="scene"><h1 id="st">Tenés algo para abrir</h1>
 <div class="stage" id="stage"><div class="back"></div>
 <button class="tk" id="tk" tabindex="-1" aria-label="Tu ticket"><span><span class="l"><small>Ticket de ingreso</small><b class="big">${esc(s.nombre)}</b><small>Este lugar en la comunidad de Mati es tuyo</small></span><span class="r"><b>ADENTRO</b></span></span></button>
 <div class="front"><svg viewBox="0 0 300 200" preserveAspectRatio="none"><path d="M0 14 150 118 0 200Z" fill="#5fd2f2"/><path d="M300 14 150 118 300 200Z" fill="#5fd2f2"/><path d="M0 190 140 98q10-7 20 0L300 190q0 10-10 10H10q-10 0-10-10Z" fill="#7be4ff"/></svg></div>
 <button class="flap" id="flap" aria-label="Abrir el sobre"><svg viewBox="0 0 300 200" preserveAspectRatio="none"><path d="M10 0H290q10 0 10 10L162 122q-12 9-24 0L0 10Q0 0 10 0Z" fill="#a5eeff"/><g class="seal"><ellipse cx="150" cy="112" rx="21" ry="21" fill="#ff6a4d"/><path d="M140 121V103l10 11 10-11v18" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></g></svg></button></div>
 <p id="sp">Es de parte de Mati y su equipo.</p><button class="go" id="sb">Abrir el sobre</button></div>`;
 const st=$('#stage'),tk=$('#tk'),b=$('#sb');let f=0,y0=null,y=0;
 const abrir=()=>{if(f)return;f=1;st.classList.add('open');$('#st').textContent='Sacá tu ticket';$('#sp').textContent='Arrastralo hacia arriba.';b.textContent='Sacar el ticket'};
 const sacar=()=>{if(f!==1)return;f=2;tk.classList.remove('drag');tk.style.setProperty('--y','-85%');setTimeout(()=>{st.classList.add('done');$('#st').textContent=`¡${pila()}, ya estás adentro!`;$('#sp').textContent='Te quedan tus datos, el contrato y listo: recibís los accesos.';b.textContent='Empezar';
  for(let i=0;i<34;i++){const c=document.createElement('i');c.className='cf';const a=Math.random()*6.28,r=140+Math.random()*200;c.style.cssText=`background:${['#7be4ff','#ff6a4d','#fff'][i%3]};--dx:${Math.cos(a)*r}px;--dy:${Math.sin(a)*r}px;--r:${Math.random()*700}deg`;st.append(c);setTimeout(()=>c.remove(),1600)}},380)};
 $('#flap').onclick=abrir;b.onclick=()=>f===0?abrir():f===1?sacar():f===2&&ir(1);
 tk.onpointerdown=e=>{if(f!==1)return;y0=e.clientY;y=0;tk.setPointerCapture(e.pointerId);tk.classList.add('drag')};
 tk.onpointermove=e=>{if(y0===null)return;y=Math.max(-tk.offsetHeight,Math.min(0,e.clientY-y0));tk.style.setProperty('--y',y+'px')};
 tk.onpointerup=tk.onpointercancel=()=>{if(y0===null)return;y0=null;tk.classList.remove('drag');if(y<-tk.offsetHeight*.4||y>-4)sacar();else tk.style.setProperty('--y','0px')};
}
function form(){
 const q=subs[s.sub],fin=s.sub===subs.length-1;
 app.innerHTML=`<form class="form" novalidate>${volvio?`<p>Hola de nuevo, ${esc(pila())}. Guardamos todo: seguís donde estabas.</p>`:''}<h1>${q.t()}</h1><p>${q.p}</p>${q.h()}<p class="err" role="alert" id="err"></p><div class="row"><button class="go">${fin?'Ver mi contrato':'Continuar'}</button>${s.sub?'<button type="button" class="alt" id="bk">Atrás</button>':''}<span class="saved">${s.sub+1} de ${subs.length}</span></div></form>`;
 app.querySelector('form').onsubmit=e=>{e.preventDefault();ocupado(app.querySelector('.go'),async()=>{
  await guardar({continuar:true});
  if(!fin){s.sub++;return mostrar()}
  try{recibir(await pedir('POST','/enviar',{datos:s.d}));mostrar()}catch(x){if(x.sub===undefined)throw x;s.sub=x.sub;mostrar();throw x}
 })};
 if(s.sub)$('#bk').onclick=()=>ir(1,s.sub-1);
}
function contrato(){
 const c=s.contrato;
 if(!c.link)app.innerHTML=`<div class="form"><h1>Estamos preparando tu contrato</h1><p>Tus datos ya quedaron guardados. Apenas esté listo aparece acá. Si cerrás la página, seguís desde este mismo link.</p><p class="err" role="alert" id="err"></p><div class="row"><button class="alt" id="bk">Corregir mis datos</button></div></div>`;
 else{const lado=`<div class="side"><h1>Leelo y firmá</h1><p>Es tu <strong>${esc(c.tipo)}</strong>. Si no es lo que acordaste, escribinos antes de firmar.</p><p>Tu programa empieza el ${esc(s.inicio)}, 7 días después de recibir el contrato. La fecha está bien.</p>${c.embebido?'':`<div class="row"><a class="go" target="_blank" rel="noopener noreferrer" href="${esc(c.link)}">Abrir mi contrato</a></div>`}<p role="status">Apenas lo firmes, esta página avanza sola.</p><p class="err" role="alert" id="err"></p><div class="row"><button class="alt" id="bk">Corregir mis datos</button></div></div>`;
  app.innerHTML=c.embebido?`<div class="two"><iframe class="doc" title="Tu contrato" src="${esc(c.link)}"></iframe>${lado}</div>`:`<div class="form">${lado}</div>`}
 $('#bk').onclick=()=>ir(1,0);
 vigilar();
}
// Mientras espera el contrato o la firma, pregunta cada 4 segundos (sólo con la página a la vista).
function vigilar(){clearTimeout(reloj);reloj=setTimeout(async()=>{
 if(s.paso!==2)return;
 if(!document.hidden)try{const e=await pedir('POST','/contrato');if(s.paso!==2)return;const cambio=e.paso!==2||e.contrato.link!==s.contrato.link;recibir(e);if(cambio)return mostrar();const m=$('#err');if(m)m.textContent=''}catch(e){if(s.paso===2)fallo(e)}
 vigilar()},4000)}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&s?.paso===2)vigilar()});
function listo(){
 const a=s.accesos||{},A=[['Entrá a la plataforma',a.plataforma?'Tocá el botón de acá abajo.':'Usá el link que te mandamos por WhatsApp.'],[`Usá tu mail: ${esc(s.d.mail)}`,'Es el que cargaste recién en el formulario.'],['Mirá el video de bienvenida','Te muestra por dónde empezar.']];
 app.innerHTML=`<div class="form" style="gap:26px"><h1>Te damos la bienvenida a la comunidad de Mati</h1><ol class="abc">${A.map(([t,p],i)=>`<li><b class="k">${'ABC'[i]}</b><div><strong>${t}</strong><p>${p}</p></div></li>`).join('')}</ol><div class="row">${a.plataforma?`<a class="go" target="_blank" rel="noopener noreferrer" href="${esc(a.plataforma)}">Entrar a la plataforma</a>`:''}${a.video?`<a class="alt" target="_blank" rel="noopener noreferrer" href="${esc(a.video)}">Ver el video</a>`:''}</div>${a.whatsapp?'<p>También te mandamos todo esto por WhatsApp, para que lo tengas a mano.</p>':''}</div>`;
}
const draw=()=>{clearTimeout(reloj);nav();[sobre,form,contrato,listo][s.paso]()};

app.addEventListener('input',e=>{const t=e.target,k=t.dataset,m=$('#err');if(m)m.textContent='';if(k.k)s.d[k.k]=t.value;else if(k.c)(s.d.cols[k.c]??={nombre:'',tel:''})[k.f]=t.value;else return;luego()});
app.addEventListener('change',e=>{if(e.target.id!=='i-pais')return;Object.assign(s.d,{prov:'',dep:'',region:'',loc:''});luego();draw();$('#i-pais').focus({preventScroll:true})});
app.addEventListener('click',e=>{const b=e.target.closest('[data-prov],[data-pk],[data-n]');if(!b)return;const k=b.dataset;
 if(k.prov&&k.prov!==s.d.prov){s.d.prov=k.prov;s.d.dep=''}
 if(k.pk){if(k.pk==='modelo'&&k.v!==s.d.modelo)s.d.rubro='';s.d[k.pk]=k.v}
 if(k.n){s.d.n=+k.n;for(let i=0;i<s.d.n;i++)s.d.cols[i]??={nombre:'',tel:''}}
 const q=k.prov?`[data-prov="${k.prov}"]`:k.pk?`[data-pk="${k.pk}"][data-v="${k.v}"]`:`[data-n="${k.n}"]`;luego();draw();app.querySelector(q)?.focus({preventScroll:true})});

async function empezar(){
 try{const [e,f]=await Promise.all([pedir('GET'),fetch('/api/onboarding/formulario').then(r=>r.json())]);F=f;recibir(e);volvio=s.paso===1;draw()}
 catch(e){app.innerHTML=`<div class="form"><h1>No pudimos abrir tu ticket</h1><p>${esc(e.status?e.message:'No hay conexión. Probá de nuevo en un momento.')}</p>${e.status===404?'':'<div class="row"><button class="go" id="re">Probar de nuevo</button></div>'}</div>`;const b=$('#re');if(b)b.onclick=empezar}
}
empezar();
})();
