import express from 'express';
import { HttpError } from './errors.js';
import { validatePagination } from './validation.js';

const publicOrder = ({ fingerprint, _id, ...rest }) => rest;

export function createApp({ service }) {
  const app = express();
  app.use(express.json());

  app.post('/orders', async (req, res, next) => {
    try {
      const { order, created } = await service.createOrder(req.body);
      res.status(created ? 201 : 200).json(publicOrder(order));
    } catch (err) { next(err); }
  });

  app.get('/orders', async (req, res, next) => {
    try {
      const { page, limit, customerId } = validatePagination(req.query);
      const { data, total } = await service.listOrders({ page, limit, customerId });
      res.json({ data: data.map(publicOrder), total, page, limit });
    } catch (err) { next(err); }
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
    if (err?.status >= 400 && err?.status < 500) return res.status(err.status).json({ error: err.type ?? 'Solicitud inválida' });
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  });
  return app;
}
