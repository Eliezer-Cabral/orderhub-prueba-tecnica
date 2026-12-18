import { pathToFileURL } from 'node:url';
import { MongoClient } from 'mongodb';

export const CUSTOMERS = [
  { _id: 'c1', name: 'Ana', active: true },
  { _id: 'c2', name: 'Luis', active: false },
  { _id: 'c3', name: 'Sol', active: true },
];

export async function seedCustomers(db) {
  for (const c of CUSTOMERS) {
    await db.collection('customers').updateOne({ _id: c._id }, { $setOnInsert: c }, { upsert: true });
  }
}

// Ejecución directa: npm run seed
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const client = await MongoClient.connect(process.env.MONGODB_URI ?? 'mongodb://localhost:27017');
  await seedCustomers(client.db(process.env.DB_NAME ?? 'orderhub'));
  console.log('Seed de clientes listo (c1 Ana activa, c2 Luis inactivo, c3 Sol activa)');
  await client.close();
}
