# OrderHub — Documento funcional

## 1. Objetivo
Permitir que un sistema cliente registre órdenes de compra de clientes existentes y activos, con precios obtenidos de un catálogo externo (nunca enviados por el cliente), con descuento automático por monto, de forma segura ante reintentos (idempotencia), y consultar las órdenes por cliente con paginación.

## 2. Actores
- **Sistema cliente / integrador**: llama a `POST /orders` y `GET /orders`.
- **Catálogo externo** (dummyjson o mock): fuente de `id`, `title`, `price` por producto.
- **Base de datos** (MongoDB): clientes (seed) y órdenes.

## 3. Reglas de negocio
### 3.1 Validación de `POST /orders` (400 si falla)
- Body JSON objeto (no array/nulo).
- `externalOrderId`: string no vacío, máx. 64 caracteres (se hace `trim`).
- `customerId`: string no vacío, máx. 64 caracteres (se hace `trim`).
- `items`: arreglo no vacío; cada elemento objeto con `productId` y `quantity` **enteros positivos** (`quantity` entre 1 y 10000; el subtotal debe ser un entero seguro).
- `productId` repetido dentro de la orden → 400 (no se consolida, se rechaza).
- Cualquier campo extra (p. ej. `price`) se ignora: el precio sólo viene del catálogo.

### 3.2 Cliente
- No existe → 404. Existe con `active: false` → 403.
- Seed: `c1` Ana (activa), `c2` Luis (inactivo), `c3` Sol (activa).

### 3.3 Precios y totales (todo en centavos enteros)
- `unitPriceCents = Math.round(Number((price * 100).toFixed(6)))` (redondeo al entero más cercano; evita errores de coma flotante, p. ej. 1.005 → 101).
- `lineTotalCents = unitPriceCents × quantity`; `subtotalCents` = suma de líneas.
- Si `subtotalCents >= 10000` → `discountCents = Math.round(subtotal × 0.1)`; si no, 0.
- `totalCents = subtotalCents − discountCents`.
- Ejemplos:
  | subtotal | descuento | total |
  |---|---|---|
  | 9999 | 0 | 9999 |
  | 10000 | 1000 | 9000 |
  | 10005 | 1001 (1000.5 redondea hacia arriba) | 9004 |
  | 1999 (19.99 × 1) | 0 | 1999 |
- La orden se guarda con `status: "CONFIRMED"`, `createdAt` (servidor) y un snapshot de las líneas (`productId`, `title`, `unitPriceCents`, `quantity`, `lineTotalCents`). Un cambio posterior de precio en el catálogo no altera órdenes existentes.

### 3.4 Atomicidad
La orden se guarda sólo si **todos** los productos se consultaron con éxito. Si alguno falla (inexistente, 5xx, timeout, respuesta inválida) no se persiste nada.

### 3.5 Idempotencia
- Clave: `externalOrderId`.
- Se compara una huella del payload: `customerId` + items `(productId, quantity)` **ordenados por productId** (el orden de items no importa).
- Ya existe con la misma huella → **200** con la orden original (sin tocar el catálogo ni la BD).
- Ya existe con huella distinta → **409**.
- Solicitudes concurrentes con el mismo `externalOrderId`: se crea una sola; las demás obtienen 200 (mismo payload) o 409 (distinto).

### 3.6 Listado `GET /orders`
- Query: `customerId` (opcional), `page` (def. 1), `limit` (def. 10, máx. 100). `page`/`limit` deben ser enteros positivos → si no, 400.
- Orden: `createdAt` descendente. Respuesta: `{ data, total, page, limit }` con `total` = coincidencias del filtro.
- Los campos internos (`_id`, `fingerprint`) no se exponen.

## 4. Estados HTTP
| Código | Cuándo |
|---|---|
| 201 | Orden creada |
| 200 | Reintento idempotente; listado |
| 400 | Validación / JSON inválido / paginación o `customerId` inválidos |
| 413 | Body mayor a 100 kb |
| 415 | Content-Type o charset no soportado |
| 403 | Cliente inactivo |
| 404 | Cliente inexistente |
| 409 | `externalOrderId` con payload distinto |
| 422 | Producto inexistente (404 del catálogo) |
| 502 | Catálogo 5xx, red caída o respuesta inválida |
| 504 | Timeout del catálogo |
| 500 | Error inesperado |

Los errores devuelven `{ "error": "mensaje" }`.

## 5. Casos de uso / escenarios
| # | Entrada | Salida esperada |
|---|---|---|
| E1 | `ORD-001`, c1, [{1, qty 2}] (9.99) | 201; subtotal 1998, descuento 0, total 1998, `CONFIRMED` |
| E2 | Orden con subtotal 10000 | 201; descuento 1000; total 9000 |
| E3 | Subtotal 9999 | 201; sin descuento |
| E4 | Mismo `ORD-001` y mismo payload (items reordenados) | 200, misma orden, 1 sola en BD |
| E5 | `ORD-001` con quantity distinta | 409 |
| E6 | Dos POST simultáneos idénticos | Una orden; respuestas 201 y 200 |
| E7 | Cliente `zzz` | 404 |
| E8 | Cliente `c2` | 403 |
| E9 | `items: []`, quantity 0/negativa/decimal, productId repetido, `externalOrderId` vacío | 400 |
| E10 | Un producto inexistente entre varios | 422, nada guardado |
| E11 | Catálogo responde 500 | 502, nada guardado |
| E12 | Catálogo no responde en `CATALOG_TIMEOUT_MS` | 504, nada guardado |
| E13 | Cuerpo con `price` manipulado | Se ignora; se usa el precio del catálogo |
| E14 | `GET /orders?customerId=c1&page=1&limit=10` | 200 `{data,total,page,limit}` ordenado por fecha desc |
| E15 | `page=0`, `limit=101`, `limit=abc` | 400 |
| E16 | JSON malformado | 400 `JSON inválido` |

## 6. Criterios de aceptación
1. Orden válida → 201 con líneas a precio de catálogo en centavos y `CONFIRMED`.
2. Descuento 10% sólo con subtotal ≥ 10000, redondeado al centavo.
3. Cliente inexistente/inactivo → 404/403 sin persistir.
4. Producto inexistente → 422; fallo/timeout externo → 502/504; en todos, sin orden parcial.
5. Reintento idéntico → 200 sin duplicar; payload distinto → 409; concurrencia no genera duplicados.
6. Listado filtrado, ordenado por fecha desc, paginado, con `total` correcto.
7. Pruebas automatizadas verdes con `npm test`.

## 7. Fuera de alcance / no implementado
Autenticación, pagos, cancelación o cambios de estado de órdenes (sólo existe `CONFIRMED`), `GET /orders/{id}`, endpoints de ventas/reportes (las consultas B1–B5 viven en `queries.js`), gestión de clientes por API.
