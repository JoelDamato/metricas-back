const { isNahuel } = require('./webinar-setter.service');

const key = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .trim().toLowerCase().replace(/\s+/g, ' ');
const retired = new Set(['valentina suarez', 'valentina suares', 'edwin mendez']);
const active = month => month >= '2026-12';
const excluded = (name, month) => active(month) && retired.has(key(name));

// Las llamadas se cruzan por contacto, nunca por nombre. Una llamada posterior
// a la venta o dos setters distintos el mismo día no autorizan una imputación.
function priorCalls(leads) {
  const byContact = new Map();
  for (const lead of leads) {
    if (!lead.ghlid || key(lead.llamada_meg) !== 'efectuada') continue;
    const date = String(lead.fecha_llamada || lead.fecha_agenda || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const days = byContact.get(lead.ghlid) || new Map();
    byContact.set(lead.ghlid, days);
    const setter = String(lead.setter || '').trim();
    if (!days.has(date) || days.get(date) === '') days.set(date, setter);
    else if (setter && key(days.get(date)) !== key(setter)) days.set(date, false);
  }
  return byContact;
}

function priorSetter(row, calls) {
  if (!row.ghlid || !row.f_venta || key(row.tipo) !== 'venta') return '';
  const saleDate = String(row.f_venta).slice(0, 10);
  let latest = '', setter = '';
  for (const [date, name] of calls.get(row.ghlid) || []) {
    if (date < saleDate && date > latest) {
      latest = date;
      setter = name === false ? '' : name || row.setter;
    }
  }
  if (row.setter && key(row.setter) !== key(setter)) return '';
  return setter || '';
}

function webinarSaleCredit(row, credit, month) {
  if (!active(month) || key(row.tipo) !== 'venta' || !key(row.producto_format).includes('club')) return credit;
  // Asignación confirmada para esta venta puntual, sin alterar origen, contacto ni closer.
  if (row.id === '9be3b145-09f6-4034-ade7-a78beaa0248f' && row.ghlid === '5Zg2KYOyXVKZxdCo2wlc'
      && !credit?.setter && !credit?.conflict && !row.setter) {
    return { setter: 'María Eugenia Soliz', campaign: 'undated', clubSetting: true };
  }
  if (!credit?.setter || isNahuel(credit.setter) || credit.conflict) return credit;
  return { ...credit, clubSetting: true };
}

module.exports = { active, excluded, priorCalls, priorSetter, webinarSaleCredit };
