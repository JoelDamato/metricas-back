const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const service = require('../modules/metricasv2/services/comprobantes-direct.service');

const USER = { email: 'closer@example.com', nombre: 'Closer Prueba', role: 'comercial' };
const lookup = async (setter, getWebinarSetter) => (await service.lookupClient('lead-direct-123', USER, {
  allowOperationalUser: true,
  repository: {
    getLead: async () => ({ id: 'lead-1', ghlid: 'lead-direct-123', nombre: 'Cliente', setter }),
    getSale: async () => null,
    ...(getWebinarSetter ? { getWebinarSetter } : {})
  }
})).setter;

test('la búsqueda del cliente informa el setter y distingue vacío de no consultado', async () => {
  assert.equal(await lookup(' Nahuel Iasci ', async () => 'Otra persona'), 'Nahuel Iasci');
  assert.equal(await lookup(null, async () => 'Setter Webinar'), 'Setter Webinar');
  assert.equal(await lookup('', async () => ''), '');
  assert.equal(await lookup(null), '');
  assert.equal(await lookup(null, async () => { throw new Error('sin conexión'); }), null);
});

const script = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/views/carga-comprobantes.page.js'), 'utf8');
const render = script.slice(script.indexOf('  function renderPreview(payload)'), script.indexOf('  function closeSuccessPopup()'));
function preview(client, tipo) {
  const context = {
    state: { isSubmitting: false, client },
    refs: { previewAlerts: {}, previewGrid: {}, previewSection: { scrollIntoView() {} }, confirmSubmitBtn: {}, editPreviewBtn: {} },
    buildPreviewWarnings: () => [], countDraftOperations: () => 1, previewRowsFromPayload: () => [], escapeHtml: value => value
  };
  vm.runInNewContext(`${render}\nrenderPreview({ tipo: '${tipo}' });`, context);
  return context.refs;
}

test('la revisión avisa si falta el setter, sin impedir confirmar', () => {
  for (const tipo of ['Venta', 'Cobranza']) {
    const refs = preview({ setter: '' }, tipo);
    assert.match(refs.previewAlerts.innerHTML, /no tiene setter/);
    assert.equal(refs.previewAlerts.hidden, false);
    assert.equal(refs.confirmSubmitBtn.disabled, false);
  }
});

test('la revisión no avisa con setter, sin dato confirmado o en devoluciones', () => {
  for (const [client, tipo] of [[{ setter: 'Nahuel Iasci' }, 'Venta'], [{ setter: null }, 'Venta'], [{ setter: '' }, 'Devolución'], [null, 'Venta']]) {
    const { previewAlerts } = preview(client, tipo);
    assert.doesNotMatch(previewAlerts.innerHTML, /no tiene setter/);
    assert.equal(previewAlerts.hidden, true);
  }
});
