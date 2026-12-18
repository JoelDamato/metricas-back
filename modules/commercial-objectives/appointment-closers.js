// Closer de cada agenda = usuario asignado a la cita en GoHighLevel (pedido de Leonardo, SOL-261221-06).
// El campo de texto «Closer» del contacto (leads_raw.closer) queda solo como respaldo cuando no
// se encuentra la cita: se lo marca para que no se confunda con el dato de la cita.
const axios = require('axios');
const { appointmentTimestamp } = require('../ghl/appointment-time');

const CLOSER_USERS = new Map([
  ['JbSkrxtUBLrKst8jFXSY', 'Patricia Conti'],
  ['b4szcSZVa2zNRkx1rTB2', 'Mauro Gaitan'],
  ['frEN6iKQRyUT96jM4uvw', 'Carlos Tu'],
  ['G5OKD1JQ25SWgQ7LHVGn', 'Claudio Nicolini'],
  ['7YHYaj99YIpxO57MMp9e', 'Walter Alegre']
]);
const CACHE_MS = 60_000;
const MAX_PARALLEL = 12;
const DAY_MS = 86_400_000;
const argentineDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
const cache = new Map();

const callDay = row => String(row.fecha_llamada || '').slice(0, 10);
const isCancelled = event => event.deleted || /cancel/i.test(String(event.appointmentStatus || ''));

function client() {
  const key = process.env.GHL_API_KEY;
  if (!key) throw new Error('Falta el acceso de Central a GoHighLevel.');
  return axios.create({
    baseURL: process.env.GHL_API_BASE || 'https://services.leadconnectorhq.com',
    headers: { Authorization: 'Bearer ' + key, Version: '2021-07-28', Accept: 'application/json' },
    timeout: 12000
  });
}

// Tramos de hasta 31 días para no depender del rango máximo que acepta la API.
function ranges(fromDay, toDay) {
  const out = [];
  let start = Date.parse(fromDay + 'T00:00:00-03:00');
  const end = Date.parse(toDay + 'T00:00:00-03:00') + DAY_MS;
  while (start < end) {
    const stop = Math.min(start + 31 * DAY_MS, end);
    out.push([start, stop]);
    start = stop;
  }
  return out;
}

async function fetchEvents(fromDay, toDay) {
  const http = client();
  const locationId = process.env.GHL_LOCATION_ID || 'WU2z8kl23Dr3IyBW1hv5';
  const jobs = [];
  for (const userId of CLOSER_USERS.keys()) {
    for (const [startTime, endTime] of ranges(fromDay, toDay)) jobs.push({ userId, startTime, endTime });
  }
  // De a pocas consultas a la vez: el historial anual son ~65 y GoHighLevel limita por ráfaga.
  const results = [];
  for (let i = 0; i < jobs.length; i += MAX_PARALLEL) {
    const batch = await Promise.all(jobs.slice(i, i + MAX_PARALLEL).map(params =>
      http.get('/calendars/events', { params: { locationId, ...params } }).then(({ data }) => {
        if (!Array.isArray(data?.events)) throw new Error('Respuesta de citas incompleta.');
        return data.events;
      })));
    results.push(...batch.flat());
  }
  return results;
}

// ghlid|día de la cita -> closer. Si el mismo día hay una cita cancelada y otra vigente, manda la vigente.
function indexAppointments(events) {
  const byKey = new Map();
  for (const event of events) {
    const closer = CLOSER_USERS.get(event.assignedUserId);
    const starts = appointmentTimestamp(event.startTime);
    if (!closer || !event.contactId || !Number.isFinite(starts)) continue;
    const key = event.contactId + '|' + argentineDate.format(starts);
    const current = byKey.get(key);
    const candidate = { closer, cancelled: isCancelled(event), starts };
    if (!current || (current.cancelled && !candidate.cancelled) ||
      (current.cancelled === candidate.cancelled && candidate.starts < current.starts)) {
      byKey.set(key, candidate);
    }
  }
  return byKey;
}

async function appointmentIndex(fromDay, toDay) {
  const key = fromDay + '|' + toDay;
  const hit = cache.get(key);
  if (hit && (hit.value || hit.pending) && Date.now() - hit.time < CACHE_MS) return hit.value || hit.pending;
  const pending = fetchEvents(fromDay, toDay).then(indexAppointments);
  cache.set(key, { pending, time: Date.now() });
  try {
    const value = await pending;
    cache.set(key, { value, time: Date.now() });
    return value;
  } catch (error) {
    cache.delete(key);
    throw error;
  }
}

function applyIndex(rows, index) {
  return rows.map(row => {
    const match = row.ghlid && callDay(row) ? index.get(row.ghlid + '|' + callDay(row)) : null;
    if (match) return { ...row, closer: match.closer, closer_campo: row.closer ?? null, closer_origen: 'cita' };
    return { ...row, closer_campo: row.closer ?? null, closer_origen: 'campo' };
  });
}

// Reemplaza el closer de cada agenda por el asignado a la cita de ese día.
// Si GoHighLevel no responde, devuelve las filas como estaban y avisa (appointmentsAvailable=false).
async function withAppointmentClosers(rows) {
  const days = rows.map(callDay).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort();
  if (!days.length) return { rows: applyIndex(rows, new Map()), appointmentsAvailable: true };
  try {
    const index = await appointmentIndex(days[0], days[days.length - 1]);
    return { rows: applyIndex(rows, index), appointmentsAvailable: true };
  } catch {
    return { rows: rows.map(row => ({ ...row, closer_campo: row.closer ?? null, closer_origen: 'campo' })), appointmentsAvailable: false };
  }
}

module.exports = { CLOSER_USERS, withAppointmentClosers, indexAppointments, applyIndex, ranges };
