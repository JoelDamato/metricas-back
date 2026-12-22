// Reporte por closer con filtro desde/hasta (SOL-261216-29, pedido de Leonardo Alaniz).
// Evergreen + Webinar juntos. Agendas por FECHA DE LLAMADA; ventas por FECHA DE VENTA.
// Sólo lecturas: no escribe nada en el CRM, los comprobantes ni las comisiones.
const TEAM = ['Walter Alegre', 'Carlos Tu', 'Claudio Nicolini', 'Mauro Gaitan', 'Pablo Butera', 'Patricia Conti', 'Carola Damato', 'Ignacio Joaquín Irusta'];
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const ALIAS = new Map([['pablo butera vie', 'Pablo Butera'], ['ignacio irusta', 'Ignacio Joaquín Irusta'], ['ignacio joaquin irusta', 'Ignacio Joaquín Irusta']]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function canonicalCloser(value) {
  const n = norm(value);
  if (!n) return null;
  if (ALIAS.has(n)) return ALIAS.get(n);
  return TEAM.find(t => norm(t) === n) || String(value).trim();
}
const day = v => (v ? String(v).slice(0, 10) : null);
const isTest = row => /prueba|\btest\b/i.test(`${row.nombre || ''} ${row.origen || ''}`) || /prueba-claude/i.test(row.origen || '');
const isClub = product => /club/i.test(String(product || ''));
const validProduct = product => { const p = norm(product); return Boolean(p) && p !== 'empty'; };
const responsibleOf = row => {
  const m = /Responsable venta:\s*([^|\n]+)/i.exec(row.info_comprobantes || '');
  return canonicalCloser((m && m[1].trim()) || row.responsable_venta || row.creado_por);
};

function validateRange(from, to) {
  if (!DATE.test(String(from || '')) || !DATE.test(String(to || ''))) {
    throw Object.assign(new Error('Elegí las fechas Desde y Hasta (AAAA-MM-DD).'), { statusCode: 400 });
  }
  if (from > to) throw Object.assign(new Error('La fecha Desde no puede ser posterior a Hasta.'), { statusCode: 400 });
  const span = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (span > 370) throw Object.assign(new Error('El rango máximo es de un año.'), { statusCode: 400 });
}

// Estado de cada llamada. «Pendiente» = la llamada todavía no se realizó (fecha de hoy o futura).
// Una llamada vencida sin resultado cargado queda «Sin clasificar»: es lo que el closer no marcó.
function callStatus(row, today) {
  const call = norm(row.llamada_meg);
  if (call === 'efectuada') return 'asistio';
  if (call === 'no show') return 'inasistencia';
  if (call === 'cancelado') return 'cancelada';
  return day(row.fecha_llamada) >= today ? 'pendiente' : 'sinClasificar';
}

function buildReport({ leads, sales, salesByGhl = new Map(), from, to, today, notes = new Map(), owners = new Map() }) {
  validateRange(from, to);
  const closers = new Map();
  const ensure = name => {
    if (!closers.has(name)) {
      closers.set(name, {
        closer: name, esCloser: TEAM.includes(name),
        agendas: 0, asistieron: 0, compraron: 0, inasistencias: 0, canceladas: 0, pendientes: 0, sinClasificar: 0,
        ventas: 0, ventasClub: 0, facturacion: 0, facturacionClub: 0,
        listaVentas: [], sinCompra: [], inasistenciasLista: [], canceladasLista: [], pendientesLista: [],
        sinClasificarLista: [], alertas: []
      });
    }
    return closers.get(name);
  };
  for (const name of TEAM) ensure(name);

  const leadByGhl = new Map();
  for (const row of leads) {
    if (!row.ghlid) continue;
    const prev = leadByGhl.get(row.ghlid);
    if (!prev || day(row.fecha_llamada) > day(prev.fecha_llamada)) leadByGhl.set(row.ghlid, row);
  }

  for (const row of leads) {
    const when = day(row.fecha_llamada);
    if (!when || when < from || when > to || isTest(row)) continue;
    const closer = canonicalCloser(row.closer);
    if (!closer) continue;
    if (norm(row.agendo) !== 'agendo' && !norm(row.llamada_meg)) continue;
    const c = ensure(closer);
    const status = callStatus(row, today);
    const purchases = row.ghlid ? (salesByGhl.get(row.ghlid) || []).filter(s => day(s.f_venta) >= when) : [];
    const bought = purchases.length > 0;
    const item = { nombre: row.nombre || 'Sin nombre', fechaLlamada: when, origen: row.origen || row.origen_actual || '—', ghlid: row.ghlid || null };
    c.agendas++;
    if (bought) c.compraron++;
    if (status === 'asistio') {
      c.asistieron++;
      if (!bought) {
        const note = notes.get(row.ghlid);
        c.sinCompra.push({ ...item, nota: note || 'Sin nota' });
      }
    } else if (status === 'inasistencia') { c.inasistencias++; c.inasistenciasLista.push(item); }
    else if (status === 'cancelada') { c.canceladas++; c.canceladasLista.push(item); }
    else if (status === 'pendiente') { c.pendientes++; c.pendientesLista.push(item); }
    else {
      c.sinClasificar++;
      c.sinClasificarLista.push({ ...item, compro: bought });
    }
    if (bought && status !== 'asistio') {
      c.alertas.push({ tipo: 'compro_sin_asistencia', nombre: item.nombre, detalle: `Compró pero su llamada del ${when} figura como «${status === 'sinClasificar' ? 'sin clasificar' : status}». Hay que marcarla como efectuada.` });
    }
    const owner = owners.get(row.ghlid);
    if (owner && norm(owner) !== norm(closer)) {
      c.alertas.push({ tipo: 'propietario_distinto', nombre: item.nombre,
        detalle: `Closer del tablero: ${closer}. Propietario en GHL: ${owner}${bought ? ' (compró: el contacto ya pasó a otra persona)' : ''}.`, informativo: bought });
    }
  }

  for (const sale of sales) {
    const when = day(sale.f_venta);
    if (!when || when < from || when > to) continue;
    if (norm(sale.tipo) !== 'venta' || !validProduct(sale.producto_format)) continue;
    const name = responsibleOf(sale);
    if (!name) continue;
    const c = ensure(name);
    const club = isClub(sale.producto_format);
    const amount = Number(sale.facturacion || 0);
    const lead = sale.ghlid ? leadByGhl.get(sale.ghlid) : null;
    c.ventas++; c.facturacion += amount;
    if (club) { c.ventasClub++; c.facturacionClub += amount; }
    c.listaVentas.push({
      cliente: sale.cliente_format || 'Sin nombre', closer: name,
      fechaAgenda: day(sale.fecha_de_agendamiento) || day(lead?.fecha_agenda) || day(lead?.fecha_llamada) || null,
      fechaVenta: when, producto: sale.producto_format, monto: amount, club
    });
  }
  const rows = [...closers.values()].sort((a, b) => (b.esCloser - a.esCloser) || a.closer.localeCompare(b.closer, 'es'));
  for (const r of rows) {
    r.listaVentas.sort((a, b) => a.fechaVenta.localeCompare(b.fechaVenta));
    r.facturacion = Math.round(r.facturacion * 100) / 100;
    r.facturacionClub = Math.round(r.facturacionClub * 100) / 100;
  }
  // Los responsables que no son closers (p. ej. setters del Club) sólo aparecen si tienen movimiento.
  const visible = rows.filter(r => r.esCloser || r.agendas || r.ventas);
  const totals = visible.reduce((t, r) => {
    for (const k of ['agendas', 'asistieron', 'compraron', 'inasistencias', 'canceladas', 'pendientes', 'sinClasificar', 'ventas', 'ventasClub', 'facturacion', 'facturacionClub']) t[k] += r[k];
    return t;
  }, { agendas: 0, asistieron: 0, compraron: 0, inasistencias: 0, canceladas: 0, pendientes: 0, sinClasificar: 0, ventas: 0, ventasClub: 0, facturacion: 0, facturacionClub: 0 });
  return { from, to, today, closers: visible, totals };
}

const LAST_NOTE_SKIP = /Closer Asignado:|^\s*Score\b/i;
// La nota del closer es la más reciente que no sea la que arma solo el formulario de reserva.
function closerNote(notes) {
  const own = (notes || []).filter(n => (n.bodyText || '').trim() && !LAST_NOTE_SKIP.test(n.bodyText))
    .sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')));
  return own.length ? own[0].bodyText.trim().replace(/\s+\n/g, '\n').slice(0, 700) : null;
}

module.exports = { TEAM, buildReport, callStatus, closerNote, validateRange, canonicalCloser, isClub };
