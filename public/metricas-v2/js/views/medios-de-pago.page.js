(() => {
  const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fmt = d => (d ? d.split('-').reverse().join('/') : '');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
  const NOTICE_DAYS = 14;
  const state = { f: 'all', q: '', canEdit: false, items: [], faqs: [], notices: [] };
  let editingItem = null, editingFaq = null, saving = false;
  const tagCls = { PRIORIDAD: 'b-own', 'NO USAR': 'b-off' };

  async function api(kind, path = '', options = {}) {
    const res = await fetch(`/api/metricas/payment-methods/${kind}${path}`, { cache: 'no-store', ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw Error(data.message || 'No pudimos completar la operación.');
    return data;
  }
  const put = (kind, row, data, archived = false) => api(kind, '/' + row.id, { method: 'PUT', body: JSON.stringify({ version: row.version, archived, data }) });
  const newRow = () => ({ id: crypto.randomUUID(), version: 0, archived: false, data: {} });

  function cardHtml(row) {
    const x = row.data, old = x.status === 'baja', kind = x.section;
    const kb = { own: ['b-own', 'Cuenta propia'], fin: ['b-fin', 'Financiera'], link: ['b-link', 'Link de pago'], club: ['b-club', 'Club del Costo'] }[kind];
    const tags = [...(x.priority ? ['PRIORIDAD'] : []), ...(old ? ['NO USAR'] : []), ...(x.tags || [])].map(t => `<span class="badge ${tagCls[t] || 'b-only'}">${esc(t)}</span>`).join('');
    const rows = x.rows.map(r => `<div class="row"><div><span>${esc(r.label)}</span><b>${esc(r.value)}</b></div><button class="copy" type="button" data-c="${esc(r.value)}">Copiar</button></div>`).join('');
    const pct = x.pct ? `<div class="pct"><b>-${esc(x.pct)}%</b><span>se descuenta de la comisión</span></div><div class="calc">Si el cliente paga $<input type="number" value="1000" data-p="${esc(x.pct)}"> comisionan sobre <output>$${Math.round(1000 * (1 - x.pct / 100))}</output></div>` : '';
    const baja = old ? `<div class="baja">🚫 <b>Dada de baja el ${esc(fmt(x.bajaDate))}</b><br>Si entra un pago a esta cuenta, fue de esa fecha en adelante. Se oculta a los closers el <b>${esc(fmt(x.hideOn))}</b> (30 días); administración la sigue viendo.</div>` : '';
    const copyAll = old ? '' : `<button class="copyall" type="button" data-c="${esc(x.name + '\n' + x.rows.map(r => r.label + ': ' + r.value).join('\n'))}">📋 Copiar todos los datos</button>`;
    const upd = (row.updated_at || '').slice(0, 10);
    return `<article class="card ${x.priority ? 'fav' : ''} ${old ? 'old' : ''}">
      <div class="card-h"><div class="logo" style="background:${esc(x.color)}22;color:${esc(x.color)};border:1px solid ${esc(x.color)}55">${esc(x.logo)}</div><div><h3>${esc(x.name)}</h3><small>${esc(x.sub)}</small></div></div>
      <span class="badge ${kb[0]}">${kb[1]}</span>${tags}${x.who ? `<span class="badge b-who">${esc(x.who)}</span>` : ''}
      ${pct}${baja}<div class="rows">${rows}</div>${copyAll}${x.note ? `<p class="note">${esc(x.note)}</p>` : ''}${x.warn ? `<div class="warn">⚠ ${esc(x.warn)}</div>` : ''}
      <div class="foot"><span>Actualizado ${esc(fmt(upd))}</span><div class="adm admin-only flex"><button type="button" data-edit="${esc(row.id)}">Editar</button><button type="button" data-archive="${esc(row.id)}">Quitar</button></div></div></article>`;
  }
  const itemText = r => norm([r.data.name, r.data.sub, r.data.note, r.data.warn, r.data.who, (r.data.tags || []).join(' '), r.data.priority ? 'prioridad' : '', r.data.rows.map(z => z.label + ' ' + z.value).join(' ')].join(' '));

  function render() {
    const search = norm(state.q).trim(), f = state.f, m = s => !search || s.includes(search);
    const by = k => state.items.filter(r => r.data.section === k && m(itemText(r)));
    const own = by('own'), fin = by('fin'), link = by('link'), club = by('club');
    const faq = state.faqs.filter(r => m(norm(r.data.question + ' ' + r.data.answer)));
    q('#own').innerHTML = own.map(cardHtml).join('');
    q('#fin').innerHTML = fin.map(cardHtml).join('');
    q('#link').innerHTML = link.map(cardHtml).join('');
    q('#clubGrid').innerHTML = club.map(cardHtml).join('');
    q('#faq').innerHTML = faq.map(r => `<div class="qa"><button class="q" type="button"><span class="badge b-faq">Duda</span><b>${esc(r.data.question)}</b><i>⌄</i></button><div class="a">${esc(r.data.answer).replace(/\n/g, '<br>')}</div><div class="qadm"><button type="button" data-faq-edit="${esc(r.id)}">Editar duda</button><button type="button" data-faq-del="${esc(r.id)}">Quitar duda</button></div></div>`).join('');
    const sh = k => f === 'all' || f === k;
    const cnt = { req: 1, own: own.length, fin: fin.length, link: link.length, club: club.length || (search ? 0 : 1), faq: faq.length };
    qa('section[data-k]').forEach(s => { const k = s.dataset.k; s.style.display = (sh(k) && cnt[k] && (k !== 'req' || !search)) ? '' : 'none'; });
    const any = ['own', 'fin', 'link', 'club', 'faq'].some(k => sh(k) && cnt[k]);
    q('#empty').style.display = any ? 'none' : 'block';
    const all = k => state.items.filter(r => r.data.section === k).length;
    const ch = [['all', 'Todo', 0], ['own', 'Cuentas propias', all('own')], ['fin', 'Financieras', all('fin')], ['link', 'Links de pago', all('link')], ['club', 'Club del Costo', all('club')], ['faq', 'Dudas', state.faqs.length]];
    q('#chips').innerHTML = ch.map(c => `<button class="chip ${f === c[0] ? 'on' : ''}" type="button" data-f="${c[0]}">${c[1]}${c[2] ? `<em>${c[2]}</em>` : ''}</button>`).join('');
    q('#s1').textContent = all('own');
    q('#s2').textContent = state.items.filter(r => r.data.section === 'fin' && r.data.status !== 'baja').length;
    q('#s3').textContent = all('link');
    const last = state.items.map(r => (r.updated_at || '').slice(0, 10)).sort().pop();
    q('#s4').textContent = last ? (last === today ? 'Hoy' : fmt(last).slice(0, 5)) : '—';
  }

  async function load() {
    q('#status').textContent = 'Cargando…';
    try {
      const [i, f, n] = await Promise.all([api('payment_item'), api('payment_faq'), api('payment_notice')]);
      state.canEdit = i.canEdit;
      state.items = i.rows.filter(r => !r.archived).sort((a, b) => (b.data.priority ? 1 : 0) - (a.data.priority ? 1 : 0) || a.data.name.localeCompare(b.data.name, 'es'));
      state.faqs = f.rows.filter(r => !r.archived).sort((a, b) => a.data.question.localeCompare(b.data.question, 'es'));
      state.notices = n.rows.filter(r => !r.archived).sort((a, b) => b.created_at.localeCompare(a.created_at));
      q('#pm').classList.toggle('admin', state.canEdit);
      q('#status').textContent = '';
      render();
      showNotice();
    } catch (e) { q('#status').textContent = e.message; }
  }

  // Cartel "Cambió la cuenta": aparece una vez por cambio, durante 14 días, a quien aún no lo cerró en este navegador.
  function showNotice() {
    if (state.canEdit) return;
    const limit = new Date(Date.now() - NOTICE_DAYS * 864e5).toISOString();
    const n = state.notices.find(r => r.created_at >= limit && !localStorage.getItem('pm-notice-' + r.id));
    if (!n) return;
    const item = state.items.find(r => r.data.name === n.data.itemName);
    q('#chTitle').textContent = `Cambió la cuenta: ${n.data.itemName}`;
    q('#chDiff').innerHTML = `<div><b>${esc(n.data.itemName)}</b></div>${n.data.message ? `<div>${esc(n.data.message)}</div>` : ''}${item ? `<div><b>Datos actualizados, ya cargados en esta página.</b></div>` : ''}`;
    q('#mChange').dataset.id = n.id; q('#mChange').dataset.item = item ? item.data.section : '';
    q('#mChange').classList.add('on');
  }
  const dismissNotice = () => { localStorage.setItem('pm-notice-' + q('#mChange').dataset.id, '1'); q('#mChange').classList.remove('on'); };

  function openItem(row) {
    editingItem = row || newRow(); const d = editingItem.data, f = q('#itForm');
    q('#itT').textContent = row ? 'Editar cuenta' : 'Agregar cuenta o link';
    f.section.value = d.section || 'own'; f.name.value = d.name || ''; f.sub.value = d.sub || '';
    f.rows.value = (d.rows || []).map(r => `${r.label}: ${r.value}`).join('\n'); f.tags.value = (d.tags || []).join(', ');
    f.who.value = d.who || ''; f.note.value = d.note || ''; f.warn.value = d.warn || ''; f.pct.value = d.pct ?? '';
    f.logo.value = d.logo || ''; f.color.value = d.color || '#3589ff'; f.priority.checked = d.priority === true;
    f.baja.checked = d.status === 'baja'; f.bajaDate.value = d.bajaDate || ''; f.notice.checked = false; f.noticeMsg.value = '';
    q('#itStatus').textContent = ''; q('#mItem').classList.add('on');
  }
  q('#itForm').addEventListener('submit', async e => {
    e.preventDefault(); if (saving) return; const f = e.target;
    const lines = f.rows.value.split('\n').map(l => l.trim()).filter(Boolean);
    const rows = lines.map(l => { const i = l.indexOf(':'); return i < 1 ? { label: 'Dato', value: l } : { label: l.slice(0, i).trim(), value: l.slice(i + 1).trim() }; });
    const name = f.name.value.trim();
    const data = { section: f.section.value, name, sub: f.sub.value, rows, tags: f.tags.value.split(',').map(t => t.trim()).filter(Boolean), who: f.who.value, note: f.note.value, warn: f.warn.value, pct: f.pct.value, logo: f.logo.value.trim() || name.slice(0, 2).toUpperCase(), color: f.color.value.trim() || '#3589ff', priority: f.priority.checked, status: f.baja.checked ? 'baja' : 'active', bajaDate: f.bajaDate.value || (f.baja.checked ? today : null) };
    saving = true; q('#itOk').disabled = true; q('#itStatus').textContent = 'Guardando…';
    try {
      await put('payment_item', editingItem, data);
      if (f.notice.checked) await put('payment_notice', newRow(), { itemName: name, message: f.noticeMsg.value });
      q('#mItem').classList.remove('on'); await load();
    } catch (err) { q('#itStatus').textContent = err.message; } finally { saving = false; q('#itOk').disabled = false; }
  });

  function openFaq(row) { editingFaq = row || newRow(); q('#faqT').textContent = row ? 'Editar duda' : 'Agregar duda'; q('#faqQ').value = editingFaq.data.question || ''; q('#faqA').value = editingFaq.data.answer || ''; q('#faqStatus').textContent = ''; q('#mFaq').classList.add('on'); }
  q('#faqOk').onclick = async () => {
    if (saving) return; saving = true;
    try { await put('payment_faq', editingFaq, { question: q('#faqQ').value, answer: q('#faqA').value }); q('#mFaq').classList.remove('on'); await load(); }
    catch (err) { q('#faqStatus').textContent = err.message; } finally { saving = false; }
  };

  document.addEventListener('click', async e => {
    const t = e.target; let c;
    if ((c = t.closest('.chip'))) { state.f = c.dataset.f; render(); }
    if ((c = t.closest('.copy,.copyall'))) { try { await navigator.clipboard.writeText(c.dataset.c); const o = c.textContent; c.textContent = '¡Copiado!'; c.classList.add('ok'); setTimeout(() => { c.textContent = o; c.classList.remove('ok'); }, 1200); } catch { c.textContent = 'No se pudo copiar'; } }
    if ((c = t.closest('.qa .q'))) c.parentElement.classList.toggle('open');
    if (t.closest('#bNew')) openItem();
    if (t.closest('#bFaq')) openFaq();
    if ((c = t.closest('[data-edit]'))) openItem(state.items.find(r => r.id === c.dataset.edit));
    if ((c = t.closest('[data-faq-edit]'))) openFaq(state.faqs.find(r => r.id === c.dataset.faqEdit));
    if ((c = t.closest('[data-archive]'))) { const r = state.items.find(z => z.id === c.dataset.archive); if (r && confirm('¿Quitar esta cuenta o link? Los closers dejan de verla. Si solo cambió, mejor usá "Dada de baja".')) { try { await put('payment_item', r, r.data, true); await load(); } catch (err) { q('#status').textContent = err.message; } } }
    if ((c = t.closest('[data-faq-del]'))) { const r = state.faqs.find(z => z.id === c.dataset.faqDel); if (r && confirm('¿Quitar esta duda? Los closers dejan de verla.')) { try { await put('payment_faq', r, r.data, true); await load(); } catch (err) { q('#status').textContent = err.message; } } }
  });
  document.addEventListener('input', e => { const i = e.target; if (i.dataset && i.dataset.p) i.parentElement.querySelector('output').textContent = '$' + Math.round(i.value * (1 - i.dataset.p / 100)); });
  q('#itCl').onclick = () => { if (!saving) q('#mItem').classList.remove('on'); };
  q('#faqCl').onclick = () => { if (!saving) q('#mFaq').classList.remove('on'); };
  q('#mCl').onclick = dismissNotice;
  q('#mCl2').onclick = () => { const k = q('#mChange').dataset.item; dismissNotice(); if (k) { state.f = k; render(); window.scrollTo({ top: 300, behavior: 'smooth' }); } };
  q('#q').addEventListener('input', e => { state.q = e.target.value; render(); });
  document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); q('#q').focus(); } });
  load();
})();
