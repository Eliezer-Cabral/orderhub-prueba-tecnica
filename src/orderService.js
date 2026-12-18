import { ConflictError, CustomerInactiveError, CustomerNotFoundError, DuplicateKeyError } from './errors.js';
import { computeTotals, toCents } from './pricing.js';
import { ValidationError } from './errors.js';
import { fingerprint, validateCreateOrder } from './validation.js';

export function createOrderService({ repo, catalog }) {
  function resolveExisting(existing, fp) {
    if (existing.fingerprint !== fp) {
      throw new ConflictError(`externalOrderId '${existing.externalOrderId}' ya existe con un payload distinto`);
    }
    return { order: existing, created: false };
  }

  return {
    async createOrder(body) {
      const input = validateCreateOrder(body); // 400
      const fp = fingerprint(input);

      // Idempotencia: si ya existe, no se llama al catálogo ni se reescribe nada.
      const existing = await repo.findOrderByExternalId(input.externalOrderId);
      if (existing) return resolveExisting(existing, fp);

      const customer = await repo.findCustomer(input.customerId);
      if (!customer) throw new CustomerNotFoundError(input.customerId); // 404
      if (!customer.active) throw new CustomerInactiveError(input.customerId); // 403

      // Se consultan TODOS los productos antes de persistir; si uno falla, no se guarda nada.
      const products = await Promise.all(input.items.map((i) => catalog.getProduct(i.productId)));
      const items = input.items.map((i, idx) => {
        const unitPriceCents = toCents(products[idx].price);
        return {
          productId: i.productId,
          title: products[idx].title,
          unitPriceCents,
          quantity: i.quantity,
          lineTotalCents: unitPriceCents * i.quantity,
        };
      });
      const totals = computeTotals(items);
      if (!Number.isSafeInteger(totals.subtotalCents)) throw new ValidationError('El total de la orden excede el límite permitido');
      const order = {
        externalOrderId: input.externalOrderId,
        customerId: input.customerId,
        status: 'CONFIRMED',
        items,
        ...totals,
        createdAt: new Date(),
        fingerprint: fp,
      };

      try {
        await repo.insertOrder(order);
      } catch (err) {
        // Solicitud concurrente con el mismo externalOrderId: gana el índice único.
        if (err instanceof DuplicateKeyError) {
          const winner = await repo.findOrderByExternalId(input.externalOrderId);
          if (winner) return resolveExisting(winner, fp);
        }
        throw err;
      }
      return { order, created: true };
    },

    async listOrders({ customerId, page, limit }) {
      return repo.listOrders({ customerId, page, limit });
    },
  };
}
