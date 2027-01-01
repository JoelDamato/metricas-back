const axios = require('axios');
const env = require('../metricasv2/config/env');

function headers() {
  if (!env.supabaseUrl || !env.supabaseKey) throw Object.assign(new Error('Falta configuración de Supabase'), { statusCode: 500 });
  return { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' };
}

function crearStore() {
  const url = () => `${env.supabaseUrl}/rest/v1/onboarding_clientes`;
  const leer = async (params) => (await axios.get(url(), { headers: headers(), timeout: 15000, params: { select: '*', limit: 1, ...params } })).data?.[0] || null;
  return {
    leer: (token) => leer({ token: `eq.${token}` }),
    abiertoDe: (ghlid) => leer({ ghlid: `eq.${ghlid}`, firmado_at: 'is.null' }),
    ultimoDe: (ghlid) => leer({ ghlid: `eq.${ghlid}`, order: 'created_at.desc' }),
    // null si ese cliente ya tiene un link abierto.
    async crear(fila) {
      try { return (await axios.post(url(), [fila], { headers: headers(), timeout: 15000 })).data?.[0] || null; } catch (e) {
        if (e.response?.status === 409) return null;
        throw e;
      }
    },
    // Actualiza sólo si la fila sigue cumpliendo `si` (null = vacío). Así dos pedidos simultáneos no
    // generan dos contratos ni dos bienvenidas: el segundo recibe null.
    async cambiar(token, cambios, si = {}) {
      const params = { token: `eq.${token}` };
      for (const [k, v] of Object.entries(si)) params[k] = v === null ? 'is.null' : `eq.${v}`;
      return (await axios.patch(url(), { ...cambios, updated_at: new Date().toISOString() }, { headers: headers(), timeout: 15000, params })).data?.[0] || null;
    }
  };
}

module.exports = { crearStore };
