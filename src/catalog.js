import { ExternalError, ExternalTimeoutError, ProductNotFoundError } from './errors.js';

// Cliente de GET {baseUrl}/products/{id} (compatible con https://dummyjson.com/docs/products)
export function createCatalogClient({ baseUrl, timeoutMs = 3000, fetchImpl = fetch }) {
  const base = baseUrl.replace(/\/+$/, '');
  return {
    async getProduct(id) {
      let res;
      try {
        res = await fetchImpl(`${base}/products/${id}`, { signal: AbortSignal.timeout(timeoutMs) });
      } catch (err) {
        if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
          throw new ExternalTimeoutError(`Timeout consultando producto ${id}`);
        }
        throw new ExternalError(`No se pudo contactar el catálogo: ${err.message}`);
      }
      if (res.status === 404) throw new ProductNotFoundError(id);
      if (!res.ok) throw new ExternalError(`Catálogo respondió ${res.status} para producto ${id}`);
      let data;
      try {
        data = await res.json();
      } catch {
        throw new ExternalError(`Respuesta no-JSON del catálogo para producto ${id}`);
      }
      const valid =
        data && Number.isInteger(data.id) && typeof data.title === 'string' && data.title.length > 0 &&
        typeof data.price === 'number' && Number.isFinite(data.price) && data.price >= 0;
      if (!valid) throw new ExternalError(`Respuesta inválida del catálogo para producto ${id}`);
      return { id: data.id, title: data.title, price: data.price };
    },
  };
}
