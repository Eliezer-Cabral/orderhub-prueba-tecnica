import { createApp } from '../src/app.js';
import { createOrderService } from '../src/orderService.js';
import { createMemoryRepo } from '../src/repo/memoryRepo.js';
import { ExternalError, ExternalTimeoutError, ProductNotFoundError } from '../src/errors.js';

export const CUSTOMERS = [
  { _id: 'c1', name: 'Ana', active: true },
  { _id: 'c2', name: 'Luis', active: false },
];

// price en dólares, como lo devuelve dummyjson
export const PRODUCTS = {
  1: { id: 1, title: 'Producto A', price: 19.99 },
  2: { id: 2, title: 'Producto B', price: 50 },
  3: { id: 3, title: 'Producto C', price: 33.35 },
};

export function fakeCatalog({ failWith, delayMs = 0 } = {}) {
  const calls = [];
  return {
    calls,
    async getProduct(id) {
      calls.push(id);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (failWith === 'timeout') throw new ExternalTimeoutError('timeout');
      if (failWith === 'down' && id === 2) throw new ExternalError('catálogo caído');
      if (!PRODUCTS[id]) throw new ProductNotFoundError(id);
      return PRODUCTS[id];
    },
  };
}

export async function startServer(opts = {}) {
  const repo = createMemoryRepo({ customers: CUSTOMERS });
  const catalog = fakeCatalog(opts);
  const app = createApp({ service: createOrderService({ repo, catalog }) });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://localhost:${server.address().port}`;
  const post = (body) => fetch(`${base}/orders`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const get = (qs = '') => fetch(`${base}/orders${qs}`);
  return { base, repo, catalog, post, get, close: () => new Promise((r) => server.close(r)) };
}
