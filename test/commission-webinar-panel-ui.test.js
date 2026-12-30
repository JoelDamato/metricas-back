const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js', 'utf8');
const panelStart = source.indexOf('  function renderWebinarPanel()');
const panelEnd = source.indexOf('  function refreshCommissionViews()', panelStart);
assert(panelStart >= 0 && panelEnd > panelStart, 'Webinar UI extraction boundaries exist');
const notionStart = source.indexOf('  function buildNotionPageUrl(');
const notionEnd = source.indexOf('  function getCurrentMonthValue(', notionStart);
const nahuelStart = source.indexOf('  function isNahuelSetter(');
const nahuelEnd = source.indexOf('  function isQualifiedAgendaRow(', nahuelStart);
const plain = value => JSON.parse(JSON.stringify(value));
const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function makeHarness({ details = [], references = [], pending = [], people = [], docSales = [], month = '2026-11' } = {}) {
  const elements = new Map();
  const saveCalls = [];
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', innerHTML: '', textContent: '', disabled: false,
      listeners: {}, validity: { valid: true }, reportValidity: () => true,
      addEventListener(event, handler) { this.listeners[event] = handler; },
      querySelectorAll: () => [],
    });
    return elements.get(id);
  };
  const state = {
    month, webinarCampaign: '', webinarPerson: '', webinarType: '',
    dashboard: {
      details, webinarReferenceDetails: references, webinarPending: pending, webinarSetters: people, webinarDocSales: docSales,
      webinarNahuel: { cashArs: 0, pct: 0, commissionAmount: 0 }, locked: false,
    },
  };
  const context = {
    state, document: { getElementById: element, querySelectorAll: () => [] },
    normalizeText: value => String(value || '').toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').trim(),
    escapeHtml, formatInteger: value => String(value ?? 0),
    formatCurrency: value => `$${Number(value || 0).toFixed(2)}`,
    formatDetailCurrency: value => `$${Number(value || 0).toFixed(2)}`,
    formatPercent: value => `${Number((Number(value) * 100).toFixed(4))}%`,
    formatDetailPercent: value => `${Number((Number(value) * 100).toFixed(4))}%`,
    formatDetailDate: value => String(value || ''),
    formatDetailDateTime: value => String(value || ''),
    getMonthLabel: value => value,
    monthInput: {}, loadPage: async () => {},
    window: {
      metricasGhl: { buildContactUrl: id => `https://example.test/contacts/${encodeURIComponent(id)}` },
      metricasApi: { saveCommissionConfig: async patch => { saveCalls.push(patch); throw Error('Unexpected API write'); } },
    },
  };
  const functions = vm.runInNewContext(
    source.slice(notionStart, notionEnd) + '\n' + source.slice(nahuelStart, nahuelEnd)
      + '\n' + source.slice(panelStart, panelEnd)
      + ';({getWebinarMonthDetails,getWebinarCampaign,buildWebinarPersonRows,renderWebinarReceipts,renderWebinarPanel})',
    context,
  );
  return { ...functions, state, element, saveCalls };
}

const receipt = overrides => ({
  id: 'receipt:setter', transactionId: '11111111-1111-4111-8111-111111111111',
  sector: 'webinar', role: 'Setter', person: 'Brenda Damato',
  tipo: 'Venta', product: 'MEG', clientName: 'Cliente',
  webinarCampaign: '2026-11-26', firstOrigin: 'WEBINAR 26/11', origin: 'Webinar',
  date: '2026-11-26', acreditacionDate: '2026-11-28',
  cashArs: 1200, baseAmount: 1000, commissionPct: .03, commissionAmount: 30,
  pendingCommission: false, ...overrides,
});

test('Webinar usa el mes de acreditación e incluye cobranzas de ventas anteriores', () => {
  const oldSaleCollection = receipt({ transactionId: 'old-sale-current-collection', tipo: 'Cobranza',
    date: '2026-10-28', acreditacionDate: '2026-11-02', webinarCampaign: '2026-10-28', firstOrigin: 'WEBINAR 28/10' });
  const currentSale = receipt({ transactionId: 'current-sale' });
  const wrongMonth = receipt({ transactionId: 'wrong-month', date: '2026-11-26', acreditacionDate: '2026-10-31' });
  const timestampOnly = receipt({ transactionId: 'timestamp-only', acreditacionDate: '',
    acreditacionDateTime: '2026-11-05T10:00:00-03:00', date: '2026-10-28' });
  const scopedWithoutDate = receipt({ transactionId: 'already-month-scoped', acreditacionDate: '', date: '' });
  const reference = receipt({ transactionId: 'nahuel-reference', person: 'Nahuel Iasci', referenceOnly: true });
  const harness = makeHarness({ details: [oldSaleCollection, currentSale, wrongMonth, timestampOnly,
    scopedWithoutDate, reference, receipt({ transactionId: 'unflagged-iasci', person: 'Nahuel Iasci' }),
    receipt({ transactionId: 'other-sector', sector: 'comercial' })],
  references: [reference, receipt({ ...reference, transactionId: 'reference-wrong-month', acreditacionDate: '2026-10-31' })] });

  assert.deepEqual(plain(harness.getWebinarMonthDetails().map(row => row.transactionId)).sort(),
    ['already-month-scoped', 'current-sale', 'old-sale-current-collection', 'timestamp-only']);
  assert.deepEqual(plain(harness.getWebinarMonthDetails(true).map(row => row.transactionId)), ['nahuel-reference']);
  assert.equal(harness.buildWebinarPersonRows(harness.getWebinarMonthDetails())
    .some(row => row.person === 'Nahuel Iasci'), false);

  harness.state.month = '2026-10';
  assert.deepEqual(plain(harness.getWebinarMonthDetails().map(row => row.transactionId)).sort(),
    ['already-month-scoped', 'wrong-month']);
  harness.state.dashboard.month = '2026-11';
  assert.deepEqual(plain(harness.getWebinarMonthDetails()), [], 'A stale API month cannot populate the current panel');
});

test('las campañas distinguen ambos webinars y no se deducen de la fecha del cobro', () => {
  const { getWebinarCampaign } = makeHarness();
  assert.equal(getWebinarCampaign(receipt({ webinarCampaign: '2026-10-28' })), '2026-10-28');
  assert.equal(getWebinarCampaign(receipt({ webinarCampaign: '2026-11-26' })), '2026-11-26');
  assert.equal(getWebinarCampaign(receipt({ webinarCampaign: '', firstOrigin: 'WEBINAR 28/10', origin: 'Webinar',
    date: '2026-11-26', acreditacionDate: '2026-10-28' })), 'undated');
});

test('el resumen por persona suma los importes de cada comprobante y conserva tasas mixtas', () => {
  const collection = receipt({ transactionId: 'collection', tipo: 'Cobranza', date: '2026-10-28',
    webinarCampaign: '2026-10-28', firstOrigin: 'WEBINAR 28/10', cashArs: 1200,
    baseAmount: 1000, commissionPct: .03, commissionAmount: 30 });
  const sale = receipt({ transactionId: 'sale', cashArs: 2400, baseAmount: 2000,
    commissionPct: .035, commissionAmount: 70 });
  const duplicate = { ...collection, person: '  BRENDA DAMATO  ' };
  const harness = makeHarness({ people: [
    { person: 'Brenda Damato', pct: .03, cashArs: 99999, commissionAmount: 99999 },
    { person: 'Sin movimientos', pct: .035, cashArs: 99999, commissionAmount: 99999 },
  ] });
  const before = JSON.stringify([collection, sale, duplicate]);
  const people = plain(harness.buildWebinarPersonRows([collection, sale, duplicate]));
  assert.equal(people.length, 1);
  const brenda = people[0];
  assert.equal(brenda.person, 'Brenda Damato');
  assert.equal(brenda.sales, 1);
  assert.equal(brenda.collections, 1);
  assert.equal(brenda.transactions, 2);
  assert.equal(brenda.cashArs, 3600);
  assert.equal(brenda.baseAmount, 3000);
  assert.equal(brenda.commissionAmount, 100);
  assert.equal(brenda.pendingCount, 0);
  assert.deepEqual(brenda.rates, [.03, .035]);
  assert.equal(brenda.details.length, 2);
  assert.equal(JSON.stringify([collection, sale, duplicate]), before, 'UI aggregation preserves source receipts');

  const withEmpty = plain(harness.buildWebinarPersonRows([collection, sale], true));
  const empty = withEmpty.find(row => row.person === 'Sin movimientos');
  assert(empty);
  assert.equal(empty.transactions, 0);
  assert.equal(empty.baseAmount, 0);
  assert.equal(empty.commissionAmount, 0);
});

test('Nahuel Iasci no aparece en el resumen Webinar y no se confunde con Nahuel Randazzo', () => {
  const { buildWebinarPersonRows } = makeHarness();
  const people = plain(buildWebinarPersonRows([
    receipt({ person: 'Nahuel Iasci', transactionId: 'shared-receipt' }),
    receipt({ person: 'Nahuel Randazzo', transactionId: 'shared-receipt' }),
  ]));
  assert.equal(people.length, 1);
  assert.deepEqual(people.map(row => row.person), ['Nahuel Randazzo']);
  assert.equal(people.find(row => row.person === 'Nahuel Randazzo').commissionAmount, 30);
});

test('los filtros de campaña y persona separan comprobantes y mantienen los totales mensuales', () => {
  const collection = receipt({ transactionId: 'october-collection', tipo: 'Cobranza',
    webinarCampaign: '2026-10-28', date: '2026-10-28', acreditacionDate: '2026-11-02' });
  const sale = receipt({ transactionId: 'november-sale', cashArs: 2400, baseAmount: 2000,
    commissionPct: .035, commissionAmount: 70 });
  const maria = receipt({ transactionId: 'maria-sale', person: 'María Eugenia Soliz',
    cashArs: 600, baseAmount: 500, commissionAmount: 15 });
  const reference = receipt({ transactionId: 'iasci-reference', person: 'Nahuel Iasci',
    referenceOnly: true, webinarCampaign: '2026-10-28', cashArs: 12000,
    baseAmount: 10000, commissionPct: .09, commissionAmount: 900 });
  const harness = makeHarness({ details: [collection, sale, maria, { ...reference, referenceOnly: false }],
    references: [reference] });
  harness.renderWebinarPanel();
  const panel = harness.element('commissionWebinarPanel').innerHTML;
  assert.match(panel, /option value="2026-10-28"/);
  assert.match(panel, /option value="2026-11-26"/);
  assert.match(panel, /\$4200\.00/);
  assert.match(panel, /\$115\.00/);
  assert.doesNotMatch(panel, /\$16200\.00|\$1015\.00/);
  assert.match(harness.element('commissionWebinarBreakdown').innerHTML, /3% \/ 3\.5%/);

  harness.element('commissionWebinarCampaign').listeners.change({ target: { value: '2026-10-28' } });
  let breakdown = harness.element('commissionWebinarBreakdown').innerHTML;
  assert.match(breakdown, /october-collection/);
  assert.doesNotMatch(breakdown, /november-sale|maria-sale/);
  assert.doesNotMatch(breakdown, /iasci-reference|Nahuel Iasci/);
  assert.match(breakdown, /Total del mes: \$3600\.00 cash/);

  harness.element('commissionWebinarCampaign').listeners.change({ target: { value: '2026-11-26' } });
  harness.element('commissionWebinarPerson').listeners.change({ target: { value: 'Brenda Damato' } });
  breakdown = harness.element('commissionWebinarBreakdown').innerHTML;
  const receipts = breakdown.slice(breakdown.indexOf('<h3 id="commissionWebinarReceiptsHeading"'));
  assert.match(receipts, /november-sale/);
  assert.doesNotMatch(receipts, /october-collection|maria-sale|iasci-reference/);
  harness.renderWebinarPanel();
  assert.match(harness.element('commissionWebinarPanel').innerHTML, /\$4200\.00/);
  assert.match(harness.element('commissionWebinarPanel').innerHTML, /\$115\.00/);

  const referenceHtml = harness.renderWebinarReceipts([reference], true);
  assert.match(referenceHtml, /iasci-reference/);
  assert.match(referenceHtml, /\$12000\.00/);
  assert.doesNotMatch(referenceHtml, /% aplicado|Comisión ARS|\$900\.00/);
});

test('Iasci queda fuera de todos los bloques y filtros Webinar sin borrar sus comisiones de Setting', () => {
  const setting = receipt({ transactionId: 'iasci-setting', person: 'Nahuel Iasci', sector: 'setting' });
  const harness = makeHarness({
    details: [setting, receipt()],
    references: [receipt({ person: 'Nahuel Iasci', transactionId: 'iasci-reference', referenceOnly: true })],
    pending: [receipt({ person: 'Nahuel Iasci', transactionId: 'iasci-pending', webinarCampaign: '2026-09-01' }),
      receipt({ person: 'Nahue', transactionId: 'alias-pending', webinarCampaign: '2026-09-01' })],
    people: [{ person: 'Nahuel Iasci' }, { person: 'Nahue' }, { person: 'Nahuel' }, { person: 'Brenda Damato' }],
    docSales: [{ setter: 'Nahuel Iasci', clientName: 'iasci-doc', aparte: true },
      { setter: 'Nahuel Iasci', clientName: 'iasci-unflagged-doc' },
      { setter: 'Nahue', clientName: 'alias-doc' },
      { setter: 'Brenda Damato', clientName: 'club-other-setter', product: 'Club' }]
  });
  harness.state.webinarPerson = 'Nahuel Iasci';
  const before = JSON.stringify(harness.state.dashboard);
  harness.renderWebinarPanel();
  const html = harness.element('commissionWebinarPanel').innerHTML + harness.element('commissionWebinarBreakdown').innerHTML;
  assert.doesNotMatch(html, /Nahuel Iasci|iasci-|alias-|value="Nahue"|value="Nahuel"|2026-09-01|comisiones-webinar-reference/);
  assert.match(html, /Nahuel Randazzo/);
  assert.match(html, /club-other-setter/);
  assert.match(html, /15%/);
  assert.match(html, /Ventas del webinar por setter · 1 ventas/);
  assert.equal(harness.state.webinarPerson, '');
  assert.equal(JSON.stringify(harness.state.dashboard), before);
  assert.equal(harness.state.dashboard.details.find(row => row.transactionId === setting.transactionId), setting);
});

test('una comisión pendiente permanece pendiente y no se presenta como cero liquidado', () => {
  const pending = receipt({ person: 'Tomás Mórtola', transactionId: 'pending-receipt',
    commissionPct: null, commissionAmount: 0, pendingCommission: true });
  const { buildWebinarPersonRows, renderWebinarReceipts } = makeHarness();
  const [person] = buildWebinarPersonRows([pending]);
  assert.equal(person.pendingCount, 1);
  assert.deepEqual(plain(person.rates), []);
  const html = renderWebinarReceipts([pending]);
  const body = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] || html;
  assert.match(body, /Pendiente/i);
  assert.doesNotMatch(body, /\$0\.00/);

  const mixed = buildWebinarPersonRows([pending, receipt({ person: pending.person, transactionId: 'known-receipt' })])[0];
  assert.equal(mixed.pendingCount, 1);
  assert.equal(mixed.commissionAmount, 30);
  assert.deepEqual(plain(mixed.rates), [.03]);
});

test('los comprobantes escapan datos y permiten abrir el recibo original de Notion', () => {
  const { renderWebinarReceipts } = makeHarness();
  const row = receipt({ clientName: 'Paula <img src=x onerror=alert(1)>',
    person: 'Brenda & "Equipo"', product: 'MEG <script>', ghlid: 'contact-123' });
  const html = renderWebinarReceipts([row]);
  assert.match(html, /Paula &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /Brenda &amp; &quot;Equipo&quot;/);
  assert.match(html, /MEG &lt;script&gt;/);
  assert.doesNotMatch(html, /<img|<script|href="javascript:/i);
  assert.match(html, /href="https:\/\/www\.notion\.so\/11111111111141118111111111111111"/);
  assert.match(html, /href="https:\/\/example\.test\/contacts\/contact-123"/);
  assert.match(html, /2026-11-28/);
  assert.match(html, /\$30\.00/);
});

test('personas solo pendientes aparecen en el selector y respetan campaña, persona y tipo', () => {
  const pending = [
    receipt({ transactionId: 'pending-sale', person: 'Solo pendiente', webinarCampaign: '2026-10-28', recordedCashArs: 1500 }),
    receipt({ transactionId: 'pending-collection', person: 'Solo pendiente', webinarCampaign: '2026-10-28',
      tipo: 'Cobranza', recordedCashArs: 2500 }),
    receipt({ transactionId: 'other-pending', person: 'Otra persona', webinarCampaign: '2026-11-26' }),
  ].map(row => ({ ...row, reason: 'Verificación pendiente', cashArs: 9000 }));
  const harness = makeHarness({ pending, details: [receipt({ transactionId: 'payable-sale' })] });
  harness.renderWebinarPanel();
  const panel = harness.element('commissionWebinarPanel').innerHTML;
  assert.match(panel, /option value="Solo pendiente"/);
  assert.match(panel, /\$1200\.00/);
  assert.match(panel, /\$30\.00/);
  assert.doesNotMatch(panel, /\$1500\.00|\$2500\.00|\$9000\.00|\$27000\.00/);
  harness.element('commissionWebinarCampaign').listeners.change({ target: { value: '2026-10-28' } });
  harness.element('commissionWebinarPerson').listeners.change({ target: { value: 'Solo pendiente' } });
  harness.element('commissionWebinarType').listeners.change({ target: { value: 'cobranza' } });
  const breakdown = harness.element('commissionWebinarBreakdown').innerHTML;
  assert.match(breakdown, /pending-collection/);
  assert.doesNotMatch(breakdown, /pending-sale|other-pending/);
  assert.match(breakdown, /<details class="comisiones-webinar-pending" open>/);
  assert.match(breakdown, /Comprobantes por revisar/);
  assert.match(breakdown, /Monto registrado ARS/);
  assert.match(breakdown, /\$2500\.00/);
  assert.doesNotMatch(breakdown, /\$1500\.00/);
  assert.match(breakdown, /Fuera del total liquidable/);
});

test('el monto registrado pendiente distingue ausencia de datos, cero y un importe conocido', () => {
  const pending = [
    receipt({ transactionId: 'missing-amount' }),
    receipt({ transactionId: 'null-amount', recordedCashArs: null }),
    receipt({ transactionId: 'zero-amount', recordedCashArs: 0 }),
    receipt({ transactionId: 'known-amount', recordedCashArs: 1234.5 }),
  ];
  const harness = makeHarness({ pending });
  harness.renderWebinarPanel();
  const breakdown = harness.element('commissionWebinarBreakdown').innerHTML;
  const pendingSection = breakdown.match(/<details class="comisiones-webinar-pending" open>[\s\S]*?<\/details>/)?.[0];
  assert(pendingSection, 'Review receipts are visible by default');
  const rows = [...pendingSection.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(match => match[1]);
  for (const id of ['missing-amount', 'null-amount']) {
    const row = rows.find(value => value.includes(id));
    assert.match(row, /<td>—<\/td>/);
    assert.doesNotMatch(row, /\$0\.00/);
  }
  assert.match(rows.find(value => value.includes('zero-amount')), /<td>\$0\.00<\/td>/);
  assert.match(rows.find(value => value.includes('known-amount')), /<td>\$1234\.50<\/td>/);
  assert.doesNotMatch(harness.element('commissionWebinarPanel').innerHTML, /\$1234\.50/);
});

test('el resumen de Randazzo no ofrece un porcentaje mensual global', () => {
  const harness = makeHarness();harness.renderWebinarPanel();
  const html=harness.element('commissionWebinarPanel').innerHTML;
  assert.match(html,/Comisiones por webinar/);
  assert.doesNotMatch(html,/commissionWebinarNahuelPct|saveWebinarNahuelPct/);
  assert.deepEqual(harness.saveCalls,[]);
});

test('Club muestra bruto, descuentos y 15% sobre el neto en comprobantes y ventas del documento', () => {
  const financials = { grossArs: 39500, ivaArs: 6855.371900826445, iibbArs: 1142.5619834710744,
    paymentFeesArs: 2053.3471074380163, netTotalArs: 29448.719008264463 };
  const club = receipt({ product: 'Club', cashArs: 39500, baseAmount: financials.netTotalArs,
    commissionPct: .15, commissionAmount: financials.netTotalArs * .15, ...financials });
  const harness = makeHarness({ details: [club], docSales: [
    { setter: club.person, clientName: 'Club con comisión', product: 'Club', club: true, receiptCashArs: 39500,
      receiptFinancials: financials, commissionBaseArs: club.baseAmount, commissionPct: .15, commissionAmount: club.commissionAmount },
    { setter: club.person, clientName: 'Club sin comprobante', product: 'Club', club: true, receiptCashArs: null,
      receiptFinancials: null, commissionBaseArs: null, commissionPct: null, commissionAmount: null }
  ] });
  harness.renderWebinarPanel();
  const html = harness.element('commissionWebinarBreakdown').innerHTML;
  const doc = html.slice(html.indexOf('<section class="comisiones-webinar-doc">'), html.indexOf('<h3 id="commissionWebinarReceiptsHeading"'));
  const receipts = html.slice(html.indexOf('<h3 id="commissionWebinarReceiptsHeading"'));
  for (const section of [doc, receipts]) {
    assert.match(section, /\$39500\.00/);
    assert.match(section, /IVA: \$6855\.37/);
    assert.match(section, /IIBB: \$1142\.56/);
    assert.match(section, /Gastos de cobro: \$2053\.35/);
    assert.match(section, /\$29448\.72/);
    assert.match(section, /15%/);
    assert.match(section, /\$4417\.31/);
    assert.doesNotMatch(section, /\$5925\.00/);
  }
  assert.match(doc, /15% sobre \$29448\.72 netos/);
  const missingRow = [...doc.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].find(match => match[1].includes('Club sin comprobante'))[1];
  assert.doesNotMatch(missingRow, /IVA:|IIBB:|Gastos de cobro:|15%|\$0\.00/);
  assert.doesNotMatch(html, /Cash neto ARS/);
  assert.match(html, /Cash cobrado ARS/);
  assert.doesNotMatch(harness.renderWebinarReceipts([receipt({ ...financials, product: 'MEG' })]), /Gastos de cobro:/);
});

test('la venta Club de Luis aparece en diciembre bajo María Eugenia aunque no haya campaña fechada', () => {
  const service = require('../modules/metricasv2/services/commissions.service');
  const month = '2026-12';
  const details = service._test.buildTransactionDetails({
    monthKey: month, config: service.normalizeConfig(service.DEFAULT_CONFIG), settersRows: [],
    comprobantesRows: [{
      id: '9be3b145-09f6-4034-ade7-a78beaa0248f', ghlid: '5Zg2KYOyXVKZxdCo2wlc',
      cliente_format: 'Luis Ovando', responsable_venta: 'Carola Damato', producto_format: 'Club',
      tipo: 'Venta', estado: 'Conciliado', f_venta: '2026-12-17', f_acreditacion: '2026-12-17',
      medios_de_pago_format: 'Mercado Pago', cash_ar: 39500, origen_actual: 'Reservas · /metodomeg'
    }]
  });
  const harness = makeHarness({ details, month });
  harness.renderWebinarPanel();
  const panel = harness.element('commissionWebinarPanel').innerHTML;
  assert.match(panel, /María Eugenia Soliz/);
  assert.match(panel, /4417\.31/);
  assert.doesNotMatch(panel, /14724\.36/);
  assert.match(harness.element('commissionWebinarBreakdown').innerHTML, /Luis Ovando/);
});
