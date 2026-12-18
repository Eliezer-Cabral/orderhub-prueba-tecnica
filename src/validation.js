import { ValidationError } from './errors.js';

export const MAX_QUANTITY = 10000;
export const MAX_ID_LENGTH = 64;
const isPosInt = (n) => Number.isSafeInteger(n) && n > 0;
const isId = (s) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= MAX_ID_LENGTH;

export function validateCreateOrder(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('Body JSON inválido');
  const { externalOrderId, customerId, items } = body;
  if (!isId(externalOrderId)) throw new ValidationError(`externalOrderId es obligatorio (máx ${MAX_ID_LENGTH} caracteres)`);
  if (!isId(customerId)) throw new ValidationError(`customerId es obligatorio (máx ${MAX_ID_LENGTH} caracteres)`);
  if (!Array.isArray(items) || items.length === 0) throw new ValidationError('items no puede estar vacío');
  const seen = new Set();
  for (const [i, it] of items.entries()) {
    if (!it || typeof it !== 'object') throw new ValidationError(`items[${i}] inválido`);
    if (!isPosInt(it.productId)) throw new ValidationError(`items[${i}].productId debe ser entero positivo`);
    if (!isPosInt(it.quantity) || it.quantity > MAX_QUANTITY) throw new ValidationError(`items[${i}].quantity debe ser entero entre 1 y ${MAX_QUANTITY}`);
    if (seen.has(it.productId)) throw new ValidationError(`productId ${it.productId} repetido`);
    seen.add(it.productId);
  }
  return {
    externalOrderId: externalOrderId.trim(),
    customerId: customerId.trim(),
    items: items.map(({ productId, quantity }) => ({ productId, quantity })),
  };
}

export function validatePagination(query) {
  const parse = (v, def) => {
    if (v === undefined) return def;
    if (!/^\d+$/.test(String(v))) throw new ValidationError('page y limit deben ser enteros positivos');
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 1) throw new ValidationError('page y limit deben ser enteros positivos');
    return n;
  };
  const page = parse(query.page, 1);
  const limit = parse(query.limit, 10);
  if (limit > 100) throw new ValidationError('limit máximo es 100');
  let customerId;
  if (query.customerId !== undefined) {
    if (typeof query.customerId !== 'string' || query.customerId.trim() === '') throw new ValidationError('customerId debe ser un texto no vacío');
    customerId = query.customerId.trim();
  }
  return { page, limit, customerId };
}

// Huella canónica del payload: ignora el orden de los items.
export function fingerprint({ customerId, items }) {
  const sorted = [...items].sort((a, b) => a.productId - b.productId);
  return JSON.stringify({ customerId, items: sorted.map((i) => [i.productId, i.quantity]) });
}
