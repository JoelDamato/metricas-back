// Lo único que el ticket de bienvenida le pide a GoHighLevel. En local se reemplaza por un simulador
// con las mismas cinco funciones (scripts/start-onboarding-local.js).
const axios = require('axios');
const { colaboradores, digitos } = require('./ficha');

const CAMPO_TIPO = 'RgygmQecy6WWV4DOX3IS'; // «Tipo contrato»: lo carga quien vende
const CAMPO_CONTRATO = '2fQ9N8yiaTnb8apNAR6Z'; // «Contrato»: Pendiente / Realizado
const TIPOS = { 'Contrato pago Completo': 'GHL_CONTRATO_COMPLETO_TEMPLATE_ID', 'Contrato con Cuotas': 'GHL_CONTRATO_CUOTAS_TEMPLATE_ID' };

function crearGhl(request = axios) {
  const locationId = () => process.env.GHL_LOCATION_ID || 'WU2z8kl23Dr3IyBW1hv5';
  const falta = (que) => Object.assign(new Error(`Falta configurar ${que}`), { statusCode: 503, sinEnviar: true });
  const llamar = async (method, ruta, data, version = '2021-07-28') => {
    if (!process.env.GHL_API_KEY) throw falta('GHL_API_KEY');
    const base = (process.env.GHL_BASE_URL || process.env.GHL_API_BASE || 'https://services.leadconnectorhq.com').replace(/\/$/, '');
    return (await request({ method, url: base + ruta, data, timeout: 15000, headers: { Authorization: `Bearer ${process.env.GHL_API_KEY}`, Version: version } })).data;
  };
  return {
    async leerContacto(ghlid) {
      let c;
      try { c = (await llamar('get', `/contacts/${encodeURIComponent(ghlid)}`))?.contact; } catch (e) { if ([400, 404].includes(e.response?.status)) return null; throw e; }
      if (!c || c.locationId !== locationId()) return null;
      return {
        nombre: [c.firstName, c.lastName].filter(Boolean).join(' ') || c.name || '', email: c.email || '', phone: c.phone || '',
        campos: Object.fromEntries((c.customFields || []).map((f) => [f.id, f.value ?? f.fieldValue ?? '']))
      };
    },
    async guardarFicha(ghlid, d, campos, contacto) {
      const customFields = Object.entries(campos).map(([id, field_value]) => ({ id, field_value }));
      // Los campos de la carpeta «Colaboradores» se buscan por clave: colaborador_1_nombre, colaborador_1_whatsapp…
      const definidos = (await llamar('get', `/locations/${locationId()}/customFields`))?.customFields || [];
      const porClave = new Map(definidos.map((f) => [f.fieldKey, f.id]));
      const faltan = [];
      colaboradores(d).forEach((c, i) => {
        for (const [sufijo, valor] of [['nombre', c.nombre], ['whatsapp', c.tel]]) {
          const clave = `contact.colaborador_${i + 1}_${sufijo}`;
          const id = porClave.get(clave);
          if (id) customFields.push({ id, field_value: valor }); else if (valor) faltan.push(clave);
        }
      });
      const cuerpo = { customFields };
      if (digitos(d.tel) !== digitos(contacto.phone)) cuerpo.phone = d.tel.trim();
      await llamar('put', `/contacts/${encodeURIComponent(ghlid)}`, cuerpo);
      return faltan; // quedan igual en onboarding_clientes.datos
    },
    async enviarContrato(ghlid, tipo) {
      const templateId = process.env[TIPOS[tipo]];
      const userId = process.env.GHL_CONTRATO_USER_ID;
      // La API devuelve sólo la referencia: la dirección de firma se configura, con {referencia} adentro.
      const urlBase = process.env.GHL_CONTRATO_URL;
      if (!templateId) throw falta(TIPOS[tipo]);
      if (!userId) throw falta('GHL_CONTRATO_USER_ID');
      if (!/^https:\/\/.+\{referencia\}/.test(urlBase || '')) throw falta('GHL_CONTRATO_URL');
      // «Pendiente» primero: así un «Realizado» de una venta anterior no se toma como firma de ésta.
      await llamar('put', `/contacts/${encodeURIComponent(ghlid)}`, { customFields: [{ id: CAMPO_CONTRATO, field_value: 'Pendiente' }] });
      const r = await llamar('post', '/proposals/templates/send', { templateId, userId, contactId: ghlid, locationId: locationId(), sendDocument: true }, 'v3');
      const l = (r?.links || []).find((x) => x.entityName === 'contacts' && x.recipientCategory === 'recipient');
      if (!l?.referenceId) throw new Error('GHL no devolvió el link del firmante');
      return { id: l.documentId, link: urlBase.replace('{referencia}', encodeURIComponent(l.referenceId)) };
    },
    async darBienvenida(ghlid) {
      const id = process.env.GHL_BIENVENIDA_WORKFLOW_ID;
      if (!id) throw falta('GHL_BIENVENIDA_WORKFLOW_ID');
      await llamar('post', `/contacts/${encodeURIComponent(ghlid)}/workflow/${encodeURIComponent(id)}`, {});
    },
    tipoContrato: (contacto) => (TIPOS[contacto?.campos[CAMPO_TIPO]] ? contacto.campos[CAMPO_TIPO] : null),
    estaFirmado: (contacto) => contacto?.campos[CAMPO_CONTRATO] === 'Realizado'
  };
}

module.exports = { crearGhl, TIPOS, CAMPO_TIPO, CAMPO_CONTRATO };
