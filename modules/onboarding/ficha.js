// Preguntas del ticket de bienvenida: las del formulario «Acceso Matias Randazzo V2» de GHL
// (opciones e IDs en formulario.json) más los colaboradores que se definieron el 23/12/2026.
const crypto = require('crypto');
const F = require('./formulario.json');

const MAX_COLABORADORES = 5;
const TEXTOS = { empresa: 160, cuit: 20, dni: 20, mail: 254, tel: 40, pais: 80, prov: 80, dep: 200, region: 120, loc: 120, ig: 200, modelo: 40, rubro: 80, canal: 60, fiscal: 40, desc: 2000 };
const digitos = (v) => String(v || '').replace(/\D/g, '');
const nivel = (prov) => (prov === 'Buenos Aires' ? 'partido' : prov === 'Ciudad Autónoma de Buenos Aires' ? 'comuna' : 'departamento');

// Sólo pasan las respuestas conocidas, con tope de largo.
function limpiar(entrada) {
  const e = entrada && typeof entrada === 'object' ? entrada : {};
  const d = {};
  for (const [k, max] of Object.entries(TEXTOS)) d[k] = typeof e[k] === 'string' ? e[k].slice(0, max) : '';
  d.n = Math.min(MAX_COLABORADORES, Math.max(0, Math.trunc(Number(e.n)) || 0));
  d.cols = (Array.isArray(e.cols) ? e.cols : []).slice(0, MAX_COLABORADORES).map((c) => ({ nombre: String(c?.nombre || '').slice(0, 120), tel: String(c?.tel || '').slice(0, 40) }));
  return d;
}

// Una función por pantalla: devuelve el primer problema, o ''.
const PANTALLAS = [
  (d) => (!d.empresa.trim() ? 'Falta el nombre de la empresa.' : !d.cuit.trim() ? 'Falta el CUIT de la empresa.' : !d.dni.trim() ? 'Falta tu DNI.'
    : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.mail.trim()) ? 'Revisá el correo.' : digitos(d.tel).length < 8 ? 'Revisá el teléfono.' : ''),
  (d) => {
    if (!F.pais.opciones.includes(d.pais)) return 'Elegí tu país.';
    if (d.pais !== 'Argentina') return !d.region.trim() ? 'Falta la provincia, estado o región.' : !d.loc.trim() ? 'Falta la localidad o ciudad.' : '';
    if (!F.dep[d.prov]) return 'Elegí tu provincia.';
    if (!F.dep[d.prov].opciones.includes(d.dep)) return `Elegí tu ${nivel(d.prov)}.`;
    return digitos(d.cuit).length !== 11 ? 'El CUIT de la empresa tiene que tener 11 números. Volvé un paso y corregilo.' : '';
  },
  (d) => (!d.ig.trim() ? 'Falta el Instagram de la marca.' : !F.rubro[d.modelo] ? 'Elegí tu modelo de negocio.' : !F.rubro[d.modelo].opciones.includes(d.rubro) ? 'Elegí tu rubro.' : ''),
  (d) => (!F.canal.opciones.includes(d.canal) ? 'Elegí un canal de venta.' : !F.fiscal.opciones.includes(d.fiscal) ? 'Elegí tu condición fiscal.' : !d.desc.trim() ? 'Falta la descripción de tu negocio.' : ''),
  (d) => (Array.from({ length: d.n }, (_, i) => d.cols[i]).some((c) => !c?.nombre.trim() || digitos(c.tel).length < 8) ? 'Completá nombre y WhatsApp de cada colaborador.' : '')
];
function validar(d) {
  for (let sub = 0; sub < PANTALLAS.length; sub++) {
    const message = PANTALLAS[sub](d);
    if (message) return { sub, message };
  }
  return null;
}

// Respuestas → { idDeCampoGHL: valor }. Las listas que ya no corresponden (otra provincia, otro rubro)
// se vacían sólo si el contacto las tenía cargadas.
function camposGhl(d, actuales = {}) {
  const arg = d.pais === 'Argentina';
  const c = {};
  for (const k of ['empresa', 'cuit', 'dni', 'mail', 'ig', 'desc']) c[F.campos[k]] = d[k].trim();
  c[F.pais.id] = d.pais;
  c[F.modelo.id] = d.modelo;
  c[F.rubro[d.modelo].id] = d.rubro;
  c[F.canal.id] = d.canal;
  c[F.fiscal.id] = d.fiscal;
  if (arg) { c[F.prov.id] = d.prov; c[F.dep[d.prov].id] = d.dep; } else { c[F.campos.region] = d.region.trim(); c[F.campos.loc] = d.loc.trim(); }
  const excluyentes = [F.prov.id, F.campos.region, F.campos.loc, ...Object.values(F.dep).map((x) => x.id), ...Object.values(F.rubro).map((x) => x.id)];
  for (const id of excluyentes) if (!(id in c) && actuales[id]) c[id] = '';
  return c;
}

const colaboradores = (d) => Array.from({ length: MAX_COLABORADORES }, (_, i) => (i < d.n && d.cols[i] ? { nombre: d.cols[i].nombre.trim(), tel: d.cols[i].tel.trim() } : { nombre: '', tel: '' }));

// Lo que GHL ya sabe del cliente, para que sólo complete lo que falta. De las listas se toma el valor
// únicamente si sigue siendo una opción del formulario.
function precargar(contacto) {
  const c = contacto.campos || {};
  const opcion = (lista) => (lista?.opciones.includes(c[lista.id]) ? c[lista.id] : '');
  const prov = opcion(F.prov), modelo = opcion(F.modelo);
  const pais = opcion(F.pais) || (prov ? 'Argentina' : '');
  const arg = pais === 'Argentina';
  return limpiar({
    ...Object.fromEntries(['empresa', 'cuit', 'dni', 'ig', 'desc'].map((k) => [k, c[F.campos[k]]])),
    mail: c[F.campos.mail] || contacto.email, tel: contacto.phone, pais,
    prov: arg ? prov : '', dep: arg ? opcion(F.dep[prov]) : '', region: arg ? '' : c[F.campos.region], loc: arg ? '' : c[F.campos.loc],
    modelo, rubro: opcion(F.rubro[modelo]), canal: opcion(F.canal), fiscal: opcion(F.fiscal)
  });
}

const claveContrato = (tipo, nombre, d) => crypto.createHash('sha256').update(JSON.stringify([tipo, nombre, d.empresa, d.cuit, d.dni, d.pais, d.prov, d.dep, d.region, d.loc])).digest('hex').slice(0, 32);

const publico = { paises: F.pais.opciones, deps: Object.fromEntries(Object.entries(F.dep).map(([k, v]) => [k, v.opciones])), rubros: Object.fromEntries(Object.entries(F.rubro).map(([k, v]) => [k, v.opciones])), canal: F.canal.opciones, fiscal: F.fiscal.opciones };

module.exports = { F, limpiar, PANTALLAS, validar, camposGhl, colaboradores, precargar, claveContrato, publico, digitos, MAX_COLABORADORES };
