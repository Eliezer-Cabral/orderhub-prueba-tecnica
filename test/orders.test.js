import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const order = (over = {}) => ({ externalOrderId: 'ORD-1', customerId: 'c1', items: [{ productId: 1, quantity: 1 }], ...over });

describe('POST /orders - descuento', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.close());

  it('sin descuento bajo 10000 centavos (19.99 x 1 = 1999)', async () => {
    const res = await s.post(order({ externalOrderId: 'D-1' }));
    assert.equal(res.status, 201);
    const b = await res.json();
    assert.deepEqual([b.subtotalCents, b.discountCents, b.totalCents], [1999, 0, 1999]);
    assert.equal(b.status, 'CONFIRMED');
    assert.equal(b.items[0].unitPriceCents, 1999);
  });

  it('descuento 10% exactamente en el límite (subtotal 10000)', async () => {
    const b = await (await s.post(order({ externalOrderId: 'D-2', items: [{ productId: 2, quantity: 2 }] }))).json();
    assert.deepEqual([b.subtotalCents, b.discountCents, b.totalCents], [10000, 1000, 9000]);
  });

  it('no aplica descuento bajo 10000 (9995) y redondea el descuento al centavo', async () => {
    // 3335 x 3 = 10005 -> 10% = 1000.5 -> 1001 ; total 9004
    const b = await (await s.post(order({ externalOrderId: 'D-3', items: [{ productId: 3, quantity: 3 }] }))).json();
    assert.deepEqual([b.subtotalCents, b.discountCents, b.totalCents], [10005, 1001, 9004]);
    // 19.99 x 5 = 9995 (< 10000): sin descuento
    const c = await (await s.post(order({ externalOrderId: 'D-4', items: [{ productId: 1, quantity: 5 }] }))).json();
    assert.deepEqual([c.subtotalCents, c.discountCents, c.totalCents], [9995, 0, 9995]);
  });

  it('ignora precios enviados por el cliente', async () => {
    const b = await (await s.post(order({ externalOrderId: 'D-5', items: [{ productId: 1, quantity: 1, price: 0.01, unitPriceCents: 1 }] }))).json();
    assert.equal(b.items[0].unitPriceCents, 1999);
  });
});

describe('POST /orders - idempotencia y duplicados', () => {
  let s; before(async () => { s = await startServer({ delayMs: 20 }); }); after(() => s.close());

  it('reintento con mismo payload (items en otro orden) devuelve 200 sin duplicar', async () => {
    const body = order({ externalOrderId: 'I-1', items: [{ productId: 1, quantity: 1 }, { productId: 2, quantity: 2 }] });
    const first = await s.post(body);
    assert.equal(first.status, 201);
    const callsAfterFirst = s.catalog.calls.length;
    const retry = await s.post({ ...body, items: [...body.items].reverse() });
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), await first.json());
    assert.equal(s.repo.orders.filter((o) => o.externalOrderId === 'I-1').length, 1);
    assert.equal(s.catalog.calls.length, callsAfterFirst, 'el reintento no consulta el catálogo');
  });

  it('mismo externalOrderId con payload distinto devuelve 409', async () => {
    await s.post(order({ externalOrderId: 'I-2' }));
    const res = await s.post(order({ externalOrderId: 'I-2', items: [{ productId: 1, quantity: 9 }] }));
    assert.equal(res.status, 409);
  });

  it('solicitudes concurrentes idénticas crean una sola orden', async () => {
    const body = order({ externalOrderId: 'I-3' });
    const results = await Promise.all(Array.from({ length: 8 }, () => s.post(body)));
    const statuses = results.map((r) => r.status).sort();
    assert.equal(statuses.filter((x) => x === 201).length, 1);
    assert.equal(statuses.filter((x) => x === 200).length, 7);
    assert.equal(s.repo.orders.filter((o) => o.externalOrderId === 'I-3').length, 1);
  });

  it('concurrentes con payload distinto: uno gana, el resto 409', async () => {
    const results = await Promise.all([1, 2, 3, 4].map((q) => s.post(order({ externalOrderId: 'I-4', items: [{ productId: 1, quantity: q }] }))));
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((x) => x === 201).length, 1);
    assert.equal(statuses.filter((x) => x === 409).length, 3);
    assert.equal(s.repo.orders.filter((o) => o.externalOrderId === 'I-4').length, 1);
  });
});

describe('POST /orders - fallos externos (no se guarda orden parcial)', () => {
  it('un producto con fallo 5xx -> 502 y no persiste nada', async () => {
    const s = await startServer({ failWith: 'down' });
    const res = await s.post(order({ externalOrderId: 'E-1', items: [{ productId: 1, quantity: 1 }, { productId: 2, quantity: 1 }] }));
    assert.equal(res.status, 502);
    assert.equal(s.repo.orders.length, 0);
    await s.close();
  });
  it('timeout del catálogo -> 504 y no persiste nada', async () => {
    const s = await startServer({ failWith: 'timeout' });
    const res = await s.post(order({ externalOrderId: 'E-2' }));
    assert.equal(res.status, 504);
    assert.equal(s.repo.orders.length, 0);
    await s.close();
  });
  it('producto inexistente (entre varios) -> 422 y no persiste nada', async () => {
    const s = await startServer();
    const res = await s.post(order({ externalOrderId: 'E-3', items: [{ productId: 1, quantity: 1 }, { productId: 999, quantity: 1 }] }));
    assert.equal(res.status, 422);
    assert.equal(s.repo.orders.length, 0);
    await s.close();
  });
});

describe('POST /orders - validación y clientes', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.close());
  const bad = [
    ['externalOrderId vacío', { externalOrderId: '  ' }],
    ['items vacío', { items: [] }],
    ['productId repetido', { items: [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 2 }] }],
    ['quantity 0', { items: [{ productId: 1, quantity: 0 }] }],
    ['quantity decimal', { items: [{ productId: 1, quantity: 1.5 }] }],
    ['productId string', { items: [{ productId: '1', quantity: 1 }] }],
  ];
  for (const [name, over] of bad) {
    it(`400: ${name}`, async () => { assert.equal((await s.post(order({ externalOrderId: 'V-1', ...over }))).status, 400); });
  }
  it('404 cliente inexistente', async () => { assert.equal((await s.post(order({ externalOrderId: 'V-2', customerId: 'zzz' }))).status, 404); });
  it('403 cliente inactivo', async () => { assert.equal((await s.post(order({ externalOrderId: 'V-3', customerId: 'c2' }))).status, 403); });
  it('400 JSON malformado', async () => {
    const res = await fetch(`${s.base}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
    assert.equal(res.status, 400);
  });
});

describe('GET /orders', () => {
  let s;
  before(async () => {
    s = await startServer();
    for (let i = 1; i <= 5; i++) {
      await s.post(order({ externalOrderId: `G-${i}` }));
      await new Promise((r) => setTimeout(r, 5));
    }
  });
  after(() => s.close());

  it('filtra por cliente, ordena por fecha desc y pagina con total', async () => {
    const p1 = await (await s.get('?customerId=c1&page=1&limit=2')).json();
    assert.equal(p1.total, 5);
    assert.deepEqual(p1.data.map((o) => o.externalOrderId), ['G-5', 'G-4']);
    const p3 = await (await s.get('?customerId=c1&page=3&limit=2')).json();
    assert.deepEqual(p3.data.map((o) => o.externalOrderId), ['G-1']);
    assert.equal((await (await s.get('?customerId=c3')).json()).total, 0);
  });
  for (const qs of ['?page=0', '?limit=0', '?limit=101', '?page=abc', '?limit=-1']) {
    it(`400 con ${qs}`, async () => { assert.equal((await s.get(qs)).status, 400); });
  }
});

describe('Hallazgos del red-team (regresión)', () => {
  let s; before(async () => { s = await startServer(); }); after(() => s.close());

  it('quantity sin tope -> 400 (antes producía totales corruptos)', async () => {
    for (const q of [10001, Number.MAX_SAFE_INTEGER, 1e21]) {
      assert.equal((await s.post(order({ externalOrderId: 'R-1', items: [{ productId: 1, quantity: q }] }))).status, 400);
    }
    assert.equal(s.repo.orders.length, 0);
  });
  it('ids demasiado largos -> 400', async () => {
    assert.equal((await s.post(order({ externalOrderId: 'x'.repeat(65) }))).status, 400);
    assert.equal((await s.post(order({ externalOrderId: 'R-2', customerId: 'c'.repeat(65) }))).status, 400);
  });
  it('body > 100kb -> 413 y content-type con charset inválido -> 415 (antes 500)', async () => {
    const big = await fetch(`${s.base}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ externalOrderId: 'x'.repeat(200000) }) });
    assert.equal(big.status, 413);
    const cs = await fetch(`${s.base}/orders`, { method: 'POST', headers: { 'content-type': 'application/json; charset=foo' }, body: '{}' });
    assert.equal(cs.status, 415);
  });
  it('GET con customerId vacío, repetido o page gigante -> 400', async () => {
    for (const qs of ['?customerId=', '?customerId=c1&customerId=c3', '?page=99999999999999999999']) {
      assert.equal((await s.get(qs)).status, 400, qs);
    }
  });
});
