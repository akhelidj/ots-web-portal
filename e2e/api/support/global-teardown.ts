import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export default function globalTeardown() {
  const file = join(__dirname, '.server.pid');
  try {
    process.kill(Number(readFileSync(file, 'utf8')));
  } catch {
    // already gone
  }
  rmSync(file, { force: true });
}
