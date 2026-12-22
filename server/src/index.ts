import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { EmergencyOrchestrator } from './agents/orchestrator.js';
import { AuthService } from './auth/authService.js';
import { loadConfig } from './config.js';
import { DbStore } from './data/dbStore.js';
import { ReceiverPool } from './receivers/receiverPool.js';
import { createApiRouter } from './routes/api.js';

const config = loadConfig();
const dbStore = new DbStore();
const receiverPool = new ReceiverPool(config.simulatedLatencyScale, undefined, dbStore);
const authService = new AuthService(receiverPool.listFacilities());
const orchestrator = new EmergencyOrchestrator(receiverPool, config);

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api', createApiRouter(orchestrator, receiverPool, authService, config));

// Serve built frontend when running in production mode
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(webDist, 'index.html'));
  });
}

app.listen(config.port, () => {
  console.log(
    `LifeLine AI server listening on http://localhost:${config.port} (${receiverPool.listFacilities().length} simulated receivers, auth enabled)`,
  );
});
