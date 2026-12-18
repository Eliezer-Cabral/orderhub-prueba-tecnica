import { DuplicateKeyError } from '../errors.js';

const PROJECTION = { projection: { _id: 0 } };

export async function createMongoRepo(db) {
  const customers = db.collection('customers');
  const orders = db.collection('orders');
  await orders.createIndex({ externalOrderId: 1 }, { unique: true, name: 'uniq_externalOrderId' });
  await orders.createIndex({ customerId: 1, createdAt: -1 }, { name: 'customer_createdAt' });
  await orders.createIndex({ status: 1, createdAt: -1 }, { name: 'status_createdAt' }); // consulta B2
  return {
    customers,
    findCustomer: (id) => customers.findOne({ _id: id }),
    findOrderByExternalId: (id) => orders.findOne({ externalOrderId: id }, PROJECTION),
    async insertOrder(order) {
      try {
        await orders.insertOne({ ...order });
      } catch (err) {
        if (err?.code === 11000) throw new DuplicateKeyError();
        throw err;
      }
    },
    async listOrders({ customerId, page, limit }) {
      const filter = customerId ? { customerId } : {};
      const [data, total] = await Promise.all([
        orders.find(filter, PROJECTION).sort({ createdAt: -1, externalOrderId: 1 }).skip((page - 1) * limit).limit(limit).toArray(),
        orders.countDocuments(filter),
      ]);
      return { data, total };
    },
  };
}
