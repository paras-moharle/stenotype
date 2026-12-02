import { db } from '@/lib/db';

type QuotaFence = { key: string; limit: number };

export async function takeSharedQuota(key: string, limit: number, windowMs: number, blockedBy?: readonly [QuotaFence, QuotaFence?]) {
  const [primary, secondary] = blockedBy ?? [];
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "AbuseBucket" AS bucket ("key", "count", "resetAt")
    SELECT ${key}, 1, statement_timestamp() + ${windowMs} * interval '1 millisecond'
    WHERE NOT EXISTS (
      SELECT 1 FROM "AbuseBucket"
      WHERE "resetAt" > statement_timestamp() AND (
        ("key" = ${primary?.key ?? null} AND "count" >= ${primary?.limit ?? 0}) OR
        ("key" = ${secondary?.key ?? null} AND "count" >= ${secondary?.limit ?? 0})
      )
    )
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN bucket."resetAt" <= statement_timestamp()
                     THEN 1 ELSE bucket."count" + 1 END,
      "resetAt" = CASE WHEN bucket."resetAt" <= statement_timestamp()
                      THEN EXCLUDED."resetAt" ELSE bucket."resetAt" END
    WHERE bucket."resetAt" <= statement_timestamp() OR bucket."count" < ${limit}
    RETURNING "count"
  `;

  return rows.length > 0;
}
