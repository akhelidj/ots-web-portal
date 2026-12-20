import { execSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, openSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BASE_URL, DATABASE_URL, PORT } from './config';

const ROOT = resolve(__dirname, '../../..');

export default async function globalSetup() {
  const database = new URL(DATABASE_URL).pathname.slice(1);
  if (!database.endsWith('_test')) {
    throw new Error(`Refusing to wipe "${database}": not a _test database`);
  }
  // A server left over from an earlier run would answer in place of the new build.
  if (await fetch(`${BASE_URL}/health`).catch(() => null)) {
    throw new Error(`Something is already listening on port ${PORT}`);
  }
  const env = {
    ...process.env,
    DATABASE_URL,
    NODE_ENV: 'test',
    NODE_OPTIONS: '',
  };
  const run = (command: string) =>
    execSync(command, { cwd: ROOT, env, stdio: 'pipe' });

  run(
    'npx prisma db push --force-reset --skip-generate --schema api/prisma/schema.prisma',
  );
  run('npx -y tsx api/scripts/seed.ts');
  if (!process.env['E2E_SKIP_BUILD']) run('npx nx build api --skip-nx-cache');

  // Run from an empty folder: no `api/.env` is picked up and uploads stay there.
  const cwd = mkdtempSync(join(tmpdir(), 'ots-e2e-'));
  mkdirSync(join(cwd, 'api'));
  const log = openSync(join(cwd, 'api.log'), 'w');
  const server = spawn('node', [join(ROOT, 'dist/api/main.js')], {
    cwd,
    env: {
      ...env,
      PORT: String(PORT),
      JWT_ACCESS_SECRET: 'e2e-only-secret',
      STORAGE_DRIVER: 'local',
      // Lets each request claim its own address, so rate limits do not apply.
      TRUST_PROXY: '1',
      LOG_LEVELS: 'error,warn',
    },
    stdio: ['ignore', log, log],
  });
  writeFileSync(join(__dirname, '.server.pid'), String(server.pid));

  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) break;
    try {
      if ((await fetch(`${BASE_URL}/health`)).ok) return server.unref();
    } catch {
      // not listening yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  server.kill();
  throw new Error(`The API did not start; see ${join(cwd, 'api.log')}`);
}
