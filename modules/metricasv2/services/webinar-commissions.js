const { effectiveSetter, isNahuel, webinarCampaign } = require('./webinar-setter.service');
const key = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const setterAliases = new Map([
  ['maria soliz', 'María Eugenia Soliz'],
  ['maria eugenia solis', 'María Eugenia Soliz'],
  ['maria eugenia soliz', 'María Eugenia Soliz'],
  ['ignacio irusta', 'Ignacio Joaquín Irusta'],
  ['ignacio joaquin irusta', 'Ignacio Joaquín Irusta']
]);
const webinarSetterName = name => setterAliases.get(key(name)) || name;

function hasRecordedWebinarOrigin(row) {
  return Boolean(row && [row.receiptOrigin ?? row.origen_actual, row.receiptFirstOrigin ?? row.primer_origen]
    .some(origin => /webinar/i.test(String(origin || ''))));
}

function webinarReceiptCredit(row) {
  if (!row) return null;
  const origins = [row.origen_actual, row.primer_origen];
  const hasWebinarOrigin = origins.some(origin => /webinar/i.test(String(origin || '')));
  const recordedOrigins = [row.receiptOrigin ?? row.origen_actual, row.receiptFirstOrigin ?? row.primer_origen];
  const recordedWebinar = hasRecordedWebinarOrigin(row);
  const originCampaign = recordedOrigins.map(webinarCampaign).find(Boolean) || origins.map(webinarCampaign).find(Boolean);
  const names = row.webinarSetters || [];
  if (!hasWebinarOrigin && !names.length) return null;

  const contact = row.webinarContact;
  const campaign = row.webinarBookingCampaign || originCampaign
    || (contact?.campaigns.length === 1 ? contact.campaigns[0] : 'undated');
  const receiptSetter = row.receiptSetter ?? row.setter;

  let candidates = names;
  if (contact && campaign !== 'undated') {
    // The undated field is shared with the current launch. The dated field
    // preserves October's assignment when the lead participated again.
    candidates = contact.dated[campaign]?.length ? contact.dated[campaign] : (
      campaign === '2026-10-28' && contact.campaigns.includes('2026-11-26') ? [] : contact.general
    );
  }
  const setter = effectiveSetter({
    webinarSetters: candidates.map(webinarSetterName),
    setter: candidates.length || !hasWebinarOrigin ? '' : webinarSetterName(receiptSetter)
  });
  return { campaign, setter, conflict: candidates.length > 0 && !setter, recordedWebinar };
}

function webinarTransactionCredit(row, relatedSale) {
  const saleCredit = webinarReceiptCredit(relatedSale);
  const own = webinarReceiptCredit(row);
  if (!saleCredit) return own;
  // A collection uses the linked sale's campaign and available setter evidence.
  // Use a campaign on the collection only if the sale has none.
  return {
    ...saleCredit,
    campaign: saleCredit.campaign === 'undated' && !saleCredit.conflict ? (own?.campaign || 'undated') : saleCredit.campaign,
    recordedWebinar: saleCredit.recordedWebinar || Boolean(own?.recordedWebinar)
  };
}

function canMatchNovemberBooking(row) {
  return key(row.tipo) === 'venta'
    && key(row.receiptOrigin ?? row.origen_actual) === 'webinar'
    && webinarCampaign(row.receiptFirstOrigin ?? row.primer_origen) !== '2026-11-26'
    && row.webinarContact?.campaigns.includes('2026-11-26')
    && row.f_venta_only >= '2026-11-26'
    && Boolean(row.ghlid);
}

function withVerifiedNovemberBookings(rows, bookings) {
  const attended = new Set(bookings
    .filter(row => row.llamada_meg === 'Efectuada' && row.ghlid && row.fecha_llamada)
    .map(row => `${key(row.ghlid)}|${row.fecha_llamada}`));
  return rows.map(row => canMatchNovemberBooking(row) && attended.has(`${key(row.ghlid)}|${row.f_venta_only}`)
    ? { ...row, webinarBookingCampaign: '2026-11-26' }
    : row);
}

function webinarSoldAgendaCounts(rows) {
  const counts = new Map(), seen = new Set();
  for (const row of rows) {
    const credit = row.webinarCredit ?? webinarReceiptCredit(row);
    const person = credit?.setter;
    if (!person || isNahuel(person)) continue;
    if (key(row.tipo) !== 'venta' || key(row.producto_format).includes('club')) continue;
    if (!counts.has(key(person))) counts.set(key(person), { person, agendas: 0 });
    const id = `${key(person)}:${row.ghlid || row.cliente || row.id}`;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    counts.get(key(person)).agendas++;
  }
  return counts;
}
function webinarPct(agendas) { return agendas <= 11 ? 0.03 : 0.035; }
const WEBINAR_CLUB_SETTER_PCT = 0.15;
function buildWebinarSummary(details) {
  const people = new Map();
  for (const detail of details.filter(row => row.sector === 'webinar')) {
    const personKey = key(detail.person);
    if (!people.has(personKey)) people.set(personKey, { person: detail.person, agendas: detail.counters.agendas });
    const person = people.get(personKey);
    person.cashArs = (person.cashArs || 0) + detail.baseAmount;
    person.commissionAmount = (person.commissionAmount || 0) + detail.commissionAmount;
    person.transactions = (person.transactions || 0) + 1;
    person.pending = person.pending || detail.pendingCommission;
  }
  return [...people.values()].map(person => ({ cashArs: 0, commissionAmount: 0, transactions: 0, ...person, pct: webinarPct(person.agendas) })).sort((a,b) => a.person.localeCompare(b.person,'es'));
}
module.exports = { hasRecordedWebinarOrigin, webinarReceiptCredit, webinarTransactionCredit, canMatchNovemberBooking, withVerifiedNovemberBookings, webinarSoldAgendaCounts, webinarPct, buildWebinarSummary, WEBINAR_CLUB_SETTER_PCT };
