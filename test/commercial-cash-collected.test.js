const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const cash = require('../modules/commercial-objectives/cash-collected');
const model = require('../modules/commercial-objectives/model');
const api = require('../modules/commercial-objectives/router');
const bookings = require('../modules/commercial-objectives/webinar-bookings');
const webinarLive = require('../modules/commercial-objectives/webinar-live');
const service = require('../modules/metricasv2/services/supabase.service');

const NOW = new Date('2026-12-09T18:00:00-03:00');
const fullUser = { role: 'total', email: 'test@example.com' };
const sale = (id, event, overrides = {}) => ({
  id, cliente_format: 'Persona ' + id, ghlid: 'same-contact',
  origen: event === 1 ? 'Webinar 28/10' : 'Webinar 26/11',
  fecha_de_agendamiento: event === 1 ? '2026-10-29T12:00:00-03:00' : '2026-11-27T12:00:00-03:00',
  f_venta: event === 1 ? '2026-10-30' : '2026-11-28',
  responsable_venta: event === 1 ? 'Carlos Tu' : 'Mauro Gaitan',
  creado_por: 'Patricia Conti', producto_format: 'MEG', facturacion: 3500,
  ...overrides
});
const receipt = (id, overrides = {}) => ({
  id, tipo: 'Cobranza', estado: 'Conciliado', rebotar_pago: false,
  f_acreditacion: '2026-12-09', cash_collected_neto: 100, cash_collected: 121,
  producto_format: 'MEG', ...overrides
});

function request(router, path, authUser = fullUser) {
  const url = new URL(path, 'http://local');
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); }
    };
    router.handle({ method: 'GET', url: path, query: Object.fromEntries(url.searchParams), authUser }, res, reject);
  });
}

function sources(t, { sales = [], agendas = [], receipts = [], linked = [], cashError, crmError, live } = {}) {
  const calls = [];
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  t.mock.method(bookings, 'getSnapshot', async () => ({ rows: [], verifiedAt: NOW.toISOString() }));
  const liveSales = sales.filter(row => row.origen === 'Webinar 26/11');
  t.mock.method(webinarLive, 'getSnapshot', async () => structuredClone(live || {
    agendas: liveSales.map(row => ({ id:row.ghlid, ghlid:row.ghlid, origen:'Webinar', closer:row.responsable_venta,
      fecha_agenda:String(row.fecha_de_agendamiento).slice(0,10), fecha_llamada:String(row.fecha_de_agendamiento).slice(0,10),
      aplica:'Aplica', agendo:'Agendo', llamada_meg:'Efectuada', webinar_id:'webinar-2' })),
    sales: liveSales.map(row => ({ ...row, id:row.ghlid })),
    crmAvailable:true, liveTotals:{source:'GoHighLevel',people:liveSales.length}
  }));
  t.mock.method(axios, 'get', async (url, options) => {
    calls.push({ url, params: options?.params });
    if (url.includes('/storage/')) throw { response: { status: 404 } };
    if (url.endsWith('/rpc/commercial_webinar_crm_read')) {
      if (crmError) throw crmError;
      return { data: { agendas, sales } };
    }
    if (url.endsWith('/commercial_objectives_sales')) {
      if (crmError) throw crmError;
      const ids = JSON.parse('[' + options.params.ghlid.slice(4, -1) + ']');
      return {data:sales.filter(row => ids.includes(row.ghlid))};
    }
    if (url.endsWith('/closer_webinar_receipts')) {
      if (cashError) throw cashError;
      return { data: receipts.filter(row => /webinar|lanzamiento/i.test(row.origen || '')) };
    }
    if (url.endsWith('/comprobantes_cash_metricas')) {
      if (cashError) throw cashError;
      if (options.params.id) {
        const ids = JSON.parse('[' + options.params.id.slice(4, -1) + ']');
        return {data:[...receipts,...linked].filter(row => ids.includes(row.id))};
      }
      const ids = JSON.parse('[' + options.params.venta_relacionada.slice(4, -1) + ']');
      return { data: linked.filter(row => ids.includes(row.venta_relacionada)) };
    }
    throw new Error('Unexpected test request: ' + url);
  });
  return calls;
}

test('cash atribuye inicial y cuotas posteriores al evento y closer de la venta, sin duplicar por contacto', () => {
  const first = sale('sale-1', 1);
  const second = sale('sale-2', 2);
  const initial = receipt(first.id, { ...first, tipo: 'Venta', f_acreditacion: '2026-10-30', cash_collected_neto: 100.125 });
  const installment = receipt('installment-1', { venta_relacionada: first.id, origen: 'VSL', ghlid: null, cash_collected_neto: 20.2 });
  const secondPayment = receipt('installment-2', {
    venta_relacionada: second.id, origen: 'Webinar 28/10', ghlid: first.ghlid,
    fecha_de_agendamiento: first.fecha_de_agendamiento, responsable_venta: first.responsable_venta,
    cash_collected_neto: 250
  });
  const rows = [initial, installment, secondPayment, { ...installment },
    receipt('missing-sale', { venta_relacionada: 'unknown-sale', origen: first.origen, ghlid: first.ghlid,
      fecha_de_agendamiento: first.fecha_de_agendamiento, responsable_venta: first.responsable_venta })];
  const one = cash.details(rows, [first, second], [], [], 'webinar-1', NOW);
  const two = cash.details(rows, [first, second], [], [], 'webinar-2', NOW);
  assert.deepEqual(one.map(row => [row.id, row.amount, row.closer]), [
    ['sale-1', 100.125, 'Carlos Tu'], ['installment-1', 20.2, 'Carlos Tu']
  ]);
  assert.deepEqual(two.map(row => [row.id, row.amount, row.closer]), [['installment-2', 250, 'Mauro Gaitan']]);
  assert.equal(two[0].agenda, second.fecha_de_agendamiento);
  assert.equal(two[0].name, second.cliente_format);
  assert.equal(two[0].date, '2026-12-09');
  assert.match(two[0].attribution, /venta vinculada/);
  assert.equal(new Set([...one, ...two].map(row => row.id)).size, 3);
});

test('cash descarta pendientes, rebotes, fechas futuras y Club y conserva neto cero sin usar el bruto', () => {
  const first = sale('sale-1', 1);
  const base = { venta_relacionada: first.id };
  const cases = [
    ['pending', { estado: 'Pendiente' }], ['bounce', { estado: 'Rebotado' }],
    ['flag', { rebotar_pago: true }], ['string-flag', { rebotar_pago: '1' }],
    ['future-day', { f_acreditacion: '2026-12-10' }],
    ['future-in-argentina', { f_acreditacion: '2026-12-10T03:00:00Z' }],
    ['missing-date', { f_acreditacion: null }], ['invalid-date', { f_acreditacion: 'invalid' }],
    ['zero-net', { cash_collected_neto: 0, cash_collected: 121 }],
    ['club', { producto_format: 'Club MEG' }], ['refund', { tipo: 'Devolución' }]
  ].map(([id, changes]) => receipt(id, { ...base, ...changes }));
  const included = receipt('today-in-argentina', { ...base, f_acreditacion: '2026-12-10T02:59:00Z',
    cash_collected_neto: null, cash_collected: 81, private_note: 'not returned' });
  const details = cash.details([...cases, included], [first], [], [], 'webinar-1', NOW);
  assert.deepEqual(details.map(row => [row.id, row.amount, row.date]), [['today-in-argentina', 81, '2026-12-09']]);
  assert.equal(Object.hasOwn(details[0], 'private_note'), false);
});

test('cuotas encadenadas conservan la venta original y rechazan ciclos o contactos contradictorios', () => {
  const first = sale('sale-1', 1);
  const bridge = receipt('bridge', { venta_relacionada: first.id, estado: 'Pendiente', f_acreditacion: '2027-01-01' });
  const later = receipt('later', { venta_relacionada: bridge.id, ghlid: first.ghlid, cash_collected_neto: 55 });
  const mismatch = receipt('mismatch', { venta_relacionada: first.id, ghlid: 'another-contact' });
  const mismatchChild = receipt('mismatch-child', { venta_relacionada: mismatch.id, ghlid: first.ghlid });
  const cycleA = receipt('cycle-a', { venta_relacionada: 'cycle-b', origen: first.origen,
    fecha_de_agendamiento: first.fecha_de_agendamiento, responsable_venta: first.responsable_venta });
  const cycleB = receipt('cycle-b', { venta_relacionada: 'cycle-a' });
  const details = cash.details([bridge, later, mismatch, mismatchChild, cycleA, cycleB], [first], [], [], 'webinar-1', NOW);
  assert.deepEqual(details.map(row => [row.id, row.amount, row.closer]), [['later', 55, 'Carlos Tu']]);
  assert.equal(details[0].agenda, first.fecha_de_agendamiento);
});

test('cobros sin vínculo conservan evidencia explícita del evento y los ambiguos quedan sin identificar', () => {
  const explicit = receipt('legacy-explicit', { origen: 'Webinar 28/10', ghlid: 'legacy',
    fecha_de_agendamiento: '2026-10-29', responsable_venta: 'Pablo Butera Vie' });
  const ambiguous = { ...explicit, id: 'legacy-ambiguous', origen: 'Webinar' };
  assert.deepEqual(cash.details([explicit, ambiguous], [], [], [], 'webinar-1', NOW).map(row => [row.id, row.closer]),
    [['legacy-explicit', 'Pablo Butera']]);
  assert.deepEqual(cash.details([explicit, ambiguous], [], [], [], 'unassigned', NOW).map(row => row.id), ['legacy-ambiguous']);
  assert.throws(() => cash.details([{ ...explicit, cash_collected_neto: 'invalid' }], [], [], [], 'webinar-1', NOW), /importe válido/);
});

test('resumen reconcilia cash de cada closer y preserva null cuando no se pudo consultar', () => {
  const result = model.aggregate([{ closer: 'Carlos Tu', total_aplica: 2, total_efectuadas: 1, total_ventas: 1, facturacion_f_agenda: 3500 }]);
  cash.addSummary(result, [
    { closer: 'Carlos Tu', amount: 100.13 }, { closer: 'Carlos Tu', amount: 20.2 },
    { closer: 'Patricia Conti', amount: 150.15 }
  ]);
  assert.equal(result.actual.cashCollected, 270.48);
  assert.deepEqual(result.closers.map(row => [row.closer, row.cashCollected]), [['Carlos Tu', 120.33], ['Patricia Conti', 150.15]]);
  assert.equal(result.closers[1].sales, 0);
  assert.equal(result.actual.billing, 3500);
  cash.addSummary(result, null);
  assert.equal(result.actual.cashCollected, null);
  assert(result.closers.every(row => row.cashCollected === null));
  assert.equal(result.actual.sales, 1);
});

test('lector pagina todos los recibos, deduplica fuentes y consulta cuotas por ID sin filtro del mes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  const calls = [];
  const page = Array.from({ length: 1000 }, (_, i) => ({ id: 'receipt-' + i }));
  const linked = [{ ...page[0], venta_relacionada: 'sale-1' },
    { id: 'linked-only', venta_relacionada: 'sale-1' },
    { id: 'grandchild', venta_relacionada: 'linked-only' }];
  t.mock.method(axios, 'get', async (url, { params }) => {
    calls.push({ url, params });
    if (url.endsWith('/closer_webinar_receipts')) return { data: params.offset === 0 ? page : [{ id: 'receipt-1000' }] };
    assert(url.endsWith('/comprobantes_cash_metricas'));
    if (params.id) return {data:[]};
    const ids = JSON.parse('[' + params.venta_relacionada.slice(4, -1) + ']');
    return { data: linked.filter(row => ids.includes(row.venta_relacionada)) };
  });
  const read = cash.createReceiptReader();
  const [one, two] = await Promise.all([read([{ id: 'sale-1' }]), read([{ id: 'sale-1' }])]);
  assert.equal(one.length, 1003);
  assert.deepEqual(one, two);
  assert.deepEqual(calls.filter(call => call.url.endsWith('/closer_webinar_receipts')).map(call => call.params.offset), [0, 1000]);
  assert.equal(calls.find(call => call.params.venta_relacionada).params.venta_relacionada, 'in.("sale-1")');
  assert.equal(calls.find(call => call.params.id).params.id, 'in.("sale-1")');
  assert(calls.filter(call => call.url.endsWith('/closer_webinar_receipts'))
    .every(call => call.params.f_acreditacion === 'lt.2026-12-10T00:00:00-03:00'));
  assert(one.some(row => row.id === 'grandchild'));
  assert(calls.every(call => !Object.hasOwn(call.params, 'fecha_de_agendamiento')));
  await read([{ id: 'sale-1' }]);
  assert.equal(calls.length, 6);
});

test('API de lanzamiento reconcilia resumen, detalle y closers aunque el pago sea de otro mes', async t => {
  const first = sale('sale-1', 1), second = sale('sale-2', 2);
  const initial = receipt(first.id, { ...first, tipo: 'Venta', venta_relacionada: first.id,
    f_acreditacion: '2026-10-30', cash_collected_neto: 100 });
  const installment = receipt('later', { venta_relacionada: first.id, origen: 'VSL', cash_collected_neto: 75.5 });
  const other = receipt(second.id, { ...second, tipo: 'Venta', cash_collected_neto: 30 });
  sources(t, { sales: [first, second], receipts: [initial, other], linked: [initial, installment] });
  const router = api.createRouter();
  const summary = (await request(router, '/?channel=lanzamiento&webinar=webinar-1&month=2026-12')).body;
  const detail = (await request(router, '/details?channel=lanzamiento&webinar=webinar-1&stage=cashCollected')).body;
  const secondSummary = (await request(router, '/?channel=lanzamiento&webinar=webinar-2')).body;
  assert.equal(summary.month, '2026-10');
  assert.equal(summary.actual.cashCollected, 175.5);
  assert.equal(summary.cashAvailable, true);
  assert.equal(summary.canViewStages.cashCollected, true);
  assert.equal(summary.actual.sales, 1);
  assert.equal(summary.actual.billing, 3500);
  assert.equal(detail.stage, 'cashCollected');
  assert.equal(detail.count, 2);
  assert.equal(detail.total, summary.actual.cashCollected);
  assert.equal(summary.closers.reduce((sum, row) => sum + row.cashCollected, 0), detail.total);
  assert.deepEqual(detail.details.map(row => row.id), ['sale-1', 'later']);
  assert.equal(secondSummary.actual.cashCollected, 30);
});

test('cash conserva precisión por recibo y redondea después de sumar en resumen y detalle', async t => {
  const first = sale('sale-1', 1);
  const rows = ['payment-a', 'payment-b'].map(id => receipt(id, { venta_relacionada: first.id, cash_collected_neto: 10.004 }));
  sources(t, { sales: [first], linked: rows });
  const router = api.createRouter();
  const summary = (await request(router, '/?channel=lanzamiento&webinar=webinar-1')).body;
  const detail = (await request(router, '/details?channel=lanzamiento&webinar=webinar-1&stage=cashCollected')).body;
  assert.deepEqual(detail.details.map(row => row.amount), [10.004, 10.004]);
  assert.equal(detail.total, 20.01);
  assert.equal(summary.actual.cashCollected, 20.01);
  assert.equal(summary.closers[0].cashCollected, 20.01);
});

test('detalle de cash exige permiso antes de consultar datos y Evergreen conserva su resumen original', async t => {
  const calls = sources(t);
  const monthly = t.mock.method(service, 'listAllRows', async () => []);
  const router = api.createRouter();
  const restricted = { role: 'comercial', access_config: { useCustomAccess: true, allowedPages: ['mag-sistema-agendas.html'] } };
  const denied = await request(router, '/details?channel=lanzamiento&webinar=webinar-1&stage=cashCollected', restricted);
  assert.equal(denied.status, 403);
  assert.equal(calls.length, 0);
  assert.equal(bookings.getSnapshot.mock.callCount(), 0);
  const evergreen = (await request(router, '/?channel=evergreen&month=2026-11')).body;
  assert.equal(Object.hasOwn(evergreen.actual, 'cashCollected'), false);
  assert.equal(Object.hasOwn(evergreen, 'cashAvailable'), false);
  assert.equal(Object.hasOwn(evergreen.canViewStages, 'cashCollected'), false);
  // SOL-261221-06: el mensual se arma por agenda y por venta (closer de la cita): leads + ventas.
  assert.equal(monthly.mock.callCount(), 2);
  assert(calls.every(call => call.url.includes('/storage/')));
  await assert.rejects(request(router, '/details?channel=evergreen&month=2026-11&stage=cashCollected'), error => error.statusCode === 400);
});

test('una falla en cobros muestra pendiente sin borrar ventas ni fabricar cash cero', async t => {
  sources(t, { sales: [sale('sale-1', 1)], cashError: new Error('cash source offline') });
  const router = api.createRouter();
  const summary = (await request(router, '/?channel=lanzamiento&webinar=webinar-1')).body;
  assert.equal(summary.crmAvailable, true);
  assert.equal(summary.actual.sales, 1);
  assert.equal(summary.actual.billing, 3500);
  assert.equal(summary.actual.cashCollected, null);
  assert.equal(summary.closers[0].cashCollected, null);
  assert.equal(summary.cashAvailable, false);
  assert.equal(summary.canViewStages.cashCollected, false);
  await assert.rejects(request(router, '/details?channel=lanzamiento&webinar=webinar-1&stage=cashCollected'), /cash source offline/);
});

test('sin ventas CRM para cash Webinar 2 conserva el embudo live y muestra cash desconocido', async t => {
  sources(t, { sales:[sale('real-sale',2)], crmError: new Error('CRM offline') });
  const summary = (await request(api.createRouter(), '/?channel=lanzamiento&webinar=webinar-2')).body;
  assert.equal(summary.crmAvailable, true);
  assert.equal(summary.actual.sales, 1);
  assert.equal(summary.actual.billing, 3500);
  assert.equal(summary.actual.cashCollected, null);
  assert.equal(summary.cashAvailable, false);
});

test('cash con importe inválido queda pendiente en resumen sin ocultar ventas y rechaza el detalle', async t => {
  const first = sale('sale-1', 1);
  sources(t, { sales: [first], linked: [receipt('invalid-payment', { venta_relacionada: first.id, cash_collected_neto: 'invalid' })] });
  const router = api.createRouter();
  const summary = (await request(router, '/?channel=lanzamiento&webinar=webinar-1')).body;
  assert.equal(summary.crmAvailable, true);
  assert.equal(summary.actual.sales, 1);
  assert.equal(summary.actual.billing, 3500);
  assert.equal(summary.actual.cashCollected, null);
  assert.equal(summary.closers[0].cashCollected, null);
  assert.equal(summary.cashAvailable, false);
  assert.equal(summary.canViewStages.cashCollected, false);
  await assert.rejects(request(router, '/details?channel=lanzamiento&webinar=webinar-1&stage=cashCollected'), /importe válido/);
});

test('Webinar 2 usa IDs reales, cobra iniciales de otro origen y conserva ventas previas del mismo contacto', async t => {
  const first = sale('old-real-sale', 1);
  const current = sale('current-real-sale', 2, {origen:'VSL'});
  const unrelated = sale('other-real-sale', 2, {origen:'VSL',fecha_de_agendamiento:'2026-12-08T12:00:00-03:00'});
  const agenda = {id:current.ghlid,ghlid:current.ghlid,origen:'Webinar',closer:'Mauro Gaitan',
    fecha_agenda:'2026-11-27',fecha_llamada:'2026-11-27',aplica:'Aplica',agendo:'Agendo',llamada_meg:'Efectuada',webinar_id:'webinar-2'};
  const live = {agendas:[agenda],sales:[{...current,id:current.ghlid,origen:'Webinar'}],
    crmAvailable:true,liveTotals:{source:'GoHighLevel',people:1,sold:1}};
  const receipts = [receipt(first.id,{...first,tipo:'Venta',cash_collected_neto:50}),
    receipt(current.id,{...current,tipo:'Venta',cash_collected_neto:100}),
    receipt(unrelated.id,{...unrelated,tipo:'Venta',cash_collected_neto:600})];
  const linked = [receipt('current-installment',{venta_relacionada:current.id,cash_collected_neto:25}),
    receipt('old-installment',{venta_relacionada:first.id,cash_collected_neto:40})];
  const calls = sources(t,{sales:[first,current,unrelated],receipts,linked,live});
  const router = api.createRouter(), path='/?channel=lanzamiento&webinar=webinar-2';
  const summary = (await request(router,path)).body;
  const detail = (await request(router,'/details?channel=lanzamiento&webinar=webinar-2&stage=cashCollected')).body;
  assert.equal(summary.actual.cashCollected,125);
  assert.equal(summary.actual.sales,1);
  assert.equal(summary.actual.billing,3500);
  assert.deepEqual(summary.liveTotals,live.liveTotals);
  assert.deepEqual(detail.details.map(row=>row.id).sort(),['current-installment','current-real-sale']);
  assert.equal(calls.some(call=>call.url.includes('/rpc/')),false,'W2 cash no depende del RPC del embudo');
  assert(calls.some(call=>call.params?.id?.includes('current-real-sale')));
  assert(calls.filter(call=>call.params?.venta_relacionada).every(call=>!call.params.venta_relacionada.includes('same-contact')));
  const old = (await request(router,'/details?channel=lanzamiento&webinar=webinar-1&stage=cashCollected')).body;
  assert.equal(old.total,90);
  assert.equal(old.details.some(row=>detail.details.some(other=>other.id===row.id)),false);
  receipts[1]={...receipts[1],cash_collected_neto:200};
  assert.equal((await request(router,path)).body.actual.cashCollected,125,'consulta automática conserva caché vigente');
  assert.equal((await request(router,path+'&refresh=1')).body.actual.cashCollected,225,'Actualizar relee cobros aunque las ventas no cambien');
});

test('venta con fecha de agenda anterior corregida al Webinar 2 no duplica cash en Webinar 1 ni Sin identificar', () => {
  const current=sale('corrected-sale',1,{f_venta:'2026-12-01T12:00:00-03:00'});
  const prior=sale('prior-sale',1);
  const legacy=[{ghlid:current.ghlid,origen:'Webinar 28/10',webinar_id:'webinar-1',
    fecha_agenda:'2026-10-29',fecha_llamada:'2026-10-29',llamada_meg:'Efectuada',aplica:'Aplica'}];
  const cohort=[{...legacy[0],origen:'Webinar',webinar_id:'webinar-2',fecha_agenda:'2026-11-27',fecha_llamada:'2026-11-27'}];
  const receipts=[receipt('corrected-payment',{venta_relacionada:current.id}),receipt('prior-payment',{venta_relacionada:prior.id})];
  const read=event=>cash.details(receipts,[current,prior],legacy,[],event,NOW,cohort).map(row=>row.id);
  assert.deepEqual(read('webinar-1'),['prior-payment']);
  assert.deepEqual(read('webinar-2'),['corrected-payment']);
  assert.deepEqual(read('unassigned'),[]);
});
