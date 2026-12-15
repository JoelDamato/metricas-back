(() => {
  const query = new URLSearchParams(window.MEG_EXPORT_QUERY || location.search);
  const program = query.get('program') === 'costos' ? 'Sistema de Costos Rentables' : 'MEG';
  const company = query.get('company') || '';
  const base = Number(query.get('base'));
  document.getElementById('cliente-nombre').value = company.slice(0, 80);
  if (Number.isFinite(base) && base > 0 && base <= 1000000) document.getElementById('base').value = base;
  document.querySelector('.wrap header h1').textContent = 'QUIERO SER PARTE DE ' + program.toUpperCase();
  actualizarHeaderLead();
  calc();
  actualizarCronogramas();

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:18px 0';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn-export-html';
  copy.id = 'copy-proposal';
  copy.textContent = 'Copiar propuesta para WhatsApp';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  status.style.cssText = 'font-size:13px;color:#94A3B8';
  actions.append(copy, status);
  document.querySelector('.wrap').append(actions);
  const modal = document.createElement('dialog');
  modal.style.cssText = 'margin:auto;padding:24px;border:1px solid #334155;border-radius:12px;background:#0B0F19;color:white;max-width:650px;width:90vw';
  modal.innerHTML = '<h2>Texto de la propuesta</h2><textarea aria-label="Propuesta para WhatsApp" rows="16" style="width:100%;margin:12px 0"></textarea><button type="button">Cerrar</button>';
  modal.querySelector('button').onclick = () => modal.close();
  document.body.append(modal);

  function proposalText() {
    const text = id => document.getElementById(id)?.textContent.trim() || '';
    const client = document.getElementById('cliente-nombre').value.trim();
    const selected = [...document.querySelectorAll('.wrap > section.opt')].find(section => section.style.display === 'block');
    const lines = [`*Propuesta ${program}*`, client && `Cliente: ${client}`, text('pill-vence'),
      `Inversión base: ${fU(Number(document.getElementById('base').value))}`,
      text('kIva'), `Total: ${text('kU')} / ${text('kA')}`, text('kTC')];
    if (selected) {
      lines.push('', '*' + selected.querySelector('h2').textContent + '*');
      selected.querySelectorAll('input,select').forEach(input => {
        if (!input.value) return;
        const label = input.labels?.[0]?.textContent || input.parentElement.querySelector('label')?.textContent;
        const value = input.tagName === 'SELECT' ? input.selectedOptions[0].textContent : input.value;
        if (label) lines.push(label.trim() + ': ' + value);
      });
      selected.querySelectorAll('.row,.badge').forEach(row => lines.push(row.innerText.replace(/\s+/g, ' ').trim()));
    }
    lines.push('', 'Importes en ARS calculados al tipo de cambio indicado. Propuesta sujeta a las condiciones acordadas.');
    return lines.filter(Boolean).join('\n');
  }
  copy.onclick = async () => {
    if (!(Number(document.getElementById('base').value) > 0) || !(Number(document.getElementById('tc').value) > 0)) {
      status.textContent = 'Completá la inversión y el tipo de cambio antes de copiar.';
      return;
    }
    calc(); actualizarCronogramas();
    const text = proposalText();
    try { await navigator.clipboard.writeText(text); status.textContent = 'Propuesta copiada. Lista para pegar en WhatsApp.'; }
    catch { modal.querySelector('textarea').value = text; modal.showModal(); modal.querySelector('textarea').select(); }
  };
  // The proposal remains inside the full-screen presentation; Esc exits its parent too.
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.open && window.parent !== window) window.parent.postMessage({type:'meg-exit-presentation'}, location.origin === 'null' ? '*' : location.origin);
  });
})();
