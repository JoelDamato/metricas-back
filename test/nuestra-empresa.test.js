const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const access = require('../modules/auth/access');
const leer = (p) => fs.readFileSync(path.join(__dirname, '../public/metricas-v2', p), 'utf8');

test('Nuestra Empresa: la ve todo el equipo con sesión, aunque tenga páginas personalizadas', () => {
  for (const role of ['total', 'comercial', 'csm']) {
    const user = { role, email: 'test@example.com', access_config: { allowedPages: ['marketing.html'] } };
    assert.equal(access.canAccessPageForUser(user, 'nuestra-empresa.html'), true);
    const { allowedPages } = access.getUserPermissions(user);
    if (allowedPages) assert.ok(allowedPages.includes('nuestra-empresa.html'));
  }
  assert.equal(access.canAccessPageForUser(null, 'nuestra-empresa.html'), false);
  assert.match(leer('js/auth-shell.js'), /href="\/views\/nuestra-empresa\.html"/);
});

test('Nuestra Empresa: bloques en orden, cada botón lleva al suyo y sin las notas internas', () => {
  const html = leer('views/nuestra-empresa.html');
  const orden = ['mision', 'vision', 'valores', 'cultura', 'organigrama'];
  assert.deepEqual([...html.matchAll(/<section[^>]* id="([a-z]+)"/g)].map((m) => m[1]), orden);
  assert.deepEqual([...html.matchAll(/href="#([a-z]+)"/g)].map((m) => m[1]), orden);
  assert.equal((html.match(/<li>/g) || []).length, 6 + 15);
  assert.doesNotMatch(html, /programador|no publicar/i);
});
