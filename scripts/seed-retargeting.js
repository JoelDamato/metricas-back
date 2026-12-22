// Carga (o recarga sin pisar lo anotado) la lista de retargeting desde el Excel de SOL-261204-33.
// Uso: node scripts/seed-retargeting.js <filas.json> [--aplicar]   (sin --aplicar sólo muestra el reparto)
// filas.json: [{orden, ghlid, nombre, whatsapp, ...}] en el orden de la lista original; el reparto es por turnos
// (1,2,3…6,1,2…) para que cada setter reciba la misma mezcla de rubros y calidad.
const fs = require('node:fs');
const axios = require('axios');
const env = require('../modules/metricasv2/config/env');
const { SETTERS, LISTA } = require('../modules/retargeting/router');
const filas = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const aplicar = process.argv.includes('--aplicar');
const out = filas.map((f, i) => ({ lista: LISTA, ...f, setter: SETTERS[i % SETTERS.length] }));
const cuenta = {}; for (const f of out) cuenta[f.setter] = (cuenta[f.setter] || 0) + 1;
console.log(`${out.length} contactos`, cuenta);
if (!aplicar) process.exit(0);
(async () => {
  const h = { apikey: env.supabaseKey, Authorization: `Bearer ${env.supabaseKey}`, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' };
  for (let i = 0; i < out.length; i += 100) {
    await axios.post(`${env.supabaseUrl}/rest/v1/retargeting_leads?on_conflict=lista,ghlid`, out.slice(i, i + 100), { headers: h, timeout: 30000 });
  }
  console.log('cargado');
})().catch((e) => { console.error(e.response?.data || e.message); process.exit(1); });
