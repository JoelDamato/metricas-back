const test = require('node:test');
const assert = require('node:assert/strict');
const service = require('../modules/metricasv2/services/commissions.service');
const { validateConfig } = require('../modules/metricasv2/services/commission-config-validation');
const config = service.normalizeConfig({ global: { includeOnlyVerified: false, webinarNahuelRandazzoPct: .025 } });
const base = { tipo: 'Venta', estado: 'Conciliado', f_acreditacion: '2026-11-02', cash_ar: 100000, tc: 1000, producto_format: 'MEG', origen_actual: 'Webinar' };
const run = (rows, rules = config, monthKey = '2026-11') => service._test.buildWebinarNahuelSummary({ monthKey, config: rules, comprobantesRows: rows });
test('Nahuel Randazzo cobra sobre todo el CC webinar una vez, sin depender de setters ni excluir Club', () => {
  const sale = { ...base, id: 'sale', webinarSetters: ['Brenda', 'Valentina'] };
  const summary = run([sale, sale, { ...base, id: 'no-setter' }, { ...base, id: 'club', producto_format: 'Club' },
    { ...base, id: 'setter-apset', origen_actual: 'Postulación MEG - APSET', primer_origen: 'Instagram', webinarSetters: ['Nahuel Iasci'] },
    { ...base, id: 'setter-auditoria', origen_actual: 'Postulación MEG - AUDITORIA', primer_origen: 'Postulación MEG - Clases', webinarSetters: ['Maria Soliz'] },
    { ...base, id: 'contact-origin', receiptOrigin: '', receiptFirstOrigin: '', webinarSetters: ['Brenda'] },
    { ...base, id: 'other', origen_actual: 'VSL' }]);
  assert.equal(summary.person, 'Nahuel Randazzo');
  assert.equal(summary.cashArs, 300000);
  assert.equal(summary.transactions, 3);
  assert.equal(summary.commissionAmount, 7500);
});
test('acredita las cobranzas en su mes, incluso con una venta webinar de un mes anterior', () => {
  const saleId = '10000000-0000-4000-8000-000000000001';
  const rows = [
    { ...base, id: saleId, ghlid: 'contact', f_acreditacion: '2026-10-28', producto_format: 'Club' },
    { ...base, id: 'payment', ghlid: 'contact', tipo: 'Cobranza', origen_actual: '', venta_relacionada: saleId, cash_ar: 60000 },
    { ...base, id: 'pending', estado: 'Pendiente' },
    { ...base, id: 'bounced', rebotar_pago: true },
    { ...base, id: 'future', f_acreditacion: '2026-12-01' }
  ];
  const summary = run(rows);
  assert.equal(summary.cashArs, 60000);
  assert.equal(summary.transactions, 1);
  assert.equal(summary.commissionAmount, 1500);
  assert.equal(run(rows, config, '2026-10').cashArs, 100000);
});

test('una cobranza sin origen propio hereda el webinar solo de una venta vinculada del mismo cliente', () => {
  const saleId = '10000000-0000-4000-8000-000000000002';
  const collection = { ...base, tipo: 'Cobranza', origen_actual: '', ghlid: 'same' };
  const rows = [
    { ...base, id: saleId, ghlid: 'same', f_acreditacion: '2026-10-30' },
    { ...collection, id: 'unlinked', webinarSetters: ['Nahuel Iasci'] },
    { ...collection, id: 'wrong-contact', ghlid: 'other', venta_relacionada: saleId },
    { ...collection, id: 'linked', venta_relacionada: saleId, cash_ar: 50000 },
    { ...collection, id: 'with-own-origin', primer_origen: 'WEBINAR 28/10', cash_ar: 25000 }
  ];
  assert.equal(run(rows).cashArs, 75000);
  assert.equal(run(rows).transactions, 2);
});

test('respeta la verificación y guarda el porcentaje sin alterar otras reglas', () => {
  const rules = service.normalizeConfig({ global: { webinarNahuelRandazzoPct: .05 } });
  assert.equal(run([{ ...base, id: 'unverified', verificacion_comisiones: 'Error' }], rules).cashArs, 0);
  assert.equal(service.normalizeConfig(rules).global.webinarNahuelRandazzoPct, .05);
  assert.equal(service.normalizeConfig({}).global.webinarNahuelRandazzoPct, 0);
  for (const value of [-.01, 1.01, '5', NaN]) assert.throws(() => validateConfig({ global: { webinarNahuelRandazzoPct: value } }));
  assert.doesNotThrow(() => validateConfig({ global: { webinarNahuelRandazzoPct: 0 } }));
});

test('input previsualiza comisión, guarda un parche mensual y bloquea meses cerrados', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const source = fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js', 'utf8');
  const code = source.slice(source.indexOf('  function renderWebinarPanel()'), source.indexOf('  function refreshCommissionViews()'));
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { value: '5', validity: { valid: true }, listeners: {}, reportValidity: () => true,
      addEventListener(event, listener) { this.listeners[event] = listener; } });
    return elements.get(id);
  };
  const saved = [];
  const state = { month: '2026-11', dashboard: { webinarNahuel: { cashArs: 200000, pct: .025, commissionAmount: 5000 }, locked: false } };
  const context = { state, document: { getElementById: element, querySelectorAll: () => [] }, formatCurrency: value => String(value),
    formatInteger: value => String(value ?? 0), getMonthLabel: value => value,
    normalizeText: value => String(value || '').toLowerCase().trim(),
    isNahuelSetter: value => ['nahuel iasci', 'nahue', 'nahuel'].includes(String(value || '').toLowerCase().trim()),
    formatPercent: value => String(value), escapeHtml: value => String(value), monthInput: {},
    window: { metricasApi: { saveCommissionConfig: async patch => saved.push(patch) } }, loadPage: async () => {} };
  vm.createContext(context);
  vm.runInContext(`${code}\nrenderWebinarPanel();`, context);
  assert.match(element('commissionWebinarPanel').innerHTML, /Cash collected de webinar acreditado en 2026-11/);
  element('commissionWebinarNahuelPct').listeners.input();
  assert.equal(element('commissionWebinarNahuelAmount').textContent, '10000');
  await element('saveWebinarNahuelPct').listeners.click();
  assert.equal(saved[0].month, '2026-11');
  assert.equal(saved[0].config.global.webinarNahuelRandazzoPct, .05);
  assert.deepEqual(Object.keys(saved[0].config.global), ['webinarNahuelRandazzoPct']);
  state.dashboard.locked = true;
  vm.runInContext('renderWebinarPanel();', context);
  assert.match(element('commissionWebinarPanel').innerHTML, /Mes cerrado/);
  await element('saveWebinarNahuelPct').listeners.click();
  assert.equal(saved.length, 1);
});
