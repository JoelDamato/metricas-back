const axios = require('axios');
const env = require('../metricasv2/config/env');
const model = require('./model');
const bookings = require('./webinar-bookings');

const COLUMNS = 'id,cliente_format,ghlid,origen,responsable_venta,creado_por,fecha_de_agendamiento,f_acreditacion,producto_format,tipo,estado,rebotar_pago,venta_relacionada,cash_collected_neto,cash_collected';
const normalize = value => String(value || '').trim().toLowerCase();
const quote = value => '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const arDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });

function paymentDay(value) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  // A date without a time already represents a calendar day.
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : arDate.format(date);
}

async function readReceipts(sales, today) {
  const receipts = new Map();
  const tomorrow = new Date(today + 'T12:00:00Z');
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const cutoff = tomorrow.toISOString().slice(0, 10) + 'T00:00:00-03:00';
  async function pages(resource, filters) {
    let offset = 0;
    const rows = [];
    while (true) {
      const { data } = await axios.get(env.supabaseUrl + '/rest/v1/' + resource, {
        headers: { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}` },
        timeout: 15000,
        params: { select: COLUMNS, order: 'id.asc', limit: 1000, offset, ...filters }
      });
      if (!Array.isArray(data) || data.some(row => !row?.id)) {
        throw new Error('La consulta de cobros devolvió datos incompletos.');
      }
      for (const row of data) receipts.set(String(row.id), row);
      rows.push(...data);
      if (data.length < 1000) break;
      offset += data.length;
    }
    return rows;
  }
  const saleIds = [...new Set(sales.map(sale => sale.id).filter(Boolean))];
  // Linked installments may have no launch origin, contact or appointment of their own.
  await Promise.all([
    pages('closer_webinar_receipts', { or: '(origen.ilike.*webinar*,origen.ilike.*lanzamiento*)',
      f_acreditacion: 'lt.' + cutoff }),
    (async () => {
      let ids = saleIds;
      const visited = new Set();
      while (ids.length) {
        const next = new Set();
        for (let i = 0; i < ids.length; i += 50) {
          const batch = ids.slice(i, i + 50);
          batch.forEach(id => visited.add(String(id)));
          const rows = await pages('comprobantes_cash_metricas', {
            venta_relacionada: `in.(${batch.map(quote).join(',')})`
          });
          for (const row of rows) if (!visited.has(String(row.id))) next.add(String(row.id));
        }
        ids = [...next].filter(id => !visited.has(id));
      }
    })()
  ]);
  return [...receipts.values()];
}

function createReceiptReader() {
  let cache;
  const pending = new Map();
  return function read(sales) {
    const today = arDate.format(new Date());
    const key = JSON.stringify([today, sales.map(sale => sale.id).sort()]);
    if (cache?.key === key && Date.now() - cache.at < 30000) return Promise.resolve(cache.rows);
    if (!pending.has(key)) {
      pending.set(key, readReceipts(sales, today).then(rows => {
        cache = { key, rows, at: Date.now() };
        return rows;
      }).finally(() => pending.delete(key)));
    }
    return pending.get(key);
  };
}

function details(receipts, sales, agendas, bookingRows, webinar, now = new Date()) {
  const today = arDate.format(now);
  const bySale = new Map(sales.map(sale => [String(sale.id), sale]));
  const byReceipt = new Map(receipts.map(receipt => [String(receipt.id), receipt]));
  const eventSales = new Set(bookings.scopedSales(sales, agendas, bookingRows, webinar).map(sale => String(sale.id)));
  function linkedSale(receipt) {
    const seen = new Set();
    const contacts = new Set();
    let current = receipt;
    while (current && !seen.has(String(current.id))) {
      seen.add(String(current.id));
      if (current.ghlid) contacts.add(String(current.ghlid));
      const sale = bySale.get(String(current.id));
      if (sale) {
        if (sale.ghlid) contacts.add(String(sale.ghlid));
        return contacts.size <= 1 ? sale : null;
      }
      const related = String(current.venta_relacionada || '').trim();
      current = bySale.get(related) || byReceipt.get(related);
    }
    return null;
  }
  const seen = new Set();
  const result = [];
  for (const receipt of receipts) {
    const id = String(receipt.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const type = normalize(receipt.tipo);
    const day = paymentDay(receipt.f_acreditacion);
    if (!['venta', 'cobranza'].includes(type) || normalize(receipt.estado) !== 'conciliado' ||
        ['true', '1'].includes(normalize(receipt.rebotar_pago)) || !day || day > today) continue;
    const related = String(receipt.venta_relacionada || '').trim();
    const sale = linkedSale(receipt);
    // Never move an explicitly linked payment to another sale of the same contact.
    if ((type === 'venta' || related) && (!sale || !eventSales.has(String(sale.id)))) continue;
    if (!sale && (!/webinar|lanzamiento/i.test(receipt.origen || '') ||
        !bookings.scopedSales([receipt], agendas, bookingRows, webinar).length)) continue;
    const source = sale || receipt;
    const product = source.producto_format || receipt.producto_format || '';
    if (/club/i.test(product) || /club/i.test(receipt.producto_format || '')) continue;
    const closer = model.closerName(String(source.responsable_venta || '').trim() || source.creado_por);
    if (!closer) continue;
    const amount = Number(receipt.cash_collected_neto ?? receipt.cash_collected ?? 0);
    if (!Number.isFinite(amount)) throw new Error('Un cobro no tiene un importe válido.');
    if (amount === 0) continue;
    result.push({
      id: receipt.id, name: source.cliente_format || receipt.cliente_format || 'Sin nombre',
      closer, ghlid: source.ghlid || receipt.ghlid || null,
      agenda: source.fecha_de_agendamiento, date: day,
      product: product || '—', amount,
      status: type === 'venta' ? 'Venta' : 'Cobranza',
      attribution: sale && type === 'cobranza' ? 'Cuota atribuida al lanzamiento y closer de su venta vinculada.' : null
    });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
}

function addSummary(result, receipts) {
  result.actual.cashCollected = receipts === null ? null : 0;
  const closers = new Map(result.closers.map(row => {
    row.cashCollected = receipts === null ? null : 0;
    return [row.closer, row];
  }));
  if (receipts === null) return;
  for (const receipt of receipts) {
    if (!closers.has(receipt.closer)) {
      closers.set(receipt.closer, { ...model.aggregate([{
        closer: receipt.closer, total_aplica: 0, total_efectuadas: 0,
        total_ventas: 0, facturacion_f_agenda: 0
      }]).closers[0], cashCollected: 0 });
    }
    const row = closers.get(receipt.closer);
    row.cashCollected += receipt.amount;
    result.actual.cashCollected += receipt.amount;
  }
  result.actual.cashCollected = roundTotal(result.actual.cashCollected);
  for (const row of closers.values()) row.cashCollected = roundTotal(row.cashCollected);
  result.closers = [...closers.values()].sort((a, b) => a.closer.localeCompare(b.closer, 'es'));
}

// Net receipts retain database precision; round only after summing them.
const roundTotal = amount => Math.round((amount + Number.EPSILON) * 100) / 100;
module.exports = { createReceiptReader, details, addSummary, roundTotal };
