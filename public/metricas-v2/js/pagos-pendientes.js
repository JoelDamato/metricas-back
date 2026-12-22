// Tabla de seguimiento de pagos pendientes, compartida entre Alertas Operativas y la página de cada closer.
(function initPagosPendientes() {
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const money = value => new Intl.NumberFormat('es-AR', {style: 'currency', currency: 'USD', maximumFractionDigits: 0}).format(Number(value || 0));
  const TONES = {'Sin contactar': 'none', 'Contactado': 'info', 'Respondió': 'ok', 'No respondió': 'warn'};

  function mount(root, {clientes, estados, editable = false}) {
    let onlyPending = false;
    const columns = editable
      ? ['Cliente', 'GHL', 'Saldo', 'Días sin pagar', 'Estado admin.', 'Seguimiento', 'Observaciones']
      : ['Cliente', 'GHL', 'Closer', 'Total', 'Abonado', 'Saldo adeudado', 'Días sin pagar', 'Estado admin.', 'Seguimiento', 'Observaciones'];
    const badge = estado => `<span class="pp-badge pp-${TONES[estado] || 'none'}">${escapeHtml(estado)}</span>`;
    const ghlLink = c => window.metricasGhl?.renderContactCell('Abrir', c.ghlid)
      || `<a href="/contacto-estado/${encodeURIComponent(c.ghlid)}">Ver ficha</a>`;
    const row = c => {
      const cells = [`<strong>${escapeHtml(c.nombre)}</strong><small class="pp-id">${escapeHtml(c.ghlid)}</small>`, ghlLink(c)];
      if (!editable) cells.push(escapeHtml(c.closer), money(c.total), money(c.abonado));
      cells.push(`<strong>${money(c.saldo)}</strong>`, `${escapeHtml(c.dias)} d`, c.estadoAdmin ? escapeHtml(c.estadoAdmin) : '-');
      cells.push(editable
        ? `<select class="pp-estado" aria-label="Seguimiento">${estados.map(e => `<option${e === c.seguimiento.estado ? ' selected' : ''}>${escapeHtml(e)}</option>`).join('')}</select>`
        : badge(c.seguimiento.estado));
      cells.push(editable
        ? `<input class="pp-obs" type="text" maxlength="1000" placeholder="Opcional" aria-label="Observaciones" value="${escapeHtml(c.seguimiento.observaciones)}"><small class="pp-saved" role="status"></small>`
        : escapeHtml(c.seguimiento.observaciones || '-'));
      return `<tr data-ghlid="${escapeHtml(c.ghlid)}">${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`;
    };

    function render() {
      const visible = clientes.filter(c => !onlyPending || c.seguimiento.estado === 'Sin contactar');
      const saldo = clientes.reduce((sum, c) => sum + Number(c.saldo || 0), 0);
      root.innerHTML = `
        <div class="pp-toolbar">
          <div class="pp-filters">
            <button type="button" data-filter="all" class="${onlyPending ? '' : 'is-active'}">Todos (${clientes.length})</button>
            <button type="button" data-filter="pending" class="${onlyPending ? 'is-active' : ''}">No contactados (${clientes.filter(c => c.seguimiento.estado === 'Sin contactar').length})</button>
          </div>
          <span class="pp-total">Saldo pendiente: <strong>${money(saldo)}</strong></span>
        </div>
        <div class="table-wrap csm-table-wrap">
          <table class="csm-table csm-detail-table pp-table">
            <thead><tr>${columns.map(c => `<th>${c}</th>`).join('')}</tr></thead>
            <tbody>${visible.length ? visible.map(row).join('') : `<tr><td colspan="${columns.length}">No hay clientes con pagos pendientes${onlyPending ? ' sin contactar' : ''}.</td></tr>`}</tbody>
          </table>
        </div>`;
    }

    root.onclick = event => {
      const button = event.target.closest('[data-filter]');
      if (!button) return;
      onlyPending = button.dataset.filter === 'pending';
      render();
    };
    root.onchange = async event => {
      const tr = event.target.closest('tr[data-ghlid]');
      if (!editable || !tr) return;
      const client = clientes.find(c => c.ghlid === tr.dataset.ghlid);
      const next = {estado: tr.querySelector('.pp-estado').value, observaciones: tr.querySelector('.pp-obs').value};
      const note = tr.querySelector('.pp-saved');
      note.textContent = 'Guardando…';
      try {
        const response = await fetch(`/api/metricas/pagos-pendientes/${encodeURIComponent(client.ghlid)}`, {
          method: 'PUT', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(next)
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'No se pudo guardar');
        client.seguimiento = body.seguimiento;
        note.textContent = 'Guardado';
      } catch (error) {
        note.textContent = `${error.message}. No se guardó.`;
      }
    };
    render();
  }

  window.pagosPendientes = {mount};
})();
