function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Same module bar the team sees, built with textContent only.
function renderModules(progress) {
  const section = document.getElementById('modulos');
  if (!progress || !progress.total) return;
  const percent = Math.round(progress.completed / progress.total * 100);
  const done = progress.completed === progress.total;
  section.replaceChildren();
  section.append(el('p', 'card-kicker', 'TU AVANCE'));
  const title = el('h2', '', done ? 'Recorrido completado' : progress.current ? `Vas por el módulo ${progress.current}` : 'Tu avance en los módulos');
  title.id = 'modulesTitle';
  section.append(title);
  const score = el('div', 'csm-learning-score');
  score.append(el('strong', '', `${percent}%`), el('span', '', `${progress.completed} de ${progress.total} módulos finalizados`));
  section.append(score);
  const track = el('div', 'csm-progress-track');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', 'Módulos finalizados');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', String(progress.total));
  track.setAttribute('aria-valuenow', String(progress.completed));
  const fill = el('span'); fill.style.width = `${percent}%`; track.append(fill);
  section.append(track);
  const steps = el('div', 'csm-module-steps');
  for (const m of progress.modules) {
    const isCurrent = !m.completed && m.number === progress.current;
    const step = el('div', `csm-module-step ${m.completed ? 'is-complete' : isCurrent ? 'is-current' : ''}`.trim());
    if (isCurrent) step.setAttribute('aria-current', 'step');
    step.append(
      el('b', '', `${m.completed ? '✓ ' : ''}M${m.number}`),
      el('span', '', m.completed ? 'Finalizado' : m.start ? 'En curso' : 'Pendiente'),
      el('small', '', m.completed && m.end ? `Fin: ${m.end}` : m.start ? `Inicio: ${m.start}` : '—')
    );
    steps.append(step);
  }
  section.append(steps);
  section.hidden = false;
}

(async () => {
  const status = document.getElementById('portalStatus');
  const id = location.pathname.split('/').filter(Boolean)[1] || '';
  try {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw Error('El enlace del portal no es válido.');
    const response = await fetch(`/api/portal-cliente/${encodeURIComponent(id)}`, {cache:'no-store'});
    const data = await response.json();
    if (!response.ok || !data.ok) throw Error(data.message || 'No pudimos cargar tu portal.');
    const portal = data.portal;
    document.getElementById('clientName').textContent = portal.name;
    document.title = `${portal.name} · Mi portal`;
    const roadmap = document.getElementById('rumbo');
    roadmap.innerHTML = '<p class="card-kicker">TU DIRECCIÓN</p><h2 id="roadmapTitle">Carta de rumbo</h2>';
    if (portal.roadmapUrl) {
      const link = document.createElement('a');
      link.href = portal.roadmapUrl; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.className = 'portal-roadmap-link'; link.textContent = 'Abrir carta en pantalla completa ↗';
      roadmap.append(link);
      const details = document.createElement('details');
      details.className = 'roadmap-disclosure';
      const summary = document.createElement('summary'); summary.textContent = 'Ver mi carta de rumbo';
      details.append(summary);
      // Load the existing client-only roadmap when opened, inside the portal.
      details.addEventListener('toggle', () => {
        if (!details.open || details.querySelector('iframe')) return;
        const frame = document.createElement('iframe');
        frame.src = portal.roadmapUrl; frame.title = 'Tu carta de rumbo'; frame.referrerPolicy = 'no-referrer';
        details.append(frame);
      });
      roadmap.append(details);
    } else {
      const note = document.createElement('p'); note.textContent = 'Tu carta de rumbo aparecerá aquí cuando esté registrada.'; roadmap.append(note);
    }
    renderModules(portal.csmProgress && portal.csmProgress.moduleProgress);
    document.getElementById('sesiones').innerHTML = renderSessions(portal, true);
    document.getElementById('portalContent').hidden = false;
    status.hidden = true;
  } catch (error) { status.textContent = error.message || 'No pudimos cargar tu portal. Volvé a intentarlo.'; }
})();
