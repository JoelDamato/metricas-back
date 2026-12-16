const axios = require('axios');
const env = require('../config/env');
const supabaseService = require('./supabase.service');

const RESOURCE = 'agenda_detalle_por_origen_closer';
const EXCLUDED_CLOSERS = ['sin closer', 'nahuel', 'shirlet', 'shirley'];
const CLOSER_ALIAS_MAP = {
  'pablo butera': 'Pablo Butera',
  'pablo butera vie': 'Pablo Butera',
  'carola damato': 'Carola Damato',
  'ignacio joaquin irusta': 'Ignacio Joaquín Irusta',
  'ignacio irusta': 'Ignacio Joaquín Irusta',
  'nahuel iasci': 'Nahuel Iasci'
};
const CLOSER_STYLE_MAP = {
  'Walter Alegre': { color: '#3A7BF5', colorDark: '#1A3A8A' },
  'Carlos Tu': { color: '#14B87A', colorDark: '#0A5A3C' },
  'Claudio Nicolini': { color: '#E8950A', colorDark: '#7A4500' },
  'Mauro Gaitan': { color: '#8B5CF6', colorDark: '#4A1E8A' },
  'Pablo Butera': { color: '#F472B6', colorDark: '#8A1A50' },
  'Patricia Conti': { color: '#34D399', colorDark: '#0A5A3C' }
};

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function canonicalizeCloserName(value) {
  const text = String(value || '').trim();
  if (!text) return text;
  return CLOSER_ALIAS_MAP[normalizeText(text)] || text;
}

function resolveResponsibleCloser(row = {}) {
  return canonicalizeCloserName(row.responsable_venta || row.closer);
}

function shouldIncludeCloser(value) {
  const normalized = normalizeText(value);
  if (!normalized) return false;
  return !EXCLUDED_CLOSERS.some((term) => normalized.includes(term));
}

function safeDiv(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : 0;
}

function formatInteger(value) {
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Number(value || 0));
}

function formatCurrency(value, currency = 'USD') {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value || 0));
}

function formatPercent(value) {
  return `${Number(value || 0).toFixed(1).replace('.', ',')}%`;
}

function formatMonthLabel(monthValue) {
  const [year, month] = String(monthValue || '').split('-').map(Number);
  if (!year || !month) return '';
  const date = new Date(year, month - 1, 1);
  return new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(date);
}

function parseMonthValue(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    const error = new Error('El mes debe venir en formato YYYY-MM');
    error.statusCode = 400;
    throw error;
  }

  return {
    year: Number(match[1]),
    month: Number(match[2]),
    monthValue: `${match[1]}-${match[2]}`
  };
}

function normalizeRows(rows) {
  return (rows || [])
    .map((row) => ({
      ...row,
      closer: resolveResponsibleCloser(row),
      anio: Number(row.anio || 0),
      mes: Number(row.mes || 0),
      total_agendados: Number(row.total_agendados ?? row.total_leads ?? 0),
      total_aplica: Number(row.total_aplica || 0),
      total_respondio: Number(row.total_respondio || 0),
      total_confirmo: Number(row.total_confirmo || 0),
      total_cancelado: Number(row.total_cancelado || 0),
      total_no_asistidas: Number(row.total_no_asistidas || 0),
      total_pendientes: Number(row.total_pendientes || 0),
      total_efectuadas: Number(row.total_efectuadas || 0),
      total_ventas: Number(row.total_ventas || 0),
      total_paid_upfront: Number(row.total_paid_upfront || 0),
      ccne: Number(row.ccne || 0),
      cce_llamada: Number(row.cce_llamada || 0),
      cce_whatsapp: Number(row.cce_whatsapp || 0),
      facturacion_total_mes: Number(row.facturacion_total_mes ?? row.facturacion_total ?? 0),
      facturacion_f_agenda: Number(row.facturacion_f_agenda || 0),
      cash_collected_real_mes: Number(row.cash_collected_real_mes ?? row.cash_collected_total ?? 0),
      cash_collected_otros_meses: Number(row.cash_collected_otros_meses || 0),
      cash_collected_agendas_mes: Number(row.cash_collected_agendas_mes ?? row.cash_collected_agenda ?? 0)
    }))
    .filter((row) => row.anio > 0 && row.mes > 0 && shouldIncludeCloser(row.closer));
}

function aggregateByCloser(rows) {
  const map = new Map();

  (rows || []).forEach((row) => {
    const closer = String(row.closer || '').trim();
    if (!closer) return;

    if (!map.has(closer)) {
      map.set(closer, {
        closer,
        agendas: 0,
        aplicables: 0,
        respuesta: 0,
        confirmados: 0,
        canceladas: 0,
        noAsistidas: 0,
        pendientes: 0,
        efectuadas: 0,
        ventas: 0,
        paidUpfront: 0,
        ccne: 0,
        cceLlamada: 0,
        cceWhatsapp: 0,
        facturacionTotalMes: 0,
        facturacionAgenda: 0,
        cashRealMes: 0,
        cashOtrosMeses: 0,
        cashAgendasMes: 0
      });
    }

    const current = map.get(closer);
    current.agendas += row.total_agendados;
    current.aplicables += row.total_aplica;
    current.respuesta += row.total_respondio;
    current.confirmados += row.total_confirmo;
    current.canceladas += row.total_cancelado;
    current.noAsistidas += row.total_no_asistidas;
    current.pendientes += row.total_pendientes;
    current.efectuadas += row.total_efectuadas;
    current.ventas += row.total_ventas;
    current.paidUpfront += row.total_paid_upfront;
    current.ccne += row.ccne;
    current.cceLlamada += row.cce_llamada;
    current.cceWhatsapp += row.cce_whatsapp;
    current.facturacionTotalMes += row.facturacion_total_mes;
    current.facturacionAgenda += row.facturacion_f_agenda;
    current.cashRealMes += row.cash_collected_real_mes;
    current.cashOtrosMeses += row.cash_collected_otros_meses;
    current.cashAgendasMes += row.cash_collected_agendas_mes;
  });

  return [...map.values()].map((row) => ({
    ...row,
    cierrePct: safeDiv(row.ventas * 100, row.efectuadas),
    efectuadasSobreAplicablesPct: safeDiv(row.efectuadas * 100, row.aplicables),
    ventasSobreAgendasPct: safeDiv(row.ventas * 100, row.agendas),
    ventasSobreAsistidasPct: safeDiv(row.ventas * 100, row.efectuadas),
    noAsistidasPct: safeDiv(row.noAsistidas * 100, row.aplicables),
    cashPorAgenda: safeDiv(row.cashAgendasMes, row.agendas),
    cashPorReunion: safeDiv(row.cashAgendasMes, row.efectuadas),
    ticketPromedio: safeDiv(row.facturacionAgenda, row.ventas),
    cashPorVenta: safeDiv(row.cashAgendasMes, row.ventas),
    cashSobreFacturacionPct: safeDiv(row.cashAgendasMes * 100, row.facturacionAgenda),
    paidUpfrontPct: safeDiv(row.paidUpfront * 100, row.facturacionTotalMes),
    cceLlamadaPct: safeDiv(row.cceLlamada * 100, row.aplicables),
    cceWhatsappPct: safeDiv(row.cceWhatsapp * 100, row.aplicables)
  })).sort((a, b) => {
    const diff = b.cashAgendasMes - a.cashAgendasMes;
    if (diff !== 0) return diff;
    return a.closer.localeCompare(b.closer, 'es');
  });
}

function summarizeRows(rows) {
  return rows.reduce((acc, row) => {
    acc.agendas += row.agendas;
    acc.ventas += row.ventas;
    acc.aplicables += row.aplicables;
    acc.efectuadas += row.efectuadas;
    acc.noAsistidas += row.noAsistidas;
    acc.facturacionAgenda += row.facturacionAgenda;
    acc.cashAgendasMes += row.cashAgendasMes;
    acc.cashRealMes += row.cashRealMes;
    acc.cashOtrosMeses += row.cashOtrosMeses;
    acc.facturacionTotalMes += row.facturacionTotalMes;
    acc.paidUpfront += row.paidUpfront;
    return acc;
  }, {
    agendas: 0,
    ventas: 0,
    aplicables: 0,
    efectuadas: 0,
    noAsistidas: 0,
    facturacionAgenda: 0,
    cashAgendasMes: 0,
    cashRealMes: 0,
    cashOtrosMeses: 0,
    facturacionTotalMes: 0,
    paidUpfront: 0
  });
}

function averageMetric(rows, accessor) {
  const values = (rows || [])
    .map((row) => Number(accessor(row) || 0))
    .filter((value) => Number.isFinite(value));
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function buildMetricsPayload({ closerRow, teamRows, monthValue, monthsActive }) {
  const summary = summarizeRows(teamRows);
  const teamAvg = {
    cashTotal: averageMetric(teamRows, (row) => row.cashAgendasMes),
    tasaCierre: averageMetric(teamRows, (row) => row.cierrePct),
    tasaEfectuadas: averageMetric(teamRows, (row) => row.efectuadasSobreAplicablesPct),
    pctNoAsistidas: averageMetric(teamRows, (row) => row.noAsistidasPct),
    pctCobroAgenda: averageMetric(teamRows, (row) => row.cashSobreFacturacionPct),
    cashPorAgenda: averageMetric(teamRows, (row) => row.cashPorAgenda),
    ticketPromedio: averageMetric(teamRows, (row) => row.ticketPromedio),
    conversionReunionVenta: averageMetric(teamRows, (row) => row.ventasSobreAsistidasPct)
  };

  const rankingPosition = Math.max(teamRows.findIndex((row) => row.closer === closerRow.closer), 0) + 1;
  const activeClosers = teamRows.length;
  const shareOfTeamCashPct = safeDiv(closerRow.cashAgendasMes * 100, summary.cashAgendasMes);
  const status = monthsActive < 4
    ? `Closer nuevo · ${monthsActive} ${monthsActive === 1 ? 'mes activo' : 'meses activos'}`
    : `Closer establecido · ${monthsActive} meses activos`;
  const comparisonClosers = teamRows.map((row, index) => ({
    closer: row.closer,
    rankingPosition: index + 1,
    agendas: row.agendas,
    aplicables: row.aplicables,
    efectuadas: row.efectuadas,
    ventas: row.ventas,
    cashAgendasMes: row.cashAgendasMes,
    facturacionAgenda: row.facturacionAgenda,
    cierrePct: row.cierrePct,
    efectuadasSobreAplicablesPct: row.efectuadasSobreAplicablesPct,
    noAsistidasPct: row.noAsistidasPct,
    cashPorAgenda: row.cashPorAgenda,
    ticketPromedio: row.ticketPromedio
  }));

  return {
    closer: closerRow.closer,
    monthValue,
    monthLabel: formatMonthLabel(monthValue),
    monthsActive,
    rankingPosition,
    activeClosers,
    shareOfTeamCashPct,
    status,
    teamSummary: {
      agendas: summary.agendas,
      aplicables: summary.aplicables,
      efectuadas: summary.efectuadas,
      ventas: summary.ventas,
      cashAgendasMes: summary.cashAgendasMes,
      facturacionAgenda: summary.facturacionAgenda,
      tasaCierrePct: safeDiv(summary.ventas * 100, summary.efectuadas),
      tasaEfectuadasPct: safeDiv(summary.efectuadas * 100, summary.aplicables)
    },
    comparisonClosers,
    closerMetrics: {
      agendas: closerRow.agendas,
      aplicables: closerRow.aplicables,
      efectuadas: closerRow.efectuadas,
      noAsistidas: closerRow.noAsistidas,
      noAsistidasPct: closerRow.noAsistidasPct,
      ventas: closerRow.ventas,
      cierrePct: closerRow.cierrePct,
      efectuadasSobreAplicablesPct: closerRow.efectuadasSobreAplicablesPct,
      ventasSobreAgendasPct: closerRow.ventasSobreAgendasPct,
      ventasSobreAsistidasPct: closerRow.ventasSobreAsistidasPct,
      paidUpfront: closerRow.paidUpfront,
      paidUpfrontPct: closerRow.paidUpfrontPct,
      ccne: closerRow.ccne,
      cceLlamada: closerRow.cceLlamada,
      cceWhatsapp: closerRow.cceWhatsapp,
      facturacionAgenda: closerRow.facturacionAgenda,
      facturacionTotalMes: closerRow.facturacionTotalMes,
      cashAgendasMes: closerRow.cashAgendasMes,
      cashRealMes: closerRow.cashRealMes,
      cashOtrosMeses: closerRow.cashOtrosMeses,
      cashSobreFacturacionPct: closerRow.cashSobreFacturacionPct,
      cashPorAgenda: closerRow.cashPorAgenda,
      cashPorReunion: closerRow.cashPorReunion,
      ticketPromedio: closerRow.ticketPromedio,
      cashPorVenta: closerRow.cashPorVenta,
      cceLlamadaPct: closerRow.cceLlamadaPct,
      cceWhatsappPct: closerRow.cceWhatsappPct
    },
    teamAverages: teamAvg
  };
}

function buildMonthlyComparisonContext(rows, closerName, selectedMonthValue, limitPerDirection = 6) {
  const selectedIndex = Number(String(selectedMonthValue || '').replace('-', ''));
  const months = new Map();

  (rows || []).forEach((row) => {
    const monthValue = `${row.anio}-${String(row.mes).padStart(2, '0')}`;
    const monthIndex = Number(monthValue.replace('-', ''));
    if (!Number.isFinite(monthIndex) || monthIndex === selectedIndex) return;
    if (!months.has(monthValue)) months.set(monthValue, []);
    months.get(monthValue).push(row);
  });

  const sortedMonths = [...months.entries()].sort(([a], [b]) => a.localeCompare(b));
  const previousMonths = sortedMonths
    .filter(([monthValue]) => Number(monthValue.replace('-', '')) < selectedIndex)
    .slice(-limitPerDirection);
  const followingMonths = sortedMonths
    .filter(([monthValue]) => Number(monthValue.replace('-', '')) > selectedIndex)
    .slice(0, limitPerDirection);

  return [...previousMonths, ...followingMonths]
    .map(([monthValue, monthRows]) => {
      const teamRows = aggregateByCloser(monthRows);
      const closerRow = teamRows.find((row) => row.closer === closerName);
      if (!closerRow) return null;
      const teamSummary = summarizeRows(teamRows);
      return {
        monthValue,
        monthLabel: formatMonthLabel(monthValue),
        rankingPosition: teamRows.findIndex((row) => row.closer === closerName) + 1,
        activeClosers: teamRows.length,
        shareOfTeamCashPct: safeDiv(closerRow.cashAgendasMes * 100, teamSummary.cashAgendasMes),
        agendas: closerRow.agendas,
        aplicables: closerRow.aplicables,
        efectuadas: closerRow.efectuadas,
        ventas: closerRow.ventas,
        cierrePct: closerRow.cierrePct,
        efectuadasSobreAplicablesPct: closerRow.efectuadasSobreAplicablesPct,
        noAsistidasPct: closerRow.noAsistidasPct,
        cashAgendasMes: closerRow.cashAgendasMes,
        facturacionAgenda: closerRow.facturacionAgenda,
        cashPorAgenda: closerRow.cashPorAgenda,
        cashPorReunion: closerRow.cashPorReunion,
        ticketPromedio: closerRow.ticketPromedio,
        teamAverages: {
          cashAgendasMes: averageMetric(teamRows, (row) => row.cashAgendasMes),
          cierrePct: averageMetric(teamRows, (row) => row.cierrePct),
          efectuadasSobreAplicablesPct: averageMetric(teamRows, (row) => row.efectuadasSobreAplicablesPct),
          noAsistidasPct: averageMetric(teamRows, (row) => row.noAsistidasPct)
        }
      };
    })
    .filter(Boolean);
}

function buildTeamMetricsPayload(teamRows, monthValue) {
  const summary = summarizeRows(teamRows);

  return {
    reportType: 'team',
    monthValue,
    monthLabel: formatMonthLabel(monthValue),
    activeClosers: teamRows.length,
    teamSummary: {
      agendas: summary.agendas,
      aplicables: summary.aplicables,
      efectuadas: summary.efectuadas,
      noAsistidas: summary.noAsistidas,
      ventas: summary.ventas,
      paidUpfront: summary.paidUpfront,
      facturacionAgenda: summary.facturacionAgenda,
      facturacionTotalMes: summary.facturacionTotalMes,
      cashAgendasMes: summary.cashAgendasMes,
      cashRealMes: summary.cashRealMes,
      cashOtrosMeses: summary.cashOtrosMeses,
      tasaCierrePct: safeDiv(summary.ventas * 100, summary.efectuadas),
      tasaEfectuadasPct: safeDiv(summary.efectuadas * 100, summary.aplicables),
      noAsistidasPct: safeDiv(summary.noAsistidas * 100, summary.aplicables),
      cashSobreFacturacionPct: safeDiv(summary.cashAgendasMes * 100, summary.facturacionAgenda),
      cashPorAgenda: safeDiv(summary.cashAgendasMes, summary.agendas),
      cashPorReunion: safeDiv(summary.cashAgendasMes, summary.efectuadas),
      ticketPromedio: safeDiv(summary.facturacionAgenda, summary.ventas),
      cashPorVenta: safeDiv(summary.cashAgendasMes, summary.ventas),
      paidUpfrontPct: safeDiv(summary.paidUpfront * 100, summary.facturacionTotalMes)
    },
    closerBreakdown: teamRows.map((row, index) => ({
      closer: row.closer,
      rankingPosition: index + 1,
      shareOfTeamCashPct: safeDiv(row.cashAgendasMes * 100, summary.cashAgendasMes),
      agendas: row.agendas,
      aplicables: row.aplicables,
      efectuadas: row.efectuadas,
      noAsistidas: row.noAsistidas,
      noAsistidasPct: row.noAsistidasPct,
      ventas: row.ventas,
      cierrePct: row.cierrePct,
      efectuadasSobreAplicablesPct: row.efectuadasSobreAplicablesPct,
      facturacionAgenda: row.facturacionAgenda,
      cashAgendasMes: row.cashAgendasMes,
      cashPorAgenda: row.cashPorAgenda,
      cashPorReunion: row.cashPorReunion,
      ticketPromedio: row.ticketPromedio,
      cashSobreFacturacionPct: row.cashSobreFacturacionPct
    }))
  };
}

function buildTeamMonthlyComparisonContext(rows, selectedMonthValue, limitPerDirection = 6) {
  const selectedIndex = Number(String(selectedMonthValue || '').replace('-', ''));
  const months = new Map();

  (rows || []).forEach((row) => {
    const monthValue = `${row.anio}-${String(row.mes).padStart(2, '0')}`;
    const monthIndex = Number(monthValue.replace('-', ''));
    if (!Number.isFinite(monthIndex) || monthIndex === selectedIndex) return;
    if (!months.has(monthValue)) months.set(monthValue, []);
    months.get(monthValue).push(row);
  });

  const sortedMonths = [...months.entries()].sort(([a], [b]) => a.localeCompare(b));
  const selectedMonths = [
    ...sortedMonths.filter(([value]) => Number(value.replace('-', '')) < selectedIndex).slice(-limitPerDirection),
    ...sortedMonths.filter(([value]) => Number(value.replace('-', '')) > selectedIndex).slice(0, limitPerDirection)
  ];

  return selectedMonths.map(([monthValue, monthRows]) => {
    const teamRows = aggregateByCloser(monthRows);
    const metrics = buildTeamMetricsPayload(teamRows, monthValue);
    return {
      monthValue,
      monthLabel: metrics.monthLabel,
      activeClosers: metrics.activeClosers,
      ...metrics.teamSummary
    };
  });
}

function requireOpenAi() {
  if (!env.openAiApiKey) {
    const error = new Error('Falta OPENAI_API_KEY para generar el reporte con GPT');
    error.statusCode = 500;
    throw error;
  }
}

function extractResponseText(responseData) {
  if (typeof responseData?.output_text === 'string' && responseData.output_text.trim()) {
    return responseData.output_text.trim();
  }

  const outputs = Array.isArray(responseData?.output) ? responseData.output : [];
  for (const item of outputs) {
    const contents = Array.isArray(item?.content) ? item.content : [];
    for (const content of contents) {
      if (typeof content?.text === 'string' && content.text.trim()) {
        return content.text.trim();
      }
    }
  }

  return '';
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getOpenAiErrorMessage(err = {}) {
  const data = err?.response?.data || {};
  return String(
    data?.error?.message
    || data?.message
    || err?.message
    || 'Error desconocido de OpenAI'
  );
}

function isRetryableOpenAiError(err = {}) {
  const status = Number(err?.response?.status || 0);
  return status === 408
    || status === 409
    || status === 429
    || status >= 500
    || ['ECONNABORTED', 'ECONNRESET', 'ETIMEDOUT'].includes(err?.code);
}

async function requestOpenAiReport(payload) {
  const maxAttempts = 3;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await axios.post(
        'https://api.openai.com/v1/responses',
        payload,
        {
          headers: {
            Authorization: `Bearer ${env.openAiApiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 120000
        }
      );
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isRetryableOpenAiError(err)) break;
      await delay(650 * attempt);
    }
  }

  const status = Number(lastError?.response?.status || 0);
  const providerMessage = getOpenAiErrorMessage(lastError);
  const error = new Error(
    status
      ? `OpenAI respondió ${status} al generar el reporte: ${providerMessage}`
      : `No pude conectar con OpenAI para generar el reporte: ${providerMessage}`
  );
  error.statusCode = 502;
  error.details = {
    provider: 'openai',
    status: status || null,
    message: providerMessage
  };
  throw error;
}

async function generateNarrative(metrics, options = {}) {
  requireOpenAi();
  const additionalPrompt = String(options.additionalPrompt || '').trim();

  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['chips', 'kpis', 'fortalezas', 'atencion', 'analisisHistorico', 'mensaje', 'pedidoAdicionalRespuesta', 'pasos', 'sistemaMsg'],
    properties: {
      chips: {
        type: 'array',
        items: { type: 'string' },
        minItems: 2,
        maxItems: 4
      },
      kpis: {
        type: 'array',
        minItems: 6,
        maxItems: 6,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['lbl', 'val', 'sub', 'cls'],
          properties: {
            lbl: { type: 'string' },
            val: { type: 'string' },
            sub: { type: 'string' },
            cls: { type: 'string', enum: ['', 'highlight', 'warn', 'danger'] }
          }
        }
      },
      fortalezas: {
        type: 'array',
        minItems: 2,
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['dot', 'txt'],
          properties: {
            dot: { type: 'string', enum: ['green', 'amber', 'blue'] },
            txt: { type: 'string' }
          }
        }
      },
      atencion: {
        type: 'array',
        minItems: 1,
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['dot', 'txt'],
          properties: {
            dot: { type: 'string', enum: ['green', 'amber', 'blue'] },
            txt: { type: 'string' }
          }
        }
      },
      analisisHistorico: {
        type: 'string',
        description: 'Análisis desarrollado de evolución y comparativas contra otros meses disponibles, sean anteriores o posteriores. Si no hay otros meses, indicarlo brevemente.'
      },
      mensaje: { type: 'string' },
      pedidoAdicionalRespuesta: {
        type: 'string',
        description: 'Respuesta completa y desarrollada al pedido adicional del usuario, usando todos los datos disponibles. Si no hubo pedido adicional, devolver string vacio.'
      },
      pasos: {
        type: 'array',
        minItems: 3,
        maxItems: 3,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['num', 'color', 'txt'],
          properties: {
            num: { type: 'string' },
            color: { type: 'string', enum: ['#3A7BF5', '#14B87A', '#E8950A', '#E84A4A', '#8B5CF6', '#F472B6', '#34D399'] },
            txt: { type: 'string' }
          }
        }
      },
      sistemaMsg: { type: 'string' }
    }
  };

  const instructions = [
    'Sos un coach comercial senior de Central de Métricas.',
    'Escribís en español rioplatense.',
    'Usá SOLO los números recibidos.',
    'No inventes métricas, meses, comparaciones ni conclusiones que no se desprendan de los datos.',
    'El tono tiene que ser ejecutivo, directo, útil y motivador.',
    'Señalá fortalezas reales y áreas a trabajar sin exagerar.',
    'No uses markdown, no uses emojis, no uses HTML.',
    'En los textos, escribí los números ya formateados como texto común si hace falta.',
    'Los 6 KPI deben reflejar los datos del closer y sus subtítulos deben explicar el contexto del mes.',
    'Tomá como tasa de cierre la relación ventas sobre asistidas/efectuadas.',
    'Tomá como tasa de efectuadas la relación asistidas/efectuadas sobre agendas aplicables.',
    'Los próximos pasos deben ser accionables y concretos.',
    'Desarrollá el análisis con suficiente profundidad: explicá relaciones entre volumen, conversión, cash, posición y tendencia; no te limites a enumerar KPI.',
    'Usá monthlyComparisonContext para analizar evolución, tendencia, mejoras, retrocesos y consistencia contra cualquier mes disponible, anterior o posterior al mes principal.',
    'No afirmes una tendencia con un solo mes histórico; aclaralo cuando la evidencia sea limitada.',
    'Si el usuario envía un pedido adicional, tratá ese pedido como una instrucción prioritaria y obligatoria.',
    'Respondé el pedido adicional de manera completa en pedidoAdicionalRespuesta, con varios párrafos cuando la complejidad lo justifique.',
    'Si el usuario pide comparar dos meses presentes en monthlyComparisonContext o el mes principal, hacé la comparación solicitada aunque uno sea posterior al mes principal.',
    'Si el usuario exige una extensión mínima en palabras, cumplila en pedidoAdicionalRespuesta.',
    'No metas comparaciones externas ni situaciones puntuales dentro de mensaje salvo que esten respaldadas por los Datos base.',
    'Si el pedido adicional requiere comparar contra otro closer, usa comparisonClosers de los Datos base.',
    'Si ese closer no aparece en comparisonClosers, explicalo en pedidoAdicionalRespuesta y no inventes la comparacion.',
    'Si el pedido adicional pide mencionar una situacion puntual, mencionarla sin inventar datos ni atribuir hechos no confirmados.',
    'En analisisHistorico compará el mes principal con otros meses disponibles y citá los meses concretos usados.'
  ].join(' ');

  const input = `
Generá un reporte personal para el closer ${metrics.closer} del mes ${metrics.monthLabel}.

Datos base:
${JSON.stringify(metrics, null, 2)}

${additionalPrompt ? `\nPEDIDO ADICIONAL DEL USUARIO, OBLIGATORIO DE INTEGRAR EN BLOQUE SEPARADO:\n${additionalPrompt}\n\nInclui una respuesta visible en el campo pedidoAdicionalRespuesta. No mezcles este pedido dentro del mensaje central si es una comparacion, una nota puntual o una aclaracion lateral. Si el pedido no se puede cumplir con los datos base, decilo claramente en pedidoAdicionalRespuesta.\n` : '\nNo hay pedido adicional del usuario. Devolve pedidoAdicionalRespuesta como string vacio.\n'}
`;

  const response = await requestOpenAiReport({
    model: env.openAiReportModel,
    reasoning: {
      effort: env.openAiReportReasoningEffort
    },
    instructions,
    input,
    text: {
      verbosity: 'high',
      format: {
        type: 'json_schema',
        name: 'closer_personal_report',
        strict: true,
        schema
      }
    }
  });

  const text = extractResponseText(response.data);
  if (!text) {
    const error = new Error('OpenAI no devolvió contenido para el reporte');
    error.statusCode = 502;
    throw error;
  }

  try {
    return JSON.parse(text);
  } catch (err) {
    const error = new Error('OpenAI devolvió un JSON inválido para el reporte');
    error.statusCode = 502;
    error.details = { provider: 'openai', message: err.message };
    throw error;
  }
}

async function generateTeamNarrative(metrics, options = {}) {
  requireOpenAi();
  const additionalPrompt = String(options.additionalPrompt || '').trim();

  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['chips', 'kpis', 'fortalezas', 'atencion', 'analisisHistorico', 'lecturaIntegrantes', 'mensaje', 'pedidoAdicionalRespuesta', 'pasos', 'sistemaMsg'],
    properties: {
      chips: {
        type: 'array',
        items: { type: 'string' },
        minItems: 2,
        maxItems: 4
      },
      kpis: {
        type: 'array',
        minItems: 6,
        maxItems: 6,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['lbl', 'val', 'sub', 'cls'],
          properties: {
            lbl: { type: 'string' },
            val: { type: 'string' },
            sub: { type: 'string' },
            cls: { type: 'string', enum: ['', 'highlight', 'warn', 'danger'] }
          }
        }
      },
      fortalezas: {
        type: 'array',
        minItems: 2,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['dot', 'txt'],
          properties: {
            dot: { type: 'string', enum: ['green', 'amber', 'blue'] },
            txt: { type: 'string' }
          }
        }
      },
      atencion: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['dot', 'txt'],
          properties: {
            dot: { type: 'string', enum: ['green', 'amber', 'blue'] },
            txt: { type: 'string' }
          }
        }
      },
      analisisHistorico: { type: 'string' },
      lecturaIntegrantes: {
        type: 'array',
        minItems: 1,
        maxItems: 12,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['closer', 'titulo', 'txt', 'cls'],
          properties: {
            closer: { type: 'string' },
            titulo: { type: 'string' },
            txt: { type: 'string' },
            cls: { type: 'string', enum: ['highlight', 'warn', 'neutral'] }
          }
        }
      },
      mensaje: { type: 'string' },
      pedidoAdicionalRespuesta: { type: 'string' },
      pasos: {
        type: 'array',
        minItems: 3,
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['num', 'color', 'txt'],
          properties: {
            num: { type: 'string' },
            color: { type: 'string', enum: ['#3A7BF5', '#14B87A', '#E8950A', '#E84A4A', '#8B5CF6', '#F472B6', '#34D399'] },
            txt: { type: 'string' }
          }
        }
      },
      sistemaMsg: { type: 'string' }
    }
  };

  const instructions = [
    'Sos un director comercial senior de Central de Métricas.',
    'Escribís en español rioplatense y analizás al conjunto como equipo, no como reporte personal.',
    'Usá SOLO los números recibidos; no inventes métricas, objetivos, meses ni hechos.',
    'El tono debe ser ejecutivo, directo, constructivo y útil para liderar al equipo.',
    'No uses markdown, emojis ni HTML.',
    'Tomá como tasa de cierre la relación ventas sobre reuniones efectuadas.',
    'Tomá como tasa de efectuadas la relación efectuadas sobre agendas aplicables.',
    'Los 6 KPI tienen que representar resultados consolidados del equipo.',
    'Explicá cómo interactúan volumen, asistencia, conversión, facturación y cash.',
    'En lecturaIntegrantes incluí exactamente una lectura breve por cada closer presente en closerBreakdown y no agregues personas ausentes.',
    'Evaluá a cada integrante en contexto, usando aporte al cash, volumen y conversión sin convertir el reporte en una colección de reportes personales.',
    'Usá monthlyComparisonContext para analizar evolución contra los meses disponibles.',
    'No afirmes tendencias con un único punto histórico y aclaralo cuando la evidencia sea limitada.',
    'Identificá fortalezas colectivas, cuellos de botella del proceso y próximos pasos accionables para el equipo.',
    'Si hay un pedido adicional, respondelo de forma completa en pedidoAdicionalRespuesta.',
    'Si el pedido no puede resolverse con los datos base, indicalo con claridad y no inventes.'
  ].join(' ');

  const input = `
Generá el reporte del equipo completo de closers para ${metrics.monthLabel}.

Datos base:
${JSON.stringify(metrics, null, 2)}

${additionalPrompt ? `PEDIDO ADICIONAL DEL USUARIO, OBLIGATORIO:\n${additionalPrompt}\nRespondelo también en pedidoAdicionalRespuesta.` : 'No hay pedido adicional. Devolvé pedidoAdicionalRespuesta como string vacío.'}
`;

  const response = await requestOpenAiReport({
    model: env.openAiReportModel,
    reasoning: { effort: env.openAiReportReasoningEffort },
    instructions,
    input,
    text: {
      verbosity: 'high',
      format: {
        type: 'json_schema',
        name: 'closer_team_report',
        strict: true,
        schema
      }
    }
  });

  const text = extractResponseText(response.data);
  if (!text) {
    const error = new Error('OpenAI no devolvió contenido para el reporte de equipo');
    error.statusCode = 502;
    throw error;
  }

  try {
    return JSON.parse(text);
  } catch (err) {
    const error = new Error('OpenAI devolvió un JSON inválido para el reporte de equipo');
    error.statusCode = 502;
    error.details = { provider: 'openai', message: err.message };
    throw error;
  }
}

function normalizeTeamMemberInsights(narrative, closerBreakdown) {
  const generatedByCloser = new Map(
    (Array.isArray(narrative?.lecturaIntegrantes) ? narrative.lecturaIntegrantes : [])
      .map((item) => [normalizeText(item?.closer), item])
      .filter(([key]) => key)
  );

  return (closerBreakdown || []).map((closer) => {
    const generated = generatedByCloser.get(normalizeText(closer.closer));
    if (generated) return { ...generated, closer: closer.closer };
    const salesLabel = Number(closer.ventas || 0) === 1 ? 'venta' : 'ventas';

    return {
      closer: closer.closer,
      titulo: `Posición #${closer.rankingPosition} por aporte de cash`,
      txt: `Aportó ${formatCurrency(closer.cashAgendasMes)} (${formatPercent(closer.shareOfTeamCashPct)} del cash del equipo), con ${formatInteger(closer.ventas)} ${salesLabel} y ${formatPercent(closer.cierrePct)} de cierre sobre reuniones efectuadas.`,
      cls: closer.rankingPosition === 1 ? 'highlight' : closer.ventas === 0 ? 'warn' : 'neutral'
    };
  });
}

async function generateCloserPersonalReport({ closer, month, additionalPrompt }) {
  const closerName = canonicalizeCloserName(closer);
  if (!closerName) {
    const error = new Error('Falta el closer para generar el reporte');
    error.statusCode = 400;
    throw error;
  }

  const { year, month: monthNumber, monthValue } = parseMonthValue(month);
  const historyYears = [year - 1, year];
  const historicalRows = normalizeRows((await Promise.all(historyYears.map((historyYear) => (
    supabaseService.listRows(RESOURCE, {
      limit: 1000,
      orderBy: 'mes',
      orderDir: 'asc',
      eqFilters: { anio: historyYear }
    })
  )))).flat());
  const monthRows = historicalRows.filter((row) => row.anio === year && row.mes === monthNumber);

  const teamRows = aggregateByCloser(monthRows);
  const closerRow = teamRows.find((row) => row.closer === closerName);
  if (!closerRow) {
    const error = new Error(`No encontré datos para ${closerName} en ${monthValue}`);
    error.statusCode = 404;
    throw error;
  }

  const yearlyRows = historicalRows.filter((row) => row.anio === year);

  const monthsActive = new Set(
    yearlyRows
      .filter((row) => row.closer === closerName)
      .map((row) => `${row.anio}-${String(row.mes).padStart(2, '0')}`)
  ).size || 1;

  const metrics = buildMetricsPayload({
    closerRow,
    teamRows,
    monthValue,
    monthsActive
  });
  metrics.monthlyComparisonContext = buildMonthlyComparisonContext(historicalRows, closerName, monthValue, 6);

  const normalizedAdditionalPrompt = String(additionalPrompt || '').trim();
  const narrative = await generateNarrative(metrics, { additionalPrompt: normalizedAdditionalPrompt });
  const style = CLOSER_STYLE_MAP[closerName] || { color: '#3A7BF5', colorDark: '#1A3A8A' };

  return {
    closer: closerName,
    month: monthValue,
    monthLabel: metrics.monthLabel,
    status: metrics.status,
    monthsActive,
    rankingPosition: metrics.rankingPosition,
    activeClosers: metrics.activeClosers,
    shareOfTeamCashPct: metrics.shareOfTeamCashPct,
    metrics: {
      closer: metrics.closerMetrics,
      teamAverages: metrics.teamAverages,
      monthlyComparisonContext: metrics.monthlyComparisonContext
    },
    style,
    report: narrative,
    additionalPrompt: normalizedAdditionalPrompt || null,
    generatedAt: new Date().toISOString()
  };
}

async function getStoredCloserPersonalReport({ closer, month }) {
  return supabaseService.getStoredCloserPersonalReport({ closer, month });
}

async function generateAndStoreCloserPersonalReport({ closer, month, additionalPrompt }, user) {
  const payload = await generateCloserPersonalReport({ closer, month, additionalPrompt });
  const stored = await supabaseService.saveCloserPersonalReport({
    closer: payload.closer,
    month: payload.month
  }, payload, user);
  return stored.report || payload;
}

async function generateCloserTeamReport({ month, additionalPrompt }) {
  const { year, month: monthNumber, monthValue } = parseMonthValue(month);
  const historyYears = [year - 1, year];
  const historicalRows = normalizeRows((await Promise.all(historyYears.map((historyYear) => (
    supabaseService.listRows(RESOURCE, {
      limit: 1000,
      orderBy: 'mes',
      orderDir: 'asc',
      eqFilters: { anio: historyYear }
    })
  )))).flat());
  const monthRows = historicalRows.filter((row) => row.anio === year && row.mes === monthNumber);
  const teamRows = aggregateByCloser(monthRows);

  if (!teamRows.length) {
    const error = new Error(`No encontré datos del equipo en ${monthValue}`);
    error.statusCode = 404;
    throw error;
  }

  const metrics = buildTeamMetricsPayload(teamRows, monthValue);
  metrics.monthlyComparisonContext = buildTeamMonthlyComparisonContext(historicalRows, monthValue, 6);
  const normalizedAdditionalPrompt = String(additionalPrompt || '').trim();
  const narrative = await generateTeamNarrative(metrics, { additionalPrompt: normalizedAdditionalPrompt });
  narrative.lecturaIntegrantes = normalizeTeamMemberInsights(narrative, metrics.closerBreakdown);

  return {
    reportType: 'team',
    month: monthValue,
    monthLabel: metrics.monthLabel,
    activeClosers: metrics.activeClosers,
    metrics: {
      teamSummary: metrics.teamSummary,
      closerBreakdown: metrics.closerBreakdown,
      monthlyComparisonContext: metrics.monthlyComparisonContext
    },
    style: { color: '#5B6CF9', colorDark: '#18245E' },
    report: narrative,
    additionalPrompt: normalizedAdditionalPrompt || null,
    generatedAt: new Date().toISOString()
  };
}

async function getStoredCloserTeamReport({ month }) {
  return supabaseService.getStoredCloserTeamReport({ month });
}

async function generateAndStoreCloserTeamReport({ month, additionalPrompt }, user) {
  const payload = await generateCloserTeamReport({ month, additionalPrompt });
  const stored = await supabaseService.saveCloserTeamReport({ month: payload.month }, payload, user);
  return stored.report || payload;
}

module.exports = {
  generateCloserPersonalReport,
  getStoredCloserPersonalReport,
  generateAndStoreCloserPersonalReport,
  generateCloserTeamReport,
  getStoredCloserTeamReport,
  generateAndStoreCloserTeamReport,
  buildMonthlyComparisonContext,
  buildTeamMetricsPayload,
  buildTeamMonthlyComparisonContext,
  normalizeTeamMemberInsights
};
