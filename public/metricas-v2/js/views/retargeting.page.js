// Retargeting webinar (SOL-261207-10): lista repartida entre los setters; cada uno anota contacto, resultado y fechas.
(() => {
  const $ = (id) => document.getElementById(id);
  const API = '/api/metricas/retargeting';
  let filas = [], admin = false, miSetter = null, setters = [], resultados = {}, resumenSrv = [], limite = 60;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plegar = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const hoy = () => new Date().toLocaleDateString('sv', { timeZone: 'America/Argentina/Cordoba' });
  const solo = (s) => String(s || '').replace(/\D/g, '');

  async function pedir(ruta = '', opciones = {}) {
    const r = await fetch(API + ruta, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opciones });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.message || 'No se pudo completar la operación.');
    return data;
  }
  function aviso(texto, error = false) { const a = $('rtAviso'); a.textContent = texto; a.classList.toggle('is-error', error); }

  function filtradas() {
    const setter = $('rtSetter').value, estado = $('rtEstado').value, rubro = $('rtRubro').value, q = plegar($('rtBuscar').value);
    return filas.filter((f) => {
      if (admin && setter && (setter === '__sin' ? f.setter : f.setter !== setter)) return false;
      if (rubro && f.rubro !== rubro) return false;
      if (estado === 'pendientes' && f.contactado === 'si') return false;
      if (estado === 'contactados' && f.contactado !== 'si') return false;
      if (estado === 'seguir' && !(f.fecha_proximo && f.fecha_proximo <= hoy())) return false;
      if (q && !plegar(`${f.nombre} ${f.mail} ${f.telefono} ${f.whatsapp} ${f.instagram}`).includes(q)) return false;
      return true;
    });
  }

  function tarjetas() {
    const items = admin ? resumenSrv : resumenSrv.slice(0, 1);
    $('rtResumen').innerHTML = items.map((r) => `<div class="rt-card${admin && $('rtSetter').value === r.setter ? ' is-activa' : ''}"><b>${esc(r.setter)}</b><span>${r.total} contactos · ${r.contactados} contactados · ${r.agendaron} agendaron${r.compraron ? ` · ${r.compraron} compraron` : ''}</span></div>`).join('');
  }

  function celdaDatos(f) {
    const linea = (k, v) => (v ? `<em>${k}:</em> ${esc(v)}<br>` : '');
    return linea('Rubro', f.rubros || f.rubro) + linea('Inversión', f.inversion) + linea('Facturación', f.facturacion) + linea('Por qué no agendó', f.motivo_no_agendo)
      + linea('¿Decide solo?', f.decide_solo) + linea('Cuándo quiere empezar', f.cuando_empezar) + linea('Vende a', f.vende_a) + linea('Alta', f.fecha_alta) + (f.ex_club ? '<em>Ex Club</em>' : '');
  }

  function render() {
    const lista = filtradas();
    $('rtCuenta').textContent = `${lista.length} de ${filas.length}`;
    $('rtCuerpo').innerHTML = lista.slice(0, limite).map((f) => {
      const wa = solo(f.whatsapp || f.telefono);
      const ghlId = String(f.ghlid || '').trim();
      const ghlUrl = ghlId ? `https://app.gohighlevel.com/v2/location/WU2z8kl23Dr3IyBW1hv5/contacts/detail/${encodeURIComponent(ghlId)}` : '';
      const opcionesRes = Object.entries(resultados).map(([k, v]) => `<option value="${esc(k)}"${f.resultado === k ? ' selected' : ''}>${esc(v)}</option>`).join('');
      const asignar = admin ? `<select data-campo="setter" aria-label="Setter">${['<option value="">Sin asignar</option>'].concat(setters.map((s) => `<option${f.setter === s ? ' selected' : ''}>${esc(s)}</option>`)).join('')}</select>` : '';
      return `<tr data-id="${esc(f.id)}" class="${f.contactado === 'si' ? 'is-contactado' : ''}">
        <td class="rt-n">${f.orden}</td>
        <td><span class="rt-nombre">${esc(f.nombre)}</span>
          ${f.telefono ? `<span class="rt-sub">${esc(f.telefono)}</span>` : ''}${f.mail ? `<span class="rt-sub">${esc(f.mail)}</span>` : ''}${f.instagram ? `<span class="rt-sub">${esc(f.instagram)}</span>` : ''}
          <div class="rt-contacto-links">${wa ? `<a class="rt-wa" href="https://wa.me/${wa}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}${ghlUrl ? `<a class="rt-ghl" href="${esc(ghlUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${esc(f.nombre || 'contacto')} en GHL (nueva pestaña)">Abrir en GHL ↗</a>` : ''}</div>${asignar ? `<div style="margin-top:6px">${asignar}</div>` : ''}</td>
        <td class="rt-datos">${celdaDatos(f)}</td>
        <td><select data-campo="contactado" aria-label="Contactado"><option value=""${f.contactado === '' ? ' selected' : ''}>—</option><option value="si"${f.contactado === 'si' ? ' selected' : ''}>Sí</option><option value="no"${f.contactado === 'no' ? ' selected' : ''}>No</option></select></td>
        <td><select data-campo="resultado" aria-label="Resultado">${opcionesRes}</select></td>
        <td><input type="date" data-campo="fecha_contacto" value="${esc(f.fecha_contacto || '')}" aria-label="Fecha de contacto"></td>
        <td><input type="date" data-campo="fecha_proximo" value="${esc(f.fecha_proximo || '')}" aria-label="Próximo seguimiento"></td>
        <td><textarea rows="2" maxlength="2000" data-campo="notas" aria-label="Notas">${esc(f.notas || '')}</textarea>${f.actualizado_por ? `<span class="rt-sub">${esc(f.actualizado_por)} · ${esc(new Date(f.actualizado).toLocaleDateString('es-AR'))}</span>` : ''}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="8" class="rt-sub" style="padding:18px">No hay contactos con esos filtros.</td></tr>';
    $('rtMas').hidden = lista.length <= limite;
    tarjetas();
  }

  async function guardar(tr, campo, valor) {
    const f = filas.find((x) => x.id === tr.dataset.id); if (!f) return;
    if (String(f[campo] ?? '') === String(valor ?? '')) return;
    const td = tr.querySelector(`[data-campo="${campo}"]`)?.closest('td'); td?.classList.add('is-guardando');
    try {
      const { fila } = await pedir(`/${encodeURIComponent(f.id)}`, { method: 'PATCH', body: JSON.stringify({ [campo]: valor }) });
      Object.assign(f, fila);
      aviso('Guardado ✓');
      if (campo === 'setter') { const r = await pedir(); resumenSrv = r.resumen; }
      render();
    } catch (e) { aviso(e.message, true); td?.classList.remove('is-guardando'); render(); }
  }

  $('rtCuerpo').addEventListener('change', (e) => {
    const el = e.target.closest('[data-campo]'); if (!el) return;
    guardar(el.closest('tr'), el.dataset.campo, el.value);
  });
  for (const id of ['rtSetter', 'rtEstado', 'rtRubro']) $(id).addEventListener('change', () => { limite = 60; render(); });
  $('rtBuscar').addEventListener('input', () => { limite = 60; render(); });
  $('rtMas').addEventListener('click', () => { limite += 60; render(); });

  (async () => {
    try {
      const r = await pedir();
      ({ filas, admin, setters, resultados, miSetter } = r); resumenSrv = r.resumen;
      $('rtSetterBox').hidden = !admin;
      $('rtSetter').disabled = !admin;
      if (admin) {
        $('rtSetter').innerHTML = '<option value="">Todos</option><option value="__sin">Sin asignar</option>' + setters.map((s) => `<option>${esc(s)}</option>`).join('');
      }
      $('rtRubro').innerHTML = '<option value="">Todos</option>' + [...new Set(filas.map((f) => f.rubro).filter(Boolean))].map((x) => `<option>${esc(x)}</option>`).join('');
      if (!filas.length) aviso(admin ? 'Todavía no hay contactos cargados.' : 'Todavía no tenés contactos asignados.');
      render();
    } catch (e) { aviso(e.message, true); }
  })();
})();
