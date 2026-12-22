// Webinar 2 se cuenta desde el doc de agendas que validó Jota (1/12/2026):
// una fila por persona con cita confirmada o realizada desde el 25/11, venta según
// el «Producto Adquirido» de GoHighLevel. El JSON es una copia fiel del doc al corte.
const doc = require('./data/webinar-2-agendas.json');

const WEBINAR = 'webinar-2';
const CALL_STATUS = { Efectuada:'Efectuada', 'No show':'No show', Cancelada:'Cancelado', Pendiente:'Pendiente', 'Sin resultado':'Pendiente' };
const ATTRIBUTION = 'Doc de agendas del Webinar 2 (corte 30/11 21:30).';
const day = value => String(value).slice(0,10);

function agendas() {
  return doc.rows.map(row => ({
    id:row.ghlid, nombre:row.nombre, ghlid:row.ghlid, origen:'Webinar', webinar_id:WEBINAR,
    closer:row.closer, setter:row.setter, fecha_agenda:day(row.inicio), fecha_llamada:day(row.inicio),
    llamada_meg:CALL_STATUS[row.llamada] || 'Pendiente', aplica:'Aplica', agendo:'Agendo',
    attribution_note:ATTRIBUTION, starts_at:row.inicio, duration_minutes:row.duracion,
    otras_reservas:row.otras_reservas.map(text=>({label:text})), call_result:row.llamada, venta:row.venta, venta_detalle:row.detalle
  }));
}

function sales() {
  return doc.rows.filter(row => row.venta === 'Vendido').map(row => ({
    id:row.ghlid, cliente_format:row.nombre, ghlid:row.ghlid, origen:'Webinar',
    responsable_venta:row.closer, fecha_de_agendamiento:row.inicio, f_venta:null,
    producto_format:row.club ? 'Club' : row.productos.join(', '),
    facturacion:row.monto || 0, attribution_note:row.club ? 'Club: la fecha de compra no está registrada en GoHighLevel; puede ser anterior al webinar.' : ATTRIBUTION
  }));
}

const contacts = new Set(doc.rows.map(row => row.ghlid));
// Contactos del doc: sus agendas y ventas desde el 25/11 ya no quedan «sin identificar».
const inDoc = (ghlid, date) => contacts.has(ghlid) && day(date) >= '2026-11-25';

function totals() {
  const count = predicate => doc.rows.filter(predicate).length;
  return {
    source:doc.fuente, cutoff:doc.corte, criteria:doc.criterio,
    people:doc.rows.length, sold:count(r=>r.venta==='Vendido'), club:count(r=>r.club),
    inProgress:count(r=>r.venta==='En curso'), notSold:count(r=>r.venta==='No vendido')
  };
}

// Columna «Compra» de la pestaña Agendas del webinar: una de las cuatro etiquetas
// que pidió Martín (16/12/2026). Fuente: «Producto Adquirido» de GHL en el doc (corte)
// y, si responde, las ventas vivas del CRM por ghlid (no incluyen Club).
const NO_COMPRO = 'No compró';
function purchaseLabels(products = [], club = false) {
  const labels = new Set();
  if (club) labels.add('Compró Club');
  for (const product of products) {
    const text = String(product || '').toLowerCase();
    if (/club/.test(text)) labels.add('Compró Club');
    else if (/costos?\s+rentables?/.test(text)) labels.add('Compró Costos Rentables');
    else if (/\bmeg\b/.test(text)) labels.add('Compró MEG');
    else if (text.trim()) labels.add('Compró ' + String(product).trim());
  }
  return labels.size ? [...labels] : [NO_COMPRO];
}

function agendaTable(liveSales = null) {
  const live = new Map();
  for (const sale of liveSales || []) {
    if (!sale?.ghlid) continue;
    if (!live.has(sale.ghlid)) live.set(sale.ghlid, []);
    live.get(sale.ghlid).push(sale.producto_format);
  }
  return doc.rows.map(row => {
    const products = [...(row.productos || []), ...(live.get(row.ghlid) || [])];
    return {
      ghlid:row.ghlid, nombre:row.nombre, inicio:row.inicio, duracion:row.duracion,
      closer:row.closer, setter:row.setter, estado:row.estado,
      compra:purchaseLabels(products, row.club), otras_reservas:row.otras_reservas || []
    };
  });
}

module.exports = { WEBINAR, doc, agendas, sales, totals, inDoc, purchaseLabels, agendaTable };
