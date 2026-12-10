(()=>{const root=document.getElementById('settlementRoot');if(!root)return;const monthInput=document.getElementById(root.dataset.month);const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const ars=v=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(Number(v||0));let data=null,selected='',requestKey=null,formFingerprint='';
const settlementTab=document.querySelector('[data-tab="settlement"]');
const pendingMonths=new Map();
let loadId=0,activeLoad=null,loadedMonth='',bonusLoadId=0,pendingBonusInbox=null,bonusInbox=null;
root.style.cssText='padding:20px;border:1px solid #304969;border-radius:18px;background:#102035;color:#e4edfb';
function movementKey(){if(typeof crypto.randomUUID==='function')return crypto.randomUUID();const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;}
const post=(path,body)=>window.http.postJson('/api/metricas/settlements'+path,body);
const cuit=v=>/^\d{11}$/.test(v||'')?`${v.slice(0,2)}-${v.slice(2,10)}-${v.slice(10)}`:(v||'');
const taxLabel=(v,long)=>/^\d{7,8}$/.test(v||'')?'DNI':long;
const amount=n=>new Intl.NumberFormat('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.round(Number(n||0)*100)/100);
function bankBox(row){const b=row.bank;if(!b)return `<div class="settlement-bank" style="flex:1 1 320px;max-width:460px"><h3>Datos bancarios</h3><p style="color:#b7c8dc">Esta persona no tiene datos bancarios en la ficha de equipo. Cargalos en Administración › Equipo.</p></div>`;const items=[['Nombre',b.name],['CBU / CVU',b.bankAccount],[taxLabel(b.taxId,'CUIT / CUIL'),cuit(b.taxId)],['Monto final',ars(row.total)]];const all=[['Nombre',b.name],['CBU/CVU',b.bankAccount],[taxLabel(b.taxId,'CUIT'),cuit(b.taxId)],['Monto',amount(row.total)]].filter(([,v])=>v).map(([l,v])=>`${l}: ${v}`).join('\n');return `<div class="settlement-bank" style="flex:1 1 320px;max-width:460px"><h3>Datos bancarios</h3><table style="width:100%"><tbody>${items.map(([label,shown])=>`<tr><th style="text-align:left;padding:10px">${label}</th><td style="text-align:right;padding:10px;font-variant-numeric:tabular-nums;user-select:all">${shown?esc(shown):'<span style="color:#e8c581">Sin cargar</span>'}</td></tr>`).join('')}</tbody></table><div style="display:flex;justify-content:flex-end;padding:8px 10px"><button type="button" data-copy="${esc(all)}" aria-label="Copiar todos los datos bancarios" style="white-space:nowrap">Copiar todos</button></div><small style="color:#9db4cd">Copia nombre, CBU/CVU, CUIT y monto de una vez, cada dato en una línea. Visible sólo para quien administra las liquidaciones.</small></div>`;}
async function copyText(button){const value=button.dataset.copy;try{await navigator.clipboard.writeText(value);}catch{const t=document.createElement('textarea');t.value=value;document.body.appendChild(t);t.select();document.execCommand('copy');t.remove();}const prev=button.textContent;button.textContent='¡Copiado!';setTimeout(()=>{button.textContent=prev;},1500);}
function isVisible(){return root.dataset.mode==='personal'?!root.hidden:settlementTab?.getAttribute('aria-selected')==='true';}
function load({retry=false,refreshInbox=false}={}){
 const month=monthInput.value;
 if(activeLoad?.month===month&&!retry)return activeLoad.promise;
 const id=++loadId;
 data=null;loadedMonth='';bonusInbox=null;++bonusLoadId;
 root.innerHTML='<p role="status">Cargando liquidaciones…</p>';
 let request=pendingMonths.get(month);
 if(!request||retry){request=Promise.resolve().then(()=>window.http.getJson('/api/metricas/settlements?month='+encodeURIComponent(month),{fresh:true}));pendingMonths.set(month,request);}
 const promise=(async()=>{
  try{
   const response=await request;
   if(id!==loadId||month!==monthInput.value)return;
   data=response;loadedMonth=month;
   if(!data.rows.some(person=>person.email===selected))selected=data.rows[0]?.email||'';
   draw();
   if(data.canApprove)loadBonusInbox({fresh:refreshInbox});
  }catch(error){
   if(id!==loadId||month!==monthInput.value)return;
   root.innerHTML=`<p role="alert">${esc(error.message)}</p><button type="button" data-retry>Reintentar</button>`;
   root.querySelector('[data-retry]').onclick=()=>load({retry:true,refreshInbox:true});
  }finally{
   if(pendingMonths.get(month)===request)pendingMonths.delete(month);
   if(activeLoad?.id===id)activeLoad=null;
  }
 })();
 activeLoad={id,month,promise};
 return promise;
}
async function loadBonusInbox({fresh=false}={}){
 if(!data?.canApprove)return;
 const id=++bonusLoadId,settlementId=loadId,month=loadedMonth;
 bonusInbox={status:'loading'};drawBonusInbox();
 let request=pendingBonusInbox;
 if(!request||fresh){request=Promise.resolve().then(()=>window.http.getJson('/api/metricas/settlements/pending-bonuses',{fresh:true}));pendingBonusInbox=request;}
 const current=()=>id===bonusLoadId&&settlementId===loadId&&month===loadedMonth&&month===monthInput.value&&data?.canApprove;
 try{
  const response=await request;
  if(!current())return;
  bonusInbox={status:'ready',months:(response.months||[]).filter(item=>/^\d{4}-(0[1-9]|1[0-2])$/.test(item.month)&&Number(item.pendingCount)>0)};
 }catch(error){
  if(!current())return;
  bonusInbox={status:'error'};
 }finally{
  if(pendingBonusInbox===request)pendingBonusInbox=null;
  if(current())drawBonusInbox();
 }
}
function drawBonusInbox(){
 const holder=root.querySelector('[data-bonus-inbox]');
 if(!holder||!data?.canApprove)return;
 const title='<h3 style="margin:0">Bonos pendientes de aprobación</h3>';
 if(!bonusInbox||bonusInbox.status==='loading'){holder.innerHTML=title+'<p role="status">Consultando bonos pendientes…</p>';return;}
 if(bonusInbox.status==='error'){
  holder.innerHTML=title+'<p role="alert">No pudimos consultar los bonos pendientes. Podés seguir usando la liquidación.</p><button type="button" data-bonus-retry>Reintentar aviso</button>';
  holder.querySelector('[data-bonus-retry]').onclick=()=>loadBonusInbox({fresh:true});
  return;
 }
 const months=bonusInbox.months;
 holder.innerHTML=title+(months.length?'<p>Seleccioná un mes para revisar y aprobar sus bonos.</p><div style="display:flex;gap:10px;flex-wrap:wrap">'+months.map(item=>{
  const label=new Date(item.month+'-01T12:00:00-03:00').toLocaleDateString('es-AR',{month:'long',year:'numeric',timeZone:'America/Argentina/Buenos_Aires'});
  const count=Number(item.pendingCount);
  const totals=['USD','ARS'].filter(currency=>Number(item.totals?.[currency])>0).map(currency=>currency+' '+new Intl.NumberFormat('es-AR',{maximumFractionDigits:2}).format(Number(item.totals[currency]))).join(' · ');
  return `<button type="button" data-bonus-month="${esc(item.month)}" aria-label="Abrir liquidación de ${esc(label)}: ${esc(count)} ${count===1?'bono pendiente':'bonos pendientes'}" style="text-align:left;max-width:100%"><strong>${esc(label)}</strong><span style="display:block;margin-top:4px">${esc(count)} ${count===1?'bono pendiente':'bonos pendientes'}</span>${totals?`<small style="display:block">${esc(totals)}</small>`:''}</button>`;
 }).join('')+'</div>':'<p>No hay bonos pendientes de aprobación.</p>');
 holder.querySelectorAll('[data-bonus-month]').forEach(button=>button.onclick=()=>{
  monthInput.value=button.dataset.bonusMonth;
  monthInput.dispatchEvent(new Event('change',{bubbles:true}));
 });
}
function closureNotice(closure){
 if(closure?.status==='closed')return 'Cierre guardado el '+esc(new Date(closure.closed_at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour12:false}))+'. Los importes del cierre no se recalculan.';
 if(closure?.status==='in_progress')return 'Bonos de Agendas en curso. Estarán disponibles para aprobar el 1 de '+esc(new Date(closure.available_on+'T12:00:00-03:00').toLocaleDateString('es-AR',{month:'long',year:'numeric'}))+'.';
 if(closure?.status==='historical_pending')return 'Cierre histórico pendiente de confirmar. Los bonos de Agendas que aparecen son una vista previa y todavía no se pueden aprobar.';
 return 'Revisá el importe y el tipo de cambio antes de aprobar.';
}
function reviewNotice(closure){const rows=closure?.reviews||[];return rows.length?'<h4>Reglas del ranking para revisar</h4><p>Las consecuencias sobre bonos ya se aplicaron al cierre. Los cambios de comisión y premios sin importe fijo requieren revisión de Administración.</p><ul>'+rows.map(r=>'<li>'+esc(r.person_name)+' ('+esc(r.score)+' puntos): '+esc(r.rule)+'</li>').join('')+'</ul>':'';}
function draw(){const row=data.rows.find(r=>r.email===selected);root.innerHTML=`<h2>Liquidación del mes</h2><p>Importes en pesos. Saldo anterior + comisión del mes + bonos aprobados − retiros y adelantos.</p>${data.canApprove?'<aside data-bonus-inbox aria-label="Bonos pendientes de aprobación" aria-live="polite" style="padding:18px;margin:18px 0;border:1px solid #416996;border-radius:14px;background:#142c48"></aside>':''}<div class="settlement-controls" style="display:flex;gap:12px;flex-wrap:wrap;align-items:end">${data.canManage?`<label>Persona <select data-person>${data.rows.map(r=>`<option value="${esc(r.email)}" ${r.email===selected?'selected':''}>${esc(r.name||r.email)}</option>`).join('')}</select></label>`:''}<button data-refresh>Actualizar</button></div><p data-message role="status"></p>${row?`<div class="settlement-summary" style="display:flex;gap:28px;flex-wrap:wrap;align-items:flex-start"><div style="flex:1 1 360px;max-width:540px"><h3>${esc(row.name||row.email)}</h3><table class="settlement-totals" style="width:100%"><tbody>${[['Saldo anterior a descontar',row.openingBalance],['Comisión del mes',row.commission],['Bonos aprobados',row.bonuses],['Retiros / adelantos',-row.withdrawals],['Total a cobrar',row.total]].map(([label,value])=>`<tr><th style="text-align:left;padding:10px">${label}</th><td style="text-align:right;padding:10px">${ars(value)}</td></tr>`).join('')}</tbody></table></div>${'bank' in row?bankBox(row):''}</div><p>${row.total<0?'Queda un saldo negativo que se descontará automáticamente en los meses siguientes.':''}</p><h3>Detalle de movimientos</h3><div class="settlement-table-wrap" tabindex="0" role="region" aria-label="Tabla de liquidaciones"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Concepto</th><th>Original</th><th>TC</th><th>ARS</th><th>Estado / registro</th><th></th></tr></thead><tbody>${row.entries.map(e=>`<tr><td>${esc(e.effective_date)}</td><td>${esc(e.kind)}</td><td>${esc(e.concept)}</td><td>${esc(e.currency)} ${esc(e.amount)}</td><td>${esc(e.exchange_rate)}</td><td>${ars(e.amount_ars)}</td><td>${esc(e.status==='void'?'Anulado: '+e.void_reason:'Confirmado')}<small style="display:block">${esc(e.created_by)} · ${esc(new Date(e.created_at).toLocaleString('es-AR'))}</small></td><td>${e.status==='approved'&&((e.kind==='bono'&&(data.canApprove||(data.canManage&&e.source_key?.startsWith('manual:'))))||(e.kind!=='bono'&&data.canManage))&&!data.locked?`<button data-void="${esc(e.id)}">Anular</button>`:''}</td></tr>`).join('')||'<tr><td colspan="8">Sin movimientos registrados.</td></tr>'}</tbody></table></div>`:''}${data.canManage&&!data.locked?`<h3>Cargar retiro, adelanto o bono</h3><form data-form style="display:flex;gap:12px;flex-wrap:wrap;align-items:end"><label>Tipo<select name="kind"><option value="retiro">Retiro</option><option value="adelanto">Adelanto</option><option value="bono">Bono manual</option></select></label><label>Importe<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Moneda<select name="currency"><option>ARS</option><option>USD</option></select></label><label>TC a pesos<input name="exchangeRate" type="number" min="0.000001" step="0.000001" value="1" disabled required></label><label>Fecha<input name="date" type="date" value="${new Date().toLocaleDateString('en-CA',{timeZone:'America/Argentina/Buenos_Aires'})}" required></label><label>Concepto<input name="concept" maxlength="500" required></label><button type="submit">Guardar</button><p data-form-message role="status" aria-live="polite" style="flex-basis:100%"></p></form>`:''}${data.locked?'<p>Mes bloqueado: no se admiten cambios.</p>':''}${data.canApprove?`<h3>Bonos del mes · aprobación de Nadia</h3><p>${closureNotice(data.closure)} Los pendientes todavía no suman al total.</p><div class="settlement-table-wrap" tabindex="0" role="region" aria-label="Tabla de liquidaciones"><table><thead><tr><th>Persona</th><th>Origen</th><th>Bono</th><th>TC a pesos</th><th>Estado</th></tr></thead><tbody>${data.candidates.map((c,i)=>`<tr><td>${esc(c.person_name)}</td><td>${esc(c.concept)}</td><td>${esc(c.currency)} ${esc(c.amount)}</td><td>${!c.movement&&c.ready!==false&&c.currency==='USD'?`<input type="number" min="0.01" step="0.01" data-tc="${i}" aria-label="TC de ${esc(c.person_name)}">`:c.movement?esc(c.movement.exchange_rate):'1'}</td><td>${c.movement?esc(c.movement.status==='void'?'Anulado':'Aprobado'):data.locked?'Mes bloqueado':c.ready===false?'Pendiente de cierre':`<button data-approve="${i}">Aprobar bono</button>`}</td></tr>`).join('')||'<tr><td colspan="5">No hay bonos para este mes.</td></tr>'}</tbody></table></div>${reviewNotice(data.closure)}`:''}`;
root.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>copyText(b));root.querySelector('[data-person]')?.addEventListener('change',e=>{selected=e.target.value;requestKey=null;draw();});root.querySelector('[data-refresh]').onclick=()=>load({refreshInbox:true});
const form=root.querySelector('[data-form]');form?.elements.currency.addEventListener('change',()=>{const usd=form.elements.currency.value==='USD';form.elements.exchangeRate.disabled=!usd;form.elements.exchangeRate.value=usd?'':'1';});
form?.addEventListener('submit',async e=>{e.preventDefault();await action(form.querySelector('button'),()=>{const payload={...Object.fromEntries(new FormData(form)),month:monthInput.value,email:selected};const fingerprint=JSON.stringify(payload);if(!requestKey||fingerprint!==formFingerprint){const key=movementKey();formFingerprint=fingerprint;requestKey=key;}return post('',{...payload,requestKey});});});
root.querySelectorAll('[data-void]').forEach(b=>b.onclick=async()=>{const reason=prompt('Motivo de anulación (se conserva el historial):');if(!reason)return;await action(b,()=>post('/'+b.dataset.void+'/void',{reason}));});
root.querySelectorAll('[data-approve]').forEach(b=>b.onclick=async()=>{const c=data.candidates[Number(b.dataset.approve)],exchangeRate=c.currency==='ARS'?1:Number(root.querySelector(`[data-tc="${b.dataset.approve}"]`).value);if(!(exchangeRate>0)){message('Indicá el TC para aprobar.');return;}await action(b,()=>post('/approve',{month:monthInput.value,email:c.person_email,sourceKey:c.source_key,expectedAmount:c.amount,exchangeRate,requestKey:movementKey()}));});
drawBonusInbox();
}
function message(value,isError=false){root.querySelectorAll('[data-message], [data-form-message]').forEach(node=>{node.textContent=value;node.setAttribute('role',isError?'alert':'status');});}
async function action(button,fn){if(button.disabled)return;button.disabled=true;const label=button.textContent;button.textContent='Guardando…';message('Guardando movimiento…');try{await fn();requestKey=null;await load({retry:true,refreshInbox:true});message('Movimiento guardado. La liquidación fue actualizada.');window.dispatchEvent(new CustomEvent('settlement-updated'));}catch(e){message(e.message||'No se pudo guardar el movimiento. Reintentá la carga.',true);}finally{button.disabled=false;button.textContent=label;}}
monthInput.addEventListener('change',()=>{data=null;loadedMonth='';requestKey=null;bonusInbox=null;++loadId;++bonusLoadId;activeLoad=null;if(isVisible())load();});
document.getElementById(root.dataset.mode==='personal'?'commercialAreaReload':'reloadCommissions')?.addEventListener('click',()=>{if(isVisible())load({refreshInbox:true});});
if(root.dataset.mode==='personal'){document.querySelectorAll('[data-personal-view]').forEach(b=>b.onclick=()=>{const settlement=b.dataset.personalView==='settlement';document.querySelectorAll('[data-personal-view]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===b)));root.hidden=!settlement;document.getElementById('commercialAreaSummary').hidden=settlement;document.querySelectorAll('.commercial-area-panel').forEach(p=>p.hidden=settlement);if(settlement)load();});if(new URLSearchParams(location.search).get('tab')==='settlement')document.querySelector('[data-personal-view="settlement"]')?.click();}else{settlementTab?.addEventListener('click',load);}
})();
