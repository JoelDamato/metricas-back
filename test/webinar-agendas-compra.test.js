const test = require('node:test');
const assert = require('node:assert/strict');
const webinarDoc = require('../modules/commercial-objectives/webinar-doc');

test('la columna Compra usa sólo las cuatro etiquetas pedidas', () => {
  assert.deepEqual(webinarDoc.purchaseLabels([], false), ['No compró']);
  assert.deepEqual(webinarDoc.purchaseLabels(['Club'], true), ['Compró Club']);
  assert.deepEqual(webinarDoc.purchaseLabels(['Meg 2.1'], false), ['Compró MEG']);
  assert.deepEqual(webinarDoc.purchaseLabels(['Costos Rentables'], false), ['Compró Costos Rentables']);
});

test('agendaTable: una fila por persona del doc y suma ventas vivas por ghlid', () => {
  const base = webinarDoc.agendaTable();
  assert.equal(base.length, webinarDoc.doc.rows.length);
  const counts = base.reduce((acc, r) => (acc[r.compra.join('+')] = (acc[r.compra.join('+')] || 0) + 1, acc), {});
  assert.deepEqual(counts, { 'No compró': 62, 'Compró Club': 5, 'Compró Costos Rentables': 4, 'Compró MEG': 1 });
  const target = base.find(r => r.compra[0] === 'No compró');
  const live = webinarDoc.agendaTable([{ ghlid: target.ghlid, producto_format: 'MEG 2.1' }])
    .find(r => r.ghlid === target.ghlid);
  assert.deepEqual(live.compra, ['Compró MEG']);
});
