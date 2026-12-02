import { db } from '@/lib/db';

export async function takeSharedQuota(key: string, limit: number, windowMs: number, blockedBy?: { key: string; limit: number }) {
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "AbuseBucket" AS bucket ("key", "count", "resetAt")
    SELECT ${key}, 1, statement_timestamp() + ${windowMs} * interval '1 millisecond'
    WHERE NOT EXISTS (
      SELECT 1 FROM "AbuseBucket"
      WHERE "key" = ${blockedBy?.key ?? null} AND "count" >= ${blockedBy?.limit ?? 0}
        AND "resetAt" > statement_timestamp()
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
