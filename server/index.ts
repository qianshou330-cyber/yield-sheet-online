import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAppServer } from './app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve project root both in dev (`server/index.ts`) and prod (`dist-server/server/index.js`)
const isCompiled = __dirname.includes(`${path.sep}dist-server${path.sep}`);
const projectRoot = isCompiled
  ? path.resolve(__dirname, '..', '..')
  : path.resolve(__dirname, '..');

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3001);
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(projectRoot, 'data');
const seedJsonPath = process.env.SEED_JSON_PATH
  ? path.resolve(process.env.SEED_JSON_PATH)
  : path.join(projectRoot, 'data', 'workbook.json');
const staticDir = path.join(projectRoot, 'dist');

const app = createAppServer({ dataDir, staticDir, seedJsonPath });

app.server.listen(port, host, () => {
  console.log(`[yield-sheet-online] listening on http://${host}:${port}`);
  console.log(`[yield-sheet-online] sqlite data dir: ${dataDir}`);
});

async function shutdown() {
  await app.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
