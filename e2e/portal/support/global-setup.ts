import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import startApi from '../../api/support/global-setup';
import stopApi from '../../api/support/global-teardown';
import { startPortal } from './portal-server';

const ROOT = resolve(__dirname, '../../..');

export default async function globalSetup() {
  if (!process.env['E2E_SKIP_BUILD']) {
    execSync(
      'npx nx build portal --configuration=development --skip-nx-cache',
      {
        cwd: ROOT,
        env: { ...process.env, NODE_OPTIONS: '' },
        stdio: 'pipe',
      },
    );
  }
  await startApi();
  const portal = await startPortal();
  return () => {
    portal.close();
    stopApi();
  };
}
