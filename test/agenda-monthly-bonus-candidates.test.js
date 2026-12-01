const { test } = require('node:test');
const assert = require('node:assert/strict');
const supabase = require('../modules/metricasv2/services/supabase.service');
const router = require('../modules/settlements/router');

test('liquidación ofrece un único bono mensual cuando dos personas superan el 40%', async t => {
  t.mock.method(supabase, 'listAllRows', async resource => resource === 'comprobantes' ? [
    { responsable_venta: 'Carlos Tu', cash_collected_neto: 450 },
    { responsable_venta: 'Patricia Conti', cash_collected_neto: 550 }
  ].map(row => ({ ...row, producto_format: 'MEG', f_acreditacion: '2026-11-04', estado: 'Conciliado' })) : []);
  t.mock.method(supabase, 'getAgendaBonusRules', async () => ({}));
  t.mock.method(supabase, 'getReportesPremioConfig', async () => ({}));
  t.mock.method(supabase, 'getKpiCloserRules', async () => ({}));
  t.mock.method(supabase, 'getAgendaCheckpoints', async () => ({ entries: [] }));
  const users = ['Carlos Tu', 'Patricia Conti'].map((nombre, i) => ({ nombre, email: `person${i}@example.com`, raw: { nombre } }));
  const rows = await router._test.candidates('2026-11', { movementRows: [], bonusCandidates: [] }, users);
  const monthly = rows.filter(row => row.source_key === 'sistema-agendas:concentracion');
  assert.equal(monthly.length, 1);
  assert.equal(monthly[0].person_name, 'Patricia Conti');
  assert.equal(monthly[0].amount, 40);
});
