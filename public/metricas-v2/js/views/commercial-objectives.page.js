(()=>{
const $=id=>document.getElementById(id),state={channel:'evergreen',webinar:'webinar-2',leads:[],leadId:0,data:null,loadId:0,historyId:0,detailId:0,detailRows:[],detailStage:null,saving:false};
const selection = new URLSearchParams(window.location.search);
const webinarOptions = Array.from($('co-webinar').options, option => option.value);
const initialWebinar = selection.get('webinar');
if (['lanzamiento', 'total'].includes(selection.get('channel'))) {
  state.channel = selection.get('channel');
  if (webinarOptions.includes(initialWebinar)) state.webinar = initialWebinar;
}
$('co-webinar').value = state.webinar;
let activeSummary;

function syncSelection() {
  const url = new URL(window.location.href);
  if (state.channel === 'lanzamiento') {
    url.searchParams.set('channel', state.channel);
    url.searchParams.set('webinar', state.webinar);
  } else {
    if (state.channel === 'total') url.searchParams.set('channel', 'total');
    else url.searchParams.delete('channel');
    url.searchParams.delete('webinar');
  }
  url.searchParams.set('month', selectedPeriod());
  if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  for (const tab of document.querySelectorAll('[data-channel]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.channel === state.channel));
  }
}
const scopeQuery=()=>state.channel==='lanzamiento'?'&webinar='+encodeURIComponent(state.webinar):'';
const fields=[['agendas','Agendas aplicables','number'],['calls','Llamadas efectuadas','number'],['sales','Ventas','number'],['billing','Facturación USD','money'],['attendance','Tasa de asistencia','percent'],['closing','Tasa de cierre','percent']];
const cashField=['cashCollected','Cash collected USD','money'];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=(v,d=1)=>Number(v).toLocaleString('es-AR',{maximumFractionDigits:d});
const fmt=(v,type='number')=>v===null||v===undefined?'—':type==='money'?'USD '+number(v,2):type==='percent'?number(v)+'%':number(v);
const monthName=m=>new Date(m+'-15T12:00:00').toLocaleDateString('es-AR',{month:'long',year:'numeric'});
const monthSelect = $('co-month');
const yearSelect = $('co-year');
const currentDateParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit'
}).formatToParts(new Date());
const currentYear = Number(currentDateParts.find(part => part.type === 'year').value);
const currentMonth = currentDateParts.find(part => part.type === 'month').value;
const currentPeriod = `${currentYear}-${currentMonth}`;
const monthFormatter = new Intl.DateTimeFormat('es-AR', { month: 'long', timeZone: 'UTC' });

function selectPeriod(period) {
  const [year, month] = period.split('-');
  if (!Array.from(yearSelect.options, option => option.value).includes(year)) {
    yearSelect.add(new Option(year, year));
  }
  yearSelect.value = year;
  monthSelect.value = month;
}

function selectedPeriod() {
  return `${yearSelect.value}-${monthSelect.value}`;
}

for (let month = 1; month <= 12; month++) {
  const label = monthFormatter.format(new Date(Date.UTC(2026, month - 1, 1)));
  const value = String(month).padStart(2, '0');
  monthSelect.add(new Option(label[0].toUpperCase() + label.slice(1), value));
}
const firstYear = 2024;
for (let year = currentYear + 1; year >= firstYear; year--) {
  yearSelect.add(new Option(String(year), String(year)));
}
const initialPeriod = selection.get('month');
selectPeriod(/^20\d{2}-(0[1-9]|1[0-2])$/.test(initialPeriod || '') ? initialPeriod : currentPeriod);
$('co-fields').innerHTML=fields.map(([key,label,type])=>`<label>${label}<input name="${key}" type="number" required min="0" max="${type==='percent'?100:1e12}" step="${type==='number'?1:.01}"></label>`).join('');
function card(key,label,type,actual,target){const v=actual[key],goal=target?.[key],ratio=goal>0&&v!==null?v/goal*100:null;const difference=goal!==undefined&&v!==null?v-goal:null;return `<article class="co-card"><div class="co-label">${label}</div><div class="co-number">${fmt(v,type)}</div><div class="co-goal">Objetivo: ${fmt(goal,type)}</div><div class="co-progress" aria-hidden="true"><span style="width:${ratio===null?0:Math.max(0,Math.min(100,ratio))}%"></span></div><div class="co-meta">${ratio===null?'Cumplimiento: —':fmt(ratio,'percent')+' de cumplimiento'}<br>Diferencia: ${difference===null?'—':(difference>0?'+':'')+fmt(difference,type==='percent'?'number':type)+(type==='percent'?' puntos porcentuales':'')}</div>${state.data?.canViewStages?.[key]?`<button type="button" class="co-detail-button" data-stage="${key}" aria-label="Ver detalle de ${esc(label)}">Ver personas y detalle ↗</button>`:''}</article>`;}
const bookingTime = value => value ? new Intl.DateTimeFormat('es-AR', {
  timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23'
}).format(new Date(value)) : '—';
const sourceTime = value => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('es-AR', {
  timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23'
}).format(new Date(value)) : 'fecha no disponible';
const stageLabel = (data,key,label) => (data.liveTotals||data.bookingTotals||data.docTotals) && key==='agendas' ? (data.liveTotals||data.docTotals?'Personas con cita':'Personas con cita confirmada') : label;
function missingAmountNote(totals) {
  const count = Number(totals?.missingAmounts) || 0;
  return count > 0 ? `Hay ${number(count,0)} ${count===1?'venta sin monto cargado':'ventas sin monto cargado'} en GHL; facturación parcial.` : '';
}
function liveSummary(d) {
  const missing = missingAmountNote(d);
  return `<div class="co-note"><strong>Datos actuales de GoHighLevel · última actualización: ${esc(sourceTime(d.verifiedAt))}.</strong><br>${number(d.people,0)} personas con cita · ${number(d.sold,0)} compras (${number(d.sold-d.club,0)} MEG/Costos Rentables + ${number(d.club,0)} Club).${missing?`<p><strong>${esc(missing)}</strong></p>`:''}<p>Se conservan las ${number(d.baselinePeople,0)} personas del corte original (${esc(bookingTime(d.baselineCutoff))}) y se agregan ${number(d.newPeople,0)} personas nuevas con atribución al Webinar 2. Los resultados de sus citas y compras se actualizan desde GoHighLevel.</p><details><summary>¿Qué cuenta y qué no?</summary><p>${esc(d.criteria)} Una fila por persona. Las otras citas figuran en «Otras reservas». Las compras se reconocen según «Producto Adquirido» en GoHighLevel. Club suma a compras sin monto y puede corresponder a una compra anterior al webinar porque GoHighLevel no registra su fecha. La facturación suma sólo los montos cargados.</p></details></div>`;
}
function freshnessStatus(data) {
  if (data.liveTotals) return 'Datos actualizados desde GoHighLevel: ' + sourceTime(data.liveTotals.verifiedAt) + ' · hora Argentina.';
  if (data.docTotals) return 'Datos del documento al corte: ' + sourceTime(data.docTotals.cutoff) + ' · hora Argentina.';
  return 'Datos consultados: ' + new Date(data.consultedAt).toLocaleString('es-AR');
}
function docSummary(d) {
  return `<div class="co-note"><strong>Este lanzamiento se cuenta desde el doc de agendas (corte ${esc(bookingTime(d.cutoff))}).</strong><br>${number(d.people,0)} personas con cita · ${number(d.sold,0)} vendidos (${number(d.sold-d.club,0)} MEG/Costos Rentables + ${number(d.club,0)} Club) · ${number(d.inProgress,0)} en curso · ${number(d.notSold,0)} no vendidos.<details><summary>¿Qué cuenta y qué no?</summary><p>${esc(d.criteria)} Una fila por persona: si tiene varias citas se cuenta la primera y las demás figuran en «Otras reservas». Las ventas de Club suman a «Ventas» sin monto, y pueden ser compras anteriores al webinar porque GoHighLevel no registra la fecha. Antes esta página contaba sólo las citas agendadas durante el vivo (54 personas) y 5 ventas del registro de ventas; desde el 1/12 se cuenta igual que el doc.</p></details></div>`;
}
function bookingSummary(data) {
  if (data.liveTotals) return liveSummary(data.liveTotals);
  if (data.docTotals) return docSummary(data.docTotals);
  if (!data.bookingTotals) return '';
  const {confirmed_at_cutoff:count,reservation_count:reservations,verified_at:verifiedAt}=data.bookingTotals;
  return `<div class="co-note"><strong>${number(count,0)} citas confirmadas al corte del vivo (${esc(bookingTime(data.event.bookingCutoff))}).</strong><br>GoHighLevel · ${number(reservations,0)} reservas confirmadas al ${esc(bookingTime(verifiedAt))}.<details><summary>¿Por qué «reservas» y «personas» no coinciden?</summary><p>Las <b>reservas</b> son cada cita registrada en GoHighLevel; una misma persona puede tener más de una. La tarjeta <b>Personas con cita confirmada</b> cuenta una sola vez a cada persona. Por eso las reservas pueden ser más que las personas. Y el corte del vivo es una foto de ese momento; después se siguieron sumando reservas.</p></details></div>`;
}
const emptyTargets = data => `<div class="co-empty"><strong>Todavía no hay objetivos cargados ${data.event?'para este lanzamiento':data.channel==='total'?'para el total de este mes':'para este mes'}.</strong><br>Los resultados reales se muestran igual. ${data.canEdit?'Podés cargarlos con «Cargar / editar objetivos».':'Pueden cargarlos Mati y Leo desde esta pantalla.'}</div>`;
function monthlyNote(data) {
  if (data.event) return '';
  if (data.channel === 'total') return '<div class="co-note"><strong>Evergreen + Lanzamiento, por mes de agenda.</strong><br>Un evento puede incluir agendas de otros meses. Lanzamiento conserva el criterio de cada evento; no equivale a sumar el evento completo a este mes. Los objetivos del total son propios: no se suman las metas de las otras pestañas.</div>';
  return '<div class="co-note">Evergreen <strong>no incluye Webinar ni Lanzamiento</strong>, por eso estos números pueden no coincidir con el ranking del inicio, que suma todos los orígenes.</div>';
}
// SOL-261221-06: el closer de agendas y llamadas es el asignado a la cita; en ventas, el responsable del comprobante.
function closerNote(data){return data.appointmentClosers===false?'<p class="co-meta">El calendario no respondió: el closer de agendas y llamadas se muestra con el dato del contacto, no con el asignado a la cita.</p>':'<p class="co-meta">Closer: en agendas y llamadas, el asignado a la cita en el calendario; en ventas, el responsable de venta del comprobante.</p>';}
function closerCell(r){return esc(r.closer)+(r.closerSource==='campo'?'<small class="co-attribution">Sin cita en el calendario para ese día: closer cargado en el contacto.</small>':'');}
function cashCard(data) {
  const available=data.cashAvailable!==false&&data.actual.cashCollected!=null;
  return `<article class="co-card co-cash-card"><div class="co-label">Cash collected USD</div><div class="co-number">${fmt(available?data.actual.cashCollected:null,'money')}</div><p class="co-meta">${available?'Cobrado neto acumulado de este lanzamiento. Incluye pagos y cuotas conciliados, acreditados hasta hoy, de todos los meses.':'Cash collected pendiente de consulta. Reintentá con Actualizar resultados.'}</p>${available&&data.canViewStages?.cashCollected?'<button type="button" class="co-detail-button" data-stage="cashCollected" aria-label="Ver detalle de Cash collected USD">Ver cobros y detalle ↗</button>':''}</article>`;
}
function render(data){const {actual:a,target:t,closers}=data;const columns=data.event?[...fields.slice(0,4),cashField,...fields.slice(4)]:fields;const tableValue=(row,key,type)=>fmt(key==='cashCollected'&&data.cashAvailable===false?null:row[key],type);const current=!data.event&&data.month===currentPeriod; $('co-results').innerHTML=`<h2 class="co-month-heading">${data.event?esc(data.event.label):(data.channel==='total'?'Total mensual · ':'Evergreen · ')+esc(monthName(data.month))}</h2><p class="co-meta">${data.event?'Todas las fechas del lanzamiento. ':''}${current?'Mes en curso · resultados parciales. ':''}${!t&&data.legacyTarget?'Existe un objetivo anterior sin canal asignado; no se aplica automáticamente a esta pestaña. ':''}${t?'Objetivos guardados · '+esc(new Date(t.updatedAt).toLocaleString('es-AR')):''}</p>${t?'':emptyTargets(data)}${monthlyNote(data)}${bookingSummary(data)}${closerNote(data)}${data.crmAvailable===false?'<p class="co-meta">El CRM no respondió. Las llamadas pueden estar incompletas y falta consultar ventas y facturación.</p>':''}<div class="co-funnel">${fields.slice(0,4).map(([k,l,type])=>card(k,stageLabel(data,k,l),type,a,t)).join('')}</div><div class="co-rates">${data.event?cashCard(data):card('fortnightAverage','Promedio de agendas por quincena','number',a,t?{fortnightAverage:t.agendas/2}:null)}${fields.slice(4).map(([k,l,type])=>card(k,l,type,a,t)).join('')}</div><p class="co-meta">Ticket promedio real: <b>${fmt(a.ticket,'money')}</b> · Ticket objetivo: <b>${fmt(t?.sales?t.billing/t.sales:null,'money')}</b></p><section class="co-panel"><h2>Detalle real por closer</h2><div class="co-closer-cards">${closers.length?closers.map(r=>`<article class="co-closer-card"><h3>${esc(r.closer)}</h3><dl>${columns.map(([k,l,type])=>`<div><dt>${k==='agendas'?stageLabel(data,k,'Agendas'):l.replace(' efectuadas','').replace(' USD','')}</dt><dd>${tableValue(r,k,type)}</dd></div>`).join('')}</dl></article>`).join(''):'<p class="co-meta">Sin registros para esta selección.</p>'}<article class="co-closer-card co-closer-total"><h3>Total equipo</h3><dl>${columns.map(([k,l,type])=>`<div><dt>${k==='agendas'?stageLabel(data,k,'Agendas'):l.replace(' efectuadas','').replace(' USD','')}</dt><dd>${tableValue(a,k,type)}</dd></div>`).join('')}</dl></article></div><div class="co-scroll co-closer-table"><table><thead><tr><th>Closer</th><th>${stageLabel(data,'agendas','Agendas aplicables')}</th><th>Llamadas</th><th>Ventas</th><th>Facturación</th>${data.event?'<th>Cash collected USD</th>':''}<th>Asistencia</th><th>Cierre</th></tr></thead><tbody>${closers.length?closers.map(r=>`<tr><td>${esc(r.closer)}</td>${columns.map(([k,,type])=>`<td>${tableValue(r,k,type)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${columns.length+1}">Sin registros para esta selección.</td></tr>`}</tbody><tfoot><tr><th>Total equipo</th>${columns.map(([k,,type])=>`<th>${tableValue(a,k,type)}</th>`).join('')}</tr></tfoot></table></div></section>${data.event&&data.canViewLeads?'<section class="co-panel" id="co-compare"><h2>Webinar 1 vs Webinar 2</h2><p class="co-meta">Consultando…</p></section>':''}`;if(data.event&&data.canViewLeads)loadComparison();}
const products=p=>Object.entries(p).map(([k,v])=>`${v} ${esc(k)}`).join(', ')||'—';
function comparisonSource(webinar) {
  if (webinar.liveTotals) return `${esc(webinar.label)}: GoHighLevel actualizado al ${esc(sourceTime(webinar.liveTotals.verifiedAt))} (hora Argentina), una fila por persona; ${number(webinar.liveTotals.baselinePeople,0)} del corte original y ${number(webinar.liveTotals.newPeople,0)} nuevas. Las compras incluyen Club sin monto. ${esc(missingAmountNote(webinar.liveTotals))}`;
  if (webinar.docTotals) return `${esc(webinar.label)}: filas del documento de agendas al corte ${esc(sourceTime(webinar.docTotals.cutoff))}, una por persona; las ventas incluyen Club sin monto.`;
  return `${esc(webinar.label)}: agendas y ventas del CRM de lanzamientos.`;
}
async function loadComparison(){
 const id=state.loadId;
 try{
  const {webinars}=await window.http.getJson('/api/metricas/commercial-objectives/comparison');
  const box=$('co-compare');if(id!==state.loadId||!box)return;
  const rows=[['Agendas (personas con cita)',w=>number(w.agendas,0)],['Canceladas',w=>number(w.cancelled,0)],['No show',w=>number(w.noShow,0)],['Llamadas hechas',w=>number(w.calls,0)],['Todavía por hacerse',w=>number(w.pending,0)],['Cita pasada sin resultado cargado',w=>number(w.withoutResult,0)],['Compraron',w=>`${number(w.sales,0)} (${products(w.products)})`],['Compra sobre llamadas hechas',w=>fmt(w.salesOverCalls,'percent')],['Cancelan o no show sobre las ya resueltas',w=>fmt(w.lostOverResolved,'percent')],['Facturación (monto de venta)',w=>fmt(w.billing,'money')]];
  box.innerHTML=`<h2>Webinar 1 vs Webinar 2</h2><div class="co-scroll"><table><thead><tr><th></th>${webinars.map(w=>`<th>${esc(w.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(([l,f])=>`<tr><td>${l}</td>${webinars.map(w=>`<td>${f(w)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="co-meta">${webinars.map(comparisonSource).join(' ')} «Ya resueltas» = llamadas hechas + canceladas + no show. La facturación es el monto de la venta, no lo cobrado a la fecha.</p>`;
 }catch(e){const box=$('co-compare');if(box&&id===state.loadId)box.innerHTML='<h2>Webinar 1 vs Webinar 2</h2><p class="co-error">'+esc(e.message||'No se pudo consultar la comparación.')+'</p>';}
}
async function load(options = {}) {
  const month = selectedPeriod();
  const url = '/api/metricas/commercial-objectives?month=' + encodeURIComponent(month) +
    '&channel=' + state.channel + scopeQuery() + (options.refresh===true&&state.channel==='lanzamiento'?'&refresh=1':'');
  if (activeSummary?.url === url) return;
  activeSummary?.controller.abort();
  const controller = new AbortController();
  activeSummary = { url, controller };
  const id = ++state.loadId;
  syncSelection();
  state.data = null;
  state.detailId++;
  state.historyId++;
  state.leadId++;
  state.leads = [];
  $('co-detail-dialog').close();
  const launch = state.channel === 'lanzamiento';
  $('co-period').hidden = launch;
  $('co-webinar-control').hidden = !launch;
  $('co-history-button').hidden = launch;
  $('co-lead-panel').hidden = true;
  $('co-leads').hidden = true;
  $('co-lead-search').value = '';
  $('co-lead-status').value = '';
  $('co-channel-description').textContent = launch
    ? 'Elegí la etiqueta del lanzamiento. Incluye todas sus fechas y tiene objetivos propios. Sin identificar reúne registros sin evidencia suficiente para asignarlos a un evento.'
    : state.channel === 'total'
      ? 'Total mensual: Evergreen + Lanzamiento según el mes de agenda, con objetivos propios e independientes.'
      : 'Evergreen: resultados habituales, excluyendo Webinar y Lanzamiento. Objetivos independientes por mes.';
  $('co-history').hidden = true;
  $('co-editor').hidden = true;
  $('co-edit').hidden = true;
  $('co-results').innerHTML = '';
  $('co-status').className = '';
  $('co-status').textContent = 'Consultando objetivos y resultados reales…';
  try {
    const data = await window.http.getJson(url, {signal:controller.signal});
    if (id !== state.loadId) return;
    state.data = data;
    render(data);
    $('co-edit').hidden = !data.canEdit;
    $('co-lead-panel').hidden = data.canViewLeads !== true;
    $('co-agendas-tab').hidden = data.canViewLeads !== true;
    if (selection.get('view') === 'agendas' && !state.agendasAsked && data.canViewLeads === true) { state.agendasAsked = true; showAgendas(); }
    $('co-status').textContent = freshnessStatus(data);
  } catch (e) {
    if (id !== state.loadId) return;
    $('co-status').className = 'co-error';
    $('co-status').textContent = e.message || 'No se pudieron cargar los resultados. Reintentá con Actualizar resultados.';
  } finally {
    if (activeSummary?.controller === controller) activeSummary = null;
  }
}
$('co-webinar').addEventListener('change',()=>{state.webinar=$('co-webinar').value;load();});
monthSelect.addEventListener('change', ()=>load());
yearSelect.addEventListener('change', ()=>load());
$('co-refresh').addEventListener('click',()=>load({refresh:true}));
$('co-edit').onclick=()=>{if(!state.data?.canEdit)return;for(const [key] of fields)$('co-form').elements[key].value=state.data.target?.[key]??'';$('co-example').hidden=state.data.month!=='2026-11'||state.channel!=='evergreen';$('co-editor-title').textContent=state.data.event?'Objetivos · '+state.data.event.label:state.channel==='total'?'Objetivos · Total mensual':'Objetivos del mes';$('co-editor-description').textContent=state.data.event?'Se guardan para este lanzamiento completo, independientemente del mes.':state.channel==='total'?'Se guardan sólo para el total de este mes. Las metas de Evergreen y Lanzamiento se conservan.':'Se guardan para este mes. Los objetivos de otros meses se conservan.';$('co-save-status').textContent='';$('co-editor').hidden=false;$('co-editor').scrollIntoView({behavior:'smooth'});};
$('co-example').onclick=()=>{const reference={agendas:170,calls:77,sales:19,billing:67000,attendance:45,closing:25};for(const [k,v]of Object.entries(reference))$('co-form').elements[k].value=v;};
$('co-cancel').onclick=()=>{$('co-editor').hidden=true;};
$('co-form').onsubmit=async e=>{e.preventDefault();if(state.saving||!state.data?.canEdit)return;const month=state.data.month;const payload={month,channel:state.channel,webinar:state.channel==='lanzamiento'?state.webinar:'all',...Object.fromEntries(fields.map(([k])=>[k,Number($('co-form').elements[k].value)]))};state.saving=true;$('co-webinar').disabled=true;$('co-save').disabled=true;monthSelect.disabled=true;yearSelect.disabled=true;$('co-refresh').disabled=true;try{await window.http.postJson('/api/metricas/commercial-objectives',payload);await load();if(state.data)$('co-status').textContent='Objetivos guardados correctamente.';else $('co-status').textContent='Los objetivos se guardaron, pero no se pudieron actualizar los resultados. Reintentá con Actualizar resultados.';}catch(error){$('co-save-status').textContent=error.message||'No se pudieron guardar los objetivos.';}finally{state.saving=false;$('co-webinar').disabled=false;$('co-save').disabled=false;monthSelect.disabled=false;yearSelect.disabled=false;$('co-refresh').disabled=false;}};
$('co-history-button').onclick=async()=>{
  const id=++state.historyId,year=yearSelect.value,channel=state.channel;
  $('co-history').hidden=false;
  $('co-history-content').textContent='Cargando comparación de '+year+'…';
  try {
    const {months}=await window.http.getJson('/api/metricas/commercial-objectives/history?year='+year+'&channel='+channel+scopeQuery());
    if(id!==state.historyId)return;
    const note=channel==='total'
      ? 'Cada celda muestra real / objetivo del total mensual. Estas metas son independientes de Evergreen y Lanzamiento. Seleccioná un mes para consultar sus resultados y metas.'
      : 'Cada celda muestra real / objetivo. Seleccioná un mes para consultar o editar sus metas.';
    $('co-history-content').innerHTML='<p class="co-meta">'+note+'</p><div class="co-scroll"><table><thead><tr><th>Mes</th>'+fields.map(([,label])=>'<th>'+label+'</th>').join('')+'</tr></thead><tbody>'+months.map(r=>`<tr><td><button data-month="${r.month}">${esc(monthName(r.month))}</button></td>${fields.map(([key,,type])=>`<td>${fmt(r.actual[key],type)} / ${fmt(r.target?.[key],type)}</td>`).join('')}</tr>`).join('')+'</tbody></table></div>';
    for(const button of $('co-history-content').querySelectorAll('[data-month]'))button.onclick=()=>{if(state.saving)return;selectPeriod(button.dataset.month);load();};
  }catch(e){if(id===state.historyId)$('co-history-content').textContent=e.message||'No se pudo consultar el historial.';}
};
for(const button of document.querySelectorAll('[data-channel]'))button.onclick=()=>{if(state.saving)return;if(state.agendasOn){hideAgendas();if(button.dataset.channel===state.channel){syncSelection();load();return;}}else if(button.dataset.channel===state.channel)return;state.channel=button.dataset.channel;load();};
const date=value=>value?new Date(String(value).length===10?value+'T12:00:00':value).toLocaleDateString('es-AR',{timeZone:'UTC'}):'—';
function renderLeads(){const closer=$('co-lead-closer').value,status=$('co-lead-status').value,search=$('co-lead-search').value.toLocaleLowerCase('es');const rows=state.leads.filter(r=>(!closer||r.closer===closer)&&(!status||r.status===status)&&r.name.toLocaleLowerCase('es').includes(search));const summary=['Asistió','Ausente','Cancelada','Pendiente','Sin resultado','Sin clasificar'].map(s=>s+': '+rows.filter(r=>r.status===s).length).join(' · ');const note=state.data?.liveTotals?'Una fila por persona, con el resultado actual de su cita en GoHighLevel. Se conservan las personas del corte original y se agregan las nuevas atribuidas al Webinar 2.':`Incluye agendas que no aplican, por eso puede diferir de «Agendas aplicables» del embudo. ${state.data?.bookingTotals?'Una fila por persona. El detalle incluye contactos que solo tuvieron reservas canceladas.':'Incluye canceladas. Son registros de agenda del CRM, no un conteo de reservas confirmadas del vivo.'}`;$('co-lead-content').innerHTML=`<p class="co-meta">${rows.length} ${state.data?.liveTotals?'personas':'agendas'} · ${summary}</p><p class="co-meta">${note} ${state.data?.event?'Se muestran todas las fechas del lanzamiento seleccionado.':''}</p><div class="co-scroll"><table><thead><tr><th>Prospecto</th><th>Closer</th><th>Agenda</th><th>Llamada</th><th>Estado</th><th>Calificación</th><th>Contacto</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${closerCell(r)}</td><td>${date(r.agenda)}</td><td>${date(r.callDate)}</td><td>${esc(r.status)}</td><td>${esc(r.applies)}</td><td>${r.ghlid?personLinks(r):'—'}</td></tr>`).join('')||'<tr><td colspan="7">Sin leads para estos filtros.</td></tr>'}</tbody></table></div>`;}
const detailDialog=$('co-detail-dialog');
$('co-detail-close').onclick=()=>detailDialog.close();
function personLinks(r){return r.ghlid?`<a href="/contacto-estado/?ghlId=${encodeURIComponent(r.ghlid)}" target="_blank" rel="noopener noreferrer">Ver ficha ↗</a> · <a href="https://app.gohighlevel.com/v2/location/WU2z8kl23Dr3IyBW1hv5/contacts/detail/${encodeURIComponent(r.ghlid)}" target="_blank" rel="noopener noreferrer">GHL ↗</a>`:'Sin contacto vinculado';}
function otherBookingDetails(rows) {
 if (!rows?.length) return '';
 return `<details><summary>Otras reservas (${rows.length})</summary><ul>${rows.map(r=>
   r.label?`<li>${esc(r.label)}</li>`:`<li>${esc(bookingTime(r.startsAt))} · ${r.durationMinutes} min · ${esc(r.status)} · ${esc(r.closer)}</li>`
 ).join('')}</ul></details>`;
}
function renderDetails(){
 const search=$('co-detail-search').value.toLocaleLowerCase('es'),closer=$('co-detail-closer').value;
 const rows=state.detailRows.filter(r=>(!closer||r.closer===closer)&&(!search||`${r.name} ${r.product||''}`.toLocaleLowerCase('es').includes(search)));
 const cash=state.detailStage==='cashCollected';
 const financial=cash||['sales','billing'].includes(state.detailStage);
 const bookings=!financial&&Boolean(state.data?.bookingTotals);
 $('co-detail-count').textContent=`${rows.length} ${cash?(rows.length===1?'comprobante':'comprobantes'):financial?'ventas':'registros'}${financial?' · '+fmt(rows.reduce((n,r)=>n+r.amount,0),'money'):''}`;
 $('co-detail-content').innerHTML=`<div class="co-scroll"><table><thead><tr><th>Persona</th><th>Closer</th>${bookings?'<th>Reservada</th><th>Duración</th>':''}<th>Agenda</th><th>${cash?'Acreditación':financial?'Venta':'Llamada'}</th><th>${financial?'Producto':'Estado CRM'}</th>${financial?`<th>${cash?'Cobro neto USD':'Facturación'}</th>`:''}<th>Ficha</th></tr></thead><tbody>${rows.map(r=>`<tr><td><strong>${esc(r.name)}</strong>${r.attribution?`<small class="co-attribution">${esc(r.attribution)}</small>`:''}${otherBookingDetails(r.otherBookings)}</td><td>${closerCell(r)}</td>${bookings?`<td>${bookingTime(r.bookedAt)}</td><td>${r.durationMinutes==null?'—':r.durationMinutes+' min'}</td>`:''}<td>${date(r.agenda)}</td><td>${date(r.date)}</td><td>${esc(financial?r.product:r.status)}</td>${financial?`<td>${fmt(r.amount,'money')}</td>`:''}<td>${personLinks(r)}</td></tr>`).join('')||`<tr><td colspan="${financial?7:bookings?8:6}">${cash?'Sin cobros':'Sin personas'} para estos filtros.</td></tr>`}</tbody></table></div>`;
}
for(const id of ['co-detail-search','co-detail-closer'])$(id).addEventListener('input',renderDetails);
$('co-results').addEventListener('click',async event=>{
 const button=event.target.closest('[data-stage]');
 if(!button||!state.data)return;
 const stage=button.dataset.stage,id=++state.detailId,expected=state.data.actual[stage];
 state.detailStage=stage;state.detailRows=[];
 $('co-detail-title').textContent=stageLabel(state.data,stage,[...fields,cashField].find(([key])=>key===stage)[1])+' · '+(state.data.event?.label||monthName(state.data.month));
 $('co-detail-search').value='';$('co-detail-closer').innerHTML='<option value="">Todos los closers</option>';
 $('co-detail-count').textContent='';$('co-detail-note').textContent='';$('co-detail-content').textContent=stage==='cashCollected'?'Consultando cobros…':'Consultando personas…';
 if(!detailDialog.open)detailDialog.showModal();
 try{
  const data=await window.http.getJson('/api/metricas/commercial-objectives/details?month='+encodeURIComponent(selectedPeriod())+'&channel='+state.channel+scopeQuery()+'&stage='+stage);
  if(id!==state.detailId)return;
  state.detailRows=data.details;
  $('co-detail-closer').innerHTML='<option value="">Todos los closers</option>'+[...new Set(data.details.map(r=>r.closer))].sort().map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
  $('co-detail-note').textContent=Math.abs(data.total-expected)>.01?'Los datos cambiaron desde la consulta del resumen. Actualizá los resultados para comparar.':stage==='cashCollected'?'Cada fila corresponde a un cobro neto conciliado y acreditado hasta hoy. Incluye pagos iniciales y cuotas de todos los meses atribuidos a este lanzamiento.':state.data?.liveTotals?(stage==='agendas'?'Una fila por persona, con datos actuales de GoHighLevel. Las otras citas figuran en Otras reservas.':stage==='calls'?'Personas con llamada marcada como efectuada en los datos actuales de GoHighLevel.':`Una fila por persona que figura con compra en «Producto Adquirido» de GoHighLevel. Club cuenta sin monto y puede ser una compra anterior al webinar. La facturación suma sólo los montos cargados. ${missingAmountNote(state.data.liveTotals)}`):stage==='agendas'&&state.data?.docTotals?'Una fila por persona, igual que el doc de agendas. Si tiene varias citas se cuenta la primera; las demás figuran en Otras reservas.':stage==='agendas'&&state.data?.bookingTotals?'Una fila por persona. Se cuenta la primera cita confirmada por fecha. Las demás figuran en Otras reservas.':stage==='agendas'?'Incluye todas las agendas aplicables del CRM, también las canceladas. No equivale al conteo de reservas confirmadas del vivo.':stage==='calls'?'Personas con agenda aplicable y llamada marcada como efectuada.':'Cada fila corresponde a una venta; una persona puede tener más de una. La suma corresponde a Facturación USD.';
  renderDetails();
 }catch(e){if(id===state.detailId)$('co-detail-content').textContent=e.message||'No se pudo consultar el detalle.';}
});
for(const id of ['co-lead-closer','co-lead-status','co-lead-search'])$(id).addEventListener('input',renderLeads);
$('co-leads-button').onclick=async()=>{if(state.data?.canViewLeads!==true)return;const id=++state.leadId;$('co-leads').hidden=false;$('co-lead-content').textContent='Consultando leads y asistencia…';try{const data=await window.http.getJson('/api/metricas/commercial-objectives/leads?month='+encodeURIComponent(selectedPeriod())+'&channel='+state.channel+scopeQuery());if(id!==state.leadId)return;state.leads=data.leads;$('co-lead-closer').innerHTML='<option value="">Todos</option>'+[...new Set(data.leads.map(r=>r.closer))].sort().map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');renderLeads();}catch(e){if(id===state.leadId)$('co-lead-content').textContent=e.message||'No se pudieron consultar los leads.';}};

// Pestaña «Agendas del webinar»: una fila por persona con la columna de compra (SOL-261216-27).
const agendasHidden=['co-channel-description','co-status','co-results'];
const agendasToolbar=$('co-period').parentElement;
const timeFmt=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dayFmt=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',day:'2-digit',month:'2-digit',year:'numeric'});
function setAgendasVisible(on){
  state.agendasOn=on;
  $('co-agendas').hidden=!on;
  $('co-agendas-tab').setAttribute('aria-pressed',String(on));
  agendasToolbar.hidden=on;
  for(const id of agendasHidden)$(id).hidden=on;
  for(const id of ['co-lead-panel','co-editor','co-history'])if(on)$(id).hidden=true;
  if(on)for(const tab of document.querySelectorAll('[data-channel]'))tab.setAttribute('aria-pressed','false');
}
function hideAgendas(){state.agendasId++;setAgendasVisible(false);const url=new URL(window.location.href);url.searchParams.delete('view');window.history.replaceState(null,'',url);}
function renderAgendas(){
  const buy=$('co-agendas-buy').value,closer=$('co-agendas-closer').value,search=$('co-agendas-search').value.toLocaleLowerCase('es');
  const rows=state.agendasRows.filter(r=>(!buy||r.compra.includes(buy))&&(!closer||r.closer===closer)&&(!search||r.nombre.toLocaleLowerCase('es').includes(search)));
  const bought=rows.filter(r=>!r.compra.includes('No compró')).length;
  $('co-agendas-count').textContent=`${rows.length} personas · ${bought} compraron · ${rows.length-bought} no compraron`;
  $('co-agendas-content').innerHTML=`<div class="co-scroll"><table><thead><tr><th>Contacto en GHL</th><th>Fecha</th><th>Hora</th><th>Duración</th><th>Closer</th><th>Setter webinar</th><th>Estado</th><th>Compra</th><th>Otras reservas</th></tr></thead><tbody>${rows.map(r=>{const d=new Date(r.inicio);return `<tr><td><strong>${esc(r.nombre)}</strong><br>${personLinks(r)}</td><td>${dayFmt.format(d)}</td><td>${timeFmt.format(d)}</td><td>${r.duracion==null?'—':r.duracion+' min'}</td><td>${esc(r.closer)}</td><td>${esc(r.setter||'—')}</td><td>${esc(r.estado)}</td><td>${r.compra.map(c=>`<span class="co-buy ${c==='No compró'?'co-buy-no':'co-buy-yes'}">${esc(c)}</span>`).join(' ')}</td><td>${r.otras_reservas.length?esc(r.otras_reservas.join(' · ')):'—'}</td></tr>`;}).join('')||'<tr><td colspan="9">Sin personas para estos filtros.</td></tr>'}</tbody></table></div>`;
}
async function showAgendas(){
  if(state.saving)return;
  activeSummary?.controller.abort();activeSummary=null;state.loadId++;
  setAgendasVisible(true);
  const url=new URL(window.location.href);url.searchParams.set('view','agendas');window.history.replaceState(null,'',url);
  const id=++state.agendasId;
  $('co-agendas-content').textContent='Consultando agendas…';
  try{
    const data=await window.http.getJson('/api/metricas/commercial-objectives/webinar-agendas');
    if(id!==state.agendasId)return;
    state.agendasRows=data.rows;
    $('co-agendas-note').textContent=`${data.label} · una fila por persona con cita confirmada o realizada desde el 25/11 (las canceladas no figuran). Compra: según «Producto Adquirido» de GoHighLevel al corte ${bookingTime(data.cutoff)}${data.liveSales?', más las ventas registradas después en el CRM (no incluyen Club)':'; las ventas posteriores no se pudieron consultar ahora'}. «No compró» incluye a quienes todavía tienen la llamada pendiente.`;
    $('co-agendas-closer').innerHTML='<option value="">Todos</option>'+[...new Set(data.rows.map(r=>r.closer))].sort().map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
    renderAgendas();
  }catch(e){if(id===state.agendasId)$('co-agendas-content').textContent=e.message||'No se pudieron consultar las agendas.';}
}
state.agendasId=0;state.agendasRows=[];
$('co-agendas-tab').onclick=()=>{if(!state.agendasOn)showAgendas();};
for(const id of ['co-agendas-buy','co-agendas-closer','co-agendas-search'])$(id).addEventListener('input',renderAgendas);

load();
})();
