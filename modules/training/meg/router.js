const express = require('express');
const { canReview, createService } = require('./service');

const ERRORS = {
  UNAUTHORIZED: [401, 'Sesión requerida.'],
  FORBIDDEN: [403, 'Sin permiso para revisar evaluaciones.'],
  NOT_STARTED: [409, 'Primero iniciá la evaluación.'],
  NOT_FOUND: [404, 'La evaluación no existe.'],
  IN_PROGRESS: [409, 'Las respuestas estarán disponibles cuando finalice el intento.'],
  INVALID_ANSWERS: [400, 'Revisá las respuestas y completá los campos obligatorios antes de enviar.'],
  REVISION_CONFLICT: [409, 'El intento cambió en otra pestaña. Revisá la última versión guardada.'],
  INVALID_OFFSET: [400, 'Página inválida.'],
  INVALID_ACTION: [400, 'Acción inválida.'],
  INVALID_CATALOG: [503, 'La evaluación no está disponible en este momento.']
};

function validUserId(id) {
  return (typeof id === 'number' && Number.isSafeInteger(id) && id > 0)
    || (typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n);
}

function createRouter({ catalog = require('./catalog'), rpc } = {}) {
  const service = createService({ catalog, rpc });
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.authUser || !validUserId(req.authUser.id)) return res.status(401).json({ ok: false, message: 'Sesión requerida.' });
    next();
  });
  const respond = (res, result) => {
    if (result.ok !== false) return res.json(result);
    const [status, message] = ERRORS[result.code] || [503, 'No se pudo completar la operación. Reintentá.'];
    return res.status(status).json({ ...result, message });
  };
  const handle = callback => async (req, res) => {
    try { respond(res, await callback(req)); }
    catch { res.status(503).json({ ok: false, message: 'No se pudo guardar o consultar la evaluación. Reintentá sin cerrar esta pantalla.' }); }
  };
  router.get('/status', handle(req => service.participant(req.authUser, 'status')));
  router.post('/start', handle(req => service.participant(req.authUser, 'start')));
  for (const action of ['save', 'submit']) {
    router.post(`/${action}`, (req, res, next) => {
      if (action === 'submit' && req.body?.confirmed !== true) return res.status(400).json({ ok: false, code: 'CONFIRMATION_REQUIRED', message: 'Confirmá el envío definitivo de la evaluación.' });
      if (!Number.isInteger(req.body?.revision) || req.body.revision < 0 || req.body.revision > 2147483646
          || !req.body.answers || Array.isArray(req.body.answers) || typeof req.body.answers !== 'object'
          || Buffer.byteLength(JSON.stringify(req.body.answers)) > 100000) {
        return res.status(400).json({ ok: false, code: 'INVALID_ANSWERS', message: 'El formato de las respuestas no es válido.' });
      }
      next();
    }, handle(req => service.participant(req.authUser, action, req.body)));
  }
  router.use('/submissions', (req, res, next) => {
    if (!canReview(req.authUser)) return res.status(403).json({ ok: false, message: 'Sin permiso para revisar evaluaciones.' });
    next();
  });
  router.get('/submissions', (req, res, next) => {
    if (req.query.offset !== undefined && (!/^\d{1,6}$/.test(req.query.offset) || Number(req.query.offset) > 100000)) {
      return res.status(400).json({ ok: false, message: 'Página inválida.' });
    }
    next();
  }, handle(req => service.review(req.authUser, null, Number(req.query.offset || 0))));
  router.get('/submissions/:id', (req, res, next) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
      return res.status(400).json({ ok: false, message: 'Identificador inválido.' });
    }
    next();
  }, handle(req => service.review(req.authUser, req.params.id)));
  return router;
}

module.exports = { createRouter, validUserId };
