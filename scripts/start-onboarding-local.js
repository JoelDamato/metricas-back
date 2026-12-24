// Ticket de bienvenida en local, sin claves: node scripts/start-onboarding-local.js
// Usa el router y la página reales; HighLevel y la base son simulados y viven en memoria.
if (process.env.NODE_ENV === 'production') throw new Error('Este arranque es exclusivamente local');
process.env.GHL_CONTRATO_EMBEBIDO = '1';
process.env.ONBOARDING_PLATAFORMA_URL = '/local/plataforma';
process.env.ONBOARDING_VIDEO_URL = '/local/plataforma';
const express = require('express');
const path = require('path');
const { montar, fechaInicio } = require('../modules/onboarding/router');
const { CAMPO_TIPO, CAMPO_CONTRATO } = require('../modules/onboarding/ghl');
const { crearStoreMemoria, crearGhlSimulado, verFicha } = require('./onboarding-local/simulador');

const ID = 'ContactoDePrueba01';
const contacto = () => ({ [ID]: { nombre: 'Martina Pereyra', email: 'martina@ejemplo.com', phone: '+54 9 11 5555 0142', campos: { [CAMPO_TIPO]: '' } } });
const store = crearStoreMemoria(), ghl = crearGhlSimulado(contacto());
const app = express();
app.use((req, res, next) => { req.authUser = { email: 'local@ejemplo.com', role: 'total' }; next(); });
app.use('/metricas-assets', express.static(path.join(__dirname, '../public/metricas-v2/assets')));
montar(app, { store, ghl });
const archivo = (n) => (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, 'onboarding-local', n));
app.get('/', archivo('panel.html'));
app.get('/local/contrato/:ref', archivo('contrato.html'));
app.get('/local/plataforma', (req, res) => res.type('html').send('<meta charset="utf-8"><body style="font:20px system-ui;padding:40px">Acá se abre la plataforma o el video.'));
app.get('/local/ficha', (req, res) => { const f = [...store.filas.values()].at(-1); res.json({ nombre: ghl.contactos.get(ID).nombre, ...verFicha(ghl.contactos.get(ID)), eventos: ghl.eventos, avance: f ? { paso: f.paso, sub: f.sub } : null }); });
app.use(express.json());
app.post('/local/tipo', (req, res) => { ghl.contactos.get(ID).campos[CAMPO_TIPO] = String(req.body.tipo || ''); ghl.anotar(`Tipo contrato: ${req.body.tipo || 'sin asignar'}`); res.json({ ok: true }); });
app.post('/local/reiniciar', (req, res) => { store.filas.clear(); ghl.contactos.set(ID, contacto()[ID]); ghl.eventos.length = 0; res.json({ ok: true }); });
app.get('/local/contrato/:ref/datos', (req, res) => {
  const k = ghl.contratos.get(req.params.ref);
  if (!k) return res.status(404).json({ ok: false });
  const c = ghl.contactos.get(k.ghlid), d = Object.fromEntries(verFicha(c).datos);
  res.json({ tipo: k.tipo, cliente: c.nombre, dni: d.Dni, empresa: d['Nombre empresa'], cuit: d.Cuit, domicilio: [d['Partido, depto. o localidad'], d['Provincia o región'], d['País']].filter(Boolean).join(', '), inicio: fechaInicio() });
});
app.post('/local/contrato/:ref/firmar', (req, res) => { const k = ghl.contratos.get(req.params.ref); if (!k) return res.status(404).json({ ok: false }); ghl.contactos.get(k.ghlid).campos[CAMPO_CONTRATO] = 'Realizado'; ghl.anotar('Contrato firmado'); res.json({ ok: true }); });
const PORT = process.env.PORT || 3120;
app.listen(PORT, '127.0.0.1', () => console.log(`Ticket de bienvenida en http://127.0.0.1:${PORT}  (contacto de prueba: ${ID})`));
