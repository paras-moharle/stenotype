import { createHmac } from 'node:crypto';
import { db } from '@/lib/db';
import { takeSharedQuota } from '@/lib/shared-rate-limit';

export const signInWindowSeconds = 300;

const limits = { account: 20, pair: 4, address: 320 };

class SignInQuotaExceeded extends Error {}

export function signInQuotaKeys(email: string, address: string | null, secret: string) {
  const digest = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
  return [
    { key: 'login:' + digest(email), limit: limits.account },
    ...(address ? [
      { key: 'login-ip:' + digest(address), limit: limits.address },
      { key: 'login-pair:' + digest(JSON.stringify([address, email])), limit: limits.pair },
    ] : []),
  ];
}

/**
 * Debit all scopes or none. The sorted keys give every concurrent request
 * the same lock order. PostgreSQL rechecks an upsert after waiting for
 * another transaction, so in-flight credential checks count against quota.
 */
export async function admitSignIn(quotas: ReturnType<typeof signInQuotaKeys>) {
  if (quotas.length === 1) {
    const [quota] = quotas;
    return takeSharedQuota(quota.key, quota.limit, signInWindowSeconds * 1000);
  }
  try {
    return await db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ key: string }[]>`
        WITH scope AS MATERIALIZED (
          SELECT * FROM unnest(${quotas.map(quota => quota.key)}::text[],
                               ${quotas.map(quota => quota.limit)}::int[]) AS s(key, ceiling)
        )
        INSERT INTO "AbuseBucket" AS b ("key", "count", "resetAt")
        SELECT key, 1, statement_timestamp() + ${signInWindowSeconds} * interval '1 second'
        FROM scope ORDER BY key
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE WHEN b."resetAt" <= statement_timestamp() THEN 1 ELSE b."count" + 1 END,
          "resetAt" = CASE WHEN b."resetAt" <= statement_timestamp() THEN EXCLUDED."resetAt" ELSE b."resetAt" END
        WHERE b."resetAt" <= statement_timestamp() OR
          b."count" < (SELECT ceiling FROM scope WHERE key = b."key")
        RETURNING "key"
      `;
      if (rows.length !== quotas.length) throw new SignInQuotaExceeded();
      return true;
    });
  } catch (error) {
    if (error instanceof SignInQuotaExceeded) return false;
    throw error;
  }
}
