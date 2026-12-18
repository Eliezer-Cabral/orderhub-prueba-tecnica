# OrderHub - Plan (A1)

> Plan inicial histórico (primer commit, antes de programar). Se escribió antes de conocer las secciones B y C; los cambios posteriores (Mongo, centavos, 502/504 en lugar de 503, estado CONFIRMED) están en la sección **Ajustes** al final.

## Requisitos
- R1. Registrar ordenes solo para clientes activos.
- R2. Los precios vienen del catalogo externo; el cliente no los envia.
- R3. El precio se guarda como snapshot en cada linea de la orden.
- R4. Consultar ventas (filtros por fecha, cliente, producto; totales).
- R5. Sin pagos reales: solo estado de orden.
- R6. Manejar fallas del catalogo (timeout, 404, 5xx, respuesta invalida).
- R7. Respetar las reglas de la seccion C (pendiente de integrar).

## Dudas
1. Estados de la orden y transiciones validas.
2. Productos repetidos: consolidar o rechazar.
3. Limites de items y cantidades.
4. Moneda y decimales del catalogo.
5. Catalogo caido: rechazar (supuesto) o encolar.
6. Ventas incluye ordenes canceladas (supuesto: no).
7. Idempotencia al crear ordenes.

## Supuestos
- Cliente activo = existe e is_active = true.
- Orden nace en estado CREATED.
- Dinero con decimal, moneda guardada en la orden.
- Orden atomica: si un producto falla, no se guarda nada.
- Total calculado en servidor desde los snapshots.
- Catalogo caido -> 503, sin persistir.

## Tareas (en orden)
1. Plan y diseno (este documento) - primer commit.
2. Modelo de datos y migraciones (customers, orders, order_items) + datos semilla.
3. CatalogClient HTTP (timeout, reintento limitado, errores tipados) detras de una interfaz.
4. POST /orders: validar cliente, consultar precios, snapshot, total, persistir en transaccion.
5. GET /orders/{id} y consultas de ventas.
6. Pruebas unitarias y de integracion con catalogo simulado.
7. README: ejecucion, pruebas, uso de IA, pendientes.

## Criterios de aceptacion
- CA1. Orden valida -> 201 y lineas con el precio del catalogo en ese momento.
- CA2. Cliente inactivo/inexistente -> rechazo, nada persistido.
- CA3. Producto 404 en catalogo -> 422, nada persistido.
- CA4. Timeout/5xx del catalogo -> 503, nada persistido.
- CA5. Cambio posterior de precio no altera ordenes existentes.
- CA6. total = suma(cantidad * precio_snapshot).
- CA7. Cantidad <= 0 o lista vacia -> 400.
- CA8. Consulta de ventas devuelve totales correctos para un rango de fechas.

---

## Ajustes tras leer las secciones B y C (el plan original de arriba se conserva)
- Persistencia: MongoDB (colecciones `customers` y `orders` con items embebidos) en lugar de tablas SQL; campo de cliente `active`.
- Dinero en centavos enteros (`totalCents`); no se guarda moneda.
- Estado inicial de la orden: `CONFIRMED`. Descuento 10% si subtotal >= 10000.
- Catalogo: dummyjson (`GET /products/{id}`); 404 -> 422, 5xx/red/respuesta invalida -> 502, timeout -> 504 (reemplaza el 503 supuesto).
- Cliente inexistente 404, inactivo 403. Productos repetidos -> 400 (resuelve la duda 2).
- Idempotencia por `externalOrderId` (200 mismo payload, 409 distinto) con indice unico (resuelve la duda 7).
- Sin reintentos automaticos al catalogo: se prefiere fallar rapido con 502/504.
- Fuera de alcance de la API: `GET /orders/{id}` y endpoint de ventas; las ventas se resuelven con las consultas de `queries.js`.
