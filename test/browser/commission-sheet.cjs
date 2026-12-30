const assert = require('node:assert/strict');
const fs = require('node:fs');
const puppeteer = require('puppeteer');

(async () => {
  const read = path => fs.readFileSync('public/metricas-v2/' + path, 'utf8');
  const source = read('js/views/comisiones.page.js');
  const [header] = source.match(/<table class="comisiones-sheet-table">[\s\S]*?<tbody>/);
  const styles = [...read('views/comisiones.html').matchAll(/href="\/(css\/[^"?]+)/g)]
    .map(([, path]) => read(path)).join('\n');
  const names = ['Claudio Nicolini', 'María Eugenia Soliz', 'Ignacio Joaquín Irusta', 'Gabriela Costarelli'];
  const rows = names.map(name => `<tr><td><button class="comisiones-inline-link comisiones-sheet-link">${name}</button></td>
    <td>3</td><td>1</td><td>2</td><td>12</td><td>4,5%</td>
    ${'<td>$ 12.345.678,90</td>'.repeat(7)}</tr>`).join('');
  const browser = await puppeteer.launch({headless:true});
  try {
    const page = await browser.newPage();
    await page.setOfflineMode(true);
    await page.setContent(`<html data-theme="dark"><style>${styles}</style>
      <body class="ranking-page comisiones-page premium-navy-background">
      <div class="comisiones-panel is-active"><div class="comisiones-sheet-overview">
      <section class="card comisiones-sheet-card"><div class="comisiones-sheet-layout">
      <div class="comisiones-sheet-main"><div class="comisiones-sheet-table-wrap">
      ${header}${rows}</tbody></table></div></div></div></section></div></div></body></html>`);
    for (const width of [375, 768, 1280, 1920]) {
      await page.setViewport({width, height:720});
      const report = await page.evaluate(() => {
        const wrap = document.querySelector('.comisiones-sheet-table-wrap');
        const cells = [...wrap.querySelectorAll('td, th')];
        const overlaps = cells.filter(cell => {
          const bounds = cell.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(cell.querySelector('button') || cell);
          return [...range.getClientRects()].some(r => r.right > bounds.right + 1 || r.left < bounds.left - 1);
        }).map(cell => cell.textContent);
        wrap.scrollLeft = wrap.scrollWidth;
        const last = cells.at(-1).getBoundingClientRect();
        const reachable = last.right <= wrap.getBoundingClientRect().right + 1 && last.right <= innerWidth + 1;
        wrap.scrollLeft = 0;
        return {overlaps,reachable,columns:wrap.querySelectorAll('th').length,visible:wrap.clientWidth};
      });
      console.log(width,report);
      assert.equal(report.columns,13);
      assert.deepEqual(report.overlaps,[]);
      assert.ok(report.visible > 0 && report.reachable);
    }
    const html = read('views/comisiones.html').replace(/<script[\s\S]*?<\/script>|<link[^>]*>/g, '');
    await page.setContent(html.replace('</head>', '<style>'+styles+'</style></head>'));
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
      const details = [
        ['Brenda Damato','Setter','Club',5535.61,'club1'],
        ['Brenda Damato','Setter','Club',4417.31,'club2'],
        ['Brenda Damato','Setter','MEG',41081.25,'pago'],
        ['Brenda Damato','Setter','MEG',3000,'venta'],
        ['Carola Damato','Closer','Club',14724.36,'luis'],
        ['María Eugenia Soliz','Setter','Club',4417.31,'luis']
      ].map(([person,role,category,commissionAmount,transactionId]) => ({
        person,role,category,commissionAmount,transactionId,product:category,
        sector:role==='Setter'?'webinar':'comercial',tipo:transactionId==='pago'?'Cobranza':'Venta',
        closer:transactionId==='luis'?'Carola Damato':'Otro closer',status:'Conciliado',
        clientName:transactionId==='luis'?'Luis Ovando':'Cliente '+transactionId,
        commissionPct:role==='Closer'?.5:category==='Club'?.15:.03,
        acreditacionDate:'2026-12-17',date:'2026-12-17',cashArs:39500,baseAmount:29448.72
      }));
      const nahuel = {person:'Nahuel Iasci', role:'Setter', category:'MEG', tipo:'Venta',
        date:'2026-12-09', acreditacionDate:'2026-12-09', commissionPct:.055};
      details.push(
        {...nahuel, transactionId:'gp', clientName:'Gimena Pastoriza', origin:'ORG IG', firstOrigin:'VSL',
          sourceRule:'ORG IG · Escala por agendas', baseAmount:10887500, commissionAmount:598812.5},
        {...nahuel, transactionId:'payment', clientName:'Cuota anterior', tipo:'Cobranza', commissionAmount:100},
        {...nahuel, transactionId:'club', clientName:'Socio Club', category:'Club', commissionAmount:200}
      );
      window.loads = 0;
      window.metricasApi = {
        fetchCommissionsDashboard:async month=>{window.loads++;return {month,details,config:{},agendaRows:[]};},
        fetchCommissionConfig:async()=>({config:{}})
      };
    });
    page.on('pageerror', e=>console.error(e.message));
    await page.addScriptTag({content:read('js/views/comisiones.page.js')});
    const carola = '[data-person="Carola Damato"]';
    await page.waitForSelector(carola,{timeout:3000});
    const name = await page.$eval('.comisiones-sheet-link'+carola, el => el.innerText.trim());
    assert.equal(name, 'Carola Damato');
    assert.doesNotMatch(await page.$eval('.comisiones-sheet-table', el => el.innerText), /Brenda Damato/);
    assert.equal(await page.$$eval('.comisiones-sheet-link', els=>els.length),3);
    for (const width of [1440,375]) {
      await page.setViewport({width,height:820});
      for (const button of ['.comisiones-sheet-link'+carola, 'td:last-child '+carola]) {
        await page.click(button);
        await page.waitForSelector('dialog.commission-member[open]',{timeout:2000});
        const report = await page.$eval('dialog.commission-member', el=>({
          total:el.querySelector('.commission-member-totals').textContent,
          count:el.querySelectorAll('tbody tr').length,
          luis:[...el.querySelectorAll('tbody tr')].filter(tr=>tr.textContent.includes('Luis Ovando')).map(tr=>tr.textContent),
          overflow:el.scrollWidth-el.clientWidth
        }));
        assert.doesNotMatch(await page.$eval('dialog.commission-member', el => el.innerText), /Brenda Damato/);
        assert.equal(report.count,5);
        assert.equal(report.luis.length,1);
        assert.match(report.luis[0],/14\.724,36/);
        assert.match(report.total,/68\.758,53/);
        assert.match(report.total,/Setting Webinar.*54\.034,17/);
        assert.equal(report.overflow,0);
        await page.keyboard.press('Escape');
        await page.waitForSelector('dialog.commission-member',{hidden:true});
      }
      const selector = '[data-person="Nahuel Iasci"]';
      for (const cell of ['td:first-child','td:nth-child(4)','td:nth-child(11)','td:last-child']) {
        await page.click(cell+' '+selector);
        await page.waitForSelector('dialog.commission-member[open]',{timeout:2000});
        const groups = await page.$$eval('.comisiones-setting-detail-section', els=>els.map(el=>el.innerText));
        const onlySetting = cell.includes('nth-child');
        assert.equal(groups.length,onlySetting ? 2 : 3);
        assert.match(groups[0],/Ventas de setting \(1\)/);
        assert.match(groups[0],/Gimena Pastoriza/);
        assert.match(groups[0],/ORG IG/);
        assert.doesNotMatch(groups[0],/Cuota anterior|Socio Club/);
        assert.match(groups[1],/Cobranzas de setting \(1\)/);
        assert.match(groups[1],/Cuota anterior/);
        if (!onlySetting) assert.match(groups[2],/Socio Club/);
        const amount = await page.$eval('.commission-member-totals strong', el=>el.innerText);
        assert.ok(amount.includes(onlySetting ? '598.912,50' : '599.112,50'),amount);
        await page.keyboard.press('Escape');
        await page.waitForSelector('dialog.commission-member',{hidden:true});
      }
      console.log(width,'Nahuel: setting separado, Pastoriza incluida');
      console.log(width,'Carola: 5 comprobantes, total y subtotales correctos');
    }
    assert.match(await page.$eval(carola+' .commission-member-compact-total', el => el.innerText), /68\.758,53/);
    await page.click('.comisiones-sheet-link[data-person="María Eugenia Soliz"]');
    const maria = await page.$eval('dialog.commission-member', el => el.innerText);
    assert.match(maria, /Luis Ovando/);
    assert.match(maria, /4417,31|4\.417,31/);
    assert.doesNotMatch(maria, /14\.724,36/);
    assert.equal(await page.evaluate(()=>window.loads),1);
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
