import { createDatabaseConnector } from '@aws-amplifygen3/db-js';
import { drizzle } from 'drizzle-orm/node-postgres';
import { ObservedPool } from '@/lib/observed-pool';
import { log } from '@/lib/logger';
import * as schema from './schema';

function resolveDatabaseUrl() {
  const url = process.env.DATABASE_URL?.trim();
  if (url) return url;
  // Next.js evaluates server modules during `next build` before runtime env is injected.
  if (process.env.NEXT_PHASE === 'phase-production-build' || process.env.NODE_ENV !== 'production') {
    return 'postgresql://127.0.0.1:1/unused';
  }
  throw new Error('DATABASE_URL is required');
}

const statementTimeoutMs = Math.max(
  1_000,
  Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS || 15_000),
);

function connectionConfig() {
  const branch = process.env.AMPLIFY_BACKEND_BRANCH_ARN;
  if (!branch && !process.env.AMPLIFY_DATABASE_HOST) return { connectionString: resolveDatabaseUrl() };
  const host = process.env.AMPLIFY_DATABASE_HOST;
  if (!branch?.includes('/environment/preview/branch/') || !host?.endsWith('.db.amplify.app')) {
    throw new Error('Matchply AWS trial requires a preview branch');
  }
  // Keep the pool synchronous and mint short-lived tokens only on connection.
  const connector = createDatabaseConnector();
  return {
    host,
    port: Number(process.env.AMPLIFY_DATABASE_PORT),
    database: process.env.AMPLIFY_DATABASE_NAME,
    user: 'amplify_admin',
    ssl: { rejectUnauthorized: true },
    password: async () => (await connector.credentials()).password,
  };
}

export const pool = new ObservedPool({
  ...connectionConfig(),
  max: Math.max(1, Number(process.env.DATABASE_POOL_MAX || 8)),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: process.env.AMPLIFY_DATABASE_HOST ? 15_000 : 5_000,
  options: `-c statement_timeout=${statementTimeoutMs}`,
}, durationMs => {
  if (durationMs >= 25) log({ event: 'database_pool_acquire', durationMs });
});

export const db = drizzle(pool, { schema });
