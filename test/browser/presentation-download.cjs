// Run: node test/browser/presentation-download.cjs
// Downloads the real page, reopens file:// with HTTP blocked, and exercises the embedded quote.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const puppeteer=require('puppeteer');
const root=path.resolve(__dirname,'../..');
(async()=>{
 const output=await fs.mkdtemp(path.join(os.tmpdir(),'meg-html-'));
 const browser=await puppeteer.launch({headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage();await page.setViewport({width:1440,height:1000});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setRequestInterception(true);
 page.on('request',async req=>{
  if(!req.url().startsWith('https://meg.test/'))return req.continue();
  try{
   const pathname=new URL(req.url()).pathname.replace(/^\/metricas-v2\//,'/');
   const filename=path.join(root,'public/metricas-v2',pathname);
   const ext=path.extname(filename);const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.ttf':'font/ttf','.png':'image/png','.jpg':'image/jpeg'};
   await req.respond({status:200,contentType:types[ext],body:await fs.readFile(filename)});
  }catch(e){await req.respond({status:404,body:'Not found'});}
 });
 const cdp=await page.createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:output});
 const cfg={company:'Café Ñandú & Hijos',sector:'gastronomia',program:'meg',megPrice:4200,megPromo:3700,offerDate:'Diciembre 2026'};
 await page.goto('https://meg.test/views/presentacion.html?p='+Buffer.from(encodeURIComponent(JSON.stringify(cfg))).toString('base64'),{waitUntil:'networkidle0'});
 await page.waitForFunction(()=>document.getElementById('closing-quote')?.contentDocument?.getElementById('btn-export-base'));
 await page.evaluate(()=>{const w=document.getElementById('closing-quote').contentWindow;w.document.getElementById('tc').value='1234';w.document.getElementById('nc').value='6';w.calc();w.actualizarCronogramas();w.irAPaso(3);});
 await page.click('#download-html');
 let filename;for(let i=0;i<100;i++){filename=(await fs.readdir(output)).find(n=>n.endsWith('.html'));if(filename)break;await new Promise(r=>setTimeout(r,100));}
 assert.ok(filename,'HTML downloaded: '+await page.$eval('#toast',e=>e.textContent));
 console.log('Downloaded',filename,(await fs.stat(path.join(output,filename))).size);
 const offline=await browser.newPage();await offline.setViewport({width:1440,height:1000});
 const requests=[];offline.on('pageerror',e=>errors.push(e.message));
 await offline.setRequestInterception(true);offline.on('request',req=>{if(/^https?:/.test(req.url())){requests.push(req.url());return req.abort();}req.continue();});
 await offline.goto('file://'+path.join(output,filename),{waitUntil:'networkidle0'});
 await offline.waitForFunction(()=>document.getElementById('closing-quote')?.contentDocument?.getElementById('btn-export-base'));
 assert.equal(await offline.evaluate(()=>window.megPresentation.getConfig().company),cfg.company);
 const state=await offline.evaluate(()=>{const w=document.getElementById('closing-quote').contentWindow;return {tc:w.document.getElementById('tc').value,nc:w.document.getElementById('nc').value,step:[...w.document.querySelectorAll('.btn-nav')].findIndex(e=>e.classList.contains('active'))+1,base:w.document.getElementById('base').value};});
 assert.deepEqual(state,{tc:'1234',nc:'6',step:3,base:'4200'});
 await offline.evaluate(async()=>{await Promise.all([...document.fonts].map(font=>font.load()));document.getAnimations().forEach(a=>a.finish());});
 await offline.screenshot({path:output+'/cover.png',fullPage:true});
 await offline.evaluate(()=>document.querySelector('#nav button[data-index="'+[...document.querySelectorAll('.slide')].findIndex(el=>el.dataset.slide==='inversion')+'"]').click());
 await offline.evaluate(()=>document.getAnimations().forEach(a=>a.finish()));
 await offline.screenshot({path:output+'/closing.png',fullPage:true});
 const quote=await (await offline.$('#closing-quote')).contentFrame();
 const before=await quote.$eval('#o2cu',e=>e.textContent);
 await quote.$eval('#nc',el=>{el.value='3';el.dispatchEvent(new Event('input',{bubbles:true}));});
 assert.notEqual(await quote.$eval('#o2cu',e=>e.textContent),before);
 await offline.keyboard.down('Alt');await offline.keyboard.press('Digit3');await offline.keyboard.up('Alt');
 assert.equal(await quote.$eval('.btn-nav.active',e=>e.textContent.trim()),'4. Seña Flexible');
 // Visit every slide: lazy images must load offline too.
 const count=await offline.$$eval('#nav button',els=>els.length);
 for(let i=0;i<count;i++){
  await offline.evaluate(i=>document.querySelectorAll('#nav button')[i].click(),i);
  await offline.waitForFunction(()=>[...document.querySelectorAll('.slide.active img')].every(img=>img.complete&&img.naturalWidth>0));
 }
 for(const sector of ['servicios','comercio','distribucion','fabricacion','importacion','estetica','logistica','otro','gastronomia']){
  await offline.select('#quick-sector',sector);
  await offline.evaluate(()=>document.querySelector('#nav button').click());
  await offline.waitForFunction(()=>[...document.querySelectorAll('.slide.active img')].every(img=>img.complete&&img.naturalWidth>0));
 }
 assert.deepEqual(requests,[],'No network dependency');assert.deepEqual(errors,[],'No JS errors');
 // New configuration must update the embedded closing instead of restoring old values.
 await offline.click('#customize');await offline.select('#program','costos');await offline.$eval('#company',el=>el.value='Nueva Empresa');await offline.$eval('#settings-form',el=>el.requestSubmit());
 await offline.waitForFunction(()=>document.getElementById('closing-quote')?.contentDocument?.getElementById('base')?.value==='1500');
 assert.equal(await offline.evaluate(()=>document.getElementById('closing-quote').contentDocument.getElementById('cliente-nombre').value),'Nueva Empresa');
 const cdp2=await offline.createCDPSession();await cdp2.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:output});await offline.click('#download-html');
 let second;for(let i=0;i<100;i++){second=(await fs.readdir(output)).find(n=>n.includes('Costos')&&n.endsWith('.html'));if(second)break;await new Promise(r=>setTimeout(r,100));}
 assert.ok(second,'Redownload offline');
 await offline.goto('file://'+path.join(output,second),{waitUntil:'networkidle0'});
 await offline.waitForFunction(()=>document.getElementById('closing-quote')?.contentDocument?.getElementById('btn-export-base'));
 assert.equal(await offline.evaluate(()=>window.megPresentation.getConfig().program),'costos');
 await offline.setViewport({width:390,height:844});await offline.screenshot({path:output+'/mobile.png',fullPage:true});
 assert.equal(await offline.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Mobile overflow');
 assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
 console.log('PASS offline images, fonts, saved config, live payment calculations, shortcuts, program switch, redownload and mobile. Output:',output);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
