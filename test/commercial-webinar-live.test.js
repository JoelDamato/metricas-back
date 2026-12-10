const { test } = require('node:test');
const assert = require('node:assert/strict');
const live = require('../modules/commercial-objectives/webinar-live');
const model = require('../modules/commercial-objectives/model');
const { FIELDS, CALENDARS } = live;
const at = Date.parse('2026-12-08T14:00:00-03:00');
const baselineRow = (id, inicio = '2026-11-27T12:00:00-03:00', extra = {}) => ({ ghlid: id, nombre: `Original ${id}`, inicio, duracion: 30, closer: 'Carlos Tu', setter: 'Setter original', otras_reservas: [], llamada: 'Efectuada', venta: 'Vendido', monto: 99999, productos: ['MEG'], ...extra });
const baseline = rows => ({ corte: '2026-11-30T21:30:00-03:00', rows });
const contact = (id, values = {}, extra = {}) => ({ id, firstName: 'Actual', lastName: id, customFields: Object.entries(values).map(([key, value]) => ({ id: FIELDS[key] || key, value })), ...extra });
const event = (id, contactId, extra = {}) => ({ id, contactId, calendarId: CALENDARS[0], startTime: '2026-12-08T10:00:00-03:00', endTime: '2026-12-08T10:30:00-03:00', assignedUserId: 'frEN6iKQRyUT96jM4uvw', appointmentStatus: 'confirmed', ...extra });
const project = (rows, events, contacts) => live.project({ baseline: baseline(rows), events, contacts, verifiedAt: new Date(at).toISOString() });

test('cohorte validada conserva personas, nombres y fechas; suma sólo citas nuevas con atribución explícita sin contradicciones', () => {
  const rows = [baselineRow('old'), baselineRow('future', '2027-01-04T12:00:00-03:00'), baselineRow('vanished')];
  const before = structuredClone(rows);
  const events = [
    event('old-booking', 'old', { startTime: rows[0].inicio, appointmentStatus: 'cancelled', deleted: true }),
    event('new-first', 'new', { appointmentStatus: 'showed' }), event('new-again', 'new', { startTime: '2026-12-09T10:00:00-03:00' }),
    ...['vsl', 'w1', 'conflict', 'generic', 'prior-year'].map(id => event(id, id)),
    event('deleted', 'deleted', { deleted: true }), event('cancelled', 'cancelled', { appointmentStatus: 'cancelled' }),
    event('early', 'early', { startTime: '2026-11-24T23:59:00-03:00' }), event('too-late', 'too-late', { startTime: live.END }),
    event('other-calendar', 'other-calendar', { calendarId: 'csm-calendar' })
  ];
  const contacts = [
    contact('old', { closer: 'PATRICIA CONTI', call: 'Cancelado', product: ['Club'], amount: '999', origin: 'VSL' }),
    contact('future', { product: ['Meg 2.1'] }), contact('vanished', { product: ['Costos Rentables'], amount: 'US$ 1.500,00' }),
    contact('new', { origin: 'Webinar', firstOrigin: 'WEBINAR 26/11', closer: 'Desconocido', product: ['Meg 2.1', 'Club'], amount: 'USD 3,500.00' }),
    contact('vsl', { origin: 'VSL', firstOrigin: 'WEBINAR 26/11' }), contact('w1', { origin: 'Webinar', firstOrigin: 'WEBINAR 28/10' }),
    contact('conflict', { origin: 'WEBINAR 26/11', lastOrigin: 'WEBINAR 28/10' }), contact('generic', { origin: 'Webinar' }),
    contact('prior-year', { origin: 'Webinar', firstOrigin: 'WEBINAR 26/11/2025' }),
    ...['deleted', 'cancelled', 'early', 'too-late', 'other-calendar'].map(id => contact(id, { origin: 'WEBINAR 26/11' }))
  ];
  const result = project(rows, events, contacts);
  assert.deepEqual(rows, before);
  assert.deepEqual(result.agendas.map(r => r.ghlid), ['old', 'future', 'vanished', 'new']);
  assert.equal(result.agendas[0].nombre, 'Original old'); assert.equal(result.agendas[0].starts_at, rows[0].inicio);
  assert.equal(result.agendas[0].closer, 'Patricia Conti'); assert.equal(result.agendas[0].aplica, 'Aplica');
  assert.equal(result.agendas[0].llamada_meg, 'Cancelado'); assert.equal(result.agendas[0].call_result, 'Cancelada');
  assert.equal(result.agendas[1].call_result, 'Pendiente'); assert.equal(result.agendas[2].call_result, 'Sin resultado');
  assert.equal(result.agendas[3].closer, 'Carlos Tu'); assert.equal(result.agendas[3].call_result, 'Efectuada');
  assert.equal(result.agendas[3].otras_reservas.length, 1);
  assert.equal(result.liveTotals.people, 4); assert.equal(result.liveTotals.newPeople, 1);
  assert.equal(result.liveTotals.sold, 4); assert.equal(result.liveTotals.club, 1); assert.equal(result.liveTotals.missingAmounts, 1);
  assert.equal(result.sales.reduce((sum, sale) => sum + sale.facturacion, 0), 5000);
  assert.equal(result.sales.find(s => s.ghlid === 'old').facturacion, 0);
  assert.match(result.sales.find(s => s.ghlid === 'future').attribution_note, /Monto final no cargado/);
  assert.equal(model.funnelDetails(result.agendas, 'lanzamiento', 'agendas').length, result.liveTotals.people);
  assert.equal(model.funnelDetails(result.sales, 'lanzamiento', 'billing').length, result.liveTotals.sold);
  assert.equal(model.leadDetails(result.agendas, 'lanzamiento').find(r => r.ghlid === 'vanished').status, 'Sin resultado');
  assert.equal(model.funnelDetails(result.agendas, 'lanzamiento', 'agendas').find(r => r.ghlid === 'vanished').status, 'Sin resultado');
});

test('prioriza llamada actual, usa calendario sólo de respaldo y distingue pendientes futuras de sin resultado pasado', () => {
  const ids = ['current', 'calendar', 'past-pending', 'future-pending', 'no-show', 'unknown-closer'];
  const rows = ids.map(id => baselineRow(id, id === 'future-pending' ? '2027-01-04T12:00:00-03:00' : '2026-11-27T12:00:00-03:00', id === 'unknown-closer' ? { closer: 'Inexistente' } : {}));
  const events = [event('a', 'current', { startTime: rows[0].inicio, appointmentStatus: 'noshow' }), event('b', 'calendar', { startTime: rows[1].inicio, appointmentStatus: 'showed' })];
  const contacts = [contact('current', { call: 'Efectuada' }), contact('calendar'), contact('past-pending', { call: 'Pendiente' }), contact('future-pending', { call: 'Pendiente' }), contact('no-show', { call: 'No show' }), contact('unknown-closer', { closer: 'Fuera del equipo' })];
  const result = project(rows, events, contacts);
  assert.deepEqual(result.agendas.map(r => r.call_result), ['Efectuada', 'Efectuada', 'Sin resultado', 'Pendiente', 'No show', 'Sin resultado']);
  assert.equal(result.agendas.at(-1).closer, 'Sin asignar');
  assert.equal(result.sales.length, 0, 'Los productos históricos no se reciclan si GHL actual no los informa');
  const comparison = model.launchComparison(result.agendas, result.sales, '2026-12-08');
  assert.deepEqual([comparison.agendas, comparison.calls, comparison.noShow, comparison.pending, comparison.withoutResult], [6, 2, 1, 1, 2]);
});

test('monto final acepta formatos USD y no inventa importes desde otros campos; atribución rechaza otros años', () => {
  for (const value of [3500, '3500', '$3.500', 'USD 3,500.00', 'US$ 3.500,00']) assert.equal(live.parseAmount(value), 3500);
  assert.equal(live.parseAmount('25,50'), 25.5); assert.equal(live.parseAmount('0'), 0);
  for (const value of [null, '', ' ', -1, 'ARS 3500', 'Monto 3500', '3.50.00', Infinity, '1e4']) assert.equal(live.parseAmount(value), null);
  for (const source of ['WEBINAR 26/11', 'Webinar 26/11/2026', 'Webinar 2026-11-26']) assert.equal(live.explicitWebinar2(contact('a', { origin: 'Webinar', firstOrigin: source })), true);
  for (const source of ['Webinar 26/11/2025', 'Webinar 2025-11-26', 'Webinar 28/10', 'Webinar 26/11/2027']) assert.equal(live.explicitWebinar2(contact('a', { origin: 'Webinar', firstOrigin: source })), false);
});

function mockClient({ rows, contacts, events = [] }) {
  const calls = []; let failure = false, partial = false;
  return { calls, setFailure: value => { failure = value; }, setPartial: value => { partial = value; }, contacts,
    client: {
      async get(path, options) { calls.push({ method: 'GET', path, options }); if (failure) throw Error('secret upstream credential'); return { data: { events: events.filter(event => event.calendarId === options.params.calendarId) } }; },
      async post(path, body) { calls.push({ method: 'POST', path, body }); const ids = body.filters[0].filters.map(f => f.value); const result = ids.map(id => contacts.find(contact => contact.id === id)).filter(Boolean); return { data: { contacts: partial ? result.slice(1) : result } }; }
    }, baseline: baseline(rows) };
}

test('lectura en lote: caché30s, refresh fuerza actualización, consultas simultáneas comparten carga y fallos no se maquillan', async () => {
  const fixture = mockClient({ rows: [baselineRow('old')], contacts: [contact('old', { call: 'Efectuada' })] });
  let now = at;
  const reader = live.createReader({ ...fixture, now: () => now, locationId: 'location-test' });
  const [a, b] = await Promise.all([reader.getSnapshot(), reader.getSnapshot({ refresh: true })]);
  assert.equal(fixture.calls.length, 4); assert.deepEqual(a, b);
  a.agendas[0].nombre = 'Mutado'; assert.notEqual((await reader.getSnapshot()).agendas[0].nombre, 'Mutado');
  fixture.contacts[0] = contact('old', { product: ['Club'] });
  assert.equal((await reader.getSnapshot()).sales.length, 0);
  assert.equal((await reader.getSnapshot({ refresh: true })).sales.length, 1); assert.equal(fixture.calls.length, 8);
  now += 30000; await reader.getSnapshot(); assert.equal(fixture.calls.length, 12);
  fixture.setPartial(true);
  await assert.rejects(reader.getSnapshot({ refresh: true }), error => error.statusCode === 503 && !error.message.includes('secret'));
  const afterFailure = fixture.calls.length;
  await assert.rejects(reader.getSnapshot(), { statusCode: 503 }); assert(fixture.calls.length > afterFailure);
  fixture.setPartial(false); fixture.setFailure(true);
  await assert.rejects(reader.getSnapshot(), error => error.statusCode === 503 && !error.message.includes('credential'));
  fixture.setFailure(false); assert.equal((await reader.getSnapshot()).sales.length, 1);
  for (const call of fixture.calls.filter(c => c.method === 'POST')) {
    assert.equal(call.path, '/contacts/search'); assert.equal(call.body.locationId, 'location-test'); assert.equal(call.body.pageLimit, 100);
    assert.deepEqual(call.body.filters, [{ group: 'OR', filters: [{ field: 'id', operator: 'eq', value: 'old' }] }]);
  }
});

test('más de100 contactos se consulta en lotes completos sin truncar ni repetir personas', async () => {
  const ids = Array.from({ length: 104 }, (_, i) => `person-${i}`);
  const fixture = mockClient({ rows: ids.map(id => baselineRow(id)), contacts: ids.map(id => contact(id)) });
  const reader = live.createReader({ ...fixture, now: () => at });
  const result = await reader.getSnapshot();
  assert.equal(result.agendas.length, 104);
  assert.deepEqual(fixture.calls.filter(c => c.method === 'POST').map(c => c.body.filters[0].filters.length), [100, 4]);
  assert.equal(new Set(result.agendas.map(r => r.ghlid)).size, 104);
});
