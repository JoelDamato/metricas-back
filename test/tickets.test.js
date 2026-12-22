const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRouter } = require('../modules/tickets/router');
const { createStore } = require('../modules/tickets/store');
const access = require('../modules/auth/access');
test('shared tickets persist, validate uploads and restrict status changes', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tickets-test-'));
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { if (req.headers['x-role']) req.authUser = { role: req.headers['x-role'], nombre: 'Equipo' }; next(); });
  const store = createStore(directory);
  await store.mutate(rows => rows.push(
    { id: 'old-synced', notion: { pageId: 'old-page', status: 'synced' }, image: { mime: 'image/png', data: 'AA==' } },
    { id: 'old-pending', notion: { status: 'pending_sync' } },
    { id: 'old-local' }
  ));
  app.use('/tickets', createRouter(store));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/tickets`;
  const call = (suffix = '', options = {}, role = 'comercial') => fetch(url + suffix, { ...options, headers: { 'x-role': role, ...options.headers } });
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.deepEqual(await (await call()).json(), { tickets: [], canManage: false });
    assert.equal((await call('/old-synced/image')).status, 404);
    assert.equal((await call('/notion/old-page')).status, 404);
    assert.equal((await call('/old-pending/sync', { method: 'POST' }, 'total')).status, 404);
    const invalid = new FormData(); invalid.set('subject', ''); invalid.set('detail', 'Algo');
    assert.equal((await call('', { method: 'POST', body: invalid })).status, 400);
    const badImage = new FormData(); badImage.set('subject', 'Asunto'); badImage.set('detail', 'Detalle'); badImage.set('image', new Blob(['<svg/>'], { type: 'image/png' }), 'test.png');
    assert.equal((await call('', { method: 'POST', body: badImage })).status, 400);
    const form = new FormData(); form.set('subject', 'Ayuda'); form.set('detail', 'Detalle'); form.set('image', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG1sAAAAASUVORK5CYII=', 'base64')], { type: 'image/png' }), 'capture.png');
    const created = await call('', { method: 'POST', body: form }); assert.equal(created.status, 201);
    const { ticket } = await created.json();
    assert.equal(ticket.source, 'central');
    assert.equal(ticket.status, 'Abierto');
    assert.equal(ticket.hasImage, true);
    assert.equal(ticket.image, undefined);
    assert.equal(ticket.notion, undefined);
    const list = await (await call('', {}, 'csm')).json();
    assert.deepEqual(list.tickets, [ticket]);
    assert.equal((await call(`/${ticket.id}/image`, {}, 'csm')).headers.get('content-type'), 'image/png');
    const patch = { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Resuelto' }) };
    assert.equal((await call(`/${ticket.id}`, patch)).status, 403);
    assert.equal((await call('/old-synced', patch, 'total')).status, 404);
    assert.equal((await call(`/${ticket.id}`, patch, 'total')).status, 200);
    const saved = await createStore(directory).read();
    assert.equal(saved.find(row => row.id === ticket.id).status, 'Resuelto');
    assert.equal(saved.find(row => row.id === 'old-synced').notion.pageId, 'old-page');
    const updatedList = await (await call('', {}, 'total')).json();
    assert.equal(updatedList.canManage, true);
    assert.equal(updatedList.tickets[0].status, 'Resuelto');
    const concurrent = createStore(directory);
    await Promise.all(Array.from({ length: 10 }, (_, i) => concurrent.mutate(rows => rows.push({ id: String(i) }))));
    assert.equal((await concurrent.read()).length, 14);
  } finally { await new Promise(resolve => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); }
});
test('tickets accessible despite custom page restrictions', () => {
  for (const role of ['total', 'comercial', 'csm']) {
    const user = { role, email: 'test@example.com', access_config: { allowedPages: ['marketing.html'] } };
    assert.equal(access.canAccessPageForUser(user, 'tickets.html'), true);
    const permissions = access.getUserPermissions(user);
    if (permissions.allowedPages) assert.ok(permissions.allowedPages.includes('tickets.html'));
  }
  assert.equal(access.canAccessPageForUser(null, 'tickets.html'), false);
});
