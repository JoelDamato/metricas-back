/* A monthly reading of the same aggregates used by the desktop tables. */
(() => {
  const table = document.getElementById('tableContainer');
  const filters = document.querySelector('.ranking-actions');
  if (!table || !filters) return;

  const months = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat('es-AR', {
    month: 'long', timeZone: 'UTC'
  }).format(new Date(Date.UTC(2026, index, 1))));
  const currentMonth = Number(new Intl.DateTimeFormat('en-US', {
    month: 'numeric', timeZone: 'America/Argentina/Buenos_Aires'
  }).format(new Date()));
  let selectedMonth = currentMonth;
  let data = null;
  const escape = (value) => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  const percent = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
  const money = new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 2, minimumFractionDigits: 2
  });
  const format = (value, type) => value == null ? '—' : type === 'currency'
    ? money.format(value) : type === 'percent' ? `${percent.format(value)}%` : number.format(value);

  filters.id = 'agendaFilters';
  const filterButton = document.createElement('button');
  filterButton.type = 'button';
  filterButton.className = 'agenda-mobile-filter-toggle';
  filterButton.setAttribute('aria-controls', filters.id);
  filterButton.setAttribute('aria-expanded', 'false');
  filterButton.textContent = 'Filtros · año y origen';
  if (document.getElementById('closer')) filterButton.textContent += ' y closer';
  filters.before(filterButton);
  filterButton.addEventListener('click', () => {
    const expanded = document.body.classList.toggle('agenda-filters-open');
    filterButton.setAttribute('aria-expanded', String(expanded));
  });

  const section = document.createElement('section');
  section.className = 'agenda-mobile-summary';
  section.setAttribute('aria-labelledby', 'agendaMobileTitle');
  section.innerHTML = `
    <div class="agenda-mobile-heading"><h2 id="agendaMobileTitle">Resumen del mes</h2><span id="agendaMobileYear"></span></div>
    <label class="agenda-mobile-month" for="agendaMobileMonth">Mes <select id="agendaMobileMonth" disabled></select></label>
    <p class="agenda-mobile-scope" id="agendaMobileScope"></p>
    <div id="agendaMobileContent" aria-live="polite" aria-busy="true"><p class="agenda-mobile-message">Cargando el resumen mensual…</p></div>`;
  const summaryAnchor = document.getElementById('kpiContainer') || document.querySelector('.agenda-display-controls') || table;
  summaryAnchor.before(section);
  const select = section.querySelector('select');
  select.innerHTML = months.map((month, index) => `<option value="${index + 1}">${month[0].toUpperCase() + month.slice(1)}</option>`).join('');
  select.value = String(selectedMonth);
  const content = section.querySelector('#agendaMobileContent');
  const tableButton = document.createElement('button');
  tableButton.type = 'button';
  tableButton.className = 'agenda-mobile-table-toggle';
  tableButton.setAttribute('aria-controls', 'tableContainer');
  tableButton.setAttribute('aria-expanded', 'false');
  const tableLabel = document.getElementById('displayMonth') ? 'Ver tablas y comparativa anual' : 'Ver tablas del año';
  tableButton.textContent = tableLabel;
  tableButton.disabled = true;
  section.after(tableButton);
  tableButton.addEventListener('click', () => {
    const expanded = document.body.classList.toggle('agenda-tables-open');
    tableButton.setAttribute('aria-expanded', String(expanded));
    tableButton.textContent = expanded ? 'Ocultar tablas' : tableLabel;
  });
  document.body.classList.add('agenda-mobile-ready');

  function render() {
    if (!data) return;
    const metrics = data.metricsByMonth.get(selectedMonth);
    section.querySelector('#agendaMobileYear').textContent = data.year;
    section.querySelector('#agendaMobileScope').textContent = data.scope;
    const card = (key, label, type, note, extraClass = '') => `
      <article class="agenda-mobile-stat ${extraClass}" data-month-metric="${key}">
        <h3>${label}</h3><strong>${format(metrics?.[key], type)}</strong>${note ? `<p>${note}</p>` : ''}
      </article>`;
    const detail = (key, label, type = 'number') => `<div data-month-metric="${key}"><dt>${label}</dt><dd>${format(metrics?.[key], type)}</dd></div>`;
    const noData = !data.availableMonths.includes(selectedMonth);
    const period = `${data.year}-${selectedMonth}`;
    const keepDetailsOpen = content.dataset.period === period && content.querySelector('details')?.open;
    content.dataset.period = period;
    content.innerHTML = `
      ${noData ? '<p class="agenda-mobile-message">Sin datos para este mes con los filtros aplicados.</p>' : ''}
      <div class="agenda-mobile-grid">
        ${card('agendados', 'Agendas', 'number', 'Del mes elegido', 'agenda-mobile-stat--primary')}
        ${card('efectuadas', 'Efectuadas', 'number', 'Llamadas realizadas')}
        ${card('ventas', 'Ventas', 'number', 'De las agendas del mes')}
        ${card('tasaCierre', 'Tasa de cierre', 'percent', 'Ventas / agendas')}
      </div>
      <div class="agenda-mobile-finance">
        ${card('ccRealMes', 'Cash cobrado · USD', 'currency', 'Acreditado en el mes', 'agenda-mobile-stat--cash')}
        ${card('factTotalMes', 'Facturación · USD', 'currency', 'Ventas realizadas en el mes')}
      </div>
      ${!noData && data.renderProfitability ? data.renderProfitability(metrics, selectedMonth) : ''}
      <details class="agenda-mobile-details"${keepDetailsOpen ? ' open' : ''}><summary>Más datos del mes</summary><dl>
        ${detail('aplicables', 'Aplicables')}${detail('confirmados', 'Confirmadas')}
        ${detail('pendientes', 'Pendientes')}${detail('canceladas', 'Canceladas')}
        ${detail('noAsistidas', 'No asistidas')}${detail('pctEfectuadas', 'Efectuadas / aplicables', 'percent')}
        ${detail('pctVendidas', 'Ventas / efectuadas', 'percent')}
        ${data.renderProfitability ? '' : detail('cceLlamada', 'Call confirm por llamada') + detail('cceWhatsapp', 'Call confirm por WhatsApp')}
        ${detail('factAgenda', 'Facturación por agenda · USD', 'currency')}
        ${detail('ccAgendasMes', 'Cash de agendas del mes · USD', 'currency')}
        ${detail('ccOtrosMeses', 'Cash de otras agendas · USD', 'currency')}
      </dl></details>`;
    content.setAttribute('aria-busy', 'false');
    select.disabled = false;
    tableButton.disabled = false;
  }

  select.addEventListener('change', () => {
    selectedMonth = Number(select.value);
    const desktopMonth = document.getElementById('displayMonth');
    if (desktopMonth) {
      desktopMonth.value = select.value;
      desktopMonth.dispatchEvent(new Event('change'));
    } else render();
  });

  window.agendaMobile = {
    setData(next) {
      data = next;
      const month = Number(next.selectedMonth);
      if (Number.isInteger(month) && month >= 1 && month <= 12) selectedMonth = month;
      select.value = String(selectedMonth);
      render();
    },
    loading() {
      data = null;
      select.disabled = true;
      tableButton.disabled = true;
      content.setAttribute('aria-busy', 'true');
      section.querySelector('#agendaMobileScope').textContent = '';
      content.innerHTML = '<p class="agenda-mobile-message">Cargando el resumen mensual…</p>';
    },
    error(message = 'No se pudo cargar el resumen. Abrí los filtros y volvé a aplicarlos.') {
      data = null;
      content.setAttribute('aria-busy', 'false');
      content.innerHTML = `<p class="agenda-mobile-message">${escape(message)}</p>`;
    }
  };
})();
