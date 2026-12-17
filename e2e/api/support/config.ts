export const PORT = 3999;
export const BASE_URL = `http://127.0.0.1:${PORT}`;

/** A dedicated database, wiped on every run. The name must end in `_test`. */
export const DATABASE_URL =
  process.env['E2E_DATABASE_URL'] ??
  'postgresql://postgres:postgres@localhost:5433/ots_e2e_test?schema=public';

/** Accounts created by `api/scripts/seed.ts`. */
export const ACCOUNTS = {
  admin: ['admin@oilfield-tubular-services.com', 'password123'],
  supervisor: ['supervisor@oilfield-tubular-services.com', 'password123'],
  inspector: ['inspector@oilfield-tubular-services.com', 'password123'],
  receiver: ['receiver@oilfield-tubular-services.com', 'password123'],
  customer: ['gswann@noblecorp.com', 'secure!2026'],
} as const;

export type Role = keyof typeof ACCOUNTS;
export const ROLES = Object.keys(ACCOUNTS) as Role[];
