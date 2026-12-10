// For the e2e tests only: one server per test worker, each with its own database and backup folder, so the tests can
// run side by side without touching each other's plan. Port 8080 is the usual one (the health check and anything not
// per worker); worker n uses 8100 + n. E2E_SERVERS sets how many (default 24).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const n = Math.max(1, +process.env.E2E_SERVERS || 24);
const kids = [];
const start = (port, name) => {
  const data = join('/tmp/mt', name), backup = join('/tmp/mt-backup', name);
  mkdirSync(data, { recursive: true }); mkdirSync(backup, { recursive: true });
  const env = Object.assign({}, process.env, { PORT: String(port), DATA_DIR: data, BACKUP_DIR: backup, HOST: '0.0.0.0' });
  const kid = spawn(process.execPath, [join(here, 'server.mjs')], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  kid.on('exit', code => { if (code) console.error(`test server ${name} (port ${port}) stopped with code ${code}`); });
  kids.push(kid);
};
start(8080, 'main');
for (let i = 0; i < n; i++) start(8100 + i, 'w' + i);
console.log(`test servers: 8080 and 8100-${8100 + n - 1}`);
const stop = () => { kids.forEach(k => { try { k.kill('SIGTERM'); } catch (e) { /* gone */ } }); setTimeout(() => process.exit(0), 300); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
