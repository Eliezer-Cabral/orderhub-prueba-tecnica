import { MongoClient } from 'mongodb';
import { createApp } from './app.js';
import { createCatalogClient } from './catalog.js';
import { createOrderService } from './orderService.js';
import { createMongoRepo } from './repo/mongoRepo.js';
import { seedCustomers } from './seed.js';

const uri = process.env.MONGODB_URI ?? 'mongodb://localhost:27017';
const client = await MongoClient.connect(uri);
const db = client.db(process.env.DB_NAME ?? 'orderhub');
const repo = await createMongoRepo(db);
await seedCustomers(db);

const catalog = createCatalogClient({
  baseUrl: process.env.CATALOG_BASE_URL ?? 'https://dummyjson.com',
  timeoutMs: Number(process.env.CATALOG_TIMEOUT_MS ?? 3000),
});
const app = createApp({ service: createOrderService({ repo, catalog }) });
const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`OrderHub escuchando en http://localhost:${port}`));
