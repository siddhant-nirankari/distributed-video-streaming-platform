import express from 'express';
import { connectDb } from './db.js';
import { connectRedis } from './cluster.js';
import { connectKafka } from './kafka.js';
import { accountsRouter } from './routes/accounts.js';
import { uploadsRouter } from './routes/uploads.js';
import { playRouter } from './routes/play.js';
import { startCleanupJob } from './cleanup.js';

await connectDb();
await connectRedis();
await connectKafka();

const app = express();

app.use(uploadsRouter);
app.use(playRouter);
app.use(accountsRouter);

startCleanupJob();

app.listen(process.env.PORT, () => {
  console.log(`Gateway running on http://localhost:${process.env.PORT}`);
});