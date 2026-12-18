# Cómo probar OrderHub

Requisitos: Node 20+ y Docker (o un MongoDB local). Todos los comandos se ejecutan en la raíz del repo.

## 1. Pruebas automáticas (no necesitan Mongo ni internet)
```bash
npm install
npm test
```
Resultado esperado: `tests 37 / pass 37 / fail 0`. Cubren: descuento (9995 sin descuento, 10000 => 1000, 10005 => 1001), duplicado e idempotencia (200 / 409 / concurrencia), fallo externo (422, 502, 504 sin persistir nada), validaciones 400/403/404, paginación y regresiones de seguridad (quantity, ids largos, body grande, customerId inválido, redondeo de centavos).

## 2. Prueba manual completa (API + MongoDB real)
```bash
docker compose up -d          # MongoDB en localhost:27017
cp .env.example .env          # (en PowerShell: Copy-Item .env.example .env)
npm run seed                  # opcional (npm start también lo hace): c1 Ana activa, c2 Luis inactivo, c3 Sol activa
npm run mock                  # terminal 2: catálogo mock en http://localhost:4000
```
Para usar el mock, en `.env` pon `CATALOG_BASE_URL=http://localhost:4000` (Git Bash: `sed -i 's#^CATALOG_BASE_URL=.*#CATALOG_BASE_URL=http://localhost:4000#' .env`; PowerShell: `(gc .env) -replace '^CATALOG_BASE_URL=.*','CATALOG_BASE_URL=http://localhost:4000' | sc .env`). Para usar el catálogo real deja `https://dummyjson.com`. Después, en otra terminal:
```bash
npm start                     # API en http://localhost:3000
```

### Escenarios (curl, Git Bash / Linux / macOS)
> En PowerShell usa `curl.exe` y guarda el JSON en un archivo (`-d '@orden.json'`) o un here-string, porque las comillas simples de `-d '{...}'` no funcionan igual.
Variables: `U=localhost:3000/orders` y `H='content-type: application/json'`

| # | Qué probar | Comando | Esperado |
|---|---|---|---|
| 1 | Crear orden | `curl -i -H "$H" -X POST $U -d '{"externalOrderId":"ORD-001","customerId":"c1","items":[{"productId":1,"quantity":2},{"productId":2,"quantity":1}]}'` | 201, `status: CONFIRMED`, items con `unitPriceCents` del catálogo |
| 2 | Reintento idéntico (items en otro orden) | mismo body con los items invertidos | 200, misma orden, sin duplicar |
| 3 | Payload distinto, mismo id | `externalOrderId: ORD-001` con `quantity: 3` | 409 |
| 4 | Descuento | `externalOrderId: ORD-002`, `customerId: c3`, producto 2, `quantity: 6` (mock) | 201, `subtotalCents: 11994`, `discountCents: 1199`, `totalCents: 10795` |
| 5 | Cliente inactivo | `customerId: c2` | 403 |
| 6 | Cliente inexistente | `customerId: zz` | 404 |
| 7 | Producto inexistente | items con `productId: 999` | 422, no se guarda nada |
| 8 | Fallo externo 5xx (solo mock) | items con `productId: 501` | 502, no se guarda nada |
| 9 | Timeout (solo mock) | items con `productId: 500` | 504, no se guarda nada |
| 10 | Producto repetido | dos items con `productId: 1` | 400 |
| 11 | Datos inválidos | `quantity: 0`, `items: []`, `externalOrderId: ""` | 400 |
| 12 | Listado | `curl "$U?customerId=c1&page=1&limit=10"` | 200 `{data,total,page,limit}`, fecha descendente |
| 13 | Límite | `curl "$U?limit=101"` o `?page=0` | 400 |

> Mock: el catálogo mock tiene los productos 1 a 5 (precios 9.99, 19.99, 14.99, 12.99, 8.99), el 500 (responde tras 5 s) y el 501 (devuelve 500). Con dummyjson real los productos 1-194 existen y `999` da 404.

### Concurrencia (mismo externalOrderId, 20 solicitudes a la vez)
```bash
node -e '
const body = JSON.stringify({externalOrderId:"CONC-1",customerId:"c1",items:[{productId:1,quantity:1}]});
const go = () => fetch("http://localhost:3000/orders",{method:"POST",headers:{"content-type":"application/json"},body}).then(r=>r.status);
Promise.all(Array.from({length:20},go)).then(s=>console.log(s.sort().join(" ")));'
```
Esperado: un solo `201` y diecinueve `200`. Comprobar en Mongo que hay un único documento:
```bash
docker compose exec mongo mongosh orderhub --quiet --eval 'db.orders.countDocuments({externalOrderId:"CONC-1"})'   # => 1
```

### Comprobar que no queda orden parcial
Tras los escenarios 7, 8 y 9:
```bash
docker compose exec mongo mongosh orderhub --quiet --eval 'db.orders.find({},{externalOrderId:1,_id:0}).toArray()'
```
Solo deben aparecer las órdenes creadas con éxito (nunca las de los casos 7, 8 y 9).

## 3. Consultas B1–B5
```bash
docker compose exec -T mongo mongosh --quiet --file /dev/stdin < queries.js
```
Resultados esperados: B1 Ana y Sol; B2 o3 y luego o1; B3 c1 = 12000 (1 orden) y c2 = 5000 (1 orden); B4 Ana 1, Luis 1, Sol 0; B5 crea `uniq_externalOrderId` y `status_createdAt`, el plan de B2 muestra `IXSCAN` sin etapa `SORT`, y el insert duplicado se rechaza con código 11000. (Usa la base `orderhub_queries`, no toca los datos de la API.)

## 4. Limpieza
```bash
docker compose down
```
