/* Tema para pantallas sin sidebar: sigue la preferencia guardada ('metricas-theme', la misma del botón del sidebar).
   Se declara el diseño base en <html data-theme-base="dark|light">; si el tema elegido es el opuesto, se invierte por CSS. */
(function followSystemTheme() {
  var KEY = 'metricas-theme';
  var root = document.documentElement;
  var css = ':root[data-invert-theme]{filter:invert(1) hue-rotate(180deg);background:#fff}'
    + ':root[data-invert-theme="light"]{background:#fff}:root[data-invert-theme="dark"]{background:#0b0f17}'
    + ':root[data-invert-theme] :is(img,video,canvas,picture,iframe){filter:invert(1) hue-rotate(180deg)}'
    + '@media print{:root[data-invert-theme]{filter:none;background:transparent}:root[data-invert-theme] :is(img,video,canvas,picture,iframe){filter:none}}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  function read() {
    try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }
  function apply() {
    var theme = read();
    var base = root.getAttribute('data-theme-base') === 'dark' ? 'dark' : 'light';
    root.dataset.theme = theme;
    if (theme !== base) root.setAttribute('data-invert-theme', theme);
    else root.removeAttribute('data-invert-theme');
  }
  apply();
  window.addEventListener('storage', function (event) { if (event.key === KEY) apply(); });
})();
