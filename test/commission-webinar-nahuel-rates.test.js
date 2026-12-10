const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const service = require('../modules/metricasv2/services/commissions.service');
const nahuel = require('../modules/metricasv2/services/webinar-nahuel');
const dbService = require('../modules/metricasv2/services/supabase.service');
const rates = { '2026-10-28': { pct: .02, revision: 1 }, '2026-11-26': { pct: .05, revision: 1 } };
const base = { tipo: 'Venta', estado: 'Conciliado', f_venta: '2026-10-29', f_acreditacion: '2026-11-02', cash_ar: 100000, tc: 1000, producto_format: 'MEG', origen_actual: 'WEBINAR 28/10', ghlid: 'client' };
const run = (rows, month = '2026-11', rules = rates) => service._test.buildWebinarNahuelSummary({ monthKey: month,
  config: service.normalizeConfig({ global: { includeOnlyVerified: false }, webinarNahuelRates: rules }), comprobantesRows: rows });

test('cada webinar conserva su tasa en ventas y cobranzas y el mes suma ambas por separado', () => {
  const saleId = '10000000-0000-4000-8000-000000000001';
  const oldSale = { ...base, id: saleId, f_acreditacion: '2026-10-29' };
  const rows = [oldSale,
    { ...base, id: 'oct-sale' },
    { ...base, id: 'nov-sale', origen_actual: 'WEBINAR 26/11', f_venta: '2026-11-27', cash_ar: 200000 },
    { ...base, id: 'collection', tipo: 'Cobranza', venta_relacionada: saleId, origen_actual: 'WEBINAR 26/11', cash_ar: 50000 },
    { ...base, id: 'dec-collection', tipo: 'Cobranza', venta_relacionada: saleId, origen_actual: 'WEBINAR 26/11', f_acreditacion: '2026-12-05', cash_ar: 30000 },
    { ...base, id: 'jan-collection', tipo: 'Cobranza', venta_relacionada: saleId, origen_actual: '', f_acreditacion: '2027-01-05', cash_ar: 10000 }
  ];
  const nov = run(rows);
  assert.equal(nov.cashArs, 350000); assert.equal(nov.salesCashArs, 300000); assert.equal(nov.collectionsCashArs, 50000);
  assert.equal(nov.salesCommissionArs, 12000); assert.equal(nov.collectionsCommissionArs, 1000); assert.equal(nov.commissionAmount, 13000);
  assert.equal(nov.details.find(r => r.transactionId === 'collection').campaign, '2026-10-28');
  assert.equal(run(rows, '2026-12').commissionAmount, 600);
  assert.equal(run(rows, '2027-01').commissionAmount, 200);
  assert.equal(run([...rows, ...rows]).transactions, 3, 'Un comprobante se cuenta una sola vez');
});

test('una tasa faltante queda pendiente; un cero explícito es válido; una campaña ambigua no se inventa', () => {
  const rows = [{ ...base, id: 'oct' }, { ...base, id: 'ambiguous', origen_actual: 'Webinar', f_venta: '2026-11-30', webinarContact: { campaigns: ['2026-10-28', '2026-11-26'] } }];
  const missing = run(rows, '2026-11', {});
  assert.equal(missing.commissionAmount, null); assert.equal(missing.pendingTransactions, 2);
  assert.equal(missing.details[1].campaign, 'undated');
  assert.equal(run([rows[0]], '2026-11', { '2026-10-28': { pct: 0, revision: 1 } }).commissionAmount, 0);
  assert.equal(run([rows[0]], '2026-11', { '2026-10-28': { pct: 0, revision: 1 } }).pendingTransactions, 0);
  assert.equal(run([{ ...base, id: 'receipt', tipo: 'Cobranza', f_venta: '2026-10-26', f_acreditacion: '2026-11-27' }]).campaigns[0].campaign, '2026-10-28', 'No retroceder un año por una fecha de venta anterior al evento');
  assert.equal(nahuel.datedOrigin('Webinar 15/02/2027', '2027-02-20'), '2027-02-15');
  assert.equal(nahuel.datedOrigin('Webinar 31/02/2027', '2027-02-20'), '');
});

test('redondea la comisión sobre cada subtotal del webinar, sin acumular redondeos por comprobante', () => {
  const result = run([{ ...base, id: 'one', cash_ar: .26 }, { ...base, id: 'two', cash_ar: .26 }]);
  assert.equal(result.salesCashArs, .52);
  assert.equal(result.salesCommissionArs, .01);
  assert.equal(result.commissionAmount, .01);
});

test('el contacto actual no reasigna una venta histórica y se conservan las exclusiones de conciliación', () => {
  const source = { ...base, origen_actual: 'Webinar', webinarContact: { campaigns: ['2026-10-28', '2026-11-26'] } };
  const result = run([{ ...source, id: 'valid' }, { ...source, id: 'pending', estado: 'Pendiente' }, { ...source, id: 'bounced', rebotar_pago: true }]);
  assert.equal(result.transactions, 1); assert.equal(result.campaigns[0].campaign, '2026-10-28');
  assert.equal(result.commissionAmount, 2000);
});

test('una reserva sin verificar no permite asignar la tasa de otro webinar a la venta ni a sus cobranzas', () => {
  const id = '10000000-0000-4000-8000-000000000009';
  const rows = [{ ...base, id, webinarBookingVerificationPending: true },
    { ...base, id: 'collection', tipo: 'Cobranza', venta_relacionada: id }];
  const result = run(rows);
  assert.equal(result.commissionAmount, null); assert.equal(result.pendingTransactions, 2);
  assert(result.details.every(row => row.bookingVerificationPending && row.campaign === 'undated' && row.pendingReason.includes('reserva')));
});

test('el año de una cobranza no se usa como año del webinar si falta la fecha de venta', () => {
  const row = { ...base, id: 'collection', tipo: 'Cobranza', f_venta: '', f_acreditacion: '2027-01-05', webinarContact: { campaigns: ['2026-10-28'] } };
  assert.equal(run([row], '2027-01').campaigns[0].campaign, '2026-10-28');
  assert.equal(run([{ ...row, webinarContact: null }], '2027-01').commissionAmount, null);
});

test('los meses abiertos comparten tasas de webinar; los cerrados mantienen su configuración guardada', async t => {
  const stored = { month_key: '2026-11', locked: false, config: { webinarNahuelRates: { '2026-10-28': { pct: .01, revision: 1 } } } };
  t.mock.method(dbService, 'listRows', async table => table === 'commission_month_snapshots' ? [stored] : [{ config: {} }]);
  let reads = 0;
  t.mock.method(nahuel, 'readRates', async () => { reads++; return rates; });
  assert.deepEqual((await service.getCommissionConfig('2026-11')).config.webinarNahuelRates, rates);
  stored.locked = true;
  assert.equal((await service.getCommissionConfig('2026-11')).config.webinarNahuelRates['2026-10-28'].pct, .01);
  assert.equal(reads, 1, 'Un mes cerrado no consulta las tasas nuevas');
});

test('la API valida permisos y guarda únicamente la tasa del webinar indicado', async t => {
  const axios = require('axios'); let payload;
  t.mock.method(axios, 'post', async (url, data) => { payload = data; return { data: { revision: 2 } }; });
  const input = { month: '2026-11', campaign: '2026-10-28', pct: .03, revision: 1 };
  await assert.rejects(nahuel.writeRate({ email: 'closer@example.com' }, input), { statusCode: 403 });
  for (const patch of [{ pct: 3 }, { pct: '0.03' }, { revision: -1 }, { campaign: '2026-02-31' }]) {
    await assert.rejects(nahuel.writeRate({ email: 'nadia.cavallini@gmail.com' }, { ...input, ...patch }), { statusCode: 400 });
  }
  await nahuel.writeRate({ email: 'nadia.cavallini@gmail.com' }, input);
  assert.deepEqual(payload, { p_month: '2026-11', p_campaign: '2026-10-28', p_pct: .03, p_revision: 1, p_actor: 'nadia.cavallini@gmail.com' });
});

test('SQL: porcentajes por webinar, revisiones, reintentos, auditoría, permisos y mes cerrado', async () => {
  const { PGlite } = require('@electric-sql/pglite'), db = new PGlite();
  try {
    await db.exec('create role anon;create role authenticated;create role service_role;create table commission_month_snapshots(month_key text primary key,locked boolean);');
    await db.exec(fs.readFileSync('supabase/migrations/20261202190000_webinar_nahuel_rates.sql', 'utf8'));
    const write = async (date = '2026-10-28', pct = .02, revision = 0, month = '2026-11', actor = 'nadia.cavallini@gmail.com') => (await db.query('select commission_webinar_nahuel_rate_write($1,$2,$3,$4,$5) as result', [date, pct, revision, month, actor])).rows[0].result;
    await assert.rejects(write(undefined, undefined, undefined, undefined, 'other@example.com'), /permiso/);
    await assert.rejects(write(undefined, 1.1), /inválidos/);
    const first = await write(); assert.equal(first.revision, 1);
    assert.equal((await write()).revision, 1, 'Reintento no duplica la auditoría');
    await write('2026-11-26', .05);
    await assert.rejects(write('2026-10-28', .03), /cambió/);
    assert.equal((await write('2026-10-28', .03, 1)).revision, 2);
    const audit = (await db.query('select * from commission_webinar_nahuel_rate_audit order by id')).rows;
    assert.equal(audit.length, 3); assert.equal(audit[2].before_row.pct, .02); assert.equal(audit[2].after_row.pct, .03);
    await db.exec("insert into commission_month_snapshots values('2026-11',true)");
    await assert.rejects(write('2026-10-28', .04, 2), /cerrado/);
    await db.exec('set role service_role');
    await assert.rejects(db.exec('update commission_webinar_nahuel_rates set pct=.5'));
    await db.exec('reset role;set role anon');
    await assert.rejects(db.exec('select * from commission_webinar_nahuel_rates'));
    await assert.rejects(write());
  } finally { await db.close(); }
});
