// Todo el dinero se maneja en centavos (enteros).
export const DISCOUNT_THRESHOLD_CENTS = 10000;
export const DISCOUNT_RATE = 0.1;

export function toCents(price) {
  return Math.round(Number((price * 100).toFixed(6)));
}

export function computeTotals(lines) {
  const subtotalCents = lines.reduce((s, l) => s + l.lineTotalCents, 0);
  const discountCents = subtotalCents >= DISCOUNT_THRESHOLD_CENTS ? Math.round(subtotalCents * DISCOUNT_RATE) : 0;
  return { subtotalCents, discountCents, totalCents: subtotalCents - discountCents };
}
