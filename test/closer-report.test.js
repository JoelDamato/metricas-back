const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const r = require('../modules/commercial-objectives/closer-report');

const base = { from: '2026-12-07', to: '2026-12-15', today: '2026-12-16' };
const lead = (o) => ({ nombre: 'X', closer: 'Carlos Tu', agendo: 'Agendo', llamada_meg: null, fecha_llamada: '2026-12-08', origen: 'Webinar', ghlid: 'g' + Math.random(), ...o });

test('estados: asistió, inasistencia, cancelada, pendiente futura y sin clasificar vencida', () => {
  const leads = [
    lead({ llamada_meg: 'Efectuada' }), lead({ llamada_meg: 'No show' }), lead({ llamada_meg: 'Cancelado' }),
    lead({ fecha_llamada: '2026-12-16' }), lead({ fecha_llamada: '2026-12-09' })
  ];
  const c = r.buildReport({ ...base, to: '2026-12-16', leads, sales: [] }).closers.find(x => x.closer === 'Carlos Tu');
  assert.deepEqual([c.agendas, c.asistieron, c.inasistencias, c.canceladas, c.pendientes, c.sinClasificar], [5, 1, 1, 1, 1, 1]);
});

test('todos los closers aparecen aunque estén en cero y las agendas de prueba no cuentan', () => {
  const rep = r.buildReport({ ...base, leads: [lead({ nombre: 'Prueba Claude 2026-12-04 B', llamada_meg: 'Efectuada' })], sales: [] });
  assert.deepEqual(rep.closers.map(c => c.closer).sort(), [...r.TEAM].sort());
  assert.equal(rep.totals.agendas, 0);
});

test('la agenda se filtra por fecha de llamada, no por fecha de agenda', () => {
  const leads = [lead({ fecha_llamada: '2026-12-20', fecha_agenda: '2026-12-10', llamada_meg: 'Efectuada' }), lead({ fecha_llamada: '2026-12-10', fecha_agenda: '2026-11-01', llamada_meg: 'Efectuada' })];
  assert.equal(r.buildReport({ ...base, leads, sales: [] }).totals.agendas, 1);
});

test('ventas por fecha de venta, con Club dentro del total y marcado aparte', () => {
  const sale = (o) => ({ tipo: 'Venta', producto_format: 'Meg 2.1', facturacion: 1000, f_venta: '2026-12-10T03:00:00+00:00', cliente_format: 'A', info_comprobantes: 'Responsable venta: Mauro Gaitan | x', ...o });
  const rep = r.buildReport({ ...base, leads: [], sales: [sale(), sale({ producto_format: 'Club', facturacion: 23.17 }), sale({ f_venta: '2026-12-16T03:00:00+00:00' })] });
  const m = rep.closers.find(c => c.closer === 'Mauro Gaitan');
  assert.deepEqual([m.ventas, m.ventasClub, m.facturacion, m.facturacionClub], [2, 1, 1023.17, 23.17]);
  assert.equal(m.listaVentas.find(v => v.club).club, true);
});

test('compró sin llamada marcada genera alerta y no cuenta como asistió', () => {
  const l = lead({ ghlid: 'abc' });
  const sales = new Map([['abc', [{ f_venta: '2026-12-14T03:00:00+00:00' }]]]);
  const c = r.buildReport({ ...base, leads: [l], sales: [], salesByGhl: sales }).closers.find(x => x.closer === 'Carlos Tu');
  assert.equal(c.compraron, 1); assert.equal(c.asistieron, 0); assert.equal(c.sinClasificar, 1);
  assert.equal(c.alertas[0].tipo, 'compro_sin_asistencia');
});

test('asistió y no compró: nota del closer o «Sin nota»; alerta si el propietario en GHL es otro', () => {
  const a = lead({ ghlid: 'a', llamada_meg: 'Efectuada' }), b = lead({ ghlid: 'b', llamada_meg: 'Efectuada' });
  const c = r.buildReport({ ...base, leads: [a, b], sales: [], notes: new Map([['a', 'No cerró']]), owners: new Map([['a', 'Claudio Nicolini'], ['b', 'Carlos Tu']]) }).closers.find(x => x.closer === 'Carlos Tu');
  assert.deepEqual(c.sinCompra.map(i => i.nota), ['No cerró', 'Sin nota']);
  assert.equal(c.alertas.filter(x => x.tipo === 'propietario_distinto').length, 1);
});

test('la nota del closer ignora la que arma sola el formulario de reserva', () => {
  assert.equal(r.closerNote([{ bodyText: 'Score\nFecha Cita: x\nCloser Asignado: Carlos', dateAdded: '2026-12-05' }]), null);
  assert.equal(r.closerNote([{ bodyText: 'Score\nCloser Asignado: C', dateAdded: '2026-12-09' }, { bodyText: 'Quiere pensarlo', dateAdded: '2026-12-08' }]), 'Quiere pensarlo');
});

test('rango inválido', () => {
  assert.throws(() => r.validateRange('2026-12-10', '2026-12-01'), /Desde/);
  assert.throws(() => r.validateRange('', '2026-12-01'));
});

test('página y acceso registrados', () => {
  const access = require('../modules/auth/access');
  assert.ok(access.canAccessPageForUser({ role: 'total', email: 'x@example.com' }, 'reporte-closers-periodo.html'));
  assert.ok(fs.existsSync(path.join(__dirname, '../public/metricas-v2/views/reporte-closers-periodo.html')));
});
