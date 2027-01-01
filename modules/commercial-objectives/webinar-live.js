// Live outcomes for the approved Webinar 2 cohort. Never mutates the historical
// document (also used by commissions), CRM records, or the monthly reports.
const axios = require('axios');
const { appointmentTimestamp } = require('../ghl/appointment-time');
const { TEAM } = require('./model');
const webinarDoc = require('./webinar-doc');
const { webinarCampaign } = require('../metricasv2/services/webinar-setter.service');
const WEBINAR = 'webinar-2';
const START = '2026-11-25T00:00:00-03:00';
const END = '2027-01-26T00:00:00-03:00';
const CALENDARS = ['xhVDwXPo3B77U7W7SZpp', 'egVtctKGs2cC84i9YMdA', 'YHiIO5Sn6d5JkuuG0nUx'];
const FIELDS = {
  product: 'juv4dioQEEaOOELKtWdU', amount: 'kMzuJpveYuiznKkdl5Bj', call: 'pXk0E9gdUgDw59mlya3i',
  closer: 'hgiVBs5KbItLUZ9Sb9yE', setter: 'PQIpRbK785ogfxQCb1yI',
  origin: '7hvQNlK6e3JGPiW1JaJ4', firstOrigin: 'RiQFFRZIKDl3m282TAiC', lastOrigin: '4ztqffaiHCHNrPADkxvO'
};
const CLOSERS = {
  JbSkrxtUBLrKst8jFXSY: 'Patricia Conti', b4szcSZVa2zNRkx1rTB2: 'Mauro Gaitan',
  frEN6iKQRyUT96jM4uvw: 'Carlos Tu', G5OKD1JQ25SWgQ7LHVGn: 'Claudio Nicolini', '7YHYaj99YIpxO57MMp9e': 'Walter Alegre',
  AlC0z8zwdCBWwj87uuUw: 'Carola Damato', JfNbRWZq1Wn6DfYOYbYF: 'Ignacio Joaquín Irusta'
};
const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
const day = value => { const time = appointmentTimestamp(value); return Number.isFinite(time) ? localDay.format(time) : ''; };
const unavailable = () => Object.assign(new Error('No se pudieron actualizar los datos del Webinar 2 en GoHighLevel. Volvé a intentar.'), { statusCode: 503 });
const field = (contact, key) => contact?.customFields?.find(item => item.id === FIELDS[key])?.value;
const name = (...values) => values.map(value => TEAM.find(person => normalize(person) === normalize(value).replace(/ vie$/, '')) || CLOSERS[value]).find(Boolean) || 'Sin asignar';
const text = value => Array.isArray(value) ? value.map(v => String(v ?? '').trim()).filter(Boolean).join(', ') : String(value ?? '').trim();
const campaign = value => webinarCampaign(text(value)) === '2026-11-26';
function explicitWebinar2(contact) {
  const current = text(field(contact, 'origin'));
  const last = text(field(contact, 'lastOrigin'));
  const first = text(field(contact, 'firstOrigin'));
  // A generic Webinar source can be qualified by its explicit first source;
  // a newer explicit Evergreen/other launch source must not be overwritten.
  const generic = value => !value || /^(webinar|lanzamiento)$/i.test(value.trim());
  if ([current, last].some(value => !generic(value) && !campaign(value))) return false;
  return [current, last, first].some(campaign);
}
function products(value) {
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try { value = JSON.parse(value); } catch { /* Keep a plain product label. */ }
  }
  return [...new Set((Array.isArray(value) ? value : text(value).split(',')).map(text).filter(Boolean))];
}
function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 && value <= 1e12 ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  let input = value.trim().replace(/USD|US\$|\$/gi, '').replace(/\s/g, '');
  if (!/^\d+(?:[.,]\d+)*$/.test(input)) return null;
  const dot = input.lastIndexOf('.'), comma = input.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    const decimal = dot > comma ? '.' : ',';
    const separator = decimal === '.' ? ',' : '.';
    const [integer, fraction, ...rest] = input.split(decimal);
    if (rest.length || !/^\d{1,2}$/.test(fraction) || !/^\d{1,3}(?:[.,]\d{3})+$/.test(integer)) return null;
    input = integer.split(separator).join('') + '.' + fraction;
  } else if (dot >= 0 || comma >= 0) {
    const parts = input.split(dot >= 0 ? '.' : ',');
    if (parts.length === 2 && parts[1].length <= 2) input = parts.join('.');
    else if (parts[0].length <= 3 && parts.slice(1).every(part => part.length === 3)) input = parts.join('');
    else return null;
  }
  const number = Number(input);
  return Number.isFinite(number) && number >= 0 && number <= 1e12 ? number : null;
}
function eventRows(events) {
  const found = new Map();
  for (const event of events) {
    if (!CALENDARS.includes(event.calendarId) || !event.id || !event.contactId) continue;
    const starts = appointmentTimestamp(event.startTime), ends = appointmentTimestamp(event.endTime);
    if (!Number.isFinite(starts) || starts < Date.parse(START) || starts >= Date.parse(END)) continue;
    found.set(event.id, {
      ...event, starts, eligible: !event.deleted && ['confirmed', 'showed', 'completed', 'noshow', 'no_show'].includes(normalize(event.appointmentStatus)),
      starts_at: new Date(starts).toISOString(), duration: Number.isFinite(ends) && ends > starts ? (ends - starts) / 60000 : null
    });
  }
  return [...found.values()].sort((a, b) => a.starts - b.starts || String(a.id).localeCompare(String(b.id)));
}
function callOutcome(contact, event, starts, now) {
  const status = normalize(field(contact, 'call'));
  const statuses = { efectuada: ['Efectuada', 'Efectuada'], 'no show': ['No show', 'No show'], noshow: ['No show', 'No show'], no_show: ['No show', 'No show'],
    cancelado: ['Cancelado', 'Cancelada'], cancelada: ['Cancelado', 'Cancelada'], 'sin resultado': ['Pendiente', 'Sin resultado'] };
  if (statuses[status]) return statuses[status];
  if (status === 'pendiente') return ['Pendiente', Number.isFinite(starts) && starts < now ? 'Sin resultado' : 'Pendiente'];
  const booked = event?.deleted ? 'cancelled' : normalize(event?.appointmentStatus);
  if (['showed', 'completed'].includes(booked)) return ['Efectuada', 'Efectuada'];
  if (['noshow', 'no_show'].includes(booked)) return ['No show', 'No show'];
  if (['cancelled', 'canceled'].includes(booked)) return ['Cancelado', 'Cancelada'];
  return ['Pendiente', Number.isFinite(starts) && starts < now ? 'Sin resultado' : 'Pendiente'];
}
function project({ baseline = webinarDoc.doc, events, contacts, verifiedAt }) {
  const current = new Map(contacts.map(contact => [contact.id, contact]));
  const bookings = eventRows(events), historical = new Set(baseline.rows.map(row => row.ghlid));
  const byContact = new Map();
  for (const booking of bookings) {
    const group = byContact.get(booking.contactId) || []; group.push(booking); byContact.set(booking.contactId, group);
  }
  const cohort = baseline.rows.map(row => ({ baseline: row, id: row.ghlid }));
  for (const [id, group] of byContact) {
    const primary = group.find(event => event.eligible);
    if (!historical.has(id) && primary && explicitWebinar2(current.get(id))) cohort.push({ id, primary });
  }
  const agendas = [], sales = [];
  let club = 0, missingAmounts = 0;
  for (const member of cohort) {
    const contact = current.get(member.id);
    if (!contact || !Array.isArray(contact.customFields)) throw unavailable();
    const previous = member.baseline, group = byContact.get(member.id) || [];
    const originalTime = previous ? appointmentTimestamp(previous.inicio) : member.primary.starts;
    const sameDay = previous ? group.filter(event => day(event.startTime) === day(previous.inicio)) : [];
    const appointment = member.primary || group.find(event => event.starts === originalTime) || (sameDay.length === 1 ? sameDay[0] : null);
    const startsAt = previous?.inicio || appointment.starts_at;
    const person = previous?.nombre || [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim() || contact.contactName || contact.name || 'Sin nombre';
    const closer = name(field(contact, 'closer'), previous?.closer, CLOSERS[appointment?.assignedUserId]);
    const [call, result] = callOutcome(contact, appointment, originalTime, Date.parse(verifiedAt));
    const purchased = products(field(contact, 'product'));
    const onlyClub = purchased.length > 0 && purchased.every(product => /^club(?: del costo)?$/i.test(product));
    const attribution = previous ? 'Cohorte validada del Webinar 2; resultados actualizados desde GoHighLevel.' : 'Cita comercial con atribución explícita al Webinar 26/11 en GoHighLevel.';
    agendas.push({
      id: member.id, ghlid: member.id, nombre: person, origen: 'Webinar', webinar_id: WEBINAR,
      closer, setter: text(field(contact, 'setter')) || previous?.setter || '',
      fecha_agenda: day(startsAt), fecha_llamada: day(startsAt), starts_at: startsAt,
      duration_minutes: previous?.duracion ?? appointment?.duration ?? null,
      aplica: 'Aplica', agendo: 'Agendo', llamada_meg: call, call_result: result, attribution_note: attribution,
      otras_reservas: previous ? (previous.otras_reservas || []).map(label => ({ label })) : group.filter(event => event.id !== appointment.id).map(event => ({
        starts_at: event.starts_at, fecha_llamada: day(event.starts_at), duration_minutes: event.duration,
        closer: name(CLOSERS[event.assignedUserId]), llamada_meg: callOutcome({ customFields: [] }, event, event.starts, Date.parse(verifiedAt))[0]
      }))
    });
    if (purchased.length) {
      const amount = onlyClub ? 0 : parseAmount(field(contact, 'amount'));
      if (onlyClub) club++;
      if (amount === null) missingAmounts++;
      sales.push({
        id: member.id, ghlid: member.id, cliente_format: person, origen: 'Webinar', responsable_venta: closer,
        fecha_de_agendamiento: startsAt, f_venta: null, producto_format: onlyClub ? 'Club' : purchased.join(', '), facturacion: amount ?? 0,
        attribution_note: onlyClub ? 'Club: sin importe en este informe. La fecha de compra no está registrada y puede ser anterior al webinar.'
          : amount === null ? 'Monto final no cargado en GHL; no suma facturación.' : 'Producto Adquirido y Monto final actuales de GoHighLevel (USD).'
      });
    }
  }
  return {
    agendas, sales, crmAvailable: true, bookingTotals: null, docTotals: null,
    liveTotals: { source: 'GoHighLevel', verifiedAt, baselineCutoff: baseline.corte, baselinePeople: baseline.rows.length,
      newPeople: cohort.length - baseline.rows.length, people: cohort.length, sold: sales.length, club, missingAmounts,
      criteria: 'Se conserva la cohorte validada del 30/11 y se incorporan personas con cita comercial desde el 25/11/2026 y anterior al 26/01/2027, con atribución explícita al Webinar 26/11. Una fila por persona; resultados y Producto Adquirido actuales de GoHighLevel. Club suma ventas sin importe.' }
  };
}
function createReader({ client, baseline = webinarDoc.doc, now = Date.now, locationId } = {}) {
  let cached, pending;
  async function load() {
    try {
      const location = locationId || process.env.GHL_LOCATION_ID || 'WU2z8kl23Dr3IyBW1hv5';
      if (!client && !process.env.GHL_API_KEY) throw unavailable();
      const connection = client || axios.create({ baseURL: process.env.GHL_API_BASE || 'https://services.leadconnectorhq.com',
        headers: { Authorization: `Bearer ${process.env.GHL_API_KEY}`, Version: '2021-07-28', Accept: 'application/json' }, timeout: 15000 });
      const responses = await Promise.all(CALENDARS.map(calendarId => connection.get('/calendars/events', { params: {
        calendarId, locationId: location, startTime: Date.parse(START), endTime: Date.parse(END)
      } })));
      if (responses.some(response => !Array.isArray(response.data?.events))) throw unavailable();
      const events = responses.flatMap(response => response.data.events);
      const ids = [...new Set([...baseline.rows.map(row => row.ghlid), ...eventRows(events).filter(event => event.eligible).map(event => event.contactId)])];
      const contacts = [];
      for (let offset = 0; offset < ids.length; offset += 100) {
        const requested = ids.slice(offset, offset + 100);
        const { data } = await connection.post('/contacts/search', { locationId: location, page: 1, pageLimit: 100,
          filters: [{ group: 'OR', filters: requested.map(id => ({ field: 'id', operator: 'eq', value: id })) }] });
        if (!Array.isArray(data?.contacts) || data.contacts.length !== requested.length || new Set(data.contacts.map(contact => contact.id)).size !== requested.length
          || data.contacts.some(contact => !requested.includes(contact.id) || !Array.isArray(contact.customFields))) throw unavailable();
        contacts.push(...data.contacts);
      }
      return project({ baseline, events, contacts, verifiedAt: new Date(now()).toISOString() });
    } catch { throw unavailable(); }
  }
  async function getSnapshot({ refresh = false } = {}) {
    if (!pending && !refresh && cached && now() - cached.at < 30000) return structuredClone(cached.snapshot);
    if (!pending) pending = load().then(snapshot => { cached = { snapshot, at: now() }; return snapshot; })
      .catch(error => { cached = null; throw error; }).finally(() => { pending = null; });
    return structuredClone(await pending);
  }
  return { getSnapshot };
}
const reader = createReader();
module.exports = { getSnapshot: options => reader.getSnapshot(options), createReader, project, explicitWebinar2, parseAmount, FIELDS, CALENDARS, START, END };
