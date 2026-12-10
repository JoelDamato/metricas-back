const RESOURCE = 'agenda_detalle_por_origen_closer';
const CASH_FIELDS = [
  'cash_collected_real_mes',
  'cash_collected_otros_meses',
  'cash_collected_agendas_mes'
];

const MONTHS = [
  { value: 1, label: 'Enero' },
  { value: 2, label: 'Febrero' },
  { value: 3, label: 'Marzo' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Mayo' },
  { value: 6, label: 'Junio' },
  { value: 7, label: 'Julio' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Septiembre' },
  { value: 10, label: 'Octubre' },
  { value: 11, label: 'Noviembre' },
  { value: 12, label: 'Diciembre' }
];

const CLOSER_ALIAS_MAP = {
  'pablo butera': 'Pablo Butera',
  'pablo butera vie': 'Pablo Butera',
  'nahuel iasci': 'Nahuel Iasci'
};

// Commercial closers (including historical reporting); excludes CSM and setters.
const AGENDA_CLOSERS = new Set([
  'Carlos Tu', 'Claudio Nicolini', 'Mauro Gaitan',
  'Patricia Conti', 'Walter Alegre', 'Pablo Butera'
].map(normalizeText));

const AGENDA_CLOSER_KPI_INFO = {
  total_agendados: {
    title: 'Total Agendados',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Lee "total_agendados" de "agenda_detalle_por_origen_closer". La base mensual usa "fecha_agenda". Desde octubre de 2026, Webinar también admite "fecha_llamada" si falta la fecha de agenda y hay un closer comercial. Webinar agrupa la atribución en origen, origen actual, primer origen o Setter Webinar; un formulario sin fecha no suma agenda.'
  },
  total_ventas: {
    title: 'Total Ventas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Cuenta comprobantes de "Venta" con producto válido y no Club. Las ventas se alinean por "fecha_de_agendamiento", agrupadas por "origen" y "closer".'
  },
  tasa_cierre: {
    title: 'Tasa Cierre',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: 'Mixta: "fecha_agenda" y "fecha_de_agendamiento"',
    logic: 'Se calcula como ("total_ventas" / "total_agendados") * 100 para el closer/origen seleccionado.'
  },
  facturacion_total_mes: {
    title: 'Facturación Total',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"f_venta"',
    logic: 'Suma "facturacion_total_mes" por "origen", "closer" y mes de "f_venta".'
  },
  cash_collected_real_mes: {
    title: 'Cash Real Total',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"f_acreditacion"',
    logic: 'Suma "cash_collected_real_mes" por "origen" y "closer", agrupado por mes de "f_acreditacion" con corte hasta hoy Argentina.'
  },
  aov_dia_1: {
    title: 'AOV día 1',
    viewLabel: 'Endpoint "marketing/aov-dia-1" sobre "comprobantes"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Calcula el promedio del primer "cash_collected" por venta para comprobantes tipo="Venta", con "producto_format" válido y no Club. Solo cuenta ventas donde ese primer pago supera el 30% de la "facturacion". En Agendas por Closer se filtra por año, origen y closer.'
  }
};

const AGENDA_CLOSER_ROW_INFO = {
  agendados: {
    title: 'Agendados',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_agendados" de "agenda_detalle_por_origen_closer", consolidado por mes, origen y closer.'
  },
  aplicables: {
    title: 'Aplicables',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_aplica" ya consolidado para el closer/origen seleccionado.'
  },
  respuesta: {
    title: 'Respuesta',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_respondio" ya consolidado en la vista mensual por closer y origen.'
  },
  confirmados: {
    title: 'Confirmados',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_confirmo" ya consolidado en la vista mensual por closer y origen.'
  },
  canceladas: {
    title: 'Canceladas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_cancelado" ya consolidado por closer y origen.'
  },
  noAsistidas: {
    title: 'No asistidas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_no_asistidas" ya consolidado en la vista base mensual.'
  },
  pendientes: {
    title: 'Pendientes',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_pendientes" ya consolidado en la vista base mensual.'
  },
  efectuadas: {
    title: 'Efectuadas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "total_efectuadas" ya consolidado por closer y origen.'
  },
  ventas: {
    title: 'Ventas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Muestra "total_ventas". La vista lo arma desde comprobantes agrupados por mes de "fecha_de_agendamiento", origen y closer.'
  },
  paidUpfront: {
    title: 'Paid Upfront',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: 'Campo mensual ya calculado en la vista base',
    logic: 'Muestra "total_paid_upfront" consolidado dentro de "agenda_detalle_por_origen_closer".'
  },
  ccne: {
    title: 'CCNE',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "ccne" ya calculado en la vista base mensual del closer/origen.'
  },
  ccneEfectuadas: {
    title: 'CCNE Efectuadas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "ccne_efectuadas" ya consolidado por closer y origen.'
  },
  ccneVendidas: {
    title: 'CCNE Vendidas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Muestra "ccne_vendidas" ya consolidado por closer y origen.'
  },
  cce: {
    title: 'CCE',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "cce" ya calculado en la vista base mensual del closer/origen.'
  },
  cceLlamada: {
    title: 'CCE llamada',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "cce_llamada" segmentado por closer y origen sobre el mes de "fecha_agenda".'
  },
  cceLlamadaEfectuadas: {
    title: 'CCE llamada Efectuadas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "cce_llamada_efectuadas", tomando solo éxitos por llamada con "llamada_meg"=\'Efectuada\'.'
  },
  cceLlamadaVendidas: {
    title: 'CCE llamada Vendidas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Muestra "cce_llamada_vendidas", contando ventas asociadas a leads con éxito por llamada.'
  },
  cceWhatsapp: {
    title: 'CCE WhatsApp',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "cce_whatsapp" segmentado por closer y origen sobre el mes de "fecha_agenda".'
  },
  cceWhatsappEfectuadas: {
    title: 'CCE WhatsApp Efectuadas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "cce_whatsapp_efectuadas", tomando solo éxitos por WhatsApp con "llamada_meg"=\'Efectuada\'.'
  },
  cceWhatsappVendidas: {
    title: 'CCE WhatsApp Vendidas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Muestra "cce_whatsapp_vendidas", contando ventas asociadas a leads con éxito por WhatsApp.'
  },
  cceEfectuadas: {
    title: 'CCE Efectuadas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Muestra "cce_efectuadas" consolidado para el closer/origen seleccionado.'
  },
  cceVendidas: {
    title: 'CCE Vendidas',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Muestra "cce_vendidas" consolidado para el closer/origen seleccionado.'
  },
  factTotalMes: {
    title: 'Facturación Total Mes',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"f_venta"',
    logic: 'Muestra "facturacion_total_mes" agrupado por mes de "f_venta", origen y closer.'
  },
  factAgenda: {
    title: 'Facturación por agenda',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_de_agendamiento"',
    logic: 'Muestra "facturacion_f_agenda", ubicando la facturación en el mes de "fecha_de_agendamiento".'
  },
  ccRealMes: {
    title: 'Cash Collected Real Mes',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"f_acreditacion"',
    logic: 'Muestra "cash_collected_real_mes". La vista suma cash por mes de "f_acreditacion" y aplica corte hasta hoy Argentina.'
  },
  ccOtrosMeses: {
    title: 'Cash Collected Otros Meses',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: 'Mixta: "f_acreditacion" comparada contra "fecha_de_agendamiento"',
    logic: 'Muestra "cash_collected_otros_meses". Toma cash acreditado cuyo mes de agenda es nulo o distinto al mes acreditado.'
  },
  ccAgendasMes: {
    title: 'Cash Collected Agendas Mes',
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: 'Mixta: "f_acreditacion" igual al mes de "fecha_de_agendamiento"',
    logic: 'Muestra "cash_collected_agendas_mes". Toma cash acreditado solo cuando el mes de agenda coincide con el mes acreditado.'
  },
  inversionTotalMkt: {
    title: 'Inversión total en MKT',
    viewLabel: 'Endpoint "marketing/inversion" sobre "kpi_marketing_inversiones"',
    dateLabel: 'Rango del período seleccionado',
    logic: 'Suma "inversion_realizada" para el período mensual o anual filtrado. Si hay origen seleccionado, también filtra por ese origen.'
  },
  costoAgenda: {
    title: 'Costo por agenda',
    viewLabel: 'Cálculo frontend sobre "marketing/inversion" + "agenda_detalle_por_origen_closer"',
    dateLabel: 'Mixta: inversión por rango + agendas por "fecha_agenda"',
    logic: 'Agarra la inversión total de marketing y la divide por la cantidad total de agendas.'
  },
  costoAgendaCloser: {
    title: 'Costo por closer',
    viewLabel: 'Cálculo frontend sobre "marketing/inversion" + "agenda_detalle_por_origen_closer"',
    dateLabel: 'Mixta: inversión por rango + agendas por "fecha_de_agendamiento"',
    logic: 'Distribuye la inversión de marketing según las agendas del closer: inversión del mes y origen × agendas del closer / agendas de todos los closers del mismo mes y origen. El total anual suma los costos asignados de cada mes. No incluye sueldos ni comisiones.'
  },
  costoVentaCloser: {
    title: 'Costo por venta',
    viewLabel: 'Cálculo frontend sobre "marketing/inversion" + "agenda_detalle_por_origen_closer"',
    dateLabel: 'Mixta: inversión por rango + ventas por "fecha_de_agendamiento"',
    logic: 'Agarra el costo total por closer y lo divide por la cantidad de ventas.'
  },
  rentabilidadPromedio: {
    title: 'Rentabilidad promedio',
    viewLabel: 'Facturación de agendas y costo asignado al closer',
    dateLabel: 'Mes de agenda, mismo origen y closer',
    logic: 'Promedio de venta menos costo por venta del closer: (facturación de las agendas − costo total del closer) / ventas. Sin ventas se muestra —. El anual usa importes y ventas anuales, no el promedio simple de los meses. Es el resultado después de publicidad, sin descontar sueldos, comisiones u otros costos.'
  },
  rentabilidadTotal: {
    title: 'Rentabilidad total',
    viewLabel: 'Facturación de agendas y costo asignado al closer',
    dateLabel: 'Mes de agenda, mismo origen y closer',
    logic: 'Facturación de las ventas de esas agendas menos costo total del closer. El total anual suma los resultados mensuales. Conserva resultados negativos y costos de meses sin ventas. No descuenta sueldos, comisiones u otros costos.'
  }
};

const SUM_FIELDS = [
  'total_agendados',
  'total_aplica',
  'total_respondio',
  'total_confirmo',
  'total_cancelado',
  'total_no_asistidas',
  'total_pendientes',
  'total_efectuadas',
  'total_ventas',
  'total_paid_upfront',
  'ccne',
  'ccne_efectuadas',
  'ccne_vendidas',
  'cce',
  'cce_llamada',
  'cce_llamada_efectuadas',
  'cce_llamada_vendidas',
  'cce_whatsapp',
  'cce_whatsapp_efectuadas',
  'cce_whatsapp_vendidas',
  'cce_efectuadas',
  'cce_vendidas',
  'facturacion_total_mes',
  'facturacion_f_agenda',
  'cash_collected_real_mes',
  'cash_collected_otros_meses',
  'cash_collected_agendas_mes'
];

function showMetricInfo(info) {
  if (!info) return;

  const existing = document.getElementById('metricInfoPopup');
  if (existing) existing.remove();

  const popup = document.createElement('div');
  popup.id = 'metricInfoPopup';
  popup.className = 'kpi-popup metric-info-popup';
  popup.innerHTML = `
    <div class="kpi-popup-card metric-info-card">
      <h3>${info.title}</h3>
      <p><strong>Vista que usa:</strong> ${info.viewLabel || '"agenda_detalle_por_origen_closer"'}</p>
      <p><strong>Fecha que usa:</strong> ${info.dateLabel}</p>
      <p><strong>Lógica:</strong> ${info.logic}</p>
      <button id="metricInfoPopupClose" type="button">Cerrar</button>
    </div>
  `;

  document.body.appendChild(popup);

  const close = () => popup.remove();
  popup.addEventListener('click', (event) => {
    if (event.target === popup) close();
  });
  document.getElementById('metricInfoPopupClose').addEventListener('click', close);
}

function getAgendaCloserMetricInfo(metricKey, label) {
  if (metricKey === 'aovDia1') return AGENDA_CLOSER_KPI_INFO.aov_dia_1;
  if (AGENDA_CLOSER_ROW_INFO[metricKey]) return AGENDA_CLOSER_ROW_INFO[metricKey];
  if (metricKey === 'agendados') return AGENDA_CLOSER_KPI_INFO.total_agendados;
  if (metricKey === 'ventas') return AGENDA_CLOSER_KPI_INFO.total_ventas;
  if (metricKey === 'tasaCierre') return AGENDA_CLOSER_KPI_INFO.tasa_cierre;
  if (metricKey === 'factTotalMes') return AGENDA_CLOSER_KPI_INFO.facturacion_total_mes;
  if (metricKey === 'ccRealMes') return AGENDA_CLOSER_KPI_INFO.cash_collected_real_mes;

  if (metricKey.startsWith('pct')) {
    const formulas = {
      pctAplicables: '"aplicables" / "agendados" * 100',
      pctRespuesta: '"respuesta" / "aplicables" * 100',
      pctConfirmados: '"confirmados" / "respuesta" * 100',
      pctCanceladas: '"canceladas" / "aplicables" * 100',
      pctNoAsistidas: '"noAsistidas" / "aplicables" * 100',
      pctEfectuadas: '"efectuadas" / "aplicables" * 100',
      pctVendidas: '"ventas" / "efectuadas" * 100',
      pctPaidUpfront: '"paidUpfront" / "factTotalMes" * 100',
      pctCcne: '"ccne" / "aplicables" * 100',
      pctCcneEfectuadas: '"ccneEfectuadas" / "efectuadas" * 100',
      pctCcneVendidas: '"ccneVendidas" / "ventas" * 100',
      pctCceLlamada: '"cceLlamada" / "aplicables" * 100',
      pctCceLlamadaEfectuadas: '"cceLlamadaEfectuadas" / "efectuadas" * 100',
      pctCceLlamadaVendidas: '"cceLlamadaVendidas" / "ventas" * 100',
      pctCceWhatsapp: '"cceWhatsapp" / "aplicables" * 100',
      pctCceWhatsappEfectuadas: '"cceWhatsappEfectuadas" / "efectuadas" * 100',
      pctCceWhatsappVendidas: '"cceWhatsappVendidas" / "ventas" * 100',
      pctCce: '"cce" / "aplicables" * 100',
      pctCceEfectuadas: '"cceEfectuadas" / "efectuadas" * 100',
      pctCceVendidas: '"cceVendidas" / "ventas" * 100'
    };

    return {
      title: label,
      viewLabel: 'Cálculo frontend sobre "agenda_detalle_por_origen_closer"',
      dateLabel: '"fecha_agenda"',
      logic: `Se calcula en frontend como ${formulas[metricKey] || 'porcentaje entre contadores de la misma fila'}. Los contadores base salen de "agenda_detalle_por_origen_closer".`
    };
  }

  if (metricKey === 'aov') {
    return {
      title: 'Promedio de venta',
      viewLabel: 'Cálculo frontend sobre "agenda_detalle_por_origen_closer"',
      dateLabel: '"fecha_de_agendamiento"',
      logic: 'Facturación de las ventas de esas agendas ("facturacion_f_agenda") dividida por su cantidad de ventas ("total_ventas"), para el mismo closer, origen y período. El total anual divide la facturación anual por las ventas anuales; no promedia los promedios mensuales. No representa el primer pago ni incluye Club.'
    };
  }

  return {
    title: label,
    viewLabel: '"agenda_detalle_por_origen_closer"',
    dateLabel: '"fecha_agenda"',
    logic: 'Se calcula en la vista "agenda_detalle_por_origen_closer" usando la base de "fecha_agenda" y el segmento de "origen" + "closer".'
  };
}

function formatCurrency(value) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value || 0));
}

function formatNumber(value) {
  return new Intl.NumberFormat('es-AR', {
    maximumFractionDigits: 20
  }).format(Number(value || 0));
}

function formatPercent(value) {
  return `${Number(value || 0).toFixed(2)}%`;
}

function safeDiv(a, b) {
  if (!b) return 0;
  return Number(a || 0) / Number(b || 0);
}

function getCurrentPeriod() {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function setOptions(selectId, options, selectedValue, includeAll = false) {
  const select = document.getElementById(selectId);
  const allOption = includeAll ? '<option value="">Todos</option>' : '';

  select.innerHTML = allOption + options
    .map((option) => {
      const value = typeof option === 'object' ? option.value : option;
      const label = typeof option === 'object' ? option.label : option;
      return `<option value="${value}">${label}</option>`;
    })
    .join('');

  if (selectedValue !== undefined && selectedValue !== null && selectedValue !== '') {
    select.value = String(selectedValue);
  }
}

function uniqueValues(rows, key) {
  return [...new Set(rows.map((row) => row[key]).filter((v) => v !== null && v !== undefined && v !== ''))]
    .sort((a, b) => String(a).localeCompare(String(b)));
}

function getFilters() {
  return {
    anio: document.getElementById('anio').value,
    origen: document.getElementById('origen').value,
    closer: document.getElementById('closer').value
  };
}

function normalizeText(value) {
  return String(value || '').trim().toLowerCase();
}

function canonicalizeCloserName(value) {
  const text = String(value || '').trim();
  if (!text) return text;
  return CLOSER_ALIAS_MAP[normalizeText(text)] || text;
}

function resolveResponsibleCloser(row = {}) {
  return canonicalizeCloserName(row.responsable_venta || row.closer);
}

function normalizeCloserRows(rows) {
  return (rows || []).map((row) => ({
    ...row,
    closer: resolveResponsibleCloser(row),
    total_agendados: Number(row.total_agendados ?? row.total_leads ?? 0),
    facturacion_total_mes: Number(row.facturacion_total_mes ?? row.facturacion_total ?? 0),
    cash_collected_real_mes: Number(row.cash_collected_real_mes ?? row.cash_collected_total ?? 0),
    facturacion_f_agenda: Number(row.facturacion_f_agenda ?? 0),
    cash_collected_otros_meses: Number(row.cash_collected_otros_meses ?? 0),
    cash_collected_agendas_mes: Number(row.cash_collected_agendas_mes ?? 0),
    cce_llamada: Number(row.cce_llamada ?? 0),
    cce_llamada_efectuadas: Number(row.cce_llamada_efectuadas ?? 0),
    cce_llamada_vendidas: Number(row.cce_llamada_vendidas ?? 0),
    cce_whatsapp: Number(row.cce_whatsapp ?? 0),
    cce_whatsapp_efectuadas: Number(row.cce_whatsapp_efectuadas ?? 0),
    cce_whatsapp_vendidas: Number(row.cce_whatsapp_vendidas ?? 0)
  }));
}

function applyLocalFilters(rows, filters) {
  return (rows || []).filter((row) => {
    if (filters.origen && normalizeText(row.origen) !== normalizeText(filters.origen)) return false;
    if (filters.closer && normalizeText(row.closer) !== normalizeText(filters.closer)) return false;
    return true;
  });
}

function sanitizeRowsForYear(rows, year) {
  return (rows || []).filter((row) => {
    const y = Number(row.anio);
    const m = Number(row.mes);
    return y === year && Number.isInteger(m) && m >= 1 && m <= 12;
  });
}

function getMonthRange(year, month) {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = new Date(year, month, 0);
  const end = `${year}-${String(month).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
  return { from: start, to: end };
}

function getYearRange(year) {
  return {
    from: `${year}-01-01`,
    to: `${year}-12-31`
  };
}

function combineAovDia1Responses(responses) {
  const totals = (responses || []).reduce((acc, response) => {
    acc.ventasDia1 += Number(response?.ventasDia1 || 0);
    acc.facturacionDia1 += Number(response?.facturacionDia1 || 0);
    acc.cashCollectedDia1 += Number(response?.cashCollectedDia1 || 0);
    return acc;
  }, {
    ventasDia1: 0,
    facturacionDia1: 0,
    cashCollectedDia1: 0
  });

  return {
    ...totals,
    aovDia1: totals.ventasDia1 > 0 ? totals.cashCollectedDia1 / totals.ventasDia1 : 0
  };
}

async function fetchAovDia1ForFilters(range, filters) {
  const baseOptions = {
    from: range.from,
    to: range.to,
    agendaDates: 'webinar',
    closer: filters.closer || undefined
  };

  if (!filters.origen) {
    return window.metricasApi.fetchMarketingAovDia1(baseOptions);
  }

  return window.metricasApi.fetchMarketingAovDia1({
    ...baseOptions,
    origen: filters.origen
  });
}

async function fetchInvestmentForFilters(range, filters) {
  const options = {
    from: range.from,
    to: range.to
  };

  if (filters.origen) {
    options.origen = filters.origen;
  }

  return window.metricasApi.fetchMarketingInvestment(options);
}

function emptyAccumulator() {
  const acc = {};
  SUM_FIELDS.forEach((field) => {
    acc[field] = 0;
  });
  return acc;
}

function shouldHideFutureCash(year, month) {
  const safeYear = Number(year);
  const safeMonth = Number(month);
  if (!Number.isInteger(safeYear) || !Number.isInteger(safeMonth)) return false;

  const current = getCurrentPeriod();
  if (safeYear > current.year) return true;
  if (safeYear < current.year) return false;
  return safeMonth > current.month;
}

function applyCashCutoffToAccumulators(byMonth, totals, year) {
  byMonth.forEach((monthAcc, month) => {
    if (!shouldHideFutureCash(year, month)) return;

    CASH_FIELDS.forEach((field) => {
      const value = Number(monthAcc[field] || 0);
      if (!value) return;
      monthAcc[field] = 0;
      totals[field] -= value;
    });
  });
}

function aggregateByMonth(rows, year) {
  const byMonth = new Map();
  const totals = emptyAccumulator();

  rows.forEach((row) => {
    const month = Number(row.mes);
    if (!Number.isInteger(month) || month < 1 || month > 12) return;

    if (!byMonth.has(month)) {
      byMonth.set(month, emptyAccumulator());
    }

    const monthAcc = byMonth.get(month);
    SUM_FIELDS.forEach((field) => {
      const value = Number(row[field] || 0);
      monthAcc[field] += value;
      totals[field] += value;
    });
  });

  applyCashCutoffToAccumulators(byMonth, totals, year);

  return { byMonth, totals };
}

function metricRowsFor(acc, investmentTotalMkt = 0, agendaBaseTotal = 0, allocatedCost) {
  const ag = acc.total_agendados;
  const apl = acc.total_aplica;
  const resp = acc.total_respondio;
  const conf = acc.total_confirmo;
  const canc = acc.total_cancelado;
  const noAs = acc.total_no_asistidas;
  const ef = acc.total_efectuadas;
  const ven = acc.total_ventas;
  const paid = acc.total_paid_upfront;
  const fact = acc.facturacion_total_mes;
  const ccne = acc.ccne;
  const cce = acc.cce;
  const costoAgenda = safeDiv(investmentTotalMkt, agendaBaseTotal);
  const costoAgendaCloser = allocatedCost ?? costoAgenda * ag;
  const rentabilidadTotal = Number(acc.facturacion_f_agenda || 0) - costoAgendaCloser;

  return {
    agendados: ag,
    aplicables: apl,
    pctAplicables: safeDiv(apl * 100, ag),
    respuesta: resp,
    pctRespuesta: safeDiv(resp * 100, apl),
    confirmados: conf,
    pctConfirmados: safeDiv(conf * 100, resp),
    canceladas: canc,
    pctCanceladas: safeDiv(canc * 100, apl),
    noAsistidas: noAs,
    pctNoAsistidas: safeDiv(noAs * 100, apl),
    pendientes: acc.total_pendientes,
    efectuadas: ef,
    pctEfectuadas: safeDiv(ef * 100, apl),
    ventas: ven,
    pctVendidas: safeDiv(ven * 100, ef),
    paidUpfront: paid,
    pctPaidUpfront: safeDiv(paid * 100, fact),
    aov: safeDiv(acc.facturacion_f_agenda, ven),
    tasaCierre: safeDiv(ven * 100, ag),
    ccne,
    pctCcne: safeDiv(ccne * 100, apl),
    ccneEfectuadas: acc.ccne_efectuadas,
    pctCcneEfectuadas: safeDiv(acc.ccne_efectuadas * 100, ef),
    ccneVendidas: acc.ccne_vendidas,
    pctCcneVendidas: safeDiv(acc.ccne_vendidas * 100, ven),
    cce,
    pctCce: safeDiv(cce * 100, apl),
    cceLlamada: acc.cce_llamada,
    pctCceLlamada: safeDiv(acc.cce_llamada * 100, apl),
    cceLlamadaEfectuadas: acc.cce_llamada_efectuadas,
    pctCceLlamadaEfectuadas: safeDiv(acc.cce_llamada_efectuadas * 100, ef),
    cceLlamadaVendidas: acc.cce_llamada_vendidas,
    pctCceLlamadaVendidas: safeDiv(acc.cce_llamada_vendidas * 100, ven),
    cceWhatsapp: acc.cce_whatsapp,
    pctCceWhatsapp: safeDiv(acc.cce_whatsapp * 100, apl),
    cceWhatsappEfectuadas: acc.cce_whatsapp_efectuadas,
    pctCceWhatsappEfectuadas: safeDiv(acc.cce_whatsapp_efectuadas * 100, ef),
    cceWhatsappVendidas: acc.cce_whatsapp_vendidas,
    pctCceWhatsappVendidas: safeDiv(acc.cce_whatsapp_vendidas * 100, ven),
    cceEfectuadas: acc.cce_efectuadas,
    pctCceEfectuadas: safeDiv(acc.cce_efectuadas * 100, ef),
    cceVendidas: acc.cce_vendidas,
    pctCceVendidas: safeDiv(acc.cce_vendidas * 100, ven),
    factTotalMes: acc.facturacion_total_mes,
    factAgenda: acc.facturacion_f_agenda,
    ccRealMes: acc.cash_collected_real_mes,
    ccOtrosMeses: acc.cash_collected_otros_meses,
    ccAgendasMes: acc.cash_collected_agendas_mes,
    inversionTotalMkt: investmentTotalMkt,
    costoAgenda,
    costoAgendaCloser,
    costoVentaCloser: safeDiv(costoAgendaCloser, ven),
    rentabilidadTotal,
    rentabilidadPromedio: ven > 0 ? rentabilidadTotal / ven : null
  };
}

function buildExecutionMetricGroups(metrics) {
  const keySet = new Set(metrics.map((metric) => metric.key));
  const pick = (key) => metrics.find((metric) => metric.key === key);
  const groups = [
    ['ccne', 'pctCcne', 'ccneEfectuadas', 'pctCcneEfectuadas', 'ccneVendidas', 'pctCcneVendidas'],
    ['cceLlamada', 'pctCceLlamada', 'cceLlamadaEfectuadas', 'pctCceLlamadaEfectuadas', 'cceLlamadaVendidas', 'pctCceLlamadaVendidas'],
    ['cceWhatsapp', 'pctCceWhatsapp', 'cceWhatsappEfectuadas', 'pctCceWhatsappEfectuadas', 'cceWhatsappVendidas', 'pctCceWhatsappVendidas']
  ];

  return groups
    .map((group, index) => {
      const rows = group.map((key) => pick(key)).filter(Boolean);
      if (!rows.length) return [];
      if (index === 0) return rows;
      return [{ type: 'separator', key: `separator-${index}` }, ...rows];
    })
    .flat()
    .filter((metric) => metric.type === 'separator' || keySet.has(metric.key));
}

const NEW_CLOSER_METRIC_KEYS = ['costoAgendaCloser', 'aov', 'rentabilidadPromedio', 'rentabilidadTotal'];
const CLOSER_METRICS_RELEASE = Date.parse('2026-11-11T00:00:00-03:00');
const CLOSER_METRICS_NEW_UNTIL = CLOSER_METRICS_RELEASE + 25 * 24 * 60 * 60 * 1000;

function closerMetricNewBadge(key, now = Date.now()) {
  return NEW_CLOSER_METRIC_KEYS.includes(key)
    && now >= CLOSER_METRICS_RELEASE && now < CLOSER_METRICS_NEW_UNTIL
    ? '<span class="agenda-metric-new" aria-label="Métrica nueva">NEW</span>'
    : '';
}

let lastMatrixArgs = null;
function buildMatrixTable(rows, filters, aovDia1Data = {}, investmentData = {}, agendaBaseData = {}) {
  lastMatrixArgs = [rows, filters, aovDia1Data, investmentData, agendaBaseData];
  const container = document.getElementById('tableContainer');
  const currentMonth = new Date().getMonth() + 1;
  const selectedYear = Number(filters?.anio);

  const { byMonth, totals } = aggregateByMonth(rows, selectedYear);
  const displayMonth = document.getElementById('displayMonth')?.value || String(currentMonth);
  const months = displayMonth === 'all' ? MONTHS.map(month => month.value) : [Number(displayMonth)];
  container.classList.toggle('agenda-annual-view', displayMonth === 'all');
  // Allocate each month's spend before adding the year: the closer's share
  // of agendas can change from month to month, independently of spend.
  const annualCloserCost = MONTHS.reduce((sum, { value: month }) => sum + metricRowsFor(
    byMonth.get(month) || emptyAccumulator(),
    Number(investmentData.byMonth?.[month] || 0),
    Number(agendaBaseData.byMonth?.[month] || 0)
  ).costoAgendaCloser, 0);
  const totalMetrics = metricRowsFor(
    totals,
    Number(investmentData.total || 0),
    Number(agendaBaseData.totalAgendados || 0),
    annualCloserCost
  );
  totalMetrics.aovDia1 = aovDia1Data.pending || aovDia1Data.unavailable ? null : Number(aovDia1Data.total || 0);
  const markPendingCosts = metrics => {
    if (!investmentData.pending && !investmentData.unavailable) return;
    ['inversionTotalMkt', 'costoAgenda', 'costoAgendaCloser', 'costoVentaCloser', 'rentabilidadPromedio', 'rentabilidadTotal']
      .forEach(key => { metrics[key] = null; });
  };
  markPendingCosts(totalMetrics);

  const monthMetricsMap = new Map();
  MONTHS.forEach(({ value: month }) => {
    const monthMetrics = metricRowsFor(
      byMonth.get(month) || emptyAccumulator(),
      Number(investmentData.byMonth?.[month] || 0),
      Number(agendaBaseData.byMonth?.[month] || 0)
    );
    monthMetrics.aovDia1 = aovDia1Data.pending || aovDia1Data.unavailable ? null : Number(aovDia1Data.byMonth?.[month] || 0);
    markPendingCosts(monthMetrics);
    monthMetricsMap.set(month, monthMetrics);
  });

  window.agendaMobile?.setData({
    year: selectedYear,
    selectedMonth: displayMonth,
    metricsByMonth: monthMetricsMap,
    availableMonths: [...byMonth.keys()],
    scope: `${filters.closer || 'Todos los closers'} · Origen: ${filters.origen || 'Todos'}`
  });
  if (!rows.length) {
    container.innerHTML = '<p>No hay datos para el filtro seleccionado.</p>';
    return;
  }

  const metricDefinitions = [
    { key: 'agendados', label: 'Agendados', format: 'number' },
    { key: 'aplicables', label: 'Aplicables', format: 'number' },
    { key: 'pctAplicables', label: '% Aplicables', format: 'percent' },
    { key: 'respuesta', label: 'Respuesta', format: 'number' },
    { key: 'pctRespuesta', label: '% Respuesta', format: 'percent' },
    { key: 'confirmados', label: 'Confirmados', format: 'number' },
    { key: 'pctConfirmados', label: '% Confirmados', format: 'percent' },
    { key: 'canceladas', label: 'Canceladas', format: 'number' },
    { key: 'pctCanceladas', label: '% Canceladas', format: 'percent' },
    { key: 'noAsistidas', label: 'No asistidas', format: 'number' },
    { key: 'pctNoAsistidas', label: '% No asistidas', format: 'percent' },
    { key: 'pendientes', label: 'Pendientes', format: 'number' },
    { key: 'efectuadas', label: 'Efectuadas', format: 'number' },
    { key: 'pctEfectuadas', label: '% Efectuadas', format: 'percent' },
    { key: 'ventas', label: 'Ventas', format: 'number' },
    { key: 'pctVendidas', label: '% Vendidas', format: 'percent' },
    { key: 'aov', label: 'Promedio de venta', format: 'currency' },
    { key: 'rentabilidadPromedio', label: 'Rentabilidad promedio', format: 'currency' },
    { key: 'rentabilidadTotal', label: 'Rentabilidad total', format: 'currency' },
    { key: 'paidUpfront', label: 'Paid Upfront', format: 'currency' },
    { key: 'pctPaidUpfront', label: '% Paid Upfront', format: 'percent' },
    { key: 'aovDia1', label: 'AOV día 1', format: 'currency' },
    { key: 'inversionTotalMkt', label: 'Inversión total en MKT', format: 'currency' },
    { key: 'costoAgenda', label: 'Costo por agenda', format: 'currency' },
    { key: 'costoAgendaCloser', label: 'Costo por closer', format: 'currency' },
    { key: 'costoVentaCloser', label: 'Costo por venta', format: 'currency' },
    { key: 'tasaCierre', label: 'Tasa de Cierre', format: 'percent' },
    { key: 'ccne', label: 'CCNE', format: 'number' },
    { key: 'pctCcne', label: '% CCNE', format: 'percent' },
    { key: 'ccneEfectuadas', label: 'CCNE Efectuadas', format: 'number' },
    { key: 'pctCcneEfectuadas', label: '% CCNE Efectuadas', format: 'percent' },
    { key: 'ccneVendidas', label: 'CCNE Vendidas', format: 'number' },
    { key: 'pctCcneVendidas', label: '% CCNE Vendidas', format: 'percent' },
    { key: 'cceLlamada', label: 'CCE llamada', format: 'number' },
    { key: 'pctCceLlamada', label: '% CCE llamada', format: 'percent' },
    { key: 'cceLlamadaEfectuadas', label: 'CCE llamada Efectuadas', format: 'number' },
    { key: 'pctCceLlamadaEfectuadas', label: '% CCE llamada Efectuadas', format: 'percent' },
    { key: 'cceLlamadaVendidas', label: 'CCE llamada Vendidas', format: 'number' },
    { key: 'pctCceLlamadaVendidas', label: '% CCE llamada Vendidas', format: 'percent' },
    { key: 'cceWhatsapp', label: 'CCE WhatsApp', format: 'number' },
    { key: 'pctCceWhatsapp', label: '% CCE WhatsApp', format: 'percent' },
    { key: 'cceWhatsappEfectuadas', label: 'CCE WhatsApp Efectuadas', format: 'number' },
    { key: 'pctCceWhatsappEfectuadas', label: '% CCE WhatsApp Efectuadas', format: 'percent' },
    { key: 'cceWhatsappVendidas', label: 'CCE WhatsApp Vendidas', format: 'number' },
    { key: 'pctCceWhatsappVendidas', label: '% CCE WhatsApp Vendidas', format: 'percent' },
    { key: 'factTotalMes', label: 'Facturación Total Mes', format: 'currency' },
    { key: 'factAgenda', label: 'Facturación por agenda', format: 'currency' },
    { key: 'ccRealMes', label: 'Cash Collected Real Mes', format: 'currency' },
    { key: 'ccOtrosMeses', label: 'Cash Collected Otros Meses', format: 'currency' },
    { key: 'ccAgendasMes', label: 'Cash Collected Agendas Mes', format: 'currency' }
  ];

  const formatValue = (value, type) => {
    if (value === null) return '—';
    if (type === 'currency') return formatCurrency(value);
    if (type === 'percent') return formatPercent(value);
    return formatNumber(value);
  };

  const headerMonths = months
    .map((month) => `<th class="${month === currentMonth ? 'month-current' : ''}">${MONTHS[month - 1].label.slice(0, 3)}</th>`)
    .join('');

  const renderMetricTable = (metrics, title, subtitle, tone = 'default') => {
    const bodyRows = metrics
      .map((metric) => {
        if (metric.type === 'separator') {
          return `
            <tr class="agenda-separator-row">
              <td colspan="${months.length + 2}">
                <div class="agenda-separator-bar" aria-hidden="true"></div>
              </td>
            </tr>
          `;
        }

        const monthCells = months
          .map((month) => {
            const monthMetrics = monthMetricsMap.get(month);
            return `<td class="${month === currentMonth ? 'month-current' : ''}">${formatValue(monthMetrics[metric.key], metric.format)}</td>`;
          })
          .join('');

        return `
          <tr>
            <td><button type="button" class="metric-info-trigger metric-label" data-metric-key="${metric.key}"><strong>${metric.label}</strong>${closerMetricNewBadge(metric.key)}</button></td>
            ${monthCells}
            <td><strong>${formatValue(totalMetrics[metric.key], metric.format)}</strong></td>
          </tr>
        `;
      })
      .join('');

    return `
      <section class="agenda-table-panel agenda-table-panel--${tone}">
        <div class="agenda-table-header">
          <h3>${title}</h3>
          <p>${subtitle}</p>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mes</th>
                ${headerMonths}
                <th>Total anual</th>
              </tr>
            </thead>
            <tbody>
              ${bodyRows}
              <tr>
                <td><strong>Totales del período</strong></td>
                <td colspan="${months.length + 1}">
                  Año ${filters.anio}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    `;
  };

  const firstBreakIndex = metricDefinitions.findIndex((metric) => metric.key === 'tasaCierre');
  const secondBreakIndex = metricDefinitions.findIndex((metric) => metric.key === 'factTotalMes');

  const firstTableBase = firstBreakIndex === -1 ? metricDefinitions : metricDefinitions.slice(0, firstBreakIndex + 1);
  const firstTableMetrics = [
    ...firstTableBase.filter((metric) => !NEW_CLOSER_METRIC_KEYS.includes(metric.key)),
    ...NEW_CLOSER_METRIC_KEYS.map((key) => firstTableBase.find((metric) => metric.key === key)).filter(Boolean)
  ];
  const secondTableMetricsBase = firstBreakIndex === -1
    ? []
    : secondBreakIndex === -1
      ? metricDefinitions.slice(firstBreakIndex + 1)
      : metricDefinitions.slice(firstBreakIndex + 1, secondBreakIndex);
  const secondTableMetrics = buildExecutionMetricGroups(secondTableMetricsBase);
  const thirdTableMetrics = secondBreakIndex === -1 ? [] : metricDefinitions.slice(secondBreakIndex);

  container.innerHTML = [
    renderMetricTable(
      firstTableMetrics,
      'Embudo de agendas',
      'Desde agendados hasta la tasa de cierre, con lectura mensual y total anual.',
      'flow'
    ),
    secondTableMetrics.length
      ? renderMetricTable(
          secondTableMetrics,
          'Call Confirm y ejecución',
          'Seguimiento separado de CCNE, CCE llamada y CCE WhatsApp sobre la misma cohorte mensual de agendas.',
          'execution'
        )
      : '',
    thirdTableMetrics.length
      ? renderMetricTable(
          thirdTableMetrics,
          'Facturación y cash',
          'Bloque separado para comparar facturación por venta, facturación por agenda y cash collected.',
          'finance'
        )
      : ''
  ].join('');

  container.querySelectorAll('.metric-label').forEach((button) => {
    button.addEventListener('click', () => {
      const metric = metricDefinitions.find((item) => item.key === button.dataset.metricKey);
      showMetricInfo(getAgendaCloserMetricInfo(button.dataset.metricKey, metric?.label || button.dataset.metricKey));
    });
  });
}

function buildKpis(rows) {
  const wrap = document.getElementById('kpiContainer');

  if (!rows.length) {
    wrap.innerHTML = '';
    return;
  }

  const selectedYear = Number(document.getElementById('anio')?.value);
  const { totals } = aggregateByMonth(rows, selectedYear);
  const metrics = metricRowsFor(totals);

  wrap.innerHTML = `
    <article class="card metric-card" data-kpi-key="total_agendados" role="button" tabindex="0"><h4>Total Agendados</h4><p>${formatNumber(totals.total_agendados)}</p></article>
    <article class="card metric-card" data-kpi-key="total_ventas" role="button" tabindex="0"><h4>Total Ventas</h4><p>${formatNumber(totals.total_ventas)}</p></article>
    <article class="card metric-card" data-kpi-key="tasa_cierre" role="button" tabindex="0"><h4>Tasa Cierre</h4><p>${formatPercent(metrics.tasaCierre)}</p></article>
    <article class="card metric-card" data-kpi-key="facturacion_total_mes" role="button" tabindex="0"><h4>Facturación Total</h4><p>${formatCurrency(totals.facturacion_total_mes)}</p></article>
    <article class="card metric-card" data-kpi-key="cash_collected_real_mes" role="button" tabindex="0"><h4>Cash Real Total</h4><p>${formatCurrency(totals.cash_collected_real_mes)}</p></article>
  `;

  wrap.querySelectorAll('[data-kpi-key]').forEach((node) => {
    const open = () => showMetricInfo(AGENDA_CLOSER_KPI_INFO[node.dataset.kpiKey]);
    node.addEventListener('click', open);
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  });
}

let preloadedAgendaRows = null;

async function initFilters() {
  const status = document.getElementById('status');
  status.textContent = 'Cargando opciones de filtros...';

  // Una sola lectura (la vista es chica: ~500 filas en total). Sirve para armar los filtros y,
  // en la primera carga, también para los números; así no se pide dos veces la misma tabla.
  const response = await window.metricasApi.fetchAllRows(RESOURCE, {
    limit: 1000,
    orderBy: 'anio',
    orderDir: 'desc'
  });
  preloadedAgendaRows = response.rows || [];

  const rows = normalizeCloserRows(preloadedAgendaRows);
  const current = getCurrentPeriod();
  const years = uniqueValues(rows, 'anio')
    .map((year) => Number(year))
    .filter((year) => Number.isInteger(year) && year >= 2000)
    .sort((a, b) => b - a);
  const origenes = uniqueValues(rows, 'origen');
  // Only commercial closers belong in this selector.
  const closers = uniqueValues(rows, 'closer')
    .filter((name) => AGENDA_CLOSERS.has(normalizeText(name)));

  const defaultYear = years.includes(current.year) ? current.year : years[0];
  setOptions('anio', years, defaultYear);
  setOptions('origen', origenes, '', true);
  setOptions('closer', closers, '', true);
}

let agendaLoadRevision = 0;

async function runAgendaRequests(tasks, isCurrent = () => true, concurrency = 3) {
  const results = new Array(tasks.length);
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && isCurrent() && next < tasks.length) {
      const index = next++;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          results[index] = await tasks[index]();
          break;
        } catch (error) {
          const transient = /socket hang up|ECONNRESET|timeout|timed out|network|failed to fetch|502|503|504/i.test(error.message || '');
          if (!transient || attempt > 0 || !isCurrent()) { failed = true; throw error; }
          await new Promise(resolve => setTimeout(resolve, 350));
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return results;
}

function setAgendaLoading(loading) {
  document.getElementById('agendaLoading').hidden = !loading;
  const button = document.getElementById('reload');
  button.disabled = loading;
  button.textContent = loading ? 'Cargando…' : 'Aplicar filtros';
  ['anio', 'origen', 'closer'].forEach(id => { document.getElementById(id).disabled = loading; });
  ['kpiContainer', 'tableContainer'].forEach(id => {
    document.getElementById(id).setAttribute('aria-busy', String(loading));
  });
}

async function loadAgendaCloser() {
  const status = document.getElementById('status');
  const filters = getFilters();
  const revision = ++agendaLoadRevision;
  lastMatrixArgs = null;
  document.getElementById('kpiContainer').replaceChildren();
  document.getElementById('tableContainer').replaceChildren();
  setAgendaLoading(true);
  window.agendaMobile?.loading();
  status.textContent = 'Cargando agendas y métricas del filtro seleccionado…';

  try {
    const selectedYear = Number(filters.anio);
    if (!Number.isInteger(selectedYear) || selectedYear < 2000) {
      status.textContent = 'Seleccioná un año válido.';
      window.agendaMobile?.error(status.textContent);
      return;
    }

    // Un solo pedido por año: origen y closer se filtran acá (applyLocalFilters), sin repetir la lectura.
    const query = {
      limit: 1000,
      orderBy: 'mes',
      orderDir: 'asc',
      eq_anio: selectedYear
    };

    const yearRange = getYearRange(selectedYear);
    const preloaded = preloadedAgendaRows;
    preloadedAgendaRows = null; // sólo vale para la primera carga; "Aplicar filtros" vuelve a leer

    // Start independent reads together, but show the agenda counts as soon as they arrive.
    const isCurrent = () => revision === agendaLoadRevision;
    const secondaryRequest = Promise.allSettled([
      runAgendaRequests([() => fetchAovDia1ForFilters(yearRange, filters)], isCurrent),
      runAgendaRequests([() => fetchInvestmentForFilters(yearRange, filters)], isCurrent)
    ]);
    const [response] = await runAgendaRequests([
      () => preloaded ? Promise.resolve({ rows: preloaded }) : window.metricasApi.fetchAllRows(RESOURCE, query)
    ], isCurrent);
    if (!isCurrent()) return;

    const yearRows = sanitizeRowsForYear(normalizeCloserRows(response.rows || []), selectedYear);
    const rows = applyLocalFilters(yearRows, filters);
    // La base de agendas para el costo se filtra sólo por origen (no por closer).
    const totalsBaseRows = applyLocalFilters(yearRows, { origen: filters.origen });
    // The matrix and its cost denominator use the same origin attribution as
    // the closer detail. agenda_totales uses a different current-origin rule.
    const totalsRows = rows;

    const agendaBaseData = {
      totalAgendados: totalsBaseRows.reduce((sum, row) => sum + Number(row.total_agendados || 0), 0),
      byMonth: MONTHS.reduce((acc, month) => {
        acc[month.value] = totalsBaseRows
          .filter((row) => Number(row.mes) === month.value)
          .reduce((sum, row) => sum + Number(row.total_agendados || 0), 0);
        return acc;
      }, {})
    };

    buildKpis(totalsRows);
    buildMatrixTable(totalsRows, filters, { pending: true }, { pending: true }, agendaBaseData);
    setAgendaLoading(false);
    const scopeLabel = `Filas: ${rows.length} | año ${selectedYear}${filters.origen ? ` | origen ${filters.origen}` : ' | origen Todos'}${filters.closer ? ` | closer ${filters.closer}` : ' | closer Todos'}`;
    status.textContent = `${scopeLabel} | Calculando AOV y costos…`;
    const [aovResult, investmentResult] = await secondaryRequest;
    if (!isCurrent()) return;
    const totalAovDia1Response = aovResult.status === 'fulfilled' ? aovResult.value[0] : null;
    const totalInvestmentResponse = investmentResult.status === 'fulfilled' ? investmentResult.value[0] : null;
    const aovDia1Data = {
      unavailable: aovResult.status === 'rejected',
      total: Number(totalAovDia1Response?.aovDia1 || 0),
      byMonth: MONTHS.reduce((acc, month, index) => {
        acc[month.value] = Number(totalAovDia1Response?.byMonth?.[month.value]?.aovDia1 || 0);
        return acc;
      }, {})
    };

    const investmentData = {
      unavailable: investmentResult.status === 'rejected',
      total: Number(totalInvestmentResponse?.investment?.inversion_realizada || 0),
      byMonth: MONTHS.reduce((acc, month, index) => {
        acc[month.value] = Number(totalInvestmentResponse?.investment?.byMonth?.[month.value] || 0);
        return acc;
      }, {})
    };

    buildMatrixTable(totalsRows, filters, aovDia1Data, investmentData, agendaBaseData);
    status.textContent = scopeLabel + (aovDia1Data.unavailable ? ' | AOV no disponible' : '') + (investmentData.unavailable ? ' | Costos no disponibles' : '');
  } catch (error) {
    if (revision === agendaLoadRevision) window.agendaMobile?.error();
    if (revision === agendaLoadRevision) status.textContent = `No se pudieron cargar las métricas de este filtro. Volvé a aplicar los filtros. ${error.message}`;
  } finally {
    if (revision === agendaLoadRevision) setAgendaLoading(false);
  }
}

async function initPage() {
  setAgendaLoading(true);
  try {
    await initFilters();
  } catch (error) {
    setAgendaLoading(false);
    throw error;
  }
  await loadAgendaCloser();
}

const displayMonthSelect = document.getElementById('displayMonth');
displayMonthSelect.innerHTML = MONTHS.map(month => `<option value="${month.value}">${month.label}</option>`).join('') + '<option value="all">Todo el año (tabla ampliada)</option>';
displayMonthSelect.value = String(Number(new Intl.DateTimeFormat('en-US', { month: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())));
displayMonthSelect.addEventListener('change', () => { if (lastMatrixArgs) buildMatrixTable(...lastMatrixArgs); });

document.getElementById('reload').addEventListener('click', loadAgendaCloser);
initPage().catch(error => { window.agendaMobile?.error('No se pudieron cargar los filtros. Recargá la página para reintentar.'); document.getElementById('status').textContent = `No se pudieron cargar los filtros: ${error.message}. Recargá la página para reintentar.`; });
