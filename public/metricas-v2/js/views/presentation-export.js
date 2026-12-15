(() => {
  'use strict';
  const bundle = JSON.parse(document.getElementById('meg-offline-bundle')?.textContent || 'null');
  const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
  const scriptTag = code => '<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script>';
  const imageNames = ['meg-logo-oficial.png', 'meg-matias-escenario.jpg', 'meg-pilares-columnas.jpg', 'meg-cashflow.jpg'];

  async function resource(url) {
    const response = await fetch(url, {credentials: 'same-origin'});
    if (!response.ok || response.redirected) throw new Error('No se pudo incluir ' + url);
    return response;
  }

  async function dataUrl(url) {
    const blob = await (await resource(url)).blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function inlineScripts(root) {
    await Promise.all([...root.querySelectorAll('script[src]')].map(async script => {
      const code = await (await resource(script.getAttribute('src'))).text();
      script.removeAttribute('src');
      script.textContent = code.replace(/<\/script/gi, '<\\/script');
    }));
  }

  async function proposalTemplate() {
    if (bundle) return bundle.proposal;
    const html = await (await resource('/views/propuesta-meg.html')).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc.getElementById('base')) throw new Error('Volvé a iniciar sesión antes de descargar.');
    await inlineScripts(doc);
    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }

  function captureQuote() {
    const frame = document.getElementById('closing-quote');
    const doc = frame?.contentDocument;
    if (!doc?.getElementById('base') || !frame.contentWindow.calc || !doc.getElementById('btn-export-base')) {
      throw new Error('Esperá a que termine de cargar la propuesta e intentá nuevamente.');
    }
    return {
      fields: [...doc.querySelectorAll('input[id],select[id],textarea[id]')].map(el => ({id: el.id, value: el.value, checked: el.checked})),
      step: [...doc.querySelectorAll('.btn-nav')].findIndex(el => el.classList.contains('active')) + 1
    };
  }

  function quoteHtml(query) {
    const originalQuery = new URLSearchParams({company: bundle.config.company || '', base: String(bundle.config.program === 'costos' ? bundle.config.costPrice : bundle.config.megPrice), program: bundle.config.program});
    const state = query.toString() === originalQuery.toString() ? bundle.quote : null;
    const bootstrap = scriptTag('window.MEG_EXPORT_QUERY=' + json(query.toString()) + ';');
    const restore = scriptTag(`document.addEventListener('DOMContentLoaded',()=>{
      const state=${json(state)};
      if(!state)return;
      for(const field of state.fields){const el=document.getElementById(field.id);if(el){el.value=field.value;if(typeof field.checked==='boolean')el.checked=field.checked;}}
      actualizarHeaderLead();calc();actualizarCronogramas();irAPaso(state.step||2);
    });`);
    const html = bundle.proposal.replace('</head>', bootstrap + '</head>');
    // The quote also contains HTML export templates inside its scripts.
    const bodyEnd = html.lastIndexOf('</body>');
    return html.slice(0, bodyEnd) + restore + html.slice(bodyEnd);
  }

  window.megExport = {
    config: bundle?.config,
    prepare(html, query) {
      if (!bundle) return html;
      // Transform before insertion so file:// never requests server-only paths.
      const template = document.createElement('template');
      template.innerHTML = html;
      template.content.querySelectorAll('img[src]').forEach(img => {
        const name = img.getAttribute('src').split('/').pop();
        if (bundle.images[name]) img.setAttribute('src', bundle.images[name]);
      });
      const frame = template.content.querySelector('#closing-quote');
      if (frame) {
        frame.removeAttribute('src');
        frame.setAttribute('srcdoc', quoteHtml(query));
      }
      return template.innerHTML;
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('download-html');
    button.onclick = async () => {
      button.disabled = true;
      button.textContent = 'Preparando HTML…';
      try {
        const config = window.megPresentation.getConfig();
        const quote = captureQuote();
        const [proposal, entries] = await Promise.all([
          proposalTemplate(),
          bundle ? Promise.resolve(Object.entries(bundle.images)) : Promise.all(imageNames.map(async name => [name, await dataUrl('/assets/' + name)]))
        ]);
        const root = document.documentElement.cloneNode(true);
        root.querySelector('#meg-offline-bundle')?.remove();
        root.querySelector('#slides').replaceChildren();
        root.querySelector('#nav').replaceChildren();
        root.querySelector('#case-video-player').replaceChildren();
        root.querySelectorAll('dialog[open]').forEach(dialog => dialog.removeAttribute('open'));
        root.querySelector('body').classList.remove('presenting');
        root.querySelector('#exit-present').hidden = true;
        root.querySelector('#toast').classList.remove('visible');
        root.querySelector('#download-html').disabled = false;
        root.querySelector('#download-html').textContent = 'Descargar HTML';
        root.querySelector('.tools-return').href = 'https://central.matirandazzook.com/views/herramientas.html';
        root.querySelector('#saved').textContent = 'Archivo interactivo · los videos requieren Internet';
        await inlineScripts(root);
        await Promise.all([...root.querySelectorAll('link[rel="stylesheet"]')].map(async link => {
          const url = new URL(link.getAttribute('href'), location.href);
          let css = await (await resource(url.href)).text();
          const urls = [...new Set([...css.matchAll(/url\(([^)]+)\)/g)].map(match => match[1].replace(/^["']|["']$/g, '')))];
          const replacements = await Promise.all(urls.map(async path => [path, await dataUrl(new URL(path, url).href)]));
          for (const [path, data] of replacements) css = css.split(path).join(data);
          const style = document.createElement('style');
          style.textContent = css;
          link.replaceWith(style);
        }));
        const manifest = document.createElement('script');
        manifest.id = 'meg-offline-bundle';
        manifest.type = 'application/json';
        manifest.textContent = json({config, quote, images: Object.fromEntries(entries), proposal});
        root.querySelector('head').append(manifest);
        const html = '<!DOCTYPE html>\n' + root.outerHTML;
        const url = URL.createObjectURL(new Blob([html], {type: 'text/html;charset=utf-8'}));
        const anchor = document.createElement('a');
        anchor.href = url;
        const company = config.company.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 80);
        anchor.download = `Presentación ${config.program === 'costos' ? 'Costos Rentables' : 'MEG'}${company ? ' - ' + company : ''}.html`;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        window.megPresentation.notify('HTML descargado. Abrilo en tu navegador. Los videos requieren Internet.');
      } catch (error) {
        console.error('Error al descargar la presentación:', error);
        window.megPresentation.notify('No se pudo descargar. ' + error.message);
      } finally {
        button.disabled = false;
        button.textContent = 'Descargar HTML';
      }
    };
  });
})();
