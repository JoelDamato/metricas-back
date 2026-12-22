const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../public/metricas-v2/js/views/settlements.page.js'), 'utf8');
const INBOX = '/api/metricas/settlements/pending-bonuses';
const SETTLEMENTS = '/api/metricas/settlements?month=';
const flush = () => new Promise(resolve => setImmediate(resolve));
const dataKey = name => name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

class Element {
  constructor(tag = 'div', attributes = {}) {
    this.tag = tag;
    this.attributes = { ...attributes };
    this.dataset = Object.fromEntries(Object.entries(attributes).filter(([name]) => name.startsWith('data-')).map(([name, value]) => [dataKey(name), value]));
    this.value = attributes.value || '';
    this.hidden = Object.hasOwn(attributes, 'hidden');
    this.disabled = Object.hasOwn(attributes, 'disabled');
    this.style = {};
    this.listeners = new Map();
    this.children = [];
    this.renderCount = 0;
    this.textContent = '';
  }
  get innerHTML() { return this.html || ''; }
  set innerHTML(html) {
    this.html = html;
    this.renderCount++;
    this.children = [];
    const tags = /<([a-z][\w-]*)\b([^>]*)>/gi;
    let match;
    while ((match = tags.exec(html))) {
      const attributes = {};
      for (const attribute of match[2].matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) attributes[attribute[1]] = attribute[2] ?? '';
      const child = new Element(match[1], attributes);
      if (match[1] === 'form') {
        child.innerHTML = html.slice(tags.lastIndex, html.indexOf('</form>', tags.lastIndex));
        child.elements = Object.fromEntries(child.children.filter(node => node.attributes.name).map(node => [node.attributes.name, node]));
      }
      if (match[1] === 'select') {
        const options = html.slice(tags.lastIndex, html.indexOf('</select>', tags.lastIndex));
        const first = options.match(/<option(?: value="([^"]*)")?[^>]*>([^<]*)/);
        child.value = first?.[1] ?? first?.[2] ?? '';
      }
      this.children.push(child);
    }
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  matches(selector) {
    const attribute = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    return attribute ? Object.hasOwn(this.attributes, attribute[1]) && (attribute[2] === undefined || this.attributes[attribute[1]] === attribute[2]) : this.tag === selector;
  }
  querySelectorAll(selector) { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }
  dispatchEvent(event) {
    event.target = this;
    this.lastHandlers = [...(this.listeners.get(event.type) || []), ...(this['on' + event.type] ? [this['on' + event.type]] : [])].map(callback => callback(event));
    return true;
  }
  click() { this.dispatchEvent(new TestEvent('click')); }
}

class TestEvent {
  constructor(type, options = {}) { this.type = type; Object.assign(this, options); }
  preventDefault() { this.defaultPrevented = true; }
}

function mount({ personal = false, search = '' } = {}) {
  const root = new Element('section', { 'data-mode': personal ? 'personal' : 'admin', 'data-month': 'month' });
  root.hidden = personal;
  const month = new Element('input', { value: '2026-12' });
  const tab = new Element('button', { 'data-tab': 'settlement', 'aria-selected': 'false' });
  const personalTabs = ['details', 'settlement'].map(view => new Element('button', { 'data-personal-view': view }));
  const summary = new Element();
  const panels = [new Element(), new Element()];
  const reload = new Element('button');
  const requests = [];
  const events = [];
  const document = {
    getElementById(id) { return { settlementRoot: root, month, commercialAreaSummary: summary, commercialAreaReload: reload, reloadCommissions: reload }[id] || null; },
    querySelector(selector) {
      if (selector === '[data-tab="settlement"]') return tab;
      return personalTabs.find(button => button.matches(selector)) || null;
    },
    querySelectorAll(selector) { return selector === '[data-personal-view]' ? personalTabs : selector === '.commercial-area-panel' ? panels : []; }
  };
  const request = (method, url, payload) => new Promise((resolve, reject) => requests.push({ method, url, payload, resolve, reject }));
  const window = {
    http: { getJson: (url, options) => request('GET', url, options), postJson: (url, payload) => request('POST', url, payload) },
    dispatchEvent(event) { events.push(event.type); }
  };
  vm.runInNewContext(script, { document, window, location: { search }, URLSearchParams, Event: TestEvent, CustomEvent: TestEvent, crypto: { randomUUID: () => 'request-key' }, prompt: () => 'Corrección de importe' });
  return {
    root, month, tab, reload, summary, panels, requests, events,
    open() {
      if (personal) personalTabs[1].click();
      else { tab.setAttribute('aria-selected', 'true'); tab.click(); }
    },
    hide() {
      if (personal) personalTabs[0].click();
      else tab.setAttribute('aria-selected', 'false');
    },
    changeMonth(value) { month.value = value; month.dispatchEvent(new TestEvent('change')); },
    get settlements() { return requests.filter(item => item.url.startsWith(SETTLEMENTS)); },
    get inboxes() { return requests.filter(item => item.url === INBOX); },
    get posts() { return requests.filter(item => item.method === 'POST'); }
  };
}

function settlement({ approver = true, name = 'Patricia Conti', canManage = true } = {}) {
  return {
    canApprove: approver, canManage, locked: false,
    rows: [{ email: 'patricia@example.test', name, openingBalance: 0, commission: 100, bonuses: 0, withdrawals: 0, total: 100, entries: [
      { id: 'movement-1', effective_date: '2026-12-01', kind: 'bono', concept: 'Bono anterior', currency: 'ARS', amount: 45000, amount_ars: 45000, exchange_rate: 1, status: 'approved', created_by: 'nadia@example.test', created_at: '2026-12-01T12:00:00Z' }
    ] }],
    candidates: [{ person_email: 'patricia@example.test', person_name: name, source_key: 'agenda:ranking', concept: 'Ranking de puntos', currency: 'ARS', amount: 45000, ready: true }]
  };
}

const pending = (month = '2026-11', count = 7) => ({ months: [{ month, pendingCount: count, totals: { USD: 700, ARS: 45000 } }], pendingCount: count });

test('la vista admin carga al abrir Liquidaciones y no consulta pendientes para un closer', async () => {
  const app = mount();
  app.changeMonth('2026-11');
  app.reload.click();
  await flush();
  assert.equal(app.requests.length, 0);
  app.open();
  await flush();
  assert.equal(app.settlements.length, 1);
  assert.equal(app.inboxes.length, 0);
  app.settlements[0].resolve(settlement({ approver: false, canManage: false }));
  await flush();
  assert.equal(app.inboxes.length, 0);
  assert.equal(app.root.querySelector('[data-bonus-inbox]'), null);
  assert.match(app.root.innerHTML, /Patricia Conti/);
});

test('la bandeja llega sin bloquear ni reemplazar el formulario y abre el mes mediante change', async () => {
  const app = mount();
  let globalChanges = 0;
  app.month.addEventListener('change', event => { globalChanges++; assert.equal(event.bubbles, true); });
  app.open(); await flush();
  app.settlements[0].resolve(settlement()); await flush();
  assert.equal(app.inboxes.length, 1);
  assert.equal(app.inboxes[0].payload.fresh, true);
  const form = app.root.querySelector('[data-form]');
  form.elements.amount.value = '123';
  const renders = app.root.renderCount;
  app.inboxes[0].resolve(pending()); await flush();
  assert.equal(app.root.renderCount, renders);
  assert.equal(app.root.querySelector('[data-form]'), form);
  assert.equal(form.elements.amount.value, '123');
  const holder = app.root.querySelector('[data-bonus-inbox]');
  assert.match(holder.innerHTML, /Bonos pendientes de aprobación/);
  assert.match(holder.innerHTML, /7 bonos pendientes/);
  assert.match(holder.innerHTML, /USD 700 · ARS 45\.000/);
  assert.match(app.root.innerHTML, /Ranking de puntos/);
  holder.querySelector('[data-bonus-month]').click(); await flush();
  assert.equal(app.month.value, '2026-11');
  assert.equal(globalChanges, 1);
  assert.equal(app.settlements[1].url, SETTLEMENTS + '2026-11');
  assert.equal(app.posts.length, 0);
});

test('la vista personal mantiene sus paneles y carga sólo al abrir la liquidación', async () => {
  const app = mount({ personal: true });
  app.changeMonth('2026-11'); await flush();
  assert.equal(app.requests.length, 0);
  app.open(); await flush();
  assert.equal(app.root.hidden, false);
  assert.equal(app.summary.hidden, true);
  assert.ok(app.panels.every(panel => panel.hidden));
  app.settlements[0].resolve(settlement({ approver: false, canManage: false })); await flush();
  assert.equal(app.inboxes.length, 0);
  app.hide();
  assert.equal(app.root.hidden, true);
  assert.equal(app.summary.hidden, false);
  app.changeMonth('2026-10'); await flush();
  assert.equal(app.settlements.length, 1);
  const linked = mount({ personal: true, search: '?tab=settlement' });
  await flush();
  assert.equal(linked.settlements.length, 1);
});

test('un cambio de mes durante la carga descarta la respuesta anterior', async () => {
  const app = mount();
  app.open(); await flush();
  app.changeMonth('2026-11'); await flush();
  assert.equal(app.settlements.length, 2);
  app.settlements[1].resolve(settlement({ name: 'Persona de noviembre' })); await flush();
  app.settlements[0].resolve(settlement({ name: 'Persona de diciembre' })); await flush();
  assert.match(app.root.innerHTML, /Persona de noviembre/);
  assert.doesNotMatch(app.root.innerHTML, /Persona de diciembre/);
  assert.equal(app.inboxes.length, 1);
});

test('comparte GET en curso aun al volver al mismo mes y no aplica errores viejos', async () => {
  const app = mount();
  app.open(); app.open(); await flush();
  assert.equal(app.settlements.length, 1);
  app.changeMonth('2026-11'); await flush();
  app.changeMonth('2026-12'); await flush();
  assert.equal(app.settlements.length, 2);
  app.settlements[0].resolve(settlement({ name: 'Mes vigente' })); await flush();
  app.settlements[1].reject(new Error('Error de un mes anterior')); await flush();
  assert.match(app.root.innerHTML, /Mes vigente/);
  assert.doesNotMatch(app.root.innerHTML, /Error de un mes anterior/);
  assert.equal(app.inboxes.length, 1);
});

test('un aviso tardío no reemplaza una bandeja actualizada', async () => {
  const app = mount();
  app.open(); await flush();
  app.settlements[0].resolve(settlement()); await flush();
  app.reload.click(); await flush();
  app.settlements[1].resolve(settlement()); await flush();
  assert.equal(app.inboxes.length, 2);
  app.inboxes[1].resolve(pending('2026-10', 2)); await flush();
  const renders = app.root.renderCount;
  app.inboxes[0].resolve(pending('2026-11', 7)); await flush();
  const html = app.root.querySelector('[data-bonus-inbox]').innerHTML;
  assert.match(html, /2026-10/);
  assert.doesNotMatch(html, /2026-11/);
  assert.equal(app.root.renderCount, renders);
});

test('un fallo del aviso permite reintentar sin perder la liquidación ni el formulario', async () => {
  const app = mount();
  app.open(); await flush();
  app.settlements[0].resolve(settlement()); await flush();
  const form = app.root.querySelector('[data-form]');
  form.elements.concept.value = 'Borrador de un adelanto';
  app.inboxes[0].reject(new Error('Consulta no disponible')); await flush();
  assert.equal(app.root.querySelector('[data-form]'), form);
  assert.match(app.root.querySelector('[data-bonus-inbox]').innerHTML, /Reintentar aviso/);
  app.root.querySelector('[data-bonus-retry]').click(); await flush();
  assert.equal(app.inboxes.length, 2);
  assert.equal(app.settlements.length, 1);
  app.inboxes[1].resolve({ months: [], pendingCount: 0 }); await flush();
  assert.match(app.root.querySelector('[data-bonus-inbox]').innerHTML, /No hay bonos pendientes/);
  assert.equal(form.elements.concept.value, 'Borrador de un adelanto');
});

test('aprobar y anular refrescan los pendientes después de la escritura simulada', async () => {
  const app = mount();
  app.open(); await flush();
  app.settlements[0].resolve(settlement()); await flush();
  app.inboxes[0].resolve(pending()); await flush();
  for (const [index, selector, endpoint] of [[0, '[data-approve]', '/approve'], [1, '[data-void]', '/movement-1/void']]) {
    app.root.querySelector(selector).click(); await flush();
    assert.equal(app.posts.length, index + 1);
    assert.equal(app.posts[index].url, '/api/metricas/settlements' + endpoint);
    assert.equal(app.inboxes.length, index + 1);
    app.posts[index].resolve({ ok: true }); await flush();
    app.settlements[index + 1].resolve(settlement()); await flush();
    assert.equal(app.inboxes.length, index + 2);
    app.inboxes[index + 1].resolve(pending('2026-11', 6 - index)); await flush();
  }
  assert.equal(app.posts[0].payload.month, '2026-12');
  assert.equal(app.posts[0].payload.expectedAmount, 45000);
  assert.equal(app.posts[1].payload.reason, 'Corrección de importe');
  assert.deepEqual(app.events, ['settlement-updated', 'settlement-updated']);
});

test('un cambio de mes en otra solapa invalida la carga anterior sin iniciar otra', async () => {
  const app = mount();
  app.open(); await flush();
  app.hide(); app.changeMonth('2026-11');
  app.settlements[0].resolve(settlement({ name: 'Resultado viejo' })); await flush();
  assert.equal(app.settlements.length, 1);
  assert.equal(app.inboxes.length, 0);
  assert.doesNotMatch(app.root.innerHTML, /Resultado viejo/);
  app.open(); await flush();
  assert.equal(app.settlements[1].url, SETTLEMENTS + '2026-11');
});

test('un error de liquidación ofrece reintentar el mes vigente', async () => {
  const app = mount();
  app.open(); await flush();
  app.settlements[0].reject(new Error('No se pudo cargar el mes')); await flush();
  assert.match(app.root.innerHTML, /No se pudo cargar el mes/);
  app.root.querySelector('[data-retry]').click(); await flush();
  app.settlements[1].resolve(settlement()); await flush();
  assert.match(app.root.innerHTML, /Patricia Conti/);
  assert.equal(app.inboxes.length, 1);
});
