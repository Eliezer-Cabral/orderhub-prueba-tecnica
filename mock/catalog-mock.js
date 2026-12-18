// Mock compatible con GET /products/{id} de dummyjson. Uso: npm run mock (puerto 4000)
import http from 'node:http';
const PRODUCTS = {
  1: { id: 1, title: 'Essence Mascara Lash Princess', price: 9.99 },
  2: { id: 2, title: 'Eyeshadow Palette with Mirror', price: 19.99 },
  3: { id: 3, title: 'Powder Canister', price: 14.99 },
  4: { id: 4, title: 'Red Lipstick', price: 12.99 },
  5: { id: 5, title: 'Red Nail Polish', price: 8.99 },
  500: { id: 500, title: 'Producto lento', price: 5 }, // responde tras 5s (prueba de timeout)
  501: 'boom', // responde 500
};
http.createServer((req, res) => {
  const m = req.url.match(/^\/products\/(\d+)$/);
  const p = m && PRODUCTS[m[1]];
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (!m || !p) return send(404, { message: `Product with id '${m?.[1]}' not found` });
  if (p === 'boom') return send(500, { message: 'internal error' });
  if (p.id === 500) return setTimeout(() => send(200, p), 5000);
  send(200, p);
}).listen(4000, () => console.log('Mock de catálogo en http://localhost:4000'));
