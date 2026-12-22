const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const bonuses = require('../modules/settlements/agenda-bonuses');
const close = require('../modules/settlements/monthly-close');
const report = require('../public/metricas-v2/js/agenda-monthly-report');
const people = report.TEAM.map((nombre, i) => ({ nombre, email: `person${i}@example.com`, raw: { nombre } }));
function inputs() {
  return {
    cashRows: [
      ...[['Carlos Tu', 41000], ['Patricia Conti', 40500], ['Claudio Nicolini', 18500]].map(([name, amount]) => ({ responsable_venta: name, estado: 'Conciliado', producto_format: 'MEG', f_acreditacion: '2026-11-10', cash_collected_neto: amount })),
      { responsable_venta: 'Carlos Tu', estado: 'Conciliado', producto_format: 'Club', f_acreditacion: '2026-11-10', cash_collected_neto: 999999 },
      { responsable_venta: 'Carlos Tu', estado: 'Pendiente', producto_format: 'MEG', f_acreditacion: '2026-11-10', cash_collected_neto: 999999 }
    ], rules: {}, prize: { cash_collected_premio_pct: 0 }, kpiRules: {},
    kpiRows: [['Carlos Tu', 10, 10, 5], ['Patricia Conti', 10, 4, 5], ['Walter Alegre', 10, 10, 0]].map(([closer, realizadas, agenda, ventas]) => ({ closer, anio: 2026, mes: 11, efectuadas: realizadas, aplica: 20, ventas_llamada: ventas, efectuadas_agenda: agenda, aplica_agenda: 20, tasa_cierre: 0 })),
    checkpoints: { entries: [['Claudio Nicolini', 4], ['Patricia Conti', 4], ['Carlos Tu', 3]].map(([closer_nombre, cantidad]) => ({ closer_nombre, tipo: 'check', cantidad })) }
  };
}

test('ranking, USD 27 por KPI y ambos bonos del 40%; excluye Club y no conciliados', () => {
  const result = bonuses.calculate('2026-11', inputs(), people, new Date('2026-12-01T03:00:00Z'));
  const amounts = key => Object.fromEntries(result.awards.filter(a => a.source_key === 'sistema-agendas:' + key).map(a => [a.person_name, a.amount]));
  assert.deepEqual(amounts('puntos'), { 'Claudio Nicolini': 45000, 'Patricia Conti': 45000, 'Carlos Tu': 30000 });
  assert.deepEqual(amounts('kpis-logrados'), { 'Carlos Tu': 81, 'Patricia Conti': 54, 'Walter Alegre': 54 });
  assert.deepEqual(amounts('concentracion'), { 'Carlos Tu': 40, 'Patricia Conti': 40 });
  assert.equal(result.cash.teamTotal, 100000);
  assert(result.awards.filter(a => a.source_key.endsWith(':puntos')).every(a => a.currency === 'ARS'));
  assert.throws(() => bonuses.calculate('2026-11', inputs(), people.slice(1)), /Falta un destinatario/);
});

test('consecuencias del ranking y revisión de premios sin monto fijo', () => {
  const data = inputs(); data.checkpoints.entries = [
    { closer_nombre: 'Carlos Tu', tipo: 'strike', cantidad: 1 },
    { closer_nombre: 'Patricia Conti', tipo: 'strike', cantidad: 2 },
    { closer_nombre: 'Claudio Nicolini', tipo: 'check', cantidad: 7 }
  ];
  const result = bonuses.calculate('2026-11', data, people, new Date('2026-12-01T03:00:00Z'));
  assert(!result.awards.some(a => ['Carlos Tu', 'Patricia Conti'].includes(a.person_name) && a.source_key.endsWith(':kpis-logrados')));
  assert(result.awards.some(a => a.person_name === 'Carlos Tu' && a.source_key.endsWith(':concentracion')));
  assert(!result.awards.some(a => a.person_name === 'Patricia Conti' && ['sistema-agendas:periodos', 'sistema-agendas:concentracion'].includes(a.source_key)));
  assert(result.reviews.some(a => a.person_name === 'Claudio Nicolini' && a.rule.includes('comisión')));
});

test('día 1 en Argentina, recuperación de meses omitidos, reintentos sin duplicar', async t => {
  const saved = new Map(), calls = [];
  t.mock.method(close, 'read', async month => saved.get(month));
  t.mock.method(close, 'closeMonth', async month => { calls.push(month); saved.set(month, { month_key: month }); });
  assert.equal(close.currentMonth(new Date('2027-01-01T02:59:59Z')), '2026-12');
  assert.deepEqual(await close.runDue(new Date('2027-01-01T02:59:59Z')), []);
  assert.deepEqual(await close.runDue(new Date('2027-01-01T03:00:00Z')), ['2026-12']);
  assert.deepEqual(await close.runDue(new Date('2027-01-01T03:01:00Z')), []);
  assert.deepEqual(await close.runDue(new Date('2027-03-02T03:00:00Z')), ['2027-01', '2027-02']);
  assert.deepEqual(calls, ['2026-12', '2027-01', '2027-02']);
  t.mock.method(close, 'closeMonth', async () => { throw Error('Fuente no disponible'); });
  await assert.rejects(close.runDue(new Date('2027-04-01T03:00:00Z')), /Fuente no disponible/);
  t.mock.method(close, 'closeMonth', async month => saved.set(month, { month_key: month }));
  assert.deepEqual(await close.runDue(new Date('2027-04-01T03:01:00Z')), ['2027-03']);
  assert.equal((await close.state('2026-11', new Date('2026-12-02T12:00:00Z'))).status, 'historical_pending');
});

test('SQL: cierre inmutable, idempotencia, monto, permisos, historial y bloqueo', async () => {
  const { PGlite } = require('@electric-sql/pglite'); const db = new PGlite();
  try {
    await db.exec('create role anon;create role authenticated;create role service_role;create table commission_month_snapshots(month_key text primary key,locked boolean);');
    for (const migration of ['20261010040000_commission_movements.sql', '20261026160000_manual_settlement_bonuses.sql', '20261202180000_agenda_bonus_closures.sql']) await db.exec(fs.readFileSync('supabase/migrations/' + migration, 'utf8'));
    const award = { person_email: 'person@example.com', person_name: 'Persona', source_key: 'sistema-agendas:kpis-logrados', concept: '3 KPIs × USD 27', amount: 81, currency: 'USD' };
    const payload = { captured_at: '2026-12-01T03:00:00Z', basis: 'test', version: 1, awards: [award], reviews: [], evidence: {} };
    const freeze = async (month, data) => (await db.query('select agenda_bonus_close($1,$2) as result', [month, JSON.stringify(data)])).rows[0].result;
    const saved = await freeze('2026-11', payload);
    const retry = await freeze('2026-11', { ...payload, awards: [{ ...award, amount: 999 }] });
    assert.deepEqual(retry, saved); assert.equal(saved.awards[0].amount, 81);
    await assert.rejects(freeze('2099-01', payload));
    await assert.rejects(freeze('2026-10', { ...payload, awards: [award, award] }), /duplicado/);
    await assert.rejects(db.exec("update agenda_bonus_closures set awards='[]'"), /inmutable/);
    await assert.rejects(db.exec('delete from agenda_bonus_closures'), /inmutable/);
    const write = async (actor, data, action = 'create') => (await db.query('select commission_movement_write($1,$2,$3) as result', [action, actor, JSON.stringify(data)])).rows[0].result;
    const movement = { ...award, request_key: randomUUID(), month_key: '2026-11', kind: 'bono', exchange_rate: 1616, effective_date: '2026-12-02' };
    await assert.rejects(write('leonardoalaniz19@gmail.com', movement), /Sólo Nadia/);
    await assert.rejects(write('nadia.cavallini@gmail.com', { ...movement, amount: 82 }), /coincidir/);
    await assert.rejects(write('nadia.cavallini@gmail.com', { ...movement, source_key: 'sistema-agendas:puntos' }), /No existe/);
    const approved = await write('nadia.cavallini@gmail.com', movement);
    assert.equal(Number(approved.amount_ars), 130896);
    assert.equal((await write('nadia.cavallini@gmail.com', movement)).id, approved.id);
    await assert.rejects(write('nadia.cavallini@gmail.com', { ...movement, source_key: 'sistema-agendas:puntos' }), /otra operación/);
    await assert.rejects(write('nadia.cavallini@gmail.com', { ...movement, request_key: randomUUID() }));
    assert.equal((await db.query('select * from commission_movement_audit')).rows.length, 1);
    await db.exec("insert into commission_month_snapshots values('2026-11',true)");
    await assert.rejects(write('nadia.cavallini@gmail.com', { id: approved.id, reason: 'Corrección' }, 'void'), /bloqueado/);
    await db.exec('update commission_month_snapshots set locked=false');
    assert.equal((await write('nadia.cavallini@gmail.com', { id: approved.id, reason: 'Corrección' }, 'void')).status, 'void');
    await db.exec('set role service_role');
    await assert.rejects(db.exec("update agenda_bonus_closures set basis='modified'"), /permission denied/);
    await db.exec('reset role;set role anon');
    await assert.rejects(db.query('select * from agenda_bonus_closures'));
    await assert.rejects(freeze('2026-11', payload));
  } finally { await db.close(); }
});
