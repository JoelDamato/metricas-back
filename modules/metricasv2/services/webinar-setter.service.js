const axios = require('axios');
const env = require('../config/env');
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const isNahuel = name => ['nahuel iasci', 'nahuel', 'nahue'].includes(normalize(name));
function webinarCampaign(value) {
  const label = normalize(value);
  if (!label.includes('webinar')) return '';
  const iso = /(?:^|[^\d])(\d{4})-(10|11)-(26|28)(?!\d)/.exec(label);
  const local = /(?:^|[^\d])(26|28)[ /-](10|11)(?:[ /-](\d{4}|\d{2}))?(?!\d)/.exec(label);
  if (!iso && !local) return '';
  const [year, month, day] = iso ? iso.slice(1) : [local[3] || '2026', local[2], local[1]];
  if (year !== '2026' && year !== '26') return '';
  if (day === '28' && month === '10') return '2026-10-28';
  if (day === '26' && month === '11') return '2026-11-26';
  return '';
}
function extractWebinarContact(fields = {}) {
  const general = [], dated = {}, campaigns = new Set(), names = new Set();
  for (const [key, field] of Object.entries(fields || {})) {
    const label = normalize(field?.label || key);
    const campaign = webinarCampaign(label);
    if (campaign && field?.value && /(?:^|[ -])comunidad$/.test(label)) campaigns.add(campaign);
    if (!label.includes('webinar') || !/setter|setting/.test(label) || /turno|whatsapp|asesor|telefono/.test(label)) continue;
    const setters = campaign ? (dated[campaign] ||= []) : general;
    for (const name of Array.isArray(field?.value) ? field.value : [field?.value]) {
      if (typeof name !== 'string' || !name.trim()) continue;
      setters.push(name.trim());
      names.add(name.trim());
      if (campaign) campaigns.add(campaign);
    }
  }
  return { general, dated, campaigns: [...campaigns], names: [...names] };
}
function extractWebinarSetters(fields = {}) {
  return extractWebinarContact(fields).names;
}
function effectiveSetter(row) {
  const names = row.webinarSetters || [];
  if (!names.length) return row.setter || '';
  if (names.every(isNahuel)) return 'Nahuel Iasci';
  // Conflicting webinar assignments must never fall back to an old setter.
  const unique = [...new Map(names.map(name => [normalize(name), name])).values()];
  return unique.length === 1 ? unique[0] : '';
}
const belongsToOtherWebinarSetter = row => row.webinarSetters?.length > 0 && !row.webinarSetters.every(isNahuel);
// Club has its own seller and commission. A webinar assignment on the contact
// must not hide a Club sale explicitly recorded with Nahuel as its seller.
const isNahuelClubSale = row => normalize(row.tipo) === 'venta'
  && ['club', 'club del costo'].includes(normalize(row.producto_format))
  && isNahuel(Object.hasOwn(row, 'responsable_venta_db') ? row.responsable_venta_db : row.responsable_venta);
async function retryRead(read) {
  try { return await read(); } catch (error) {
    if (!/ECONNRESET|ETIMEDOUT|ECONNABORTED|socket hang up|timeout/i.test(`${error.code || ''} ${error.message || ''}`) && ![502,503,504].includes(error.response?.status || error.statusCode)) throw error;
    return read();
  }
}
async function attachWebinarSetters(rows) {
  const ids = [...new Set(rows.map(row => String(row.ghlid || '').trim()).filter(id => /^[a-zA-Z0-9_-]+$/.test(id)))];
  const byId = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const response = await retryRead(() => axios.get(`${env.supabaseUrl}/rest/v1/leads_ghl_contacts`, {
      headers: { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}` },
      params: { select: 'ghlid,fields', ghlid: `in.(${ids.slice(i, i + 200).join(',')})`, limit: 1000 }, timeout: 20000
    }));
    for (const row of response.data || []) byId.set(String(row.ghlid).toLowerCase(), extractWebinarSetters(row.fields));
  }
  return rows.map(row => ({ ...row, webinarSetters: byId.get(String(row.ghlid || '').toLowerCase()) || row.webinarSetters || [] }));
}
async function readWebinarSetter(ghlid) {
  const [row] = await attachWebinarSetters([{ ghlid }]);
  return effectiveSetter(row);
}
module.exports = { readWebinarSetter, extractWebinarSetters, extractWebinarContact, webinarCampaign, effectiveSetter, belongsToOtherWebinarSetter, isNahuelClubSale, attachWebinarSetters, retryRead, isNahuel };
