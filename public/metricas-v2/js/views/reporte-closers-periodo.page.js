(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'USD '+Number(v||0).toLocaleString('es-AR',{maximumFractionDigits:2});
const dmy=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
const ISO=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'});
const shift=(d,days)=>ISO.format(new Date(Date.parse(d+'T12:00:00Z')+days*86400000));
const params=new URLSearchParams(window.location.search);
const today=ISO.format(new Date());
$('rc-to').value=/^\d{4}-\d{2}-\d{2}$/.test(params.get('to')||'')?params.get('to'):today;
$('rc-from').value=/^\d{4}-\d{2}-\d{2}$/.test(params.get('from')||'')?params.get('from'):shift($('rc-to').value,-8);
let loadId=0;
const COLS=[['agendas','Agendas'],['asistieron','Asistieron'],['compraron','Compraron'],['inasistencias','Inasistencias'],['canceladas','Canceladas'],['pendientes','Pendientes'],['sinClasificar','Sin clasificar']];
function names(list,label,extra){
  if(!list.length)return '';
  return `<h4>${label} (${list.length})</h4><ul>${list.map(i=>`<li>${esc(i.nombre)} <span class="co-meta">· llamada ${dmy(i.fechaLlamada)}${extra?extra(i):''}</span></li>`).join('')}</ul>`;
}
function detail(c){
  const sales=c.listaVentas.length?`<h4>Ventas (${c.ventas}${c.ventasClub?` · ${c.ventasClub} del Club`:''}) · ${money(c.facturacion)}</h4><div class="co-scroll"><table><thead><tr><th>Cliente</th><th>Closer</th><th>Fecha agenda</th><th>Fecha venta</th><th>Producto</th><th>Monto</th></tr></thead><tbody>${c.listaVentas.map(v=>`<tr><td>${esc(v.cliente)}</td><td>${esc(v.closer)}</td><td>${dmy(v.fechaAgenda)}</td><td>${dmy(v.fechaVenta)}</td><td>${esc(v.producto)}${v.club?' <strong>(Club)</strong>':''}</td><td>${money(v.monto)}</td></tr>`).join('')}</tbody></table></div>`:'<h4>Ventas</h4><p class="co-meta">Sin ventas en el período.</p>';
  const nocompra=c.sinCompra.length?`<h4>Asistieron y no compraron (${c.sinCompra.length})</h4><div class="co-scroll"><table><thead><tr><th>Persona</th><th>Llamada</th><th>Nota del closer en GHL</th></tr></thead><tbody>${c.sinCompra.map(i=>`<tr><td>${esc(i.nombre)}</td><td>${dmy(i.fechaLlamada)}</td><td style="white-space:pre-wrap">${esc(i.nota)}</td></tr>`).join('')}</tbody></table></div>`:'<h4>Asistieron y no compraron</h4><p class="co-meta">Ninguno.</p>';
  const alerts=c.alertas.length?`<h4>Alertas (${c.alertas.length})</h4><ul>${c.alertas.map(a=>`<li>${a.informativo?'ℹ️':'⚠️'} <strong>${esc(a.nombre)}</strong>: ${esc(a.detalle)}</li>`).join('')}</ul>`:'';
  return sales+nocompra+names(c.inasistenciasLista,'Inasistencias')+names(c.canceladasLista,'Canceladas')+names(c.pendientesLista,'Pendientes (llamada todavía no realizada)')+names(c.sinClasificarLista,'Sin clasificar (llamada vencida sin resultado)',i=>i.compro?' · compró':'')+alerts;
}
function render(d){
  const head=`<th>Closer</th>${COLS.map(([,l])=>`<th>${l}</th>`).join('')}<th>Ventas</th><th>Facturación</th>`;
  const row=c=>`<tr><td><strong>${esc(c.closer)}</strong>${c.esCloser?'':' <span class="co-meta">(no es closer)</span>'}</td>${COLS.map(([k])=>`<td>${c[k]}</td>`).join('')}<td>${c.ventas}${c.ventasClub?` <span class="co-meta">(${c.ventasClub} Club)</span>`:''}</td><td>${money(c.facturacion)}</td></tr>`;
  const t=d.totals;
  $('rc-results').innerHTML=`${d.warnings.map(w=>`<div class="co-note">${esc(w)}</div>`).join('')}<h2 class="co-month-heading">${dmy(d.from)} al ${dmy(d.to)}</h2><div class="co-scroll"><table><thead><tr>${head}</tr></thead><tbody>${d.closers.map(row).join('')}<tr><td><strong>Total</strong></td>${COLS.map(([k])=>`<td><strong>${t[k]}</strong></td>`).join('')}<td><strong>${t.ventas}${t.ventasClub?` (${t.ventasClub} Club)`:''}</strong></td><td><strong>${money(t.facturacion)}</strong></td></tr></tbody></table></div>${d.closers.map(c=>`<details class="co-panel"><summary><strong>${esc(c.closer)}</strong> · ${c.agendas} agendas · ${c.ventas} ventas${c.alertas.filter(a=>!a.informativo).length?` · ⚠️ ${c.alertas.filter(a=>!a.informativo).length}`:''}</summary>${detail(c)}</details>`).join('')}`;
}
async function run(){
  const from=$('rc-from').value,to=$('rc-to').value,id=++loadId;
  if(!from||!to){$('rc-status').textContent='Elegí las dos fechas.';return;}
  const url=new URL(window.location.href);url.searchParams.set('from',from);url.searchParams.set('to',to);window.history.replaceState(null,'',url);
  $('rc-status').className='';$('rc-status').textContent='Consultando agendas, ventas y notas…';$('rc-results').innerHTML='';
  try{
    const data=await window.http.getJson('/api/metricas/commercial-objectives/closer-report?from='+from+'&to='+to);
    if(id!==loadId)return;
    $('rc-status').textContent='Actualizado '+new Date(data.consultedAt).toLocaleTimeString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
    render(data);
  }catch(e){if(id!==loadId)return;$('rc-status').className='co-error';$('rc-status').textContent=e.message||'No se pudo armar el reporte.';}
}
$('rc-run').addEventListener('click',run);
run();
})();
