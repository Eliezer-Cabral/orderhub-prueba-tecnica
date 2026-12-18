// Consultas B1-B5 para mongosh.  Uso:  mongosh --quiet --file queries.js   (o: docker compose exec -T mongo mongosh --quiet < queries.js)
// (o pegarlas una a una en mongosh). Incluye datos de ejemplo para que sea ejecutable de punta a punta.

use("orderhub_queries");

// ---------- Datos de referencia ----------
db.customers.drop(); db.orders.drop();
db.customers.insertMany([
  { _id: "c1", name: "Ana", active: true },
  { _id: "c2", name: "Luis", active: false },
  { _id: "c3", name: "Sol", active: true },
]);
db.orders.insertMany([
  { externalOrderId: "o1", customerId: "c1", status: "CONFIRMED", totalCents: 12000, createdAt: ISODate("2026-11-05T00:00:00Z") },
  { externalOrderId: "o2", customerId: "c1", status: "CANCELLED", totalCents: 3000,  createdAt: ISODate("2026-11-10T00:00:00Z") },
  { externalOrderId: "o3", customerId: "c2", status: "CONFIRMED", totalCents: 5000,  createdAt: ISODate("2026-11-12T00:00:00Z") },
  { externalOrderId: "o4", customerId: "c1", status: "CONFIRMED", totalCents: 7000,  createdAt: ISODate("2026-12-01T00:00:00Z") },
]);

// ---------- B1. Clientes activos: solo name y _id, orden por nombre asc ----------
print("--- B1");
printjson(db.customers.find({ active: true }, { name: 1 }).sort({ name: 1 }).toArray());
// Esperado: Ana (c1), Sol (c3)

// ---------- B2. Órdenes CONFIRMED de noviembre 2026 UTC, más reciente primero ----------
// Rango semiabierto [1-nov, 1-dic): incluye todo noviembre y excluye 2026-12-01T00:00:00Z (o4).
print("--- B2");
printjson(db.orders.find({
  status: "CONFIRMED",
  createdAt: { $gte: ISODate("2026-11-01T00:00:00Z"), $lt: ISODate("2026-12-01T00:00:00Z") },
}).sort({ createdAt: -1 }).toArray());
// Esperado: o3 (12-nov), o1 (05-nov)

// ---------- B3. Total vendido y cantidad de órdenes confirmadas por cliente (nov 2026) ----------
print("--- B3");
printjson(db.orders.aggregate([
  { $match: {
      status: "CONFIRMED",
      createdAt: { $gte: ISODate("2026-11-01T00:00:00Z"), $lt: ISODate("2026-12-01T00:00:00Z") },
  } },
  { $group: { _id: "$customerId", totalCents: { $sum: "$totalCents" }, orders: { $sum: 1 } } },
  { $sort: { totalCents: -1, _id: 1 } }, // desempate determinista
]).toArray());
// Esperado: c1 -> 12000 (1 orden), c2 -> 5000 (1 orden)

// ---------- B4. Todos los clientes con # de órdenes confirmadas de noviembre (incluye ceros) ----------
// Se parte de customers (así los clientes sin órdenes no se pierden) y $lookup con subpipeline.
print("--- B4");
printjson(db.customers.aggregate([
  { $lookup: {
      from: "orders",
      let: { cid: "$_id" },
      pipeline: [
        { $match: {
            $expr: { $eq: ["$customerId", "$$cid"] },
            status: "CONFIRMED",
            createdAt: { $gte: ISODate("2026-11-01T00:00:00Z"), $lt: ISODate("2026-12-01T00:00:00Z") },
        } },
        { $count: "n" },
      ],
      as: "stats",
  } },
  { $project: { _id: 1, name: 1, confirmedOrders: { $ifNull: [{ $arrayElemAt: ["$stats.n", 0] }, 0] } } },
  { $sort: { name: 1 } },
]).toArray());
// Esperado: Ana 1, Luis 1, Sol 0

// ---------- B5. Índices ----------
print("--- B5");
// (1) Unicidad de externalOrderId: el motor rechaza duplicados (E11000) aunque haya solicitudes concurrentes;
//     la validación en la aplicación sola no es atómica. También acelera la búsqueda de idempotencia.
db.orders.createIndex({ externalOrderId: 1 }, { unique: true, name: "uniq_externalOrderId" });

// (2) Para B2: igualdad en status primero y luego createdAt (rango + orden), regla ESR.
//     Con { status: 1, createdAt: -1 } Mongo recorre solo el rango de CONFIRMED/noviembre y
//     devuelve ya ordenado desc, sin SORT en memoria ni COLLSCAN.
db.orders.createIndex({ status: 1, createdAt: -1 }, { name: "status_createdAt" });

// Comprobación: el plan de B2 debe usar IXSCAN sobre status_createdAt y no tener etapa SORT.
const plan = db.orders.find({
  status: "CONFIRMED",
  createdAt: { $gte: ISODate("2026-11-01T00:00:00Z"), $lt: ISODate("2026-12-01T00:00:00Z") },
}).sort({ createdAt: -1 }).explain("queryPlanner").queryPlanner.winningPlan;
printjson(plan);

// Comprobación de unicidad (debe fallar con E11000):
try { db.orders.insertOne({ externalOrderId: "o1", customerId: "c1", status: "CONFIRMED", totalCents: 1, createdAt: new Date() }); }
catch (e) { print("duplicado rechazado: " + e.code); }
