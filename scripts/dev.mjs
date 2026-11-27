// Runs the client bundler in watch mode and the API server with auto-reload.
import { spawn } from 'node:child_process';

const opts = { stdio: 'inherit', shell: process.platform === 'win32' };
const procs = [
  spawn('node', ['scripts/build-client.mjs', '--watch'], opts),
  spawn('npx', ['tsx', 'watch', 'src/server/index.ts'], opts),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
