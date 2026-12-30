const setting = require('./commission-setting');
const renewalCommissions = require('./renewal-commissions');
const webinarNahuel = require('./webinar-nahuel');
const { buildAgendaCredits } = require('./commission-agenda-credits');
const { hasRecordedWebinarOrigin, webinarTransactionCredit, webinarSoldAgendaCounts, webinarPct, buildWebinarSummary,
  canMatchNovemberBooking, withVerifiedNovemberBookings, WEBINAR_CLUB_SETTER_PCT } = require('./webinar-commissions');
const webinarDoc = require('../../commercial-objectives/webinar-doc');
const { getSnapshot: getWebinarNovemberBookings } = require('../../commercial-objectives/webinar-bookings');
const { extractWebinarSetters, extractWebinarContact, effectiveSetter, belongsToOtherWebinarSetter, isNahuelClubSale, retryRead } = require('./webinar-setter.service');
const saleOverrides = require('./commission-sale-overrides.service');
const {isOwner,buildOwnerOverview}=require('./owner-overview');
const { validateConfig } = require('./commission-config-validation');
const settlements = require('../../settlements/service');
const {commissionAreaForUser} = require('./commission-area-identity');
const axios = require('axios');
const env = require('../config/env');
const supabaseService = require('./supabase.service');
const { buildMarketingLeadByGhlId } = require('./marketing-origin.service');
const comprobantesLoaderService = require('./comprobantes-loader.service');
const readConcurrentCommissionRows = require('./concurrent-read').createConcurrentRead();

const NAHUEL_DECEMBER_ORG_IG_SALES = new Set([
  '504794e4-139e-4317-8be1-1682dcfc29f9', // Gimena Pastoriza
  '9940775c-d8cf-4bcc-a812-d6b50cfbb09e'  // Federico Martínez Pastur
]);

const DEFAULT_CONFIG = {
  version: 1,
  global: {
    minimumSetterPct: 0.045,
    clubTransferPct: 0.4,
    clubMercadoPagoPct: 0.6,
    includeOnlyVerified: true,
    defaultCloserPct: 0.08,
    personalizedCloserPct: 0.1,
    vslFirstOriginSetterPct: 0.045
  },
  agendaScale: [
    { min: 0, pct: 0.045 },
    { min: 11, pct: 0.05 },
    { min: 16, pct: 0.055 },
    { min: 31, pct: 0.06, bonusUsd: 100 },
    { min: 51, pct: 0.07, bonusUsd: 250 }
  ],
  setterSalesScale: [
    { min: 0, pct: 0.08 },
    { min: 5, pct: 0.09 },
    { min: 10, pct: 0.1 }
  ],
  clubScale: [
    { min: 1, pct: 0.5 },
    { min: 4, pct: 0.55 },
    { min: 9, pct: 0.6 }
  ],
  fixedOverrides: [
    { person: 'Walter Alegre', pct: 0.1, enabled: true, note: 'Regla fija individual' }
  ],
  setterFixedOverrides: [],
  setterClubScale: [
    { min: 1, pct: 0.4 },
    { min: 3, pct: 0.45 },
    { min: 5, pct: 0.5 }
  ],
  closerRules: [
    {
      person: 'Carlos Tu',
      product: 'Meg 2.1',
      type: 'Venta',
      firstOriginIncludes: 'A - B',
      pct: 0.09,
      enabled: true,
      note: 'CSV abril 2026: los cierres A-B de Carlos quedaron al 9%.'
    },
    {
      person: 'Carlos Tu',
      originIncludes: 'ORG',
      firstOriginIncludes: '| C',
      pct: 0.1,
      enabled: true,
      note: 'CSV abril 2026: ORG C de Carlos quedó al 10%.'
    },
    {
      person: 'Mauro Gaitan',
      firstOriginIncludes: 'RT',
      pct: 0.09,
      enabled: true,
      note: 'CSV abril 2026: los casos RT de Mauro quedaron al 9%.'
    },
    {
      person: 'Pablo Butera',
      product: 'Meg 2.1',
      originIncludes: 'VSL - 3',
      pct: 0.09,
      enabled: true,
      note: 'CSV abril 2026: la venta VSL - 3 de Pablo quedó al 9%.'
    }
  ],
  personRoles: [
    { person: 'Mauro Gaitan', role: 'Closer' },
    { person: 'Carlos Tu', role: 'Closer' },
    { person: 'Walter Alegre', role: 'Closer' },
    { person: 'Patricia Conti', role: 'Closer' },
    { person: 'Pablo Butera', role: 'Closer' },
    { person: 'Claudio Nicolini', role: 'Closer' },
    { person: 'Nahuel Iasci', role: 'Setter' }
  ],
  personAreas: [],
  notes: [
    'Semilla inicial creada en el panel de métricas.',
    'Las escalas se pueden editar sin tocar código.',
    'El bloque principal del CSV muestra comisión de closer en "Porcentaje / Comision final ARS" y comisión de setter en "% Setter / Comision Setter".',
    'Club en closers escala por venta secuencial del mes: 50%, 55% y 60%.'
  ]
};

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function normalizeMonthKey(value) {
  const monthKey = String(value || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
    const error = new Error('El mes debe venir en formato YYYY-MM');
    error.statusCode = 400;
    throw error;
  }
  return monthKey;
}

function getMonthBounds(monthKey) {
  const [year, month] = normalizeMonthKey(monthKey).split('-').map(Number);
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const next = new Date(Date.UTC(year, month, 1));
  const to = next.toISOString().slice(0, 10);
  return { year, month, from, to };
}

function addDays(dateValue, days) {
  const [year, month, day] = String(dateValue || '').split('-').map(Number);
  if (!year || !month || !day) return '';
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + Number(days || 0));
  return date.toISOString().slice(0, 10);
}

function parseDateOnly(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.slice(0, 10);
}

function safeNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }

  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return 0;

    const normalized = raw
      .replace(/\s/g, '')
      .replace(/\$/g, '')
      .replace(/US\$/gi, '')
      .replace(/ARS/gi, '')
      .replace(/USD/gi, '');

    const hasComma = normalized.includes(',');
    const hasDot = normalized.includes('.');
    let candidate = normalized;

    if (hasComma && hasDot) {
      candidate = normalized.replace(/\./g, '').replace(',', '.');
    } else if (hasComma) {
      candidate = normalized.replace(',', '.');
    }

    const numeric = Number(candidate);
    return Number.isFinite(numeric) ? numeric : 0;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function safeBoolean(value) {
  if (typeof value === 'boolean') return value;
  const normalized = normalizeText(value);
  if (!normalized) return false;
  return ['true', 'si', 'sí', 'yes', '1', 'checked'].includes(normalized);
}

function titleCaseName(value) {
  const source = String(value || '').trim();
  if (!source) return '';
  return source
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function extractResponsibleVenta(infoComprobantes = '') {
  const raw = String(infoComprobantes || '').trim();
  if (!raw) return '';
  const match = raw.match(/responsable venta:\s*([^|]+)/i);
  return titleCaseName(match?.[1] || '');
}

function normalizeScale(scale = [], fallback = [], options = {}) {
  const rows = Array.isArray(scale) ? scale : fallback;
  const normalizedRows = rows
    .map((row) => ({
      min: Math.max(0, Number(row?.min || 0)),
      pct: Number(row?.pct || 0),
      bonusUsd: Number(row?.bonusUsd ?? row?.bonus_usd ?? 0)
    }))
    .filter((row) => Number.isFinite(row.min) && Number.isFinite(row.pct))
    .sort((a, b) => a.min - b.min);

  const hasBonus = normalizedRows.some((row) => Number(row.bonusUsd || 0) > 0);
  if (options.inferAgendaBonus && !hasBonus && !rows.some(row => row.bonusUsd !== undefined || row.bonus_usd !== undefined)) {
    normalizedRows.forEach((row) => {
      if (row.pct >= 0.07 || row.min >= 51) row.bonusUsd = 250;
      else if (row.pct >= 0.06 || row.min >= 31) row.bonusUsd = 100;
    });
  }

  return normalizedRows;
}

function normalizeOverrides(overrides = []) {
  return (Array.isArray(overrides) ? overrides : [])
    .map((row) => ({
      person: titleCaseName(row?.person),
      pct: Number(row?.pct || 0),
      enabled: row?.enabled !== false,
      note: String(row?.note || '').trim()
    }))
    .filter((row) => row.person && Number.isFinite(row.pct));
}

function normalizePersonAreas(items = []) {
  const allowed = new Set(['Comercial', 'CSM', 'Marketing', 'Administración']);
  return (Array.isArray(items) ? items : [])
    .map((row) => ({
      person: titleCaseName(row?.person),
      area: allowed.has(row?.area) ? row.area : 'Comercial'
    }))
    .filter((row) => row.person);
}

function normalizePersonRoles(items = []) {
  const allowed = new Set(['Closer', 'Setter', 'Ambos']);
  return (Array.isArray(items) ? items : [])
    .map((row) => ({
      person: titleCaseName(row?.person),
      role: allowed.has(row?.role) ? row.role : 'Ambos'
    }))
    .filter((row) => row.person);
}

function normalizeConfig(rawConfig = {}) {
  const config = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  return {
    version: 1,
    renewalCommissionsEnabled: config.renewalCommissionsEnabled === true,
    webinarNahuelRates: webinarNahuel.normalizeRates(config.webinarNahuelRates),
    global: {
      webinarNahuelRandazzoPct: Number(config.global?.webinarNahuelRandazzoPct ?? 0),
      minimumSetterPct: Number(config.global?.minimumSetterPct ?? DEFAULT_CONFIG.global.minimumSetterPct),
      clubTransferPct: Number(config.global?.clubTransferPct ?? DEFAULT_CONFIG.global.clubTransferPct),
      clubMercadoPagoPct: Number(config.global?.clubMercadoPagoPct ?? DEFAULT_CONFIG.global.clubMercadoPagoPct),
      includeOnlyVerified: config.global?.includeOnlyVerified !== false,
      defaultCloserPct: Number(config.global?.defaultCloserPct ?? DEFAULT_CONFIG.global.defaultCloserPct),
      personalizedCloserPct: Number(config.global?.personalizedCloserPct ?? DEFAULT_CONFIG.global.personalizedCloserPct),
      vslFirstOriginSetterPct: Number(
        config.global?.vslFirstOriginSetterPct
        ?? config.global?.vslCalendarSetterPct
        ?? DEFAULT_CONFIG.global.vslFirstOriginSetterPct
      )
    },
    agendaScale: normalizeScale(config.agendaScale, DEFAULT_CONFIG.agendaScale, { inferAgendaBonus: true }),
    setterSalesScale: normalizeScale(config.setterSalesScale, config.agendaScale || DEFAULT_CONFIG.setterSalesScale),
    clubScale: normalizeScale(config.clubScale, DEFAULT_CONFIG.clubScale),
    fixedOverrides: normalizeOverrides(config.fixedOverrides),
    setterFixedOverrides: normalizeOverrides(config.setterFixedOverrides),
    setterClubScale: normalizeScale(config.setterClubScale, DEFAULT_CONFIG.setterClubScale),
    closerRules: normalizeCloserRules(config.closerRules, DEFAULT_CONFIG.closerRules),
    personRoles: normalizePersonRoles(config.personRoles?.length ? config.personRoles : DEFAULT_CONFIG.personRoles),
    personAreas: normalizePersonAreas(config.personAreas),
    notes: Array.isArray(config.notes) && config.notes.length
      ? config.notes.map((note) => String(note || '').trim()).filter(Boolean)
      : [...DEFAULT_CONFIG.notes]
  };
}

function normalizeCloserRules(items = [], fallback = []) {
  const rows = Array.isArray(items) && items.length ? items : fallback;
  return rows
    .map((row) => ({
      person: titleCaseName(row?.person),
      product: String(row?.product || '').trim(),
      type: titleCaseName(row?.type),
      originIncludes: String(row?.originIncludes || '').trim(),
      firstOriginIncludes: String(row?.firstOriginIncludes ?? row?.calendarIncludes ?? '').trim(),
      pct: Number(row?.pct || 0),
      enabled: row?.enabled !== false,
      note: String(row?.note || '').trim()
    }))
    .filter((row) => Number.isFinite(row.pct));
}

function applyConfigPatch(baseConfig, patch = {}) {
  return normalizeConfig({
    ...baseConfig,
    ...patch,
    global: {
      ...(baseConfig.global || {}),
      ...(patch.global || {})
    }
  });
}

function buildHeaders(extra = {}) {
  if (!env.supabaseUrl || !env.supabaseKey) {
    const error = new Error('Faltan variables de Supabase para comisiones');
    error.statusCode = 500;
    throw error;
  }

  return {
    apikey: env.supabaseKey,
    Authorization: `Bearer ${env.supabaseKey}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

function isMissingColumnError(error) {
  const code = String(error?.details?.code || '').trim();
  const message = String(error?.message || '').toLowerCase();
  return code === '42703' || message.includes('does not exist');
}

async function fetchComprobantesRowsForCommissions() {
  const baseSelect = 'id,tipo,producto_format,cliente,cliente_format,creado_por,responsable_venta,responsable_actual,info_comprobantes,setter,ghlid,origen_actual,primer_origen,medios_de_pago,medios_de_pago_format,f_acreditacion,f_venta,cash_collected,cash_collected_ar,cash_collected_ars,cash_collected_total,facturacion,facturacion_ars,monto_pesos,neto_club,iva,comisiones,cobranza_relacionada,venta_relacionada,porcentaje_venta_vieja,verificacion_comisiones,tc,cheque,estado,rebotar_pago,conciliacion_financiera,conciliacion_financiera_2,conciliar';
  const selectAttempts = [
    baseSelect.replace(
      'f_venta,cash_collected',
      'f_venta,cash_ar,cash_collected_neto,cash_collected_neto_ars,cash_collected_neto_total,cash_collected'
    ),
    baseSelect.replace('f_venta,cash_collected', 'f_venta,cash_ar,cash_collected'),
    baseSelect
  ];

  let lastError = null;
  for (const select of selectAttempts) {
    try {
      return await fetchAllRows('comprobantes', { select });
    } catch (error) {
      lastError = error;
      if (!isMissingColumnError(error)) throw error;
    }
  }

  throw lastError;
}

async function fetchAgendaRowsForCommissions(monthKey) {
  const bounds = getMonthBounds(monthKey);
  return fetchAllRows('leads_raw', {
    select: 'id,nombre,ghlid,setter,closer,fecha_agenda,fecha_llamada,primer_origen,origen_actual,calidad_lead,estrategia_a,agendo,aplica,llamada_meg,producto_de_interes,producto_adq,embudo_meg,embudo_club,seguimiento_setting,mail,telefono,whatsapp',
    from: bounds.from,
    to: bounds.to,
    dateField: 'fecha_agenda',
    orderBy: 'fecha_agenda',
    orderDir: 'asc'
  });
}

async function fetchOriginLeadRowsForComprobantes(rows = [], saleContacts = new Set()) {
  const ghlIds = [...new Set(rows
    .map((row) => String(row?.ghlid || '').trim())
    .filter((value) => /^[a-zA-Z0-9_-]+$/.test(value)))];
  if (!ghlIds.length) return [];

  const chunks = [];
  for (let index = 0; index < ghlIds.length; index += 200) {
    chunks.push(ghlIds.slice(index, index + 200));
  }

  const responses = [];
  for (const chunk of chunks) {
    const params = { ghlid: `in.(${chunk.map(value => `"${value}"`).join(',')})`, limit: 1000 };
    const callFields = chunk.some(id => saleContacts.has(id)) ? ',setter,fecha_agenda,fecha_llamada,llamada_meg' : '';
    const [leads, contacts] = await retryRead(() => Promise.all([
      axios.get(`${env.supabaseUrl}/rest/v1/leads_raw`, { headers: buildHeaders(), params: { ...params, select: 'ghlid,primer_origen,origen_actual,last_edited_time,created_time' + callFields }, timeout: 20000 }),
      axios.get(`${env.supabaseUrl}/rest/v1/leads_ghl_contacts`, { headers: buildHeaders(), params: { ...params, select: 'ghlid,fields' }, timeout: 20000 })
    ]));
    const webinarById = new Map((contacts.data || []).map(contact => [String(contact.ghlid).toLowerCase(), extractWebinarContact(contact.fields)]));
    const merged = (leads.data || []).map(lead => {
      const webinarContact = webinarById.get(String(lead.ghlid).toLowerCase());
      return { ...lead, webinarContact, webinarSetters: webinarContact?.names || [] };
    });
    const known = new Set(merged.map(lead => String(lead.ghlid).toLowerCase()));
    for (const contact of contacts.data || []) {
      const id = String(contact.ghlid).toLowerCase();
      if (!known.has(id)) {
        const webinarContact = webinarById.get(id);
        merged.push({ ghlid: contact.ghlid, webinarContact, webinarSetters: webinarContact.names });
      }
    }
    responses.push(merged);
  }
  return responses.flat();
}

function enrichComprobanteOrigins(rows = [], leadRows = []) {
  const leadByGhlId = buildMarketingLeadByGhlId(leadRows);
  return rows.map((row) => {
    const linkedLead = leadByGhlId.get(String(row?.ghlid || '').trim().toLowerCase());
    return {
      ...row,
      webinarSetters: linkedLead?.webinarSetters || row.webinarSetters || [],
      webinarContact: linkedLead?.webinarContact || row.webinarContact,
      receiptOrigin: row.receiptOrigin ?? String(row.origen_actual || '').trim(),
      receiptFirstOrigin: row.receiptFirstOrigin ?? String(row.primer_origen || '').trim(),
      origen_actual: String(row?.origen_actual || linkedLead?.origen_actual || '').trim(),
      primer_origen: String(row?.primer_origen || linkedLead?.primer_origen || '').trim()
    };
  });
}

function fetchAllRows(resource, options = {}) {
  const key = JSON.stringify([resource, Object.entries(options).sort(([a], [b]) => a.localeCompare(b))]);
  return readConcurrentCommissionRows(key, () => loadAllCommissionRows(resource, options));
}

async function loadAllCommissionRows(resource, options = {}) {
  const pageSize = 1000;
  const rows = [];
  let offset = 0;

  while (true) {
    const chunk = await retryRead(() => supabaseService.listRows(resource, {
      ...options,
      limit: pageSize,
      offset,
      timeoutMs: 20000
    }));

    rows.push(...chunk);
    if (chunk.length < pageSize) break;
    offset += pageSize;
  }

  return rows;
}

async function readDefaultConfigRow() {
  try {
    const rows = await supabaseService.listRows('commission_settings', {
      limit: 1,
      eqFilters: { scope: 'default' }
    });
    return rows[0] || null;
  } catch (error) {
    if (error.statusCode === 404 || String(error.message || '').includes('commission_settings')) {
      return null;
    }
    throw error;
  }
}

async function readMonthSnapshotRow(monthKey) {
  try {
    const rows = await supabaseService.listRows('commission_month_snapshots', {
      limit: 1,
      eqFilters: { month_key: monthKey }
    });
    return rows[0] || null;
  } catch (error) {
    if (error.statusCode === 404 || String(error.message || '').includes('commission_month_snapshots')) {
      return null;
    }
    throw error;
  }
}

async function upsertTableRow(resource, body, onConflict) {
  const url = `${env.supabaseUrl}/rest/v1/${resource}`;
  const response = await axios.post(url, body, {
    headers: buildHeaders({
      Prefer: 'resolution=merge-duplicates,return=representation'
    }),
    params: onConflict ? { on_conflict: onConflict } : undefined
  });

  return response.data?.[0] || body;
}

function matchesMonth(value, monthKey) {
  return parseDateOnly(value).startsWith(`${monthKey}-`);
}

function buildAreaMap(config) {
  const map = new Map();
  (config.personAreas || []).forEach((row) => {
    map.set(normalizeText(row.person), row.area);
  });
  return map;
}

function buildRoleMap(config) {
  const map = new Map();
  (config.personRoles || []).forEach((row) => {
    map.set(normalizeText(row.person), row.role);
  });
  return map;
}

function isRoleAllowed(roleMap, person, expectedRole) {
  if (!roleMap || roleMap.size === 0) return true;
  const assigned = roleMap.get(normalizeText(person));
  if (!assigned) return false;
  if (assigned === 'Ambos') return true;
  return normalizeText(assigned) === normalizeText(expectedRole);
}

function getAreaForPerson(areaMap, person, fallback = 'Comercial') {
  return areaMap.get(normalizeText(person)) || fallback;
}

function getOverridePct(overrides, person) {
  const override = (Array.isArray(overrides) ? overrides : []).find((row) => row.enabled && normalizeText(row.person) === normalizeText(person));
  return override ? Number(override.pct || 0) : null;
}

function pickScalePct(scale, count, fallbackPct) {
  const tiers = normalizeScale(scale);
  let pct = Number(fallbackPct || 0);
  tiers.forEach((tier) => {
    if (count >= tier.min) pct = tier.pct;
  });
  return pct;
}

function pickScaleBonusUsd(scale, count) {
  const tiers = normalizeScale(scale);
  return tiers.reduce((sum, tier) => {
    if (count >= tier.min) return sum + safeNumber(tier.bonusUsd);
    return sum;
  }, 0);
}

function getCommissionArrivalValue(row) {
  return String(
    row?.f_venta_raw
    || row?.f_venta_only
    || row?.f_acreditacion_raw
    || row?.f_acreditacion_only
    || ''
  ).trim();
}

function compareRowsByArrival(a, b) {
  return getCommissionArrivalValue(a).localeCompare(getCommissionArrivalValue(b))
    || String(a?.id || '').localeCompare(String(b?.id || ''));
}

function matchesApsetOrRt(value) {
  const normalized = normalizeText(value);
  if (!normalized) return false;
  return normalized.includes('apset') || /(^|[^a-z])rt([^a-z]|$)/.test(normalized);
}

function matchesApset(value) {
  return normalizeText(value).includes('apset');
}

function matchesVsl(value) {
  return normalizeText(value).includes('vsl');
}

function isNahuelSetter(value) {
  const normalized = normalizeText(value);
  return normalized === 'nahuel iasci' || normalized === 'nahue' || normalized === 'nahuel';
}

function matchesAgendaCommissionChannel(value, setterName) {
  return isNahuelSetter(setterName) ? matchesApset(value) : matchesApsetOrRt(value);
}

function matchesCommissionOrigin(row, setterName = row?.setter) {
  const origins = [row?.origen_actual, row?.primer_origen];
  if (isNahuelSetter(setterName)) {
    return origins.some((value) => matchesApsetOrRt(value) || matchesVsl(value));
  }
  return origins.some(matchesApsetOrRt);
}

function qualifiesForSettingTransaction(row, setterName = row?.setter) {
  if (isNahuelSetter(setterName) && row?.webinarSetters?.length) return row.webinarSetters.every(isNahuelSetter);
  return matchesCommissionOrigin(row, setterName);
}

function isClubProduct(value) {
  return normalizeText(value).includes('club');
}

function isPersonalizedProduct(value) {
  return normalizeText(value).includes('personalizado');
}

function isTransferPayment(value) {
  const normalized = normalizeText(value);
  return normalized.includes('transfer');
}

function isMercadoPagoPayment(value) {
  const normalized = normalizeText(value);
  return normalized.includes('mercado pago') || normalized.includes('mercadopago');
}

function resolveClubPaymentRule(row, config, fallbackPct) {
  if (isTransferPayment(row.medios_de_pago)) {
    return {
      pct: Number(config.global.clubTransferPct || 0),
      sourceRule: 'Transferencia Club fija',
      sourceRuleNote: 'La venta Club pagada por transferencia cobra el porcentaje fijo configurado.'
    };
  }

  if (isMercadoPagoPayment(row.medios_de_pago)) {
    return {
      pct: fallbackPct > 0 ? fallbackPct : Number(config.global.clubMercadoPagoPct || 0),
      sourceRule: 'Escala Club Mercado Pago',
      sourceRuleNote: 'La venta Club pagada por Mercado Pago usa la escalera Club; las transferencias también cuentan para ubicar la venta en esa escalera.'
    };
  }

  return {
    pct: fallbackPct,
    sourceRule: '',
    sourceRuleNote: ''
  };
}

function isVerifiedForCommissions(value) {
  const normalized = normalizeText(value);
  if (!normalized) return true;
  return !normalized.includes('error');
}

function isBclRtCase(row) {
  const currentOrigin = normalizeText(row.origen_actual);
  const firstOrigin = normalizeText(row.primer_origen);
  return currentOrigin.includes('bcl') && matchesApsetOrRt(firstOrigin);
}

function isVslSettingCase(row) {
  return matchesVsl(row?.origen_actual) || matchesVsl(row?.primer_origen);
}

function resolveMonthBonusTc(rows = []) {
  const candidates = rows
    .filter((row) => safeNumber(row.tc) > 0)
    .sort((a, b) => String(a.f_acreditacion_only || '').localeCompare(String(b.f_acreditacion_only || '')));
  return safeNumber(candidates[candidates.length - 1]?.tc);
}

function selectCashArValue(row) {
  const cashAr = safeNumber(row.cash_ar);
  if (cashAr !== 0) return cashAr;
  return safeNumber(row.cash_collected_ar);
}

function selectCashBase(row) {
  return selectCashArValue(row);
}

function selectCashUsd(row) {
  const primaryAr = selectCashArValue(row);
  const tc = safeNumber(row.tc);
  if (primaryAr > 0 && tc > 0) return primaryAr / tc;
  return 0;
}

function selectCashArs(row) {
  return selectCashArValue(row);
}

function selectClubBase(row) {
  const neto = safeNumber(row.neto_club);
  if (neto > 0) return neto;
  return safeNumber(row.cash_collected);
}

function selectFacturacionArs(row) {
  if (isClubProduct(row.producto_format)) return selectCashArValue(row);
  const ars = safeNumber(row.facturacion_ars);
  if (ars > 0) return ars;
  const pesos = safeNumber(row.monto_pesos);
  if (pesos > 0) return pesos;
  const usd = safeNumber(row.facturacion);
  const tc = safeNumber(row.tc);
  if (usd > 0 && tc > 0) return usd * tc;
  return 0;
}

function resolveGrossTotalArs(row) {
  const cashArs = selectCashArValue(row);
  if (cashArs > 0) return cashArs;
  return 0;
}

// Club uses its product-specific deductions for commissions, regardless of upload source.
// Payment-method snapshots can omit Club charges and must not replace this rule.
function computeClubNetBreakdown(grossArs) {
  const safeGross = safeNumber(grossArs);
  if (safeGross <= 0) {
    return {
      grossArs: 0,
      ivaArs: 0,
      iibbArs: 0,
      paymentFeesArs: 0,
      externalCommissionsArs: 0,
      netArs: 0
    };
  }

  const netBeforeTaxes = safeGross / 1.21;
  const ivaArs = safeGross - netBeforeTaxes;
  const iibbArs = netBeforeTaxes * 0.035;
  const acrediArs = netBeforeTaxes * 0.0629;
  const externalCommissionsArs = iibbArs + acrediArs;
  const netArs = Math.max(0, netBeforeTaxes - externalCommissionsArs);

  return {
    grossArs: safeGross,
    ivaArs,
    iibbArs,
    paymentFeesArs: acrediArs,
    externalCommissionsArs,
    netArs
  };
}

function computeCommissionBaseArs(row) {
  const grossArs = resolveGrossTotalArs(row);
  if (isClubProduct(row.producto_format)) {
    return computeClubNetBreakdown(grossArs).netArs;
  }
  const ivaArs = safeNumber(row.iva_ars);
  const externalCommissionsArs = safeNumber(row.external_commissions_ars);
  return Math.max(0, grossArs - ivaArs - externalCommissionsArs);
}

function getSetterAgendaCount(settersMap, setterName) {
  return Number(settersMap.get(normalizeText(setterName))?.agendo || 0);
}

function getSetterClubSalesCount(settersMap, setterName) {
  return Number(settersMap.get(normalizeText(setterName))?.venta_club || 0);
}

function hasCommissionAgendaSignals(row) {
  if (normalizeText(row?.agendo) !== 'agendo') return false;
  if (normalizeText(row?.aplica) !== 'aplica') return false;

  if (isNahuelSetter(row?.setter)) {
    return matchesApset(row?.origen_actual);
  }

  return matchesAgendaCommissionChannel(row?.origen_actual, row?.setter)
    || matchesAgendaCommissionChannel(row?.primer_origen, row?.setter);
}

function resolveAgendaDateForMonth(rawDate, monthKey, row) {
  const bounds = getMonthBounds(monthKey);
  const raw = String(rawDate || '').trim();
  const datePart = raw.slice(0, 10);
  if (!datePart) return '';
  if (datePart >= bounds.from && datePart < bounds.to) return datePart;

  const isMidnightBoundary = datePart === bounds.to
    && /^T?00:00:00(?:\.000)?(?:Z)?$/.test(raw.slice(10));
  if (isMidnightBoundary && hasCommissionAgendaSignals(row)) return addDays(bounds.to, -1);

  return '';
}

function commissionAgendaSetter(row, monthKey) {
  // La agenda APSET de Daiana es de Nahuel. Se conserva la atribución del webinar para ventas.
  if (monthKey === '2026-12' && row.id === '83b33819-5d08-49cc-a8dc-32614726c8eb'
      && isNahuelSetter(row.setter) && hasCommissionAgendaSignals(row)) return 'Nahuel Iasci';
  return effectiveSetter(row);
}

function buildLiveAgendaCountMap(agendaRows, monthKey) {
  const map = new Map();
  (agendaRows || []).forEach((row) => {
    const setter = titleCaseName(commissionAgendaSetter(row, monthKey));
    if (!setter) return;
    const agendaDate = resolveAgendaDateForMonth(row?.fecha_agenda, monthKey, row);
    if (!agendaDate) return;
    if (!hasCommissionAgendaSignals(row)) return;

    const key = normalizeText(setter);
    const current = map.get(key) || { setter, agendo: 0 };
    current.agendo += 1;
    map.set(key, current);
  });
  return map;
}

function buildSettersMonthMap(setterRows, monthKey, liveAgendaCountMap = new Map()) {
  const map = new Map();
  setterRows
    .filter((row) => `${row.anio}-${String(row.mes).padStart(2, '0')}` === monthKey)
    .forEach((row) => {
      map.set(normalizeText(row.setter), {
        setter: titleCaseName(row.setter),
        agendo: safeNumber(row.agendo),
        ventaClub: safeNumber(row.venta_club)
      });
    });
  liveAgendaCountMap.forEach((agendaInfo, key) => {
    const current = map.get(key) || {
      setter: agendaInfo.setter,
      agendo: 0,
      ventaClub: 0
    };
    current.agendo = safeNumber(agendaInfo.agendo);
    map.set(key, current);
  });
  return map;
}

function normalizeComprobanteRows(rows = []) {
  return rows.map((row) => {
    const grossArs = resolveGrossTotalArs(row);
    const clubBreakdown = isClubProduct(row.producto_format) ? computeClubNetBreakdown(grossArs) : null;
    const ivaArs = clubBreakdown?.ivaArs > 0 ? clubBreakdown.ivaArs : safeNumber(row.iva_ars ?? row.iva);
    const externalCommissionsArs = clubBreakdown?.externalCommissionsArs > 0
      ? clubBreakdown.externalCommissionsArs
      : safeNumber(row.comisiones_ars ?? row.comisiones);

    return {
      ...row,
      id: String(row.id || '').trim(),
      tipo: titleCaseName(row.tipo),
      producto_format: String(row.producto_format || '').trim(),
      cliente_format: String(row.cliente_format || row.cliente || '').trim(),
      creado_por: titleCaseName(row.creado_por),
      responsable_venta_db: titleCaseName(row.responsable_venta),
      responsable_actual: titleCaseName(row.responsable_actual),
      info_comprobantes: String(row.info_comprobantes || '').trim(),
      responsable_venta: titleCaseName(
        row.responsable_venta
        || extractResponsibleVenta(row.info_comprobantes)
        || row.responsable_actual
        || row.creado_por
      ),
      setter: titleCaseName(row.setter),
      receiptSetter: titleCaseName(row.receiptSetter ?? row.setter),
      origen_actual: String(row.origen_actual || '').trim(),
      primer_origen: String(row.primer_origen || '').trim(),
      // `medios_de_pago` is the raw Notion relation and can contain a page UUID.
      // Prefer the formula/rollup with the human-readable payment method.
      medios_de_pago: String(row.medios_de_pago_format || row.medios_de_pago || '').trim(),
      ghlid: String(row.ghlid || '').trim(),
      cobranza_relacionada: String(row.cobranza_relacionada || row.venta_relacionada || '').trim(),
      porcentaje_venta_vieja: safeNumber(row.porcentaje_venta_vieja),
      tc: safeNumber(row.tc),
      cheque: safeBoolean(row.cheque),
      estado: String(row.estado || '').trim(),
      conciliado: String(row.conciliacion_financiera || row.conciliacion_financiera_2 || row.conciliar || '').trim(),
      facturacion: safeNumber(row.facturacion),
      facturacion_ars: safeNumber(row.facturacion_ars),
      monto_pesos: safeNumber(row.monto_pesos),
      cash_ar: selectCashArs(row),
      cash_collected_ar: selectCashArs(row),
      cash_collected_ars: selectCashArs(row),
      facturacion_display_ars: selectFacturacionArs(row),
      cash_usd: selectCashUsd(row),
      f_acreditacion_raw: String(row.f_acreditacion || '').trim(),
      f_venta_raw: String(row.f_venta || '').trim(),
      f_acreditacion_only: parseDateOnly(row.f_acreditacion),
      f_venta_only: parseDateOnly(row.f_venta),
      cash_base: selectCashBase(row),
      club_base: selectClubBase(row),
      gross_ars: grossArs,
      iva_ars: ivaArs,
      iibb_ars: safeNumber(clubBreakdown?.iibbArs),
      payment_fees_ars: clubBreakdown ? safeNumber(clubBreakdown.paymentFeesArs) : externalCommissionsArs,
      external_commissions_ars: externalCommissionsArs,
      commission_base_ars: 0,
      verified_for_commissions: isVerifiedForCommissions(row.verificacion_comisiones)
    };
  }).map((row) => ({
    ...row,
    commission_base_ars: computeCommissionBaseArs(row)
  }));
}

function buildHistoricalSaleIndex(rows) {
  const byId = new Map();
  const byGhlId = new Map();

  rows
    .filter((row) => normalizeText(row.tipo) === 'venta' && !isClubProduct(row.producto_format))
    .sort((a, b) => String(a.f_acreditacion_only || a.f_venta_only || '').localeCompare(String(b.f_acreditacion_only || b.f_venta_only || '')))
    .forEach((row) => {
      if (row.id) byId.set(row.id, row);
      if (!row.ghlid) return;
      const current = byGhlId.get(row.ghlid) || [];
      current.push(row);
      byGhlId.set(row.ghlid, current);
    });

  return { byId, byGhlId };
}

function buildHistoricalTransactionIndex(rows) {
  const byId = new Map();

  rows
    .filter((row) => ['venta', 'cobranza'].includes(normalizeText(row.tipo)))
    .forEach((row) => {
      if (row.id) byId.set(row.id, row);
    });

  return { byId };
}

function findRelatedSale(row, saleIndex) {
  if (row.cobranza_relacionada && saleIndex.byId.has(row.cobranza_relacionada)) {
    return saleIndex.byId.get(row.cobranza_relacionada);
  }

  const candidates = saleIndex.byGhlId.get(row.ghlid) || [];
  const rowDate = row.f_acreditacion_only;
  const eligible = candidates.filter((sale) => {
    const saleDate = sale.f_acreditacion_only;
    return !rowDate || !saleDate || saleDate <= rowDate;
  });

  return eligible[eligible.length - 1] || null;
}

function buildClubSequenceMap(rows, monthKey) {
  const groups = new Map();
  rows
    .filter((row) => matchesMonth(row.f_acreditacion_only, monthKey))
    .filter((row) => normalizeText(row.tipo) === 'venta' && isClubProduct(row.producto_format))
    .sort(compareRowsByArrival)
    .forEach((row) => {
      const setterKey = normalizeText(row.setter || row.creado_por);
      if (!setterKey) return;
      const current = groups.get(setterKey) || 0;
      groups.set(`${setterKey}:${row.id}`, current + 1);
      groups.set(setterKey, current + 1);
    });

  return groups;
}

function buildSetterMegSalesCountMap(rows) {
  const map = new Map();
  rows
    .filter((row) => normalizeText(row.tipo) === 'venta' && !isClubProduct(row.producto_format))
    .forEach((row) => {
      const setterKey = normalizeText(row.setter);
      if (!setterKey) return;
      map.set(setterKey, Number(map.get(setterKey) || 0) + 1);
    });
  return map;
}

function buildCloserMegSalesCountMap(rows, monthKey) {
  const groups = new Map();
  rows
    .filter((row) => matchesMonth(row.f_acreditacion_only, monthKey))
    .filter((row) => normalizeText(row.tipo) === 'venta' && !isClubProduct(row.producto_format))
    .sort((a, b) => String(a.f_acreditacion_only || '').localeCompare(String(b.f_acreditacion_only || '')) || a.id.localeCompare(b.id))
    .forEach((row) => {
      const closerKey = normalizeText(row.responsable_venta || row.creado_por);
      if (!closerKey) return;
      const current = groups.get(closerKey) || 0;
      groups.set(`${closerKey}:${row.id}`, current + 1);
      groups.set(closerKey, current + 1);
    });

  return groups;
}

function buildCloserClubSequenceMap(rows, monthKey) {
  const groups = new Map();
  rows
    .filter((row) => matchesMonth(row.f_acreditacion_only, monthKey))
    .filter((row) => normalizeText(row.tipo) === 'venta' && isClubProduct(row.producto_format))
    .sort(compareRowsByArrival)
    .forEach((row) => {
      const closerKey = normalizeText(row.responsable_venta || row.creado_por);
      if (!closerKey) return;
      const current = groups.get(closerKey) || 0;
      groups.set(`${closerKey}:${row.id}`, current + 1);
      groups.set(closerKey, current + 1);
    });

  return groups;
}

function matchContains(haystack, fragment) {
  if (!fragment) return true;
  return normalizeText(haystack).includes(normalizeText(fragment));
}

function findCloserRule(config, closerName, row) {
  return (config.closerRules || []).find((rule) => {
    if (!rule.enabled) return false;
    if (rule.person && normalizeText(rule.person) !== normalizeText(closerName)) return false;
    if (rule.product && normalizeText(rule.product) !== normalizeText(row.producto_format || '')) return false;
    if (rule.type && normalizeText(rule.type) !== normalizeText(row.tipo || '')) return false;
    if (!matchContains(row.origen_actual, rule.originIncludes)) return false;
    if (!matchContains(row.primer_origen, rule.firstOriginIncludes)) return false;
    return true;
  }) || null;
}

function resolveCloserMegCommission(row, context) {
  const {
    config,
    saleIndex,
    transactionIndex,
    closerMegSalesMap,
    closerMegCache,
    visited = new Set()
  } = context;

  if (!row?.id) return null;
  if (closerMegCache.has(row.id)) return closerMegCache.get(row.id);
  if (visited.has(row.id)) return null;

  const nextVisited = new Set(visited);
  nextVisited.add(row.id);
  const closerName = row.responsable_venta || row.creado_por || '';
  if (!closerName) return null;

  const type = normalizeText(row.tipo);
  if (type !== 'venta' && type !== 'cobranza') return null;
  if (isClubProduct(row.producto_format)) return null;

  if (type === 'cobranza') {
    if (row.porcentaje_venta_vieja > 0) {
      const payload = {
        pct: row.porcentaje_venta_vieja,
        sourceRule: 'Cobranzas heredan porcentaje',
        sourceRuleNote: 'La cobranza toma el porcentaje guardado de la venta madre.'
      };
      closerMegCache.set(row.id, payload);
      return payload;
    }

    const explicitRelatedId = row.cobranza_relacionada && transactionIndex.byId.has(row.cobranza_relacionada)
      ? row.cobranza_relacionada
      : null;
    const historicalSale = findRelatedSale(row, saleIndex);
    const relatedRow = explicitRelatedId ? transactionIndex.byId.get(explicitRelatedId) : historicalSale;
    const inherited = relatedRow
      ? resolveCloserMegCommission(relatedRow, {
        ...context,
        visited: nextVisited
      })
      : null;

    if (inherited?.pct > 0) {
      const payload = {
        pct: inherited.pct,
        sourceRule: 'Cobranzas heredan porcentaje',
        sourceRuleNote: 'La cobranza toma el porcentaje de la venta madre y no recalcula el producto.'
      };
      closerMegCache.set(row.id, payload);
      return payload;
    }
  }

  const matchedRule = findCloserRule(config, closerName, row);
  if (matchedRule) {
    const payload = {
      pct: Number(matchedRule.pct || 0),
      sourceRule: 'Regla especial closer',
      sourceRuleNote: matchedRule.note || 'Se aplicó una regla especial editable para este closer.'
    };
    closerMegCache.set(row.id, payload);
    return payload;
  }

  const overridePct = getOverridePct(config.fixedOverrides, closerName);
  if (overridePct !== null) {
    const payload = {
      pct: overridePct,
      sourceRule: 'Porcentaje fijo closer',
      sourceRuleNote: `${closerName} tiene una regla fija individual activa.`
    };
    closerMegCache.set(row.id, payload);
    return payload;
  }

  if (isPersonalizedProduct(row.producto_format)) {
    const payload = {
      pct: config.global.personalizedCloserPct,
      sourceRule: 'Producto personalizado',
      sourceRuleNote: 'Los productos personalizados toman el porcentaje fijo de closer.'
    };
    closerMegCache.set(row.id, payload);
    return payload;
  }

  const saleNumber = closerMegSalesMap?.get(`${normalizeText(closerName)}:${row.id}`) || 0;
  const payload = {
    pct: pickScalePct(config.setterSalesScale, saleNumber, config.global.defaultCloserPct),
    sourceRule: 'Escalera closer MEG y Costos Rentables',
    sourceRuleNote: `La escalera mensual de ${closerName} incluye Costos Rentables.${saleNumber ? ` Venta número ${saleNumber}.` : ''}`
  };
  closerMegCache.set(row.id, payload);
  return payload;
}

function buildDetailFinancials(row) {
  const ivaArs = safeNumber(row.iva_ars);
  const iibbArs = safeNumber(row.iibb_ars);
  const paymentFeesArs = safeNumber(row.payment_fees_ars);
  return {
    grossArs: safeNumber(row.gross_ars),
    ivaArs,
    iibbArs,
    paymentFeesArs,
    externalCommissionsArs: safeNumber(row.external_commissions_ars),
    totalDeductionsArs: ivaArs + iibbArs + paymentFeesArs,
    netTotalArs: safeNumber(row.commission_base_ars)
  };
}

// Cada venta Club ocupa un puesto en la escalera mensual de Nahuel; las transferencias
// pagan siempre 40%, independientemente del tramo y de escalas guardadas.
function resolveNahuelClubRule(row, saleNumber) {
  if (isTransferPayment(row.medios_de_pago)) {
    return {
      pct: 0.4,
      sourceRule: 'Transferencia Club Nahuel fija',
      sourceRuleNote: `40% sobre el valor comisionable. Venta Club #${saleNumber} del mes: cuenta para la escalera y conserva el 40%.`
    };
  }
  const pct = saleNumber >= 16 ? 0.65 : saleNumber >= 11 ? 0.6 : saleNumber >= 6 ? 0.55 : 0.5;
  return {
    pct,
    sourceRule: 'Escala por venta Club Nahuel',
    sourceRuleNote: `Venta Club #${saleNumber} del mes: ${Math.round(pct * 100)}% sobre el valor comisionable.`
  };
}

function isSettledCommissionReceipt(row) {
  return normalizeText(row.estado) === 'conciliado' && !['true', '1'].includes(String(row.rebotar_pago || '').toLowerCase());
}

function getWebinarCredit(row, rowsById, saleIndex, monthKey) {
  if (normalizeText(row.tipo) !== 'cobranza') return setting.webinarSaleCredit(row, webinarTransactionCredit(row), monthKey);
  const saleId = saleOverrides.saleIdFor(row, rowsById);
  return webinarTransactionCredit(row, rowsById.get(saleId) || findRelatedSale(row, saleIndex));
}

function buildWebinarReceiptViews({ monthKey, config, comprobantesRows }) {
  const rows = normalizeComprobanteRows(comprobantesRows);
  const rowsById = new Map(rows.map(row => [row.id, row]));
  const saleIndex = buildHistoricalSaleIndex(rows);
  const reference = [], pending = [], seen = new Set();

  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    const type = normalizeText(row.tipo);
    if (type !== 'venta' && type !== 'cobranza') continue;
    if (!matchesMonth(row.f_acreditacion_only || row.f_venta_only, monthKey)) continue;
    if (config.renewalCommissionsEnabled && renewalCommissions.isRenewalReceipt(row, rowsById)) continue;
    const credit = getWebinarCredit(row, rowsById, saleIndex, monthKey);
    if (setting.excluded(credit?.setter, monthKey)) continue;
    if (hasProductInReceiptChain(row, rowsById, isClubProduct) && !credit?.clubSetting) continue;
    if (!credit?.recordedWebinar && !credit?.clubSetting) continue;
    seen.add(row.id);
    const detail = {
      id: `${row.id}:webinar-reference`, transactionId: row.id, person: credit.setter, setter: credit.setter,
      sector: 'webinar', role: 'Setter', tipo: row.tipo, product: row.producto_format, clientName: row.cliente_format,
      ghlid: row.ghlid, closer: row.responsable_venta, date: row.f_venta_only, acreditacionDate: row.f_acreditacion_only,
      status: row.estado, webinarCampaign: credit.campaign, referenceOnly: isNahuelSetter(credit.setter)
    };

    let reason;
    if (['true', '1'].includes(String(row.rebotar_pago || '').toLowerCase())) reason = 'Pago rebotado';
    else if (!isSettledCommissionReceipt(row)) reason = 'Pendiente de conciliación';
    else if (config.global.includeOnlyVerified && !row.verified_for_commissions) reason = 'Pendiente de verificación';
    else if (!row.f_acreditacion_only) reason = 'Sin fecha de acreditación';
    else if (!credit.setter) reason = credit.conflict ? 'Atribución en conflicto' : 'Setter webinar pendiente de confirmar';
    else if (row.commission_base_ars <= 0) reason = 'Sin monto comisionable';

    if (reason) {
      pending.push({ ...detail, reason, baseAmount: 0, recordedCashArs: row.cash_collected_ars });
    } else if (detail.referenceOnly) {
      reference.push({ ...detail, baseAmount: row.commission_base_ars, commissionPct: null, commissionAmount: 0 });
    }
  }
  return { webinarReferenceDetails: reference, webinarPending: pending };
}

// Ventas del webinar según el doc de agendas (SOL-261201-52): todas, por setter, cruzadas con
// el comprobante de cada una para decir en qué situación está su comisión.
function buildWebinarDocSales({ monthKey, comprobantesRows, details, pending, reference }) {
  if (monthKey !== '2026-11') return [];
  const rows = normalizeComprobanteRows(comprobantesRows);
  return webinarDoc.doc.rows.filter(row => row.venta === 'Vendido').map(row => {
    const receipts = rows.filter(r => r.ghlid && String(r.ghlid).toLowerCase() === row.ghlid.toLowerCase() && normalizeText(r.tipo) === 'venta');
    const ids = new Set(receipts.map(r => r.id));
    const setterDetail = details.find(d => ids.has(d.transactionId) && d.role === 'Setter');
    const pend = pending.find(d => ids.has(d.transactionId));
    const ref = reference.find(d => ids.has(d.transactionId));
    const receipt = receipts.find(r => r.id === setterDetail?.transactionId) || receipts[0];
    let status;
    const aparte = isNahuelSetter(row.setter);
    const receiptMonth = String(receipt?.f_acreditacion_only || receipt?.f_venta_only || '').slice(0, 7);
    if (aparte) status = 'Aparte: Nahuel Iasci se liquida en Setting, no entra en las comisiones de setters del webinar' + (!receipt ? ' (sin comprobante cargado)' : (hasRecordedWebinarOrigin(receipt) ? '' : `; el comprobante tiene origen «${receipt.origen_actual || 'sin origen'}»: no es origen webinar, no se cuenta como venta del webinar`));
    else if (!receipt) status = 'Sin comprobante cargado';
    else if (receiptMonth && receiptMonth < '2026-11') status = `Comprobante anterior al webinar (${receiptMonth}): no corresponde a esta venta`;
    else if (pend) status = pend.reason;
    else if (setterDetail && setterDetail.sector === 'webinar') status = 'Comisión calculada';
    else if (setterDetail) status = `Comisión calculada en ${setterDetail.area || setterDetail.category || 'otro sector'}` + (hasRecordedWebinarOrigin(receipt) ? '' : `; el comprobante tiene origen «${receipt.origen_actual || 'sin origen'}», no webinar`);
    else if (ref || isNahuelSetter(row.setter)) status = 'Informativo: se liquida en Setting (Nahuel Iasci)';
    else if (!hasRecordedWebinarOrigin(receipt)) status = `Sin comisión: el comprobante tiene origen «${receipt.origen_actual || 'sin origen'}», no webinar`;
    else status = `Sin comisión webinar: el comprobante no tiene setter asignado (en el doc figura ${row.setter})`;
    return {
      ghlid: row.ghlid, clientName: row.nombre, setter: row.setter, closer: row.closer, club: !!row.club,
      product: row.club ? 'Club' : row.productos.join(', '), docAmountUsd: row.monto, callDate: String(row.inicio).slice(0, 10),
      receiptId: receipt?.id || null, receiptCashArs: receipt ? receipt.cash_collected_ars : null, receiptStatus: receipt?.estado || null,
      receiptDate: receipt ? (receipt.f_acreditacion_only || receipt.f_venta_only || null) : null, status,
      receiptFinancials: receipt ? buildDetailFinancials(receipt) : null,
      aparte, commissionAmount: !aparte && setterDetail ? setterDetail.commissionAmount : null,
      commissionBaseArs: !aparte && setterDetail ? setterDetail.baseAmount : null,
      commissionPct: !aparte && setterDetail ? setterDetail.commissionPct : null
    };
  }).sort((a, b) => a.setter.localeCompare(b.setter, 'es') || a.clientName.localeCompare(b.clientName, 'es'));
}

function buildTransactionDetails({ monthKey, config, comprobantesRows, settersRows, agendaRows = [], commissionOverrides = [], callRows = agendaRows }) {
  const normalizedRows = normalizeComprobanteRows(comprobantesRows);
  const webinarSaleIndex = buildHistoricalSaleIndex(normalizedRows);
  const sourceById = new Map(normalizedRows.map(row => [String(row.id), row]));
  const overrideBySale = new Map(commissionOverrides.map(item => [item.sale_id, item]));
  for (const row of normalizedRows) {
    const inherited = normalizeText(row.tipo) === 'cobranza' ? findRelatedSale(row, webinarSaleIndex)?.webinarSetters : null;
    const webinarSetters = row.webinarSetters?.length ? row.webinarSetters : (inherited || []);
    row.webinarSetters = webinarSetters;
    row.setter = effectiveSetter(row);
    const override = overrideBySale.get(saleOverrides.saleIdFor(row, sourceById));
    row.setterEligibilityOverride = override?.setter_eligible === true && override.setter_pct != null;
  }
  const monthRows = normalizedRows.filter((row) => matchesMonth(row.f_acreditacion_only, monthKey) && isSettledCommissionReceipt(row));
  const eligibleRows = config.global.includeOnlyVerified
    ? monthRows.filter((row) => row.verified_for_commissions)
    : monthRows;
  const renewalRows = config.renewalCommissionsEnabled
    ? [...new Map(eligibleRows.filter(row => row.id && renewalCommissions.isRenewalReceipt(row, sourceById)).map(row => [row.id, row])).values()]
    : [];
  const renewalIds = new Set(renewalRows.map(row => row.id));
  const activeRows = eligibleRows.filter(row => !renewalIds.has(row.id));

  const calls = setting.active(monthKey) ? setting.priorCalls(callRows) : new Map();
  for (const row of activeRows) {
    row.webinarCredit = getWebinarCredit(row, sourceById, webinarSaleIndex, monthKey);
    if (!row.webinarCredit?.setter && !row.webinarSetters.length && !row.webinarCredit?.conflict) {
      row.priorSetter = setting.priorSetter(row, calls);
    }
    row.excludedSetter = setting.excluded(row.webinarCredit?.setter || row.setter || row.priorSetter, monthKey);
    if (row.excludedSetter) row.setter = '';
    else if (row.priorSetter && !row.setter) row.setter = titleCaseName(row.priorSetter);
  }
  const webinarCounts = webinarSoldAgendaCounts(activeRows.filter(row => !row.excludedSetter));
  const liveAgendaCountMap = buildLiveAgendaCountMap(agendaRows, monthKey);
  for (const row of agendaRows) {
    const key = normalizeText(titleCaseName(row.setter));
    if (key && !liveAgendaCountMap.has(key)) liveAgendaCountMap.set(key, { setter: titleCaseName(row.setter), agendo: 0 });
  }
  const agendaCredits = buildAgendaCredits(commissionOverrides, renewalCommissions.withoutRenewals(normalizedRows, config), agendaRows, monthKey,
    row => !!resolveAgendaDateForMonth(row.fecha_agenda, monthKey, row) && hasCommissionAgendaSignals(row));
  for (const credit of agendaCredits) {
    const key = normalizeText(credit.person);
    const current = liveAgendaCountMap.get(key) || { setter: credit.person, agendo: 0 };
    current.agendo += credit.additionalCount;
    liveAgendaCountMap.set(key, current);
  }
  const settersMap = buildSettersMonthMap(settersRows, monthKey, liveAgendaCountMap);
  const saleIndex = buildHistoricalSaleIndex(normalizedRows);
  const transactionIndex = buildHistoricalTransactionIndex(normalizedRows);
  const closerClubSequenceMap = buildCloserClubSequenceMap(activeRows, monthKey);
  const closerMegSalesMap = buildCloserMegSalesCountMap(activeRows, monthKey);
  const areaMap = buildAreaMap(config);
  const roleMap = buildRoleMap(config);
  const details = renewalRows.filter(row => ['venta','cobranza'].includes(normalizeText(row.tipo)) && row.commission_base_ars > 0)
    .flatMap(row => renewalCommissions.RECIPIENTS.map(recipient => ({
      id: `${row.id}:renewal:${recipient.email}`, transactionId: row.id,
      date: row.f_venta_only || row.f_acreditacion_only, acreditacionDate: row.f_acreditacion_only,
      area: 'Renovaciones', role: 'Renovaciones', category: 'MEG', isRenewal: true,
      person: recipient.person, personEmail: recipient.email,
      tipo: row.tipo, product: row.producto_format || 'Renovación', clientName: row.cliente_format,
      ghlid: row.ghlid, closer: row.responsable_venta || row.creado_por, setter: row.setter,
      origin: row.origen_actual, firstOrigin: row.primer_origen, paymentMethod: row.medios_de_pago,
      status: row.estado, cheque: row.cheque, tc: row.tc,
      facturacionUsd: row.facturacion, facturacionArs: row.facturacion_display_ars,
      cashUsd: row.cash_usd, cashArs: row.cash_collected_ars, ...buildDetailFinancials(row),
      baseAmount: row.commission_base_ars, commissionPct: recipient.pct,
      commissionAmount: row.commission_base_ars * recipient.pct,
      sourceRule: 'Comisión por renovación', sourceRuleNote: recipient.note + ' sobre cash collected neto conciliado.',
      isBonus: false, bonusUsd: 0, bonusArs: 0, counters: {}
    })));
  const nahuelClubSequence = new Map();
  activeRows
    .filter((row) => normalizeText(row.tipo) === 'venta' && isClubProduct(row.producto_format))
    .filter((row) => (!belongsToOtherWebinarSetter(row) || isNahuelClubSale(row)) && (isNahuelSetter(row.responsable_venta || row.creado_por) || isNahuelSetter(row.setter)))
    .sort(compareRowsByArrival)
    .forEach((row) => {
      if (!nahuelClubSequence.has(row.id)) nahuelClubSequence.set(row.id, nahuelClubSequence.size + 1);
    });
  const closerMegCache = new Map();
  const bonusTc = resolveMonthBonusTc(activeRows);

  activeRows.forEach((row) => {
    const type = normalizeText(row.tipo);
    if (type !== 'venta' && type !== 'cobranza') return;

    const isClub = isClubProduct(row.producto_format);
    const closerName = row.responsable_venta || row.creado_por || '';

    if (!(isNahuelSetter(closerName) && belongsToOtherWebinarSetter(row) && !isNahuelClubSale(row)) && closerName && (isRoleAllowed(roleMap, closerName, 'Closer') || (isClub && type === 'venta'))) {
      const closerArea = getAreaForPerson(areaMap, closerName, 'Comercial');
      if (isClub && type === 'venta') {
        const sequenceKey = `${normalizeText(closerName)}:${row.id}`;
        const sequentialCount = Number(closerClubSequenceMap.get(sequenceKey) || 0);
        const clubPaymentRule = isNahuelSetter(closerName) ? resolveNahuelClubRule(row, nahuelClubSequence.get(row.id)) : resolveClubPaymentRule(
          row,
          config,
          pickScalePct(config.clubScale, sequentialCount, config.global.defaultCloserPct)
        );
        const appliedPct = clubPaymentRule.pct;
        const baseAmount = row.commission_base_ars;
        if (baseAmount > 0) {
          details.push({
            id: `${row.id}:closer`,
            transactionId: row.id,
            date: row.f_venta_only || row.f_acreditacion_only || '',
            dateTime: row.f_venta_raw || row.f_venta_only || row.f_acreditacion_raw || row.f_acreditacion_only || '',
            acreditacionDate: row.f_acreditacion_only || '',
            acreditacionDateTime: row.f_acreditacion_raw || row.f_acreditacion_only || '',
            ventaDateTime: row.f_venta_raw || row.f_venta_only || '',
            area: closerArea,
            person: closerName,
            role: 'Closer',
            category: 'Club',
            tipo: row.tipo || 'Venta',
            product: row.producto_format || 'Club',
            clientName: row.cliente_format || '',
            ghlid: row.ghlid || '',
            setter: row.setter || '',
            closer: closerName,
            origin: row.origen_actual || '',
            firstOrigin: row.primer_origen || '',
            paymentMethod: row.medios_de_pago || '',
            tc: row.tc,
            cheque: row.cheque,
            conciliado: row.conciliado || '',
            status: row.estado || '',
            facturacionUsd: row.facturacion,
            facturacionArs: row.facturacion_display_ars,
            cashUsd: row.cash_usd,
            cashArs: row.cash_collected_ars,
            ...buildDetailFinancials(row),
            baseAmount,
            commissionPct: appliedPct,
            commissionAmount: baseAmount * appliedPct,
            bonusUsd: 0,
            bonusArs: 0,
            isBonus: false,
            sourceRule: clubPaymentRule.sourceRule || 'Escala Club closer',
            sourceRuleNote: clubPaymentRule.sourceRuleNote || `Venta Club #${sequentialCount || 1} del mes para ${closerName}.`,
            counters: {
              agendas: 0,
              clubSalesSequential: isNahuelSetter(closerName) ? nahuelClubSequence.get(row.id) : sequentialCount
            }
          });
        }
      } else if (!isClub) {
        const baseAmount = row.commission_base_ars;
        const closerResult = resolveCloserMegCommission(row, {
          config,
          saleIndex,
          transactionIndex,
          closerMegSalesMap,
          closerMegCache
        });
        if (baseAmount > 0 && closerResult?.pct > 0) {
          details.push({
            id: `${row.id}:closer`,
            transactionId: row.id,
            date: row.f_venta_only || row.f_acreditacion_only || '',
            dateTime: row.f_venta_raw || row.f_venta_only || row.f_acreditacion_raw || row.f_acreditacion_only || '',
            acreditacionDate: row.f_acreditacion_only || '',
            acreditacionDateTime: row.f_acreditacion_raw || row.f_acreditacion_only || '',
            ventaDateTime: row.f_venta_raw || row.f_venta_only || '',
            area: closerArea,
            person: closerName,
            role: 'Closer',
            category: 'MEG',
            tipo: row.tipo || '',
            product: row.producto_format || (type === 'cobranza' ? 'Cobranza' : 'Venta'),
            clientName: row.cliente_format || '',
            ghlid: row.ghlid || '',
            setter: row.setter || '',
            closer: closerName,
            origin: row.origen_actual || '',
            firstOrigin: row.primer_origen || '',
            paymentMethod: row.medios_de_pago || '',
            tc: row.tc,
            cheque: row.cheque,
            conciliado: row.conciliado || '',
            status: row.estado || '',
            facturacionUsd: row.facturacion,
            facturacionArs: row.facturacion_display_ars,
            cashUsd: row.cash_usd,
            cashArs: row.cash_collected_ars,
            ...buildDetailFinancials(row),
            baseAmount,
            commissionPct: closerResult.pct,
            commissionAmount: baseAmount * closerResult.pct,
            bonusUsd: 0,
            bonusArs: 0,
            isBonus: false,
            sourceRule: closerResult.sourceRule,
            sourceRuleNote: closerResult.sourceRuleNote,
            counters: {
              agendas: 0,
              clubSalesSequential: 0
            }
          });
        }
      }
    }

    if (row.excludedSetter) return;
    // Crédito puntual de setting por ORG IG. No reasigna el comprobante ni sus cobranzas.
    const orgIgCredit = NAHUEL_DECEMBER_ORG_IG_SALES.has(row.id)
      && type === 'venta' && !isClub && monthKey === '2026-12'
      && (!row.setter || isNahuelSetter(row.setter))
      && /(?:^|[^a-z])org ig$/.test(normalizeText(row.origen_actual));
    const setterName = orgIgCredit ? 'Nahuel Iasci' : (row.setter || '');
    const webinarSetter = row.webinarCredit?.setter;
    if (webinarSetter && !isNahuelSetter(webinarSetter)) {
      // El 15% corresponde a la venta de Club y nunca a sus cobranzas.
      const isWebinarClubSale = isClub && type === 'venta' && (row.webinarCredit.recordedWebinar || row.webinarCredit.clubSetting);
      if (hasProductInReceiptChain(row, sourceById, isClubProduct) && !isWebinarClubSale) return;
      const agendas = webinarCounts.get(normalizeText(webinarSetter))?.agendas || 0;
      const pct = isWebinarClubSale ? WEBINAR_CLUB_SETTER_PCT : webinarPct(agendas);
      const baseAmount = row.commission_base_ars;
      if (baseAmount > 0) details.push({
        id: `${row.id}:setter`, transactionId: row.id, person: webinarSetter,
        role: 'Setter', sector: 'webinar', area: 'Setters Webinar', category: isClub ? 'Club' : 'MEG',
        webinarCampaign: row.webinarCredit.campaign,
        tipo: row.tipo, product: row.producto_format, clientName: row.cliente_format, ghlid: row.ghlid,
        setter: webinarSetter, closer: closerName, origin: row.origen_actual, firstOrigin: row.primer_origen,
        date: row.f_venta_only || row.f_acreditacion_only, acreditacionDate: row.f_acreditacion_only,
        paymentMethod: row.medios_de_pago, status: row.estado, tc: row.tc, cheque: row.cheque,
        facturacionUsd: row.facturacion, facturacionArs: row.facturacion_display_ars,
        cashUsd: row.cash_usd, cashArs: row.cash_collected_ars, ...buildDetailFinancials(row),
        baseAmount, commissionPct: pct, commissionAmount: baseAmount * (pct || 0),
        pendingCommission: pct === null, bonusUsd: 0, bonusArs: 0, isBonus: false,
        sourceRule: isWebinarClubSale ? 'Setters Webinar · Club: 15% sobre el neto comisionable'
          : (agendas <= 11 ? 'Setters Webinar: 0 a 11 agendas vendidas, 3%' : 'Setters Webinar: desde 12 agendas vendidas, 3,5%'),
        counters: { agendas, clubSalesSequential: 0 }
      });
      return;
    }

    if (row.webinarCredit && row.webinarSetters?.length && !isNahuelSetter(setterName) && !webinarSetter) return;
    if (!setterName || !isRoleAllowed(roleMap, setterName, 'Setter')) return;
    const webinarSetters = row.webinarSetters?.length ? row.webinarSetters : (findRelatedSale(row, saleIndex)?.webinarSetters || []);
    if (isNahuelSetter(setterName) && webinarSetters.length && !webinarSetters.every(isNahuelSetter)) return;

    const fixedPct = getOverridePct(config.setterFixedOverrides, setterName);
    const setterAgendas = getSetterAgendaCount(settersMap, setterName);
    const area = getAreaForPerson(areaMap, setterName, 'Comercial');

    if (isClub && type === 'venta' && isNahuelSetter(setterName)) {
      if (isNahuelSetter(closerName)) return;

      const clubPaymentRule = resolveNahuelClubRule(row, nahuelClubSequence.get(row.id));
      const baseAmount = row.commission_base_ars;
      if (baseAmount <= 0 || clubPaymentRule.pct <= 0) return;

      details.push({
        id: `${row.id}:setter`,
        transactionId: row.id,
        date: row.f_venta_only || row.f_acreditacion_only || '',
        dateTime: row.f_venta_raw || row.f_venta_only || row.f_acreditacion_raw || row.f_acreditacion_only || '',
        acreditacionDate: row.f_acreditacion_only || '',
        acreditacionDateTime: row.f_acreditacion_raw || row.f_acreditacion_only || '',
        ventaDateTime: row.f_venta_raw || row.f_venta_only || '',
        area,
        person: setterName,
        role: 'Setter',
        category: 'Club',
        tipo: row.tipo || 'Venta',
        product: row.producto_format || 'Club',
        clientName: row.cliente_format || '',
        ghlid: row.ghlid || '',
        setter: setterName,
        closer: closerName,
        origin: row.origen_actual || '',
        firstOrigin: row.primer_origen || '',
        paymentMethod: row.medios_de_pago || '',
        tc: row.tc,
        cheque: row.cheque,
        conciliado: row.conciliado || '',
        status: row.estado || '',
        facturacionUsd: row.facturacion,
        facturacionArs: row.facturacion_display_ars,
        cashUsd: row.cash_usd,
        cashArs: row.cash_collected_ars,
        ...buildDetailFinancials(row),
        baseAmount,
        commissionPct: clubPaymentRule.pct,
        commissionAmount: baseAmount * clubPaymentRule.pct,
        bonusUsd: 0,
        bonusArs: 0,
        isBonus: false,
        sourceRule: clubPaymentRule.sourceRule || 'Escala Club setter',
        sourceRuleNote: clubPaymentRule.sourceRuleNote,
        counters: {
          agendas: setterAgendas,
          clubSalesSequential: nahuelClubSequence.get(row.id)
        }
      });
      return;
    }

    if (isClub) return;

    if (!orgIgCredit && !row.priorSetter && isNahuelSetter(setterName) && !row.setterEligibilityOverride && !qualifiesForSettingTransaction({ ...row, webinarSetters }, setterName)) {
      return;
    }

    const relatedSale = type === 'cobranza' ? findRelatedSale(row, saleIndex) : null;
    const inheritedPct = row.porcentaje_venta_vieja > 0
      ? row.porcentaje_venta_vieja
      : (safeNumber(relatedSale?.porcentaje_venta_vieja) > 0 ? safeNumber(relatedSale.porcentaje_venta_vieja) : null);

    let appliedPct = config.global.minimumSetterPct;
    let sourceRule = 'Mínimo global';
    let sourceRuleNote = 'Aplicado sobre el cash acreditado de la transacción.';

    if (orgIgCredit) {
      appliedPct = pickScalePct(config.agendaScale, setterAgendas, config.global.minimumSetterPct);
      sourceRule = 'ORG IG · Escala por agendas';
      sourceRuleNote = `Crédito de setting por ORG IG. Escala calculada sobre ${setterAgendas} agendas en ${monthKey}.`;
    } else if (type === 'cobranza' && inheritedPct && inheritedPct > 0) {
      appliedPct = inheritedPct;
      sourceRule = 'Cobranzas heredan porcentaje';
      sourceRuleNote = 'La cobranza toma el porcentaje de la venta madre y no recalcula la escala.';
    } else if (isVslSettingCase(row)) {
      appliedPct = config.global.vslFirstOriginSetterPct;
      sourceRule = 'VSL en Primer origen u Origen actual';
      sourceRuleNote = 'Primer origen u Origen actual contiene VSL: cobra fijo 4,5%.';
    } else if (fixedPct !== null) {
      appliedPct = fixedPct;
      sourceRule = 'Porcentaje fijo individual';
      sourceRuleNote = `${setterName} tiene una regla fija individual activa.`;
    } else if (isBclRtCase(row)) {
      appliedPct = config.global.minimumSetterPct;
      sourceRule = 'Origen actual BCL + Primer origen RT fijo';
      sourceRuleNote = 'Si Origen actual contiene BCL y Primer origen contiene RT, cobra fijo el mínimo global.';
    } else {
      appliedPct = pickScalePct(config.agendaScale, setterAgendas, config.global.minimumSetterPct);
      sourceRule = 'Escala por agendas';
      sourceRuleNote = `Escala calculada sobre ${setterAgendas} agendas del setter en ${monthKey}.`;
    }

    const baseAmount = row.commission_base_ars;
    if (baseAmount <= 0) return;

    details.push({
      id: `${row.id}:setter`,
      transactionId: row.id,
      date: row.f_venta_only || row.f_acreditacion_only || '',
      dateTime: row.f_venta_raw || row.f_venta_only || row.f_acreditacion_raw || row.f_acreditacion_only || '',
      acreditacionDate: row.f_acreditacion_only || '',
      acreditacionDateTime: row.f_acreditacion_raw || row.f_acreditacion_only || '',
      ventaDateTime: row.f_venta_raw || row.f_venta_only || '',
      area,
      person: setterName,
      role: 'Setter',
      category: 'MEG',
      tipo: row.tipo || '',
      product: row.producto_format || (type === 'cobranza' ? 'Cobranza' : 'Venta'),
      clientName: row.cliente_format || '',
      ghlid: row.ghlid || '',
      setter: setterName,
      closer: row.responsable_venta || row.creado_por || '',
      origin: row.origen_actual || '',
      firstOrigin: row.primer_origen || '',
      paymentMethod: row.medios_de_pago || '',
      tc: row.tc,
      cheque: row.cheque,
      conciliado: row.conciliado || '',
      status: row.estado || '',
      facturacionUsd: row.facturacion,
      facturacionArs: row.facturacion_display_ars,
      cashUsd: row.cash_usd,
      cashArs: row.cash_collected_ars,
      ...buildDetailFinancials(row),
      baseAmount,
      commissionPct: appliedPct,
      commissionAmount: baseAmount * appliedPct,
      bonusUsd: 0,
      bonusArs: 0,
      isBonus: false,
      sourceRule,
      sourceRuleNote,
      counters: {
        agendas: setterAgendas,
        clubSalesSequential: 0
      }
    });
  });

  settersMap.forEach((setterInfo, setterKey) => {
    const setterName = setterInfo.setter || titleCaseName(setterKey);
    if (!setterName || setting.excluded(setterName, monthKey) || !isRoleAllowed(roleMap, setterName, 'Setter')) return;

    if (webinarCounts.has(normalizeText(setterName))) return;
    const setterAgendas = safeNumber(setterInfo.agendo);
    const bonusUsd = pickScaleBonusUsd(config.agendaScale, setterAgendas);
    if (bonusUsd <= 0) return;

    const bonusArs = bonusUsd * bonusTc;
    details.push({
      id: `${monthKey}:${setterKey}:agenda-bonus`,
      transactionId: '',
      date: `${monthKey}-01`,
      dateTime: `${monthKey}-01`,
      acreditacionDate: `${monthKey}-01`,
      acreditacionDateTime: `${monthKey}-01`,
      ventaDateTime: `${monthKey}-01`,
      area: getAreaForPerson(areaMap, setterName, 'Comercial'),
      person: setterName,
      role: 'Setter',
      category: 'Bono',
      tipo: 'Bono',
      product: 'Bono agendas',
      clientName: 'Bono por objetivo de agendas',
      ghlid: '',
      setter: setterName,
      closer: setterName,
      origin: '',
      firstOrigin: '',
      paymentMethod: '',
      tc: bonusTc,
      cheque: false,
      conciliado: '',
      status: 'Bono',
      facturacionUsd: 0,
      facturacionArs: 0,
      cashUsd: 0,
      cashArs: 0,
      grossArs: 0,
      ivaArs: 0,
      iibbArs: 0,
      paymentFeesArs: 0,
      externalCommissionsArs: 0,
      totalDeductionsArs: 0,
      netTotalArs: 0,
      baseAmount: 0,
      commissionPct: 0,
      commissionAmount: bonusArs,
      bonusUsd,
      bonusArs,
      isBonus: true,
      sourceRule: 'Bono por agendas',
      sourceRuleNote: `Bono acumulativo por ${setterAgendas} agendas del setter en ${monthKey}.`,
      counters: {
        agendas: setterAgendas,
        clubSalesSequential: 0
      }
    });
  });

  return saleOverrides.applyOverrides(details, normalizedRows, commissionOverrides).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.person.localeCompare(b.person, 'es'));
}

function summarizeDetails(details) {
  const peopleMap = new Map();
  const uniqueTransactions = new Set();

  details.forEach((detail) => {
    if (detail.transactionId) uniqueTransactions.add(detail.transactionId);
    const key = normalizeText(`${detail.area}|${detail.person}|${detail.role}`);
    const current = peopleMap.get(key) || {
      area: detail.area,
      person: detail.person,
      role: detail.role,
      totalCommission: 0,
      totalBase: 0,
      transactionCount: 0,
      agendas: 0,
      clubSalesSequential: 0
    };

    current.totalCommission += safeNumber(detail.commissionAmount);
    current.totalBase += safeNumber(detail.baseAmount);
    if (!detail.isBonus) current.transactionCount += 1;
    current.agendas = Math.max(current.agendas, safeNumber(detail.counters?.agendas));
    current.clubSalesSequential = Math.max(current.clubSalesSequential, safeNumber(detail.counters?.clubSalesSequential));
    peopleMap.set(key, current);
  });

  const people = [...peopleMap.values()].sort((a, b) => b.totalCommission - a.totalCommission || a.person.localeCompare(b.person, 'es'));
  const areaMap = new Map();

  people.forEach((person) => {
    const current = areaMap.get(person.area) || {
      area: person.area,
      totalCommission: 0,
      totalBase: 0,
      peopleCount: 0,
      transactionCount: 0,
      people: []
    };

    current.totalCommission += person.totalCommission;
    current.totalBase += person.totalBase;
    current.peopleCount += 1;
    current.transactionCount += person.transactionCount;
    current.people.push(person);
    areaMap.set(person.area, current);
  });

  const areas = [...areaMap.values()].sort((a, b) => b.totalCommission - a.totalCommission || a.area.localeCompare(b.area, 'es'));
  return {
    summary: {
      totalCommission: people.reduce((sum, person) => sum + person.totalCommission, 0),
      totalBase: people.reduce((sum, person) => sum + person.totalBase, 0),
      peopleCount: people.length,
      transactionCount: uniqueTransactions.size,
      commissionLineCount: details.length
    },
    areas,
    people
  };
}

function hasProductInReceiptChain(row, byId, predicate) {
  const seen = new Set();
  while (row && !seen.has(row.id)) {
    if (predicate(row.producto_format)) return true;
    seen.add(row.id);
    const relation = String(row.venta_relacionada || row.cobranza_relacionada || '').trim();
    const ids = [...new Set(relation.match(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi) || [])];
    row = byId.get(relation) || (ids.length === 1 ? byId.get(ids[0]) : null);
  }
  return false;
}

function buildWebinarNahuelSummary({ monthKey, config, comprobantesRows = [] }) {
  const rows = normalizeComprobanteRows(comprobantesRows);
  const byId = new Map(rows.map(row => [row.id, row]));
  return webinarNahuel.buildSummary({ monthKey, config, rows: config.renewalCommissionsEnabled
    ? rows.filter(row => !renewalCommissions.isRenewalReceipt(row, byId)) : rows });
}

function buildMarketingAreaSummary({ monthKey, config, comprobantesRows = [] }) {
  const normalizedRows = normalizeComprobanteRows(comprobantesRows);
  const uniqueRows = new Map();
  const sourceById = new Map(normalizedRows.map(row => [String(row.id), row]));

  normalizedRows.forEach((row) => {
    const type = normalizeText(row.tipo);
    if (!row.id || uniqueRows.has(row.id)) return;
    if (config.renewalCommissionsEnabled && renewalCommissions.isRenewalReceipt(row, sourceById)) return;
    if (hasProductInReceiptChain(row, sourceById, isClubProduct)) return;
    if (!['venta', 'cobranza'].includes(type)) return;
    if (!matchesMonth(row.f_acreditacion_only, monthKey)) return;
    if (config.global.includeOnlyVerified && !row.verified_for_commissions) return;
    if (normalizeText(row.estado) !== 'conciliado' || ['true','1'].includes(String(row.rebotar_pago || '').toLowerCase())) return;
    if (row.commission_base_ars <= 0) return;
    uniqueRows.set(row.id, row);
  });

  const rows = [...uniqueRows.values()];
  const percentage = 0.05;
  const facturacion = rows
    .filter((row) => normalizeText(row.tipo) === 'venta')
    .reduce((sum, row) => sum + safeNumber(row.facturacion_display_ars), 0);
  const cc = rows.reduce((sum, row) => sum + safeNumber(row.commission_base_ars), 0);
  const gain = cc * percentage;

  return {
    label: 'Marketing',
    ventasMeg: rows.filter((row) => normalizeText(row.tipo) === 'venta' && !isClubProduct(row.producto_format)).length,
    ventasClub: rows.filter((row) => normalizeText(row.tipo) === 'venta' && isClubProduct(row.producto_format)).length,
    facturacion,
    cc,
    percentage,
    gain,
    gainFinal: gain,
    total: gain,
    transactionCount: rows.length
  };
}

function uniqueTransactions(details) {
  return [...new Map(details.filter(d => !d.isBonus).map(d => [d.transactionId, d])).values()];
}

function buildAreaCommissionData(details, marketingArea, sourceRows = [], monthKey, config) {
  const sourceById = new Map(sourceRows.map(row => [String(row.id), row]));
  const eligible = normalizeComprobanteRows(sourceRows).filter(row =>
    ['venta','cobranza'].includes(normalizeText(row.tipo)) && matchesMonth(row.f_acreditacion_only, monthKey)
    && normalizeText(row.estado) === 'conciliado' && !['true','1'].includes(String(row.rebotar_pago || '').toLowerCase())
    && (!config.global.includeOnlyVerified || row.verified_for_commissions) && row.commission_base_ars > 0
    && ((config.renewalCommissionsEnabled && renewalCommissions.isRenewalReceipt(row, sourceById)) || !hasProductInReceiptChain(row, sourceById, isClubProduct))
  );
  const toDetail = row => ({isRenewal:!!config.renewalCommissionsEnabled && renewalCommissions.isRenewalReceipt(row, sourceById),transactionId:row.id, tipo:row.tipo, product:row.producto_format, category:'MEG',
    clientName:row.cliente_format, ghlid:row.ghlid, tc:row.tc, paymentMethod:row.medios_de_pago,
    closer:row.responsable_venta || row.creado_por, status:row.estado, origin:row.origen_actual, firstOrigin:row.primer_origen,
    acreditacionDate:row.f_acreditacion_only, facturacionUsd:row.facturacion, facturacionArs:row.facturacion_display_ars,
    cashUsd:row.cash_usd, cashArs:row.cash_collected_ars, ...buildDetailFinancials(row)});
  const all = uniqueTransactions(eligible.map(toDetail));
  const csm = uniqueTransactions(eligible.filter(row => (config.renewalCommissionsEnabled && renewalCommissions.isRenewalReceipt(row, sourceById)) || !hasProductInReceiptChain(row, sourceById, product => normalizeText(product).includes('consultor'))).map(toDetail));
  const groups = {Comercial:all, CSM:csm, Marketing:all.filter(row => !row.isRenewal)};
  return Object.entries(groups).map(([label,rows]) => {
    const percentage=label==='Marketing'?0.05:0.04;
    const netRows=rows.map(row=>personalNetFinancials(row));
    const cc=netRows.reduce((sum,row)=>sum+safeNumber(row.cashArs),0);
    const sales=netRows.filter(row=>normalizeText(row.tipo)==='venta');
    return {label,percentage,cc,gain:cc*percentage,gainFinal:cc*percentage,total:cc*percentage,
      ventasMeg:sales.filter(row=>row.category!=='Club').length,ventasClub:sales.filter(row=>row.category==='Club').length,
      facturacion:sales.reduce((sum,row)=>sum+safeNumber(row.facturacionArs),0),transactionCount:rows.length,
      details:netRows.map(row=>({...row,id:`${row.transactionId}:area:${label}`,area:label,role:'Área',person:label,
        baseAmount:row.cashArs,commissionPct:percentage,commissionAmount:row.cashArs*percentage,
        sourceRule:row.isRenewal ? `Renovaciones · ${label}: 4%` : `Comisión del área ${label}`,isBonus:false,counters:{}}))};
  });
}

async function getCommissionConfig(monthKey) {
  const safeMonth = normalizeMonthKey(monthKey);
  const [defaultRow, snapshotRow] = await Promise.all([readDefaultConfigRow(), readMonthSnapshotRow(safeMonth)]);

  const defaultConfig = normalizeConfig(defaultRow?.config || DEFAULT_CONFIG);
  const effectiveConfig = snapshotRow?.config
    ? normalizeConfig(snapshotRow.config)
    : { ...defaultConfig };
  effectiveConfig.renewalCommissionsEnabled = safeMonth >= '2026-12';
  // Open months use the webinar's rate; a closed month retains its saved rates.
  if (!snapshotRow?.locked) effectiveConfig.webinarNahuelRates = await webinarNahuel.readRates();

  return {
    month: safeMonth,
    locked: snapshotRow?.locked === true,
    defaultConfig,
    config: effectiveConfig,
    snapshot: snapshotRow || null
  };
}

async function saveCommissionConfig(monthKey, patch, user) {
  validateConfig(patch);
  const current = await getCommissionConfig(monthKey);
  if (current.locked) {
    const error = new Error(`El mes ${monthKey} está bloqueado y no se puede modificar.`);
    error.statusCode = 409;
    throw error;
  }

  const merged = applyConfigPatch(current.config, { ...patch, webinarNahuelRates: current.config.webinarNahuelRates,
    renewalCommissionsEnabled: current.config.renewalCommissionsEnabled });
  const saved = await upsertTableRow('commission_month_snapshots', {
    month_key: normalizeMonthKey(monthKey),
    config: merged,
    locked: false,
    locked_at: null,
    locked_by: null,
    updated_by: String(user?.email || '').trim().toLowerCase() || null
  }, 'month_key');

  return {
    month: monthKey,
    locked: false,
    config: normalizeConfig(saved.config || merged)
  };
}

async function saveDefaultCommissionConfig(patch, user) {
  validateConfig(patch);
  const defaultRow = await readDefaultConfigRow();
  const base = normalizeConfig(defaultRow?.config || DEFAULT_CONFIG);
  const merged = applyConfigPatch(base, patch);

  const saved = await upsertTableRow('commission_settings', {
    scope: 'default',
    config: merged,
    updated_by: String(user?.email || '').trim().toLowerCase() || null
  }, 'scope');

  return normalizeConfig(saved.config || merged);
}

async function lockCommissionMonth(monthKey, user) {
  const current = await getCommissionConfig(monthKey);
  const saved = await upsertTableRow('commission_month_snapshots', {
    month_key: normalizeMonthKey(monthKey),
    config: current.config,
    locked: true,
    locked_at: new Date().toISOString(),
    locked_by: String(user?.email || '').trim().toLowerCase() || null,
    updated_by: String(user?.email || '').trim().toLowerCase() || null
  }, 'month_key');

  return {
    month: monthKey,
    locked: true,
    config: normalizeConfig(saved.config || current.config)
  };
}

async function buildCommissionDashboard(monthKey, options = {}) {
  const safeMonth = normalizeMonthKey(monthKey);
  const [{ config, locked }, rawComprobantesRows, settersRows, agendaRows, movementRows, commissionOverrides] = await Promise.all([
    getCommissionConfig(safeMonth),
    fetchComprobantesRowsForCommissions(),
    fetchAllRows('setters', {
      select: 'anio,mes,setter,agendo,venta_club',
      eqFilters: { anio: Number(safeMonth.slice(0, 4)), mes: Number(safeMonth.slice(5, 7)) }
    }),
    fetchAgendaRowsForCommissions(safeMonth),
    settlements.list(safeMonth),
    fetchAllRows('commission_sale_overrides', { select: 'sale_id,closer_pct,setter_pct,reason,setter_eligible,agenda_month' })
  ]);
  const normalizedForLookup = normalizeComprobanteRows(rawComprobantesRows);
  const lookupSaleIndex = buildHistoricalSaleIndex(normalizedForLookup);
  const relevantRows = normalizedForLookup.filter(row => matchesMonth(row.f_acreditacion_only, safeMonth)
    || (options.includeSourceRows && isClubProduct(row.producto_format) && String(row.f_acreditacion_only).startsWith(safeMonth.slice(0, 4))));
  const relatedSales = relevantRows.map(row => findRelatedSale(row, lookupSaleIndex)).filter(Boolean);
  const saleContacts = new Set(setting.active(safeMonth)
    ? relevantRows.filter(row => row.tipo === 'Venta' && matchesMonth(row.f_acreditacion_only, safeMonth)).map(row => row.ghlid)
    : []);
  const originLeadRows = await fetchOriginLeadRowsForComprobantes([...relevantRows, ...relatedSales, ...agendaRows], saleContacts);
  let comprobantesRows = enrichComprobanteOrigins(rawComprobantesRows, originLeadRows);
  const relevantIds = new Set([...relevantRows, ...relatedSales].map(row => row.id));
  if (comprobantesRows.some(row => relevantIds.has(row.id)
    && canMatchNovemberBooking({ ...row, f_venta_only: parseDateOnly(row.f_venta) }))) {
    const snapshot = await getWebinarNovemberBookings().catch(() => null);
    if (snapshot) comprobantesRows = withVerifiedNovemberBookings(
      comprobantesRows.map(row => ({ ...row, f_venta_only: parseDateOnly(row.f_venta) })),
      snapshot.rows
    );
    else comprobantesRows = comprobantesRows.map(row =>
      canMatchNovemberBooking({ ...row, f_venta_only: parseDateOnly(row.f_venta) })
        ? { ...row, webinarBookingVerificationPending: true } : row);
  }
  const enrichedAgendas = enrichComprobanteOrigins(agendaRows, originLeadRows);
  const calculatedDetails = buildTransactionDetails({
    monthKey: safeMonth,
    config,
    comprobantesRows,
    settersRows,
    agendaRows: enrichedAgendas,
    callRows: originLeadRows,
    commissionOverrides
  });

  const details = [...calculatedDetails.filter(d=>!d.isBonus),...settlements.approvedBonusDetails(movementRows)];
  const summary = summarizeDetails(details);
  const marketingArea = buildMarketingAreaSummary({
    monthKey: safeMonth,
    config,
    comprobantesRows
  });
  const webinarViews = buildWebinarReceiptViews({ monthKey: safeMonth, config, comprobantesRows });
  const result = {
    month: safeMonth,
    locked,
    config,
    ...summary,
    marketingArea,
    webinarSetters: buildWebinarSummary(details),
    ...webinarViews,
    webinarDocSales: buildWebinarDocSales({ monthKey: safeMonth, comprobantesRows, details, pending: webinarViews.webinarPending, reference: webinarViews.webinarReferenceDetails }),
    webinarNahuel: buildWebinarNahuelSummary({ monthKey: safeMonth, config, comprobantesRows }),
    agendaCredits: buildAgendaCredits(commissionOverrides, renewalCommissions.withoutRenewals(comprobantesRows, config), enrichedAgendas, safeMonth,
      row => !!resolveAgendaDateForMonth(row.fecha_agenda, safeMonth, row) && hasCommissionAgendaSignals(row)),
    bonusCandidates: calculatedDetails.filter(d=>d.isBonus),
    movementRows,
    areaCommissions: buildAreaCommissionData(details, marketingArea, comprobantesRows, safeMonth, config),
    details: details.map(detail => { const net=personalNetFinancials(detail); return {...detail, cashArs:net.cashArs, cashUsd:net.cashUsd, grossCashArs:net.grossCashArs, grossCashUsd:net.grossCashUsd}; })
  };
  if (options.includeAgendaRows === true) result.agendaRows = enrichedAgendas.map(row => ({ ...row, setter: commissionAgendaSetter(row, safeMonth) }));
  if (options.includeSourceRows === true) result.sourceComprobantesRows = comprobantesRows;
  return result;
}

async function getCommissionPersonDetail(monthKey, person) {
  const safePerson = titleCaseName(person);
  if (!safePerson) {
    const error = new Error('Falta la persona para ver el detalle');
    error.statusCode = 400;
    throw error;
  }

  const dashboard = await buildCommissionDashboard(monthKey);
  const personDetails = dashboard.details.filter((detail) => normalizeText(detail.person) === normalizeText(safePerson));
  const personSummary = dashboard.people.find((row) => normalizeText(row.person) === normalizeText(safePerson)) || null;

  return {
    month: dashboard.month,
    locked: dashboard.locked,
    person: safePerson,
    summary: personSummary,
    details: personDetails
  };
}

// Personal reports expose net amounts; retain gross amounts for the audit breakdown.
function personalNetFinancials(detail) {
  if (detail.isBonus) return detail;
  const grossCashArs = safeNumber(detail.grossArs ?? detail.cashArs);
  if (isClubProduct(detail.product) || normalizeText(detail.category) === 'club') {
    return { ...detail, cashArs: grossCashArs, facturacionArs: grossCashArs,
      grossCashArs, cashUsd: null, facturacionUsd: null, grossCashUsd: null, grossFacturacionUsd: null };
  }
  const deductionsArs = safeNumber(detail.totalDeductionsArs
    ?? (safeNumber(detail.ivaArs) + safeNumber(detail.iibbArs)
      + safeNumber(detail.paymentFeesArs ?? detail.externalCommissionsArs)));
  const netCashArs = Math.max(0, safeNumber(detail.netTotalArs ?? (grossCashArs - deductionsArs)));
  const tc = safeNumber(detail.tc) || (safeNumber(detail.grossCashUsd ?? detail.cashUsd) > 0 ? grossCashArs / safeNumber(detail.grossCashUsd ?? detail.cashUsd) : 0);
  const deductionsUsd = tc > 0 ? deductionsArs / tc : 0;
  return {
    ...detail,
    grossCashUsd: safeNumber(detail.grossCashUsd ?? detail.cashUsd),
    grossCashArs,
    grossFacturacionUsd: safeNumber(detail.facturacionUsd),
    cashArs: netCashArs,
    cashUsd: tc > 0 ? netCashArs / tc : Math.max(0, safeNumber(detail.cashUsd) - deductionsUsd),
    facturacionUsd: Math.max(0, safeNumber(detail.facturacionUsd) - deductionsUsd)
  };
}

function buildPersonalCommercialArea(dashboard, user = {}) {
  const responsibleName = comprobantesLoaderService.getResponsibleNameForUser(user);
  const setterNames = comprobantesLoaderService.getComprobantesSetterNames(user);
  const identities = [...new Set([responsibleName, ...setterNames].map((value) => titleCaseName(value)).filter(Boolean))];
  const normalizedIdentities = new Set(identities.map(normalizeText));
  const renewalRecipient = renewalCommissions.recipientForUser(user);
  if (renewalRecipient) normalizedIdentities.add(normalizeText(renewalRecipient.person));
  const details = (dashboard.details || []).filter((detail) => normalizedIdentities.has(normalizeText(detail.person))).map(personalNetFinancials);
  const personal = summarizeDetails(details);
  const transactionDetails = [...new Map(details
    .filter((detail) => !detail.isBonus)
    .map((detail, index) => [detail.transactionId || `line-${index}`, detail])).values()];
  const cashUsd = transactionDetails.reduce((sum, detail) => sum + safeNumber(detail.cashUsd), 0);
  const cashArs = transactionDetails.reduce((sum, detail) => sum + safeNumber(detail.cashArs), 0);
  const ivaArs = transactionDetails.reduce((sum, detail) => sum + safeNumber(detail.ivaArs), 0);
  const iibbArs = transactionDetails.reduce((sum, detail) => sum + safeNumber(detail.iibbArs), 0);
  const paymentFeesArs = transactionDetails.reduce((sum, detail) => sum + safeNumber(detail.paymentFeesArs ?? detail.externalCommissionsArs), 0);
  const totalDeductionsArs = ivaArs + iibbArs + paymentFeesArs;
  const salesDetails = transactionDetails.filter((detail) => normalizeText(detail.tipo) === 'venta');
  const facturacionUsd = salesDetails.reduce((sum, detail) => sum + safeNumber(detail.facturacionUsd), 0);
  const clubSales = salesDetails.filter((detail) => detail.category === 'Club').length;
  const agendas = personal.people.reduce((max, person) => Math.max(max, safeNumber(person.agendas)), 0);
  const ownsClosing = detail => detail.role === 'Closer' || normalizedIdentities.has(normalizeText(detail.closer));
  const activitySummary = lines => {
    const transactions = uniqueTransactions(lines);
    const sales = transactions.filter(detail => normalizeText(detail.tipo) === 'venta');
    return {
      transactionCount: transactions.length, salesCount: sales.length,
      facturacionUsd: sales.reduce((sum, detail) => sum + safeNumber(detail.facturacionUsd), 0),
      cashUsd: transactions.reduce((sum, detail) => sum + safeNumber(detail.cashUsd), 0),
      cashArs: transactions.reduce((sum, detail) => sum + safeNumber(detail.cashArs), 0),
      totalCommission: lines.reduce((sum, detail) => sum + safeNumber(detail.commissionAmount), 0)
    };
  };

  return {
    month: dashboard.month,
    locked: dashboard.locked,
    person: responsibleName || String(user?.nombre || user?.email || '').trim(),
    identities,
    activityBreakdown: {
      closing: activitySummary(details.filter(detail => !detail.isBonus && ownsClosing(detail))),
      setting: activitySummary(details.filter(detail => !detail.isBonus && detail.role === 'Setter' && !ownsClosing(detail)))
    },
    summary: {
      ...personal.summary,
      cashUsd,
      cashArs,
      ivaArs,
      iibbArs,
      paymentFeesArs,
      totalDeductionsArs,
      facturacionUsd,
      salesCount: salesDetails.length,
      clubSales,
      agendas
    },
    people: personal.people,
    details
  };
}

function buildPersonalClubMonthly(comprobantesRows, user = {}, year, includeOnlyVerified = true) {
  const responsibleName = comprobantesLoaderService.getResponsibleNameForUser(user);
  const setterNames = comprobantesLoaderService.getComprobantesSetterNames(user);
  const identities = new Set(
    [responsibleName, ...setterNames]
      .map((value) => normalizeText(value))
      .filter(Boolean)
  );
  const safeYear = Number(year);
  const uniqueRows = new Map();

  normalizeComprobanteRows(comprobantesRows).forEach((row) => {
    if (!row.id || uniqueRows.has(row.id)) return;
    if (identities.has('nahuel iasci') && belongsToOtherWebinarSetter(row) && !isNahuelClubSale(row)) return;
    row.setter = effectiveSetter(row);
    if (normalizeText(row.tipo) !== 'venta' || !isClubProduct(row.producto_format)) return;
    if (includeOnlyVerified && !row.verified_for_commissions) return;
    if (!identities.has(normalizeText(row.responsable_venta)) && !identities.has(normalizeText(row.setter))) return;
    if (Number(String(row.f_acreditacion_only || '').slice(0, 4)) !== safeYear) return;
    uniqueRows.set(row.id, row);
  });

  const totals = Array.from({ length: 12 }, (_, index) => ({
    year: safeYear,
    month: index + 1,
    sales: 0
  }));
  uniqueRows.forEach((row) => {
    const month = Number(String(row.f_acreditacion_only || '').slice(5, 7));
    if (month >= 1 && month <= 12) totals[month - 1].sales += 1;
  });
  return totals;
}

function buildMarketingCloserPersonalArea(dashboard, user) {
  const personal = buildPersonalCommercialArea(dashboard, user);
  const eligible = row => row.category !== 'Club' && !isClubProduct(row.product);
  const closerDetails = personal.details.filter(row => row.role === 'Closer' && !row.isBonus && eligible(row));
  const areaDetails = (dashboard.areaCommissions.find(row => row.label === 'Marketing')?.details || []).filter(eligible);
  const details = [...closerDetails, ...areaDetails];
  const transactions = uniqueTransactions(details);
  const sum = (rows, key) => rows.reduce((total, row) => total + safeNumber(row[key]), 0);
  const sales = transactions.filter(row => normalizeText(row.tipo) === 'venta');
  const closerCommission = sum(closerDetails, 'commissionAmount');
  const areaCommission = sum(areaDetails, 'commissionAmount');
  return {
    month: dashboard.month, locked: dashboard.locked, person: personal.person,
    identities: personal.identities, commissionArea: 'Marketing + Closer', excludesClub: true,
    commissionBreakdown: {closer: closerCommission, marketing: areaCommission},
    details, people: summarizeDetails(details).people,
    summary: {
      totalCommission: closerCommission + areaCommission,
      totalBase: sum(transactions, 'cashArs'), cashArs: sum(transactions, 'cashArs'),
      cashUsd: sum(transactions, 'cashUsd'), facturacionUsd: sum(sales, 'facturacionUsd'),
      totalDeductionsArs: sum(transactions, 'totalDeductionsArs'),
      transactionCount: transactions.length, salesCount: sales.length, agendas: personal.summary.agendas,
      clubSales: 0
    }
  };
}

function buildUserCommercialArea(dashboard, user) {
  if(isOwner(user)) return buildOwnerOverview(dashboard,normalizeComprobanteRows(dashboard.sourceComprobantesRows || []));
  if (String(user?.email || '').trim().toLowerCase() === 'walteralegre56@gmail.com') return buildMarketingCloserPersonalArea(dashboard, user);
  const area=commissionAreaForUser(user);
  if(area){
    const selected=dashboard.areaCommissions.find(row=>row.label===area);
    const details=selected.details;
    return {month:dashboard.month,locked:dashboard.locked,person:user.nombre||area,commissionArea:area,details,people:[],
      summary:{totalCommission:selected.gain,totalBase:selected.cc,cashArs:selected.cc,
        cashUsd:details.reduce((sum,row)=>sum+safeNumber(row.cashUsd),0),
        facturacionUsd:details.filter(row=>normalizeText(row.tipo)==='venta').reduce((sum,row)=>sum+safeNumber(row.facturacionUsd),0),
        totalDeductionsArs:details.reduce((sum,row)=>sum+safeNumber(row.totalDeductionsArs),0),
        transactionCount:selected.transactionCount,salesCount:selected.ventasMeg+selected.ventasClub,clubSales:selected.ventasClub}};
  }
  const personal = buildPersonalCommercialArea(dashboard, user);
  personal.clubMonthly = buildPersonalClubMonthly(
    dashboard.sourceComprobantesRows,
    user,
    Number(String(dashboard.month).slice(0, 4)),
    dashboard.config?.global?.includeOnlyVerified !== false
  );
  return personal;
}

async function getMyCommercialArea(monthKey,user){
 const dashboard=await buildCommissionDashboard(monthKey,{includeSourceRows:true});
 const personal=buildUserCommercialArea(dashboard,user);
 if(!personal.isOwner) personal.settlement=settlements.calculate(personal,dashboard.movementRows.filter(r=>r.person_email===settlements.email(user)));
 return personal;
}

module.exports = {
  DEFAULT_CONFIG,
  normalizeConfig,
  getCommissionConfig,
  saveCommissionConfig,
  saveDefaultCommissionConfig,
  lockCommissionMonth,
  buildCommissionDashboard,
  getCommissionPersonDetail,
  getMyCommercialArea,
  buildUserCommercialArea,
  _test: {
    hasCommissionAgendaSignals,
    buildLiveAgendaCountMap,
    qualifiesForSettingTransaction,
    enrichComprobanteOrigins,
    extractWebinarSetters,
    buildTransactionDetails,
    computeClubNetBreakdown,
    buildMarketingAreaSummary,
    buildWebinarNahuelSummary,
    buildWebinarReceiptViews,
    buildWebinarDocSales,
    buildAreaCommissionData,
    buildMarketingCloserPersonalArea,
    buildPersonalCommercialArea,
    buildPersonalClubMonthly
  }
};
