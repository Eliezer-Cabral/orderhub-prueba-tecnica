# OrderHub — Documento técnico

## 1. Arquitectura por capas
```
HTTP (Express)  src/app.js            rutas, JSON, mapeo error→status
Servicio        src/orderService.js   reglas de negocio y orquestación
  ├─ validation.js / pricing.js       validación, fingerprint, centavos y descuento
  ├─ Catálogo   src/catalog.js        cliente HTTP (fetch + timeout) → errores tipados
  └─ Repositorio src/repo/mongoRepo.js | memoryRepo.js   persistencia (misma interfaz)
```
Inyección de dependencias: `createOrderService({ repo, catalog })` y `createApp({ service })`; `server.js` hace el wiring real, los tests usan `memoryRepo` y un `fetchImpl` falso. Interfaz del repo: `findCustomer`, `findOrderByExternalId`, `insertOrder` (lanza `DuplicateKeyError`), `listOrders`.

## 2. Flujo de `POST /orders`
1. `express.json()` parsea el body (JSON roto → 400).
2. `validateCreateOrder` (400) y cálculo de `fingerprint`.
3. `repo.findOrderByExternalId`: si existe → compara fingerprint → 200 (igual) o 409 (distinto). **No** consulta cliente ni catálogo.
4. `repo.findCustomer`: 404 / 403.
5. `Promise.all` de `catalog.getProduct` para todos los items (en paralelo). Si cualquiera rechaza, se propaga el primer error y no se llega al insert.
6. Se arman líneas (snapshot) y totales; `status: CONFIRMED`, `createdAt: new Date()`.
7. `repo.insertOrder`. Si hay `DuplicateKeyError` (carrera) → se relee y se resuelve como en el paso 3.
8. La respuesta (201 o 200) elimina `_id` y `fingerprint` (`publicOrder`).

```mermaid
sequenceDiagram
  participant C as Cliente
  participant A as app.js
  participant S as orderService
  participant R as Repo (Mongo)
  participant K as Catálogo
  C->>A: POST /orders
  A->>S: createOrder(body)
  S->>S: validar + fingerprint (400)
  S->>R: findOrderByExternalId
  alt ya existe
    R-->>S: orden
    S-->>A: 200 (mismo fingerprint) / 409
  else no existe
    S->>R: findCustomer (404/403)
    par por cada item
      S->>K: GET /products/{id} (timeout)
    end
    K-->>S: id,title,price (o 404→422, 5xx/red/inválido→502, timeout→504)
    S->>S: centavos, subtotal, descuento, total
    S->>R: insertOrder
    alt E11000
      R-->>S: DuplicateKeyError
      S->>R: findOrderByExternalId (ganador)
      S-->>A: 200 / 409
    else ok
      S-->>A: 201
    end
  end
  A-->>C: respuesta JSON
```

## 3. Modelo de datos (MongoDB, base `orderhub`)
**`customers`**: `{ _id: "c1", name, active }`. Seed con `$setOnInsert` + upsert (no pisa datos existentes).

**`orders`** (un documento por orden, líneas embebidas):
```
{ externalOrderId, customerId, status: "CONFIRMED",
  items: [{ productId, title, unitPriceCents, quantity, lineTotalCents }],
  subtotalCents, discountCents, totalCents, createdAt: Date, fingerprint }
```
Índices (creados por `createMongoRepo` al arrancar):
- `uniq_externalOrderId` `{externalOrderId:1}` **unique**: garantiza atómicamente la no duplicación bajo concurrencia y sirve la búsqueda de idempotencia.
- `customer_createdAt` `{customerId:1, createdAt:-1}`: cubre `GET /orders?customerId=` (igualdad + orden desc) sin sort en memoria.

Listado: `find(filter).sort({createdAt:-1, externalOrderId:1}).skip().limit()` + `countDocuments(filter)` en paralelo; el desempate por `externalOrderId` da paginación estable. Sin `customerId` el filtro es vacío y el sort por `createdAt` no tiene índice dedicado (el índice compuesto no lo cubre) → colscan+sort en memoria; aceptable al tamaño actual.

El índice `{status:1, createdAt:-1}` (`status_createdAt`) acelera la consulta B2; lo crean tanto la API (`mongoRepo.js`) como `queries.js` (B5).

Un documento = una orden, por lo que la inserción es atómica sin transacciones.

## 4. Concurrencia e idempotencia
- El chequeo previo (`findOrderByExternalId`) es sólo una optimización; la garantía real es el índice único.
- Dos solicitudes simultáneas pasan el chequeo; una inserta, la otra recibe código 11000 → `DuplicateKeyError` → relectura de la ganadora → comparación de `fingerprint`: igual → 200, distinto → 409.
- Fingerprint = `JSON.stringify({customerId, items ordenados por productId → [productId, quantity]})`; no incluye precios (vienen del catálogo y podrían cambiar entre reintentos) ni `externalOrderId` (es la clave).
- Test `solicitudes concurrentes…` usa el repo en memoria, que simula el índice único; la verificación contra Mongo real no está automatizada.

## 5. Integración externa (`src/catalog.js`)
- `GET {base}/products/{id}` con `fetch` y `AbortSignal.timeout(CATALOG_TIMEOUT_MS)` (def. 3000 ms) **por solicitud**. Se normaliza la base quitando `/` finales.
- Mapeo:
  | Situación | Error | HTTP |
  |---|---|---|
  | 404 | `ProductNotFoundError` | 422 |
  | Otro status no-2xx (5xx, etc.) | `ExternalError` | 502 |
  | Fallo de red/DNS | `ExternalError` | 502 |
  | Cuerpo no-JSON | `ExternalError` | 502 |
  | JSON sin `id` entero, `title` string no vacío o `price` numérico finito ≥ 0 | `ExternalError` | 502 |
  | `TimeoutError`/`AbortError` | `ExternalTimeoutError` | 504 |
- Se usan sólo `id`, `title`, `price`.
- **Sin orden parcial**: todas las consultas se resuelven (`Promise.all`) antes de `insertOrder`; no hay escritura previa. Con una sola inserción de un documento tampoco hay estado intermedio posible.
- Cambiar de catálogo: variable `CATALOG_BASE_URL` (p. ej. `http://localhost:4000` con `npm run mock`); en tests se inyecta `fetchImpl`.

## 6. Dinero
Enteros en centavos. `toCents = Math.round(Number((price*100).toFixed(6)))`: el `toFixed(6)` elimina el error de coma flotante antes de redondear (1.005*100 = 100.49999999999999 daría 100 con `Math.round` directo; con la corrección da 101). Descuento `Math.round(subtotal*0.1)`: `.5` redondea hacia arriba (10005 → 1001, total 9004). Los totales de línea y orden son enteros; no se almacenan decimales ni moneda.

## 7. Decisiones y trade-offs
- **Rechazar** `productId` repetidos (en vez de consolidar): lo exige la especificación y simplifica el snapshot.
- **Idempotencia antes de validar cliente**: un reintento de una orden ya creada responde 200 aunque el cliente se desactive después; evita llamadas innecesarias al catálogo.
- **Fingerprint sin precios**: el reintento no depende de que el catálogo no cambie.
- **Orden como documento embebido**: lecturas simples y atomicidad sin transacciones (a costa de no normalizar líneas).
- **Fail-fast sin reintentos al catálogo**: simple y predecible; el cliente puede reintentar con el mismo `externalOrderId` con seguridad.
- **Repositorio intercambiable**: tests rápidos sin Mongo.

## 8. Limitaciones conocidas y siguientes pasos
- Sin autenticación/autorización ni rate limiting.
- Sin reintentos/circuit breaker/caché hacia el catálogo (PLAN.md preveía "reintento limitado").
- `Promise.all` lanza todas las consultas a la vez: con muchos items no hay límite de concurrencia y, si fallan varias, el error reportado es el primero en llegar (no determinista).
- Un `DuplicateKeyError` sin ganador encontrable (p. ej. otra clave única) se re-lanza como 500.
- Si el cliente existe pero `GET /orders?customerId=` recibe un id inexistente, devuelve lista vacía (no 404).
- Rutas desconocidas usan el 404 por defecto de Express (HTML, no JSON).
- Sólo existe el estado `CONFIRMED`; no hay cancelación, `GET /orders/{id}` ni endpoints de ventas.
- `seed.js` detecta la ejecución directa con `pathToFileURL(process.argv[1])`, portable en Windows, Linux y macOS. `npm start` también hace el seed.
- Tests de concurrencia sólo contra el repo en memoria; faltan pruebas de integración con MongoDB real (p. ej. `mongodb-memory-server` o el contenedor de docker-compose).
- Mejoras: tests de integración con Mongo, índice para listados sin filtro, validación de variables de entorno, logging estructurado, healthcheck, OpenAPI, límite de items y de concurrencia hacia el catálogo.
