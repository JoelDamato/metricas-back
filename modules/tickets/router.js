const express = require('express');
const multer = require('multer');
const { randomUUID } = require('node:crypto');
const { createStore, STATUSES } = require('./store');

const CLIENTS = {
  'matias-randazzo': 'Matías Randazzo',
  accelerator: 'Accelerator'
};
const AREAS = ['Sistemas', 'Csm', 'Admin', 'Comercial', 'Marketing', 'Otros'];

function imageType(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'image/jpeg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function isCentralTicket(ticket) {
  return ticket.source === 'central';
}

function summary({ image, ...ticket }) {
  return { ...ticket, hasImage: Boolean(image) };
}

function createRouter(store = createStore()) {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 4, fieldSize: 12000 }
  });

  router.use((req, res, next) => {
    if (!req.authUser) return res.status(401).json({ message: 'Sesión requerida.' });
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/', async (req, res, next) => {
    try {
      const tickets = (await store.read()).filter(isCentralTicket).map(summary).reverse();
      res.json({ tickets, canManage: req.authUser.role === 'total' });
    } catch (error) { next(error); }
  });

  router.post('/', upload.single('image'), async (req, res, next) => {
    try {
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
      const detail = typeof req.body?.detail === 'string' ? req.body.detail.trim() : '';
      if (!subject || subject.length > 160 || !detail || detail.length > 10000) {
        return res.status(400).json({ message: 'Completá asunto (hasta 160 caracteres) y detalle (hasta 10.000).' });
      }
      const clientKey = req.body?.clientKey ?? 'matias-randazzo';
      const area = req.body?.area ?? 'Sistemas';
      if (typeof clientKey !== 'string' || !Object.hasOwn(CLIENTS, clientKey) || !AREAS.includes(area)) {
        return res.status(400).json({ message: 'Cliente o área inválidos.' });
      }
      const mime = req.file && imageType(req.file.buffer);
      if (req.file && !mime) return res.status(400).json({ message: 'Usá una imagen PNG, JPG o WebP válida.' });

      const ticket = {
        id: randomUUID(),
        source: 'central',
        subject,
        detail,
        clientKey,
        client: CLIENTS[clientKey],
        area,
        status: 'Abierto',
        author: req.authUser.nombre || req.authUser.email,
        createdAt: new Date().toISOString(),
        image: req.file ? { mime, data: req.file.buffer.toString('base64') } : null
      };
      await store.mutate(rows => { rows.push(ticket); });
      res.status(201).json({ ticket: summary(ticket) });
    } catch (error) { next(error); }
  });

  router.get('/:id/image', async (req, res, next) => {
    try {
      const ticket = (await store.read()).find(row => row.id === req.params.id && isCentralTicket(row));
      if (!ticket?.image) return res.status(404).json({ message: 'Imagen no encontrada.' });
      res.set('X-Content-Type-Options', 'nosniff').type(ticket.image.mime).send(Buffer.from(ticket.image.data, 'base64'));
    } catch (error) { next(error); }
  });

  router.patch('/:id', async (req, res, next) => {
    if (req.authUser.role !== 'total') return res.status(403).json({ message: 'Solo los administradores pueden actualizar el estado.' });
    const status = req.body?.status;
    if (!STATUSES.includes(status)) return res.status(400).json({ message: 'Estado inválido.' });
    try {
      const ticket = await store.mutate(rows => {
        const row = rows.find(item => item.id === req.params.id && isCentralTicket(item));
        if (!row) return null;
        row.status = status;
        row.updatedAt = new Date().toISOString();
        return row;
      });
      if (!ticket) return res.status(404).json({ message: 'Ticket no encontrado.' });
      res.json({ ticket: summary(ticket) });
    } catch (error) { next(error); }
  });

  router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) return res.status(400).json({ message: 'Revisá los campos y adjuntá como máximo una imagen de hasta 5 MB.' });
    next(error);
  });
  return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
