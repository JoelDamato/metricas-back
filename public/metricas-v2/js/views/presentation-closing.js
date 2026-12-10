(() => {
  document.addEventListener('keydown', event => {
    const frame = document.querySelector('.slide.active #closing-quote');
    if (!frame || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const match = /^(?:Digit|Numpad)([0-3])$/.exec(event.code);
    if (!match || !frame.contentWindow?.irAPaso) return;
    event.preventDefault();
    frame.contentWindow.irAPaso(Number(match[1]) + 1);
    frame.focus();
  });
  window.addEventListener('message', event => {
    const frame = document.getElementById('closing-quote');
    if (event.origin !== location.origin || event.source !== frame?.contentWindow) return;
    if (event.data?.type === 'meg-exit-presentation') document.getElementById('exit-present').click();
  });
})();
