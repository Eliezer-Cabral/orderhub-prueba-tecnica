import { DuplicateKeyError } from '../errors.js';

// Repositorio en memoria (usado en tests). Simula el índice único de externalOrderId.
export function createMemoryRepo({ customers = [] } = {}) {
  const orders = [];
  return {
    orders,
    async findCustomer(id) { return customers.find((c) => c._id === id) ?? null; },
    async findOrderByExternalId(id) { return orders.find((o) => o.externalOrderId === id) ?? null; },
    async insertOrder(order) {
      if (orders.some((o) => o.externalOrderId === order.externalOrderId)) throw new DuplicateKeyError();
      orders.push({ ...order });
    },
    async listOrders({ customerId, page, limit }) {
      const filtered = orders.filter((o) => !customerId || o.customerId === customerId)
        .sort((a, b) => b.createdAt - a.createdAt);
      return { data: filtered.slice((page - 1) * limit, page * limit), total: filtered.length };
    },
  };
}
