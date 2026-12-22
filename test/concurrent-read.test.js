const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createConcurrentRead } = require('../modules/metricasv2/services/concurrent-read');

test('dos meses comparten sólo la lectura común en curso y reciben copias independientes', async () => {
  const read = createConcurrentRead();
  let calls = 0;
  let finish;
  const load = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  const december = read('all-receipts', load);
  const november = read('all-receipts', load);
  await Promise.resolve();
  assert.equal(calls, 1);
  finish([{ id: 'receipt', nested: { cash: 100 } }]);
  const [a, b] = await Promise.all([december, november]);
  a[0].nested.cash = 0;
  assert.equal(b[0].nested.cash, 100);
  assert.deepEqual(await read('all-receipts', async () => { calls++; return [{ cash: 200 }]; }), [{ cash: 200 }]);
  assert.equal(calls, 2); // A later visit sees fresh data, even immediately after the first one.
});

test('filtros distintos no se mezclan y los fallos permiten reintentar', async () => {
  const read = createConcurrentRead();
  assert.deepEqual(await Promise.all([
    read('agendas-november', async () => 11), read('agendas-december', async () => 12)
  ]), [11, 12]);
  await Promise.all([
    assert.rejects(read('receipts', async () => { throw new Error('offline'); }), /offline/),
    assert.rejects(read('receipts', async () => 0), /offline/)
  ]);
  assert.equal(await read('receipts', async () => 42), 42);
});
