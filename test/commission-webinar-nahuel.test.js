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

test('el resumen muestra venta y cobranza por webinar y distingue tasas pendientes de un cero definido', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const source = fs.readFileSync('public/metricas-v2/js/views/comisiones.page.js', 'utf8');
  const code = source.slice(source.indexOf('  function renderNahuelWebinarSummary('), source.indexOf('  function getWebinarCampaign(row)'));
  const context = {state:{month:'2026-11'},formatCurrency:value=>'$'+value,formatPercent:value=>value*100+'%',
    formatInteger:String,escapeHtml:String,getMonthLabel:String,formatDetailDate:String,webinarCampaignLabel:String};
  vm.createContext(context);vm.runInContext(code,context);
  const data={salesCashArs:100000,collectionsCashArs:50000,salesCommissionArs:2000,collectionsCommissionArs:1000,commissionAmount:3000,knownCommissionArs:3000,
    campaigns:[{campaign:'2026-10-28',pct:.02,revision:1,sales:1,collections:1,salesCashArs:100000,collectionsCashArs:50000,salesCommissionArs:2000,collectionsCommissionArs:1000,commissionAmount:3000}],details:[]};
  const html=context.renderNahuelWebinarSummary(data,'');
  for(const text of ['Comisión ventas','Comisión cobranzas','2026-10-28','$2000','$1000','$3000','data-nahuel-save'])assert(html.includes(text),text);
  assert.doesNotMatch(html,/Guardar porcentaje del mes/);
  assert.doesNotMatch(context.renderNahuelWebinarSummary(data,'disabled'),/data-nahuel-save/);
  data.campaigns[0].pct=null;data.campaigns[0].commissionAmount=null;data.pendingTransactions=2;
  assert.match(context.renderNahuelWebinarSummary(data,''),/Sin definir/);
  assert.match(context.renderNahuelWebinarSummary(data,''),/Subtotal calculado/);
});
