# OrderHub

API REST de órdenes (Node.js + Express + MongoDB). Registra órdenes de clientes activos, obtiene los precios de un catálogo externo (`GET {CATALOG_BASE_URL}/products/{id}`, compatible con [dummyjson](https://dummyjson.com/docs/products)), calcula el total en centavos con descuento, y es **idempotente** por `externalOrderId`.

Documentación adicional: [`PLAN.md`](PLAN.md) · [`docs/FUNCIONAL.md`](docs/FUNCIONAL.md) · [`docs/TECNICO.md`](docs/TECNICO.md) · [`queries.js`](queries.js) (consultas mongosh B1–B5).

## Requisitos
- Node.js 20+ (el proyecto usa `--env-file-if-exists`, `AbortSignal.timeout` y `fetch` nativo).
- MongoDB accesible (local o `docker compose up -d`, que levanta `mongo:7` en el puerto 27017).
- Para `npm test` **no** se necesita Mongo ni red: se usa un repositorio en memoria y un `fetch` simulado.

## Instalación y ejecución
```bash
npm install
cp .env.example .env        # ajustar si hace falta
docker compose up -d        # opcional, si no tienes MongoDB local
npm run seed                # inserta los clientes de ejemplo (idempotente)
npm start                   # http://localhost:3000
```
Nota: `npm start` también ejecuta el seed de clientes y crea los índices al arrancar.

### Variables de entorno (`.env.example`)
| Variable | Por defecto | Descripción |
|---|---|---|
| `PORT` | `3000` | Puerto HTTP de la API |
| `MONGODB_URI` | `mongodb://localhost:27017` | Conexión a MongoDB |
| `DB_NAME` | `orderhub` | Base de datos |
| `CATALOG_BASE_URL` | `https://dummyjson.com` | URL base del catálogo |
| `CATALOG_TIMEOUT_MS` | `3000` | Timeout por consulta al catálogo |

### Seed
Clientes: `c1` Ana (activa), `c2` Luis (**inactivo**), `c3` Sol (activa).

### Catálogo mock (si dummyjson no está disponible)
```bash
npm run mock                                   # escucha en http://localhost:4000
# en .env:
CATALOG_BASE_URL=http://localhost:4000
```
Productos del mock: 1 (9.99), 2 (19.99), 3 (14.99), 4 (12.99), 5 (8.99); `500` responde tras 5 s (prueba de timeout); `501` responde HTTP 500; cualquier otro id → 404. Para volver al real, `CATALOG_BASE_URL=https://dummyjson.com`.

### Pruebas
```bash
npm test      # node --test test/  (sin Mongo ni red)
```
Cubren descuento (límite 10000, 9995, redondeo), idempotencia/409, concurrencia, fallos externos (404→422, 5xx→502, timeout→504, sin orden parcial), validación, 404/403, paginación y el cliente de catálogo.

### Consultas MongoDB (B1–B5)
```bash
# con el contenedor de docker-compose (no requiere mongosh en el host):
docker compose exec -T mongo mongosh --quiet --file /dev/stdin < queries.js
# o, con mongosh instalado en el host:
mongosh --quiet --file queries.js
```
Usa la base `orderhub_queries` (la recrea con los datos de ejemplo), no la de la API.

## Uso (curl)
```bash
# 201: primera creación
curl -i -X POST localhost:3000/orders -H 'content-type: application/json' \
  -d '{"externalOrderId":"ORD-001","customerId":"c1","items":[{"productId":1,"quantity":2}]}'

# 200: reintento idéntico (también si cambias el orden de items) -> devuelve la orden previa
curl -i -X POST localhost:3000/orders -H 'content-type: application/json' \
  -d '{"externalOrderId":"ORD-001","customerId":"c1","items":[{"productId":1,"quantity":2}]}'

# 409: mismo externalOrderId, payload distinto
curl -i -X POST localhost:3000/orders -H 'content-type: application/json' \
  -d '{"externalOrderId":"ORD-001","customerId":"c1","items":[{"productId":1,"quantity":3}]}'

# Listado paginado
curl 'localhost:3000/orders?customerId=c1&page=1&limit=10'
```
Respuesta de `POST /orders` (precio 9.99 × 2 con el mock/dummyjson):
```json
{ "externalOrderId":"ORD-001","customerId":"c1","status":"CONFIRMED",
  "items":[{"productId":1,"title":"Essence Mascara Lash Princess","unitPriceCents":999,"quantity":2,"lineTotalCents":1998}],
  "subtotalCents":1998,"discountCents":0,"totalCents":1998,"createdAt":"..." }
```
Respuesta de `GET /orders`: `{ "data":[...], "total": N, "page": 1, "limit": 10 }` (`total` = coincidencias totales del filtro, no de la página).

## Límites de validación
`quantity` entre 1 y 10000; `externalOrderId` y `customerId` de hasta 64 caracteres; el subtotal debe ser un entero seguro; body JSON de hasta 100 kb; `limit` máximo 100.

## Códigos de estado
| Código | Caso |
|---|---|
| 201 | Orden creada |
| 200 | Reintento idempotente (mismo `externalOrderId` y payload) / listado OK |
| 400 | Datos inválidos, JSON malformado, paginación inválida (`page`/`limit` no enteros positivos, `limit` > 100), `customerId` vacío o repetido |
| 413 | Body mayor a 100 kb |
| 415 | Content-Type o charset no soportado |
| 403 | Cliente inactivo |
| 404 | Cliente inexistente |
| 409 | `externalOrderId` ya existe con payload distinto |
| 422 | Producto inexistente en el catálogo (404 del catálogo) |
| 502 | Catálogo con 5xx, error de red o respuesta inválida |
| 504 | Timeout del catálogo |
| 500 | Error interno no controlado |

## Estructura
```
src/server.js          arranque: conexión Mongo, índices, seed, wiring
src/app.js             rutas Express y manejo de errores
src/orderService.js    lógica de negocio (validar, idempotencia, catálogo, totales, insert)
src/validation.js      validación de body/paginación y fingerprint del payload
src/pricing.js         centavos, umbral y descuento
src/catalog.js         cliente HTTP del catálogo (timeout, mapeo de errores)
src/errors.js          errores HTTP tipados
src/repo/mongoRepo.js  persistencia MongoDB + índices
src/repo/memoryRepo.js repositorio en memoria (tests)
src/seed.js            clientes de ejemplo
mock/catalog-mock.js   catálogo simulado (:4000)
test/                  pruebas automatizadas (node:test)
queries.js             consultas B1–B5 y índices (mongosh)
docker-compose.yml     MongoDB 7
```

## Limitaciones conocidas
Ver `docs/TECNICO.md` (sección Limitaciones): sin autenticación, sin reintentos al catálogo, sin transacciones multi-documento (no hacen falta: una orden = un documento), sin endpoint `GET /orders/{id}` ni consultas de ventas por API, y `PLAN.md` quedó parcialmente desactualizado respecto al código.
