const csmContactSummary = require('../modules/csm/contact-summary');
const {fetchContactMaterials,productsForContact,contractLabel,isDebtor,isApurar} = require('../modules/csm/contact-materials');
const {buildJourney} = require('../modules/csm/program-journey');
const {listContactReceipts,totals,cashWithoutIva,receivedCashArs,receivedCashUsd,openingBalance}=require('../modules/metricasv2/services/comprobantes-contacto.service');
const axios = require('axios');
const pagosPendientes = require('../modules/pagos-pendientes/model');
const {searchContacts}=require('../modules/csm/contact-search');
const NodeCache = require('node-cache');

const responseCache = new NodeCache({
  stdTTL: 600,
  checkperiod: 60,
  useClones: false
});

const inFlightRequests = new Map();

function getSupabaseConfig() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    const error = new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    error.statusCode = 500;
    throw error;
  }

  return { supabaseUrl, supabaseKey };
}

function buildHeaders() {
  const { supabaseKey } = getSupabaseConfig();
  return {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`
  };
}

function normalizeAmount(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return value;

  const normalized = String(value).replace(/,/g, '').trim();
  if (!normalized) return null;

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : value;
}

function getCacheKey(ghlId) {
  return `contact-status:${ghlId}`;
}

function mapLead(row, ghlId) {
  return {
    pageId: row.id || null,
    ghlId,
    estado: row.etapa || 'Sin estado',
    nombre: row.nombre || 'Sin nombre',
    email: row.mail || '',
    telefono: row.telefono || '',
    setter: row.setter || '',
    closer: row.closer || '',
    facturacionTotal: normalizeAmount(row.facturacion_total),
    cashCollectedTotal: normalizeAmount(row.cash_collected_total)
  };
}

function getRowScore(row) {
  let score = row.extra?.ghl_receipts_managed ? 10 : 0;
  if (row.facturacion_total !== null && row.facturacion_total !== undefined) score += 2;
  if (row.cash_collected_total !== null && row.cash_collected_total !== undefined) score += 2;
  if (row.etapa && row.etapa !== 'Sin agenda') score += 1;
  return score;
}

async function fetchContactByGhlId(ghlId) {
  const { supabaseUrl } = getSupabaseConfig();

  const [leadRows, csmResponse, diagnosticResponse, materials] = await Promise.all([
    (async () => {
      const result=[];
      for(let offset=0;;offset+=500){
        const {data}=await axios.get(`${supabaseUrl}/rest/v1/leads_raw`, {
          headers:buildHeaders(), timeout:30000,
          params:{select:'id,ghlid,nombre,mail,telefono,etapa,facturacion_total,cash_collected_total,setter,closer,extra',ghlid:`eq.${ghlId}`,order:'id.asc',limit:500,offset}
        });
        result.push(...data);if(data.length<500)return result;
      }
    })(),
    axios.get(`${supabaseUrl}/rest/v1/csm`, {
      headers: buildHeaders(),
      params: {
        select: ['id','crm_2_0','nombre','mail','telefono','ghlid','ultimo_producto_adquirido','closer','f_costos_2','costos_2',...csmContactSummary.fields].join(','),
        ghlid: `eq.${ghlId}`,
        order: 'updated_at.desc',
        limit: 5
      }
    }),
    axios.get(`${supabaseUrl}/rest/v1/csm_diagnosticos`, {
      headers: buildHeaders(), timeout: 15000,
      params: {select: 'id', client_ghlid: `eq.${ghlId}`, limit: 1}
    }),
    fetchContactMaterials(ghlId)
  ]);

  const rows = leadRows;
  let row = rows
    .slice()
    .sort((a, b) => getRowScore(b) - getRowScore(a))[0] || null;

  const csmRow = (csmResponse.data || [])[0] || null;
  const comprobantesRows = await listContactReceipts(ghlId,[...rows.map(r=>r.id),csmRow?.crm_2_0].filter(Boolean));
  const latestComprobante = comprobantesRows[0] || null;
  if(!row && !csmRow && !latestComprobante)return null;
  if(!row)row={nombre:csmRow?.nombre||latestComprobante?.cliente_format||'Sin nombre',mail:csmRow?.mail||latestComprobante?.mail,telefono:csmRow?.telefono||latestComprobante?.telefono,closer:csmRow?.closer,etapa:csmRow?'Cliente CSM':'Con comprobantes'};

  const contact = mapLead(row, ghlId);
  contact.portalUrl = `/portal-cliente/${encodeURIComponent(ghlId)}`;
  const historicalOpeningBalance=openingBalance(row.extra);
  const receiptTotals=totals(comprobantesRows,historicalOpeningBalance);
  contact.historicalOpeningBalance=historicalOpeningBalance;
  contact.comprobantes=comprobantesRows.map(r=>({...r,cash_without_iva_usd:cashWithoutIva(r),received_cash_ars:receivedCashArs(r),received_cash_usd:receivedCashUsd(r)}));
  contact.receiptTotals=receiptTotals;
  const pago = pagosPendientes.evaluate(comprobantesRows, historicalOpeningBalance);
  contact.seguimientoPago = null;
  if (pago?.pending) {
    // Si el seguimiento no se puede leer, la ficha carga igual.
    const saved = await axios.get(`${supabaseUrl}/rest/v1/pagos_pendientes_seguimiento`, {
      headers: buildHeaders(), timeout: 10000, params: {select: '*', ghlid: `eq.${ghlId}`, limit: 1}
    }).then(r => r.data?.[0] || null, () => undefined);
    contact.seguimientoPago = {saldo: pago.saldo, dias: pago.days, disponible: saved !== undefined,
      ...pagosPendientes.followupFor(saved, pago.lastReceiptId)};
  }
  contact.facturacionTotal=receiptTotals.facturacion;
  contact.cashCollectedTotal=receiptTotals.cobrado;
  contact.diagnosticUrl = diagnosticResponse.data?.length ? `/diagnostico/?ghl_id=${encodeURIComponent(ghlId)}&vista=rumbo` : null;
  contact.csmProgress = csmContactSummary.progress(csmRow);
  contact.csmMaterials = materials;
  const sinMora = pagosPendientes.hidesDebtLabels(comprobantesRows, historicalOpeningBalance);
  contact.deudor = !sinMora && isDebtor(materials.fields);
  contact.apurar = !sinMora && !contact.deudor && isApurar(materials.fields);
  contact.products = productsForContact(csmRow, materials.fields, comprobantesRows);
  // Same journey as the client portal: Costos Rentables (4 sessions), MEG (7) or the upgrade (8),
  // so each appointment lands on its own card instead of the MEG-only layout.
  const journey = csmRow ? buildJourney(csmRow, materials.appointments, contact.products) : null;
  if (journey) {
    // Onboarding is not one of the program sessions, but the team still follows it on this page.
    const onboarding = (contact.csmProgress?.sessions || []).find(s => s.label === 'Onboarding');
    const sessions = journey.sessions.filter(s => s.key !== 'history:Onboarding');
    if (onboarding?.date || journey.appointments.some(a => a.sessionKey === 'history:Onboarding')) sessions.unshift({...onboarding, key: 'history:Onboarding', label: 'Onboarding', owner: '', program: ''});
    contact.csmProgress = {...contact.csmProgress, sessions, program: journey.program, sessionTotal: journey.total};
    contact.csmMaterials = {...materials, appointments: journey.appointments};
  }
  const dateValue = value => csmContactSummary.dateLabel(value) || 'Sin fecha registrada';
  const programDetails = [
    {label:'Pausa',value:materials.fields.pause || csmRow?.pausa || 'Sin pausa registrada'},
    {label:'Fecha de pausa',value:'Sin fecha registrada'},
    {label:'Días de pausa',value:'No calculable: faltan fechas de inicio y reanudación'},
    {label:'Fecha final del programa',value:dateValue(materials.fields.programEnd || csmRow?.fecha_final)},
    {label:'Fecha final de renovación',value:dateValue(materials.fields.renewalEnd || csmRow?.fecha_final_renovacion)},
    {label:'Meses de soporte',value:materials.fields.support || 'Sin dato'}
  ];
  contact.areas = {
    comercial: [
      { label: 'Productos adquiridos', value: contact.products.join(' · ') || 'Sin dato' },
      { label: 'Etapa', value: row.etapa || 'Sin dato' },
      { label: 'Setter', value: row.setter || 'Sin dato' },
      { label: 'Closer', value: row.closer || csmRow?.closer || 'Sin dato' }
    ],
    csm: [...csmContactSummary.summary(csmRow),...programDetails],
    administracion: [
      {label:'Tipo de contrato',value:contractLabel(materials.fields.contractType, comprobantesRows)},
      { label: 'Facturación total', value: receiptTotals.facturacion, type: 'amount' },
      { label: 'Cobrado conciliado sin IVA', value: receiptTotals.cobrado, type: 'amount' },
      { label: 'Último comprobante', value: latestComprobante ? `${latestComprobante.tipo || 'Sin tipo'} · ${latestComprobante.medios_de_pago_format || latestComprobante.estado || latestComprobante.producto_format || 'Sin dato'}` : 'Sin dato' }
    ]
  };

  return contact;
}

async function getContactStatus(req, res, next) {
  try {
    const ghlId = String(req.params.ghlId || req.query.ghlId || '').trim();
    const acceptsHtml = String(req.headers.accept || '').includes('text/html');

    if (!ghlId) {
      return res.status(400).json({
        ok: false,
        message: 'Falta ghlId'
      });
    }

    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(ghlId))return res.status(400).json({ok:false,message:'GHL ID inválido'});

    if (acceptsHtml) {
      return res.redirect(`/contacto-estado/${encodeURIComponent(ghlId)}`);
    }

    const cacheKey = getCacheKey(ghlId);
    let promise = inFlightRequests.get(cacheKey);
    if (!promise) {
      promise = fetchContactByGhlId(ghlId)
        .finally(() => {
          inFlightRequests.delete(cacheKey);
        });
      inFlightRequests.set(cacheKey, promise);
    }

    const contact = await promise;

    if (!contact) {
      return res.status(404).json({
        ok: false,
        message: 'No encontramos un contacto con ese GHL ID'
      });
    }


    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      cached: false,
      source: 'supabase',
      contact
    });
  } catch (error) {
    next(error);
  }
}

async function searchContactStatus(req, res, next) {
  try {
    const { supabaseUrl } = getSupabaseConfig();
    const { query, results } = await searchContacts(req.query.q, { supabaseUrl, headers: buildHeaders() });
    res.set('Cache-Control', 'no-store');
    if (!query) return res.status(400).json({ ok: false, message: 'Escribí al menos 3 letras o números para buscar.' });
    res.json({ ok: true, kind: query.kind, results });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getContactStatus,
  searchContactStatus,
  invalidateCache:()=>responseCache.flushAll(),
  _test:{fetchContactByGhlId}
};
