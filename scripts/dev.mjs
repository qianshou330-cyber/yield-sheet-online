import { spawn } from 'node:child_process';

const server = spawn('node', ['--watch', 'server/index.ts'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '3001' },
});

const client = spawn('npx', ['vite'], {
  stdio: 'inherit',
  env: { ...process.env },
});

function cleanup() {
  server.kill('SIGTERM');
  client.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
