const axios=require('axios');
const COLUMNS='id,ghlid,cliente,cliente_format,mail,telefono,tipo,producto_format,cantidad_de_pagos,medios_de_pago_format,estado,rebotar_pago,f_venta,f_acreditacion,fecha_creado,facturacion,cash_collected,cash_ar,cash_collected_ar,cash_collected_ars,iva,tc,comisiones,venta_relacionada,cash_amount_basis,received_gross_ars,created_at';
const quote=value=>'"'+String(value).replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
async function listContactReceipts(ghlid,clientIds=[],options={}) {
 const request=options.request||axios.get;
 const url=(options.url||process.env.SUPABASE_URL)+'/rest/v1/comprobantes';
 const key=options.key||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!String(ghlid||'').trim())throw Error('Falta el GHL ID del contacto');
 clientIds=[...new Set(clientIds.filter(Boolean))];
 const rows=new Map();
 async function pages(filter){let last='';while(true){
  const response=await request(url,{timeout:30000,headers:{apikey:key,Authorization:`Bearer ${key}`},params:{select:COLUMNS,order:'id.asc',limit:500,...filter,...(last?{id:`gt.${last}`}:{})}});
  const page=response.data||[];for(const row of page)rows.set(row.id,row);
  if(page.length<500)break;const next=page.at(-1)?.id;if(!next||next===last)throw Error('No pude completar el historial de comprobantes');last=next;
 }}
 await pages({ghlid:`eq.${ghlid}`});
 for(let i=0;i<clientIds.length;i+=50)await pages({cliente:`in.(${clientIds.slice(i,i+50).map(quote).join(',')})`});
 // A direct collection can reference an older sale that has no GHL ID or client relation.
 const parents=[...new Set([...rows.values()].map(r=>r.venta_relacionada).filter(id=>id&&!rows.has(id)))];
 for(let i=0;i<parents.length;i+=50)await pages({id:`in.(${parents.slice(i,i+50).map(quote).join(',')})`});
 // Some older collections only carry the sale relation, without a GHL ID.
 const sales=[...rows.values()].filter(r=>r.tipo==='Venta').map(r=>r.id);
 for(let i=0;i<sales.length;i+=50)await pages({venta_relacionada:`in.(${sales.slice(i,i+50).map(quote).join(',')})`});
 return [...rows.values()].sort((a,b)=>String(b.f_acreditacion||b.fecha_creado||b.f_venta||'').localeCompare(String(a.f_acreditacion||a.fecha_creado||a.f_venta||''))||String(b.id).localeCompare(String(a.id)));
}
// Desde el 21-09-2026 los comprobantes los carga el formulario directo, que guarda cash_collected y cash_ar
// CON el IVA incluido (iva = parte contenida). Los anteriores (históricos) se cargaban sin IVA (caso Madroñero, 12-11).
// Sin marca explícita, la fecha de carga dice cuál de las dos bases tiene el comprobante (SOL-261223-20).
const DIRECT_LOADER_SINCE='2026-09-21';
function amountBasis(row) {
 if(row.cash_amount_basis)return row.cash_amount_basis;
 return String(row.created_at||'').slice(0,10)>=DIRECT_LOADER_SINCE?'gross':null;
}
function cashWithoutIva(row) {
 const cash=Number(row.cash_collected||0),iva=Number(row.iva||0);
 if(amountBasis(row)!=='gross' || !iva || !cash)return cash;
 const ars=Number(row.cash_ar??row.cash_collected_ar??row.cash_collected_ars??0);
 const tc=Number(row.tc)>0?Number(row.tc):(ars>0&&cash>0?ars/cash:0);
 if(!tc)throw Error('Un comprobante tiene IVA pero no un tipo de cambio válido para calcular el saldo sin IVA.');
 return Math.max(0,cash-iva/tc);
}
function receivedCashArs(row) {
 if(row.received_gross_ars != null)return Number(row.received_gross_ars);
 if(amountBasis(row)==='net_of_iva')return null;
 const ars=Number(row.cash_ar??row.cash_collected_ar??row.cash_collected_ars??0);
 // Sin marca, cash_ar se cargó sin IVA: lo recibido con IVA es cash_ar + iva.
 if(amountBasis(row)!=='gross'&&Number(row.iva)>0&&ars>0)return ars+Number(row.iva);
 return ars;
}
function receivedCashUsd(row) {
 if(row.received_gross_ars != null)return Number(row.tc)>0?Number(row.received_gross_ars)/Number(row.tc):null;
 if(amountBasis(row)==='net_of_iva')return null;
 const cash=Number(row.cash_collected||0),ars=receivedCashArs(row),base=Number(row.cash_ar??row.cash_collected_ar??row.cash_collected_ars??0);
 if(amountBasis(row)!=='gross'&&ars!==base){const tc=Number(row.tc)>0?Number(row.tc):(base>0&&cash>0?base/cash:0);return tc?ars/tc:cash;}
 return cash;
}
function openingBalance(extra) {
 const opening=extra?.ghl_opening_balance;
 if (!opening || typeof opening!=='object') return null;
 const facturacion=Number(opening.facturacion),cash_collected=Number(opening.cash_collected);
 if (!Number.isFinite(facturacion)||!Number.isFinite(cash_collected)||facturacion<0||cash_collected<0||cash_collected>facturacion) throw Error('El saldo histórico del cliente requiere revisión.');
 return {facturacion,cash_collected};
}
function totals(rows,opening=null){const result={facturacion:opening?.facturacion||0,cobrado:opening?.cash_collected||0,pendiente:0,rebotado:0,cobradoBruto:opening?.cash_collected||0,cobradoAplicado:opening?.cash_collected||0};for(const r of rows){const refunded=/^Devoluci[oó]n$/i.test(r.tipo),sign=refunded?-1:1;const bounced=String(r.estado).toLowerCase()==='rebotado'||String(r.rebotar_pago)==='true';const effective=!bounced&&String(r.estado).toLowerCase()==='conciliado';if(r.tipo==='Venta')result.facturacion+=Number(r.facturacion||0);else if(refunded&&effective)result.facturacion-=Number(r.facturacion||0);if(effective){result.cobradoAplicado+=sign*Number(r.cash_collected||0);const gross=receivedCashUsd(r);result.cobradoBruto=gross==null||result.cobradoBruto==null?null:result.cobradoBruto+sign*gross;}result[bounced?'rebotado':effective?'cobrado':'pendiente']+=sign*cashWithoutIva(r);}for(const key of Object.keys(result))if(result[key]!=null)result[key]=Math.round((result[key]+Number.EPSILON)*100)/100;result.saldo=Math.round((result.facturacion-result.cobradoAplicado)*100)/100;
 // Venta facturada sin IVA y cobrada con el IVA encima: la diferencia es el IVA, no un saldo a favor del cliente.
 if(result.saldo<0)result.saldo=Math.min(0,Math.round((result.facturacion-result.cobrado)*100)/100);return result;}
function collectionAlert(rows, balance, now=new Date()) {
 if (!(Number(balance)>0)) return null;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(now);
 const valid=value=>{const day=String(value||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(day)&&!Number.isNaN(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day?day:null;};
 const dates=rows.map(row=>valid(row.f_acreditacion)||valid(row.fecha_creado)||valid(row.f_venta)).filter(Boolean).sort();
 const lastDate=dates.at(-1);
 if(!lastDate)return null;
 const days=Math.floor((Date.parse(today)-Date.parse(lastDate))/86400000);
 return days>45?{days,lastDate,balance:Number(balance)}:null;
}
module.exports={listContactReceipts,totals,amountBasis,cashWithoutIva,receivedCashArs,receivedCashUsd,openingBalance,collectionAlert};
