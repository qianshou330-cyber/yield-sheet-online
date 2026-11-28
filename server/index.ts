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

const port = Number(process.env.PORT || 3001);
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(projectRoot, 'data');
const staticDir = path.join(projectRoot, 'dist');

const app = createAppServer({ dataDir, staticDir });

app.server.listen(port, '0.0.0.0', () => {
  console.log(`[yield-sheet-online] listening on http://0.0.0.0:${port}`);
  console.log(`[yield-sheet-online] sqlite data dir: ${dataDir}`);
});

async function shutdown() {
  await app.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
