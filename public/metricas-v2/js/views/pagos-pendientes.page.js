(async function initPagosPendientesPage() {
  const status = document.getElementById('status');
  const root = document.getElementById('pagosPendientes');
  try {
    const data = await window.http.getJson('/api/metricas/pagos-pendientes/mios', {fresh: true});
    status.textContent = `Closer: ${data.closer}`;
    window.pagosPendientes.mount(root, {clientes: data.clientes, estados: data.estados, editable: true});
  } catch (error) {
    root.hidden = true;
    status.textContent = `No pude cargar los pagos pendientes. ${error.message}`;
  }
})();
