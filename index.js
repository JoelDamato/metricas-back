// index.js (Versión final y robusta para Local y Render)

// --- 1. IMPORTACIONES ---
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
require('dotenv').config();

// --- 2. INICIAR SERVIDOR EXPRESS Y MIDDLEWARES ---
const app = express();
app.use(cors());
app.use(compression());
app.use(express.json({ limit: '50mb' }));

// --- 3. VARIABLES GLOBALES ---
let client = null;
let isReady = false;

// --- 4. RUTAS ---
const routes = require('./routes/rutas');
const metricasV2Routes = require('./routes/metricasV2');
const metricasV2Controller = require('./modules/metricasv2/controllers/metricas.controller');
const metricasV2ErrorHandler = require('./modules/metricasv2/errorHandler');
const authMiddleware = require('./modules/auth/middleware');
const pageResponses = require('./modules/auth/page-responses');

app.use(authMiddleware.attachAuthUser);

app.use('/contacto-estado', express.static(path.join(__dirname, 'public/contacto-estado'), { index: false, redirect: false }));
app.use('/metricas-assets', express.static(path.join(__dirname, 'public/metricas-v2/assets'), { index: false, redirect: false }));
app.use('/assets', express.static(path.join(__dirname, 'public/metricas-v2/assets'), { index: false, redirect: false }));
app.get('/', (req, res) => {
  res.redirect('/login.html');
});
app.get('/login.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/metricas-v2/login.html'));
});
app.get('/favicon.ico', (req, res) => {
  res.redirect('/metricas-assets/favicon-m.svg');
});
app.get('/unauthorized.html', (req, res) => {
  res.status(403).set('Cache-Control', 'no-store').sendFile(path.join(__dirname, 'public/metricas-v2/unauthorized.html'));
});
app.get('/404.html', pageResponses.notFound);
app.get(['/entrenamiento.html', '/entrenamiento', '/entrenamiento/', '/views/entrenamiento'], pageResponses.trainingRedirect);
app.get('/metricas/login.html', (req, res) => {
  res.redirect('/login.html');
});
app.get('/metricas/unauthorized.html', (req, res) => {
  res.redirect('/unauthorized.html');
});
app.get(['/metricas', '/metricas/'], (req, res) => {
  res.redirect('/metricas.html');
});
app.use('/metricas/', (req, res) => {
  const nextPath = req.originalUrl.replace(/^\/metricas/, '') || '/metricas.html';
  res.redirect(nextPath === '/' ? '/metricas.html' : nextPath);
});
app.get(['/contacto-estado', '/contacto-estado/:ghlId'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public/contacto-estado/index.html'));
});
// Consultorías (SOL-261216-38): panel para crear sesiones (slug + Meet) y página pública por sesión.
const consultoria = require('./modules/consultoria/router');
app.get(['/consultoria/panel', '/consultoria/panel/'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.authUser) return res.redirect('/login.html');
  if (!consultoria.puedeEditar(req.authUser)) return res.redirect('/unauthorized.html');
  res.sendFile(path.join(__dirname, 'public/consultoria/panel.html'));
});
app.get(['/consultoria/panel/ingresos', '/consultoria/panel/ingresos/'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.authUser) return res.redirect('/login.html');
  if (!consultoria.puedeEditar(req.authUser)) return res.redirect('/unauthorized.html');
  res.sendFile(path.join(__dirname, 'public/consultoria/ingresos.html'));
});
app.get(['/consultoria', '/consultoria/', '/consultoria/:slug'], (req, res) => {
  res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});
  res.sendFile(path.join(__dirname, 'public/consultoria/index.html'));
});
app.use('/api/consultoria', consultoria.createRouter());
app.use('/portal-cliente', express.static(path.join(__dirname, 'public/portal-cliente'), {index:false,redirect:false}));
app.get('/portal-cliente/:ghlId', (req, res) => {
  res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});
  res.sendFile(path.join(__dirname, 'public/portal-cliente/index.html'));
});
app.get('/api/portal-cliente/:ghlId', require('./controllers/clientPortal').getClientPortal);
app.use('/diagnostico', express.static(path.join(__dirname, 'public/diagnostico'), { index: false, redirect: false }));
app.get('/diagnostico', (req, res) => res.sendFile(path.join(__dirname, 'public/diagnostico/index.html')));
app.get('/api/diagnostico/cliente/:ghlId', metricasV2Controller.getPublicDiagnosticoByGhlId);

app.use('/api', routes);
app.use('/entrenamiento/disc', express.static(path.join(__dirname, 'public/entrenamiento/disc')));
app.use('/api/entrenamiento', require('./modules/training/router').publicRouter());
app.use('/api/metricas', authMiddleware.metricasApiGuard, metricasV2Routes);
app.use('/api/v2', authMiddleware.metricasApiGuard, metricasV2Routes);
app.use('/api/v2/metricas', authMiddleware.metricasApiGuard, metricasV2Routes);
app.get('/index.html', authMiddleware.metricasPageGuard, (req, res) => {
  res.redirect('/metricas.html');
});
app.get('/views/estado-contacto-comisiones.html', authMiddleware.metricasPageGuard, (req, res) => {
  const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.redirect('/contacto-estado/' + query);
});
app.use(authMiddleware.metricasPageGuard, express.static(path.join(__dirname, 'public/metricas-v2'), { index: false, redirect: false }));
app.use(pageResponses.notFound);
app.use(metricasV2ErrorHandler);
app.use((error, req, res, next) => {
  const statusCode = error.statusCode || 500;
  res.status(statusCode).json({
    ok: false,
    message: error.message || 'Error interno'
  });
});

// --- 5. INICIAR SERVIDOR ---
const PORT = process.env.PORT || 3101;
const localTestHost = (process.env.COMPROBANTES_LOCAL_REAL_TEST === '1' || process.env.COMPROBANTES_LOCAL_DIRECT === '1') ? '127.0.0.1' : undefined;
app.listen(PORT, localTestHost, () => {
  console.log(`Servidor corriendo en el puerto ${PORT}`);
});

// Durable outbox: concurrent instances claim separate jobs in PostgreSQL.
let receiptCleanupRunning=false;
const receiptCleanupTimer=setInterval(async()=>{
  if(receiptCleanupRunning)return;receiptCleanupRunning=true;
  try{await require('./modules/metricasv2/services/comprobantes-supabase.service').retryCleanup();}
  catch(error){console.error('[comprobantes cleanup]',error.message);}
  finally{receiptCleanupRunning=false;}
},60000);
receiptCleanupTimer.unref();

// Refresh time-based CRM debt calculations even when no new GHL event arrives.
let leadAgingRunning = false;
const leadAgingTimer = setInterval(async () => {
  if (leadAgingRunning) return;
  leadAgingRunning = true;
  try { await require('./modules/leads/ghl-ingestion').refreshAging(); }
  catch (error) { console.error('[leads aging]', error.response?.status || error.code || 'refresh_failed'); }
  finally { leadAgingRunning = false; }
}, 3600000);
leadAgingTimer.unref();

// Close completed agenda months at the first minute of day 1 in Argentina.
// Startup recovery and the database's insert-once RPC make retries safe.
require('./modules/settlements/monthly-close').start();
