(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const flakeCount = 14;

  function addSnow() {
    if (reducedMotion.matches) {
      reducedMotion.addEventListener('change', scheduleSnow, { once: true });
      return;
    }

    const snow = document.createElement('div');
    snow.className = 'dashboard-snow';
    snow.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < flakeCount; index += 1) {
      const flake = document.createElement('span');
      const size = index === 0 ? 5 : index === 1 ? 18 : 5 + Math.pow(Math.random(), 1.4) * 13;
      const duration = 13 + (18 - size) * 0.9 + Math.random() * 6;
      const direction = Math.random() < 0.5 ? -1 : 1;
      flake.style.setProperty('--snow-x', `${(index + Math.random()) * (100 / flakeCount)}%`);
      flake.style.setProperty('--snow-size', `${size.toFixed(1)}px`);
      flake.style.setProperty('--snow-opacity', (0.3 + size / 45 + Math.random() * 0.25).toFixed(2));
      flake.style.setProperty('--snow-duration', `${duration.toFixed(1)}s`);
      flake.style.setProperty('--snow-delay', `-${(Math.random() * duration).toFixed(1)}s`);
      flake.style.setProperty('--snow-sway', `${(direction * (7 + Math.random() * 12)).toFixed(1)}px`);
      flake.style.setProperty('--snow-angle', `${Math.round(Math.random() * 60)}deg`);
      flake.style.setProperty('--snow-turn', `${direction * Math.round(45 + Math.random() * 90)}deg`);
      snow.append(flake);
    }

    const updatePlayback = () => snow.classList.toggle('is-paused', document.hidden);
    document.addEventListener('visibilitychange', updatePlayback);
    updatePlayback();
    document.body.append(snow);
  }

  const scheduleSnow = () => {
    if (window.requestIdleCallback) window.requestIdleCallback(addSnow);
    else setTimeout(addSnow, 0);
  };
  if (document.readyState === 'complete') scheduleSnow();
  else window.addEventListener('load', scheduleSnow, { once: true });
})();
