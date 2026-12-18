import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogClient } from '../src/catalog.js';
import { ExternalError, ExternalTimeoutError, ProductNotFoundError } from '../src/errors.js';

const json = (status, body) => async () => new Response(JSON.stringify(body), { status });
const client = (fetchImpl, timeoutMs = 50) => createCatalogClient({ baseUrl: 'http://x/', timeoutMs, fetchImpl });

describe('catalog client', () => {
  it('lee id, title y price', async () => {
    const p = await client(json(200, { id: 1, title: 'A', price: 9.99, extra: 'x' })).getProduct(1);
    assert.deepEqual(p, { id: 1, title: 'A', price: 9.99 });
  });
  it('404 -> ProductNotFoundError', async () => {
    await assert.rejects(client(json(404, {})).getProduct(9), ProductNotFoundError);
  });
  it('500 -> ExternalError (502)', async () => {
    await assert.rejects(client(json(500, {})).getProduct(1), ExternalError);
  });
  it('respuesta inválida -> ExternalError', async () => {
    await assert.rejects(client(json(200, { id: 1, title: 'A', price: 'gratis' })).getProduct(1), ExternalError);
    await assert.rejects(client(async () => new Response('<html>', { status: 200 })).getProduct(1), ExternalError);
  });
  it('timeout -> ExternalTimeoutError (504)', async () => {
    const slow = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    await assert.rejects(client(slow, 30).getProduct(1), ExternalTimeoutError);
  });
  it('error de red -> ExternalError', async () => {
    await assert.rejects(client(async () => { throw new TypeError('fetch failed'); }).getProduct(1), ExternalError);
  });
});

import { toCents } from '../src/pricing.js';
describe('toCents (redondeo al entero más cercano)', () => {
  it('no se equivoca con errores de coma flotante', () => {
    const cases = { 1.005: 101, 8.325: 833, 1.255: 126, 10.075: 1008, 0.285: 29, 19.99: 1999, 19.995: 2000, 0: 0 };
    for (const [price, cents] of Object.entries(cases)) assert.equal(toCents(Number(price)), cents, price);
  });
});
