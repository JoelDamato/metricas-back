// HighLevel y base simulados, en memoria, con la misma interfaz que modules/onboarding/{ghl,store}.js.
const { colaboradores, F } = require('../../modules/onboarding/ficha');
const { CAMPO_TIPO, CAMPO_CONTRATO, crearGhl } = require('../../modules/onboarding/ghl');

function crearStoreMemoria() {
  const filas = new Map();
  const copia = (f) => (f ? structuredClone(f) : null);
  const base = { paso: 0, sub: 0, datos: {}, formulario_at: null, contrato_clave: null, contrato_tipo: null, contrato_id: null, contrato_link: null, contrato_enviado_at: null, firmado_at: null, bienvenida_at: null, ultimo_error: null };
  const abierto = (ghlid) => [...filas.values()].find((f) => f.ghlid === ghlid && !f.firmado_at);
  return {
    filas,
    leer: async (token) => copia(filas.get(token)),
    abiertoDe: async (ghlid) => copia(abierto(ghlid)),
    ultimoDe: async (ghlid) => copia([...filas.values()].filter((f) => f.ghlid === ghlid).at(-1)),
    async crear(fila) { if (abierto(fila.ghlid)) return null; filas.set(fila.token, { ...base, ...structuredClone(fila) }); return copia(filas.get(fila.token)); },
    async cambiar(token, cambios, si = {}) {
      const f = filas.get(token);
      if (!f || Object.entries(si).some(([k, v]) => (f[k] ?? null) !== v)) return null;
      return copia(Object.assign(f, structuredClone(cambios)));
    }
  };
}

function crearGhlSimulado(inicial) {
  const contactos = new Map(Object.entries(structuredClone(inicial)));
  const eventos = [], contratos = new Map();
  const real = crearGhl();
  const anotar = (texto) => eventos.push({ hora: new Date().toLocaleTimeString('es-AR'), texto });
  return {
    contactos, eventos, contratos, anotar,
    tipoContrato: real.tipoContrato, estaFirmado: real.estaFirmado,
    leerContacto: async (id) => (contactos.has(id) ? structuredClone(contactos.get(id)) : null),
    async guardarFicha(id, d, campos) {
      const c = contactos.get(id);
      Object.assign(c.campos, campos); c.phone = d.tel; c.colaboradores = colaboradores(d);
      anotar('Formulario guardado en la ficha');
      return [];
    },
    async enviarContrato(id, tipo) {
      const ref = `sim-${contratos.size + 1}`;
      contactos.get(id).campos[CAMPO_CONTRATO] = 'Pendiente';
      contratos.set(ref, { ghlid: id, tipo });
      anotar(`Contrato generado: ${tipo}`);
      return { id: ref, link: `/local/contrato/${ref}` };
    },
    async darBienvenida() { anotar('WhatsApp de bienvenida enviado'); }
  };
}

// Ficha legible para el panel.
function verFicha(c) {
  const v = (id) => c.campos[id] || '';
  const uno = (grupo) => Object.values(grupo).map((x) => v(x.id)).find(Boolean) || '';
  return {
    'Tipo contrato': v(CAMPO_TIPO), Contrato: v(CAMPO_CONTRATO),
    datos: [['Nombre empresa', v(F.campos.empresa)], ['Cuit', v(F.campos.cuit)], ['Dni', v(F.campos.dni)], ['Mail de acceso', v(F.campos.mail)], ['Teléfono', c.phone], ['País', v(F.pais.id)],
      ['Provincia o región', v(F.prov.id) || v(F.campos.region)], ['Partido, depto. o localidad', uno(F.dep) || v(F.campos.loc)], ['Instagram', v(F.campos.ig)], ['Modelo de negocio', v(F.modelo.id)], ['Rubro', uno(F.rubro)], ['Canal de venta', v(F.canal.id)], ['Condición fiscal', v(F.fiscal.id)], ['Descripción', v(F.campos.desc)]],
    colaboradores: (c.colaboradores || []).filter((x) => x.nombre)
  };
}

module.exports = { crearStoreMemoria, crearGhlSimulado, verFicha };
