const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('public/metricas-v2/js/views/mercado-pago-club.page.js','utf8');
test('totales de facturación respetan filtros, suman todas las tandas y separan monedas',()=>{
 const summaryNode={innerHTML:''};const context=vm.createContext({summaryNode,Map,Number,hasValidFiscalIdentification:r=>Boolean(r.identificationNumber),formatMoney:(value,currency='ARS')=>`${currency} ${value}`,escapeHtml:String});
 const a=source.indexOf('function renderFilteredTotals('),b=source.indexOf('\nfunction render(data)',a);
 vm.runInContext(source.slice(a,b),context);
 const rows=Array.from({length:45},(_,i)=>({amount:100,currency:'ARS',identificationNumber:i?'12345678':''}));
 context.renderFilteredTotals([...rows,{amount:30,currency:'USD',identificationNumber:'12345678'}]);
 assert.match(summaryNode.innerHTML,/>46</);assert.match(summaryNode.innerHTML,/ARS 4500 \+ USD 30/);
 context.renderFilteredTotals(rows.slice(0,2));assert.match(summaryNode.innerHTML,/>2</);assert.match(summaryNode.innerHTML,/ARS 200/);
 context.renderFilteredTotals([]);assert.match(summaryNode.innerHTML,/ARS 0/);
});
