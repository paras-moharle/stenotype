import type { PoolConfig } from 'pg';
import { verificationHost } from '../scripts/dev-config.mjs';

/**
 * pg pool settings for the Prisma driver adapter.
 *
 * The pg default is 10 connections per process, and every serverless
 * instance opens its own pool. A page load can fire several parallel
 * queries (layout + page + client fetches), so an oversized pool plus
 * Neon's pooler limit is what makes Prisma wait for a free connection
 * and throw P2028. Five is plenty for this app and keeps us well inside
 * Neon's connection budget.
 *
 * `allowExitOnIdle` lets a serverless instance shut down cleanly
 * instead of being held open by an idle socket.
 *
 * `tests/auth-config.test.mjs` guards the values that prevent P2028.
 */
export const poolConfig: PoolConfig = {
  max: 5,
  connectionTimeoutMillis: 5000,
  // The guarded dev process reaches Neon across regions. Keep its
  // existing five slots available between ordinary navigation pauses.
  idleTimeoutMillis: process.env.NODE_ENV === 'development' ? 60_000 : 10_000,
  allowExitOnIdle: true,
};

// Prisma CLI and libpq consume their own URL. Only the node-postgres
// runtime adapter needs this normalization for legacy Neon URLs.
export function runtimeDatabaseUrl(raw = process.env.DATABASE_URL) {
  if (!raw) return undefined;
  const url = new URL(raw);
  // Prisma PG 7.10 normalizes offsets by relabelling them UTC. Request
  // UTC at startup on local PostgreSQL. Neon poolers require DB-level UTC.
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    const options = url.searchParams.get('options');
    url.searchParams.set('options', [options, '-c timezone=UTC'].filter(Boolean).join(' '));
    return url.href;
  }
  if (!url.hostname.endsWith('.neon.tech')) return raw;
  url.searchParams.set('sslmode', 'verify-full');
  if (process.env.NODE_ENV === 'development' && url.hostname === verificationHost) {
    // This endpoint supports PostgreSQL direct TLS. Certificate and host
    // verification are identical, with one fewer negotiation round trip.
    url.searchParams.set('sslnegotiation', 'direct');
  }
  return url.href;
}
