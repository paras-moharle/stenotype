import { db } from '@/lib/db';
import { setting } from '@/lib/db-operational-policy';

const interval = setting(process.env.DB_MAINTENANCE_SECONDS, 86_400, 60, 86_400);
const studentDays = setting(process.env.DB_LOGIN_RETENTION_DAYS, 30, 0, 3_650);
const adminDays = setting(process.env.DB_ADMIN_LOGIN_RETENTION_DAYS, 90, 0, 3_650);
const maintenanceKey = 'stenotype:maintenance:v1';
const counterMaintenanceKey = 'stenotype:counter-maintenance:v1';
const counterInterval = 60;
const counterBatchSize = 500;

export async function pruneExpiredAbuseBuckets({ force = false } = {}) {
  const [result] = await db.$queryRaw<{ claimed: boolean; counters: number }[]>`
    WITH lock AS MATERIALIZED (
      SELECT pg_try_advisory_xact_lock(19237141, 2) AS acquired
    ), claim AS (
      INSERT INTO "verification" AS gate ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt")
      SELECT ${counterMaintenanceKey}, ${counterMaintenanceKey}, '', '9999-01-01'::timestamptz,
             statement_timestamp(), statement_timestamp()
      FROM lock WHERE acquired
      ON CONFLICT ("id") DO UPDATE SET "updatedAt" = statement_timestamp()
      WHERE ${force} OR gate."updatedAt" <= statement_timestamp() - ${counterInterval} * interval '1 second'
      RETURNING id
    ), expired AS (
      SELECT "key" FROM "AbuseBucket"
      WHERE EXISTS (SELECT 1 FROM claim) AND "resetAt" <= statement_timestamp()
      ORDER BY "resetAt" LIMIT ${counterBatchSize} FOR UPDATE SKIP LOCKED
    ), removed AS (
      DELETE FROM "AbuseBucket" USING expired
      WHERE "AbuseBucket"."key" = expired."key" AND "resetAt" <= statement_timestamp()
      RETURNING 1
    )
    SELECT EXISTS (SELECT 1 FROM claim) AS claimed, count(*)::int AS counters FROM removed
  `;
  return result.claimed ? result.counters : null;
}

export async function pruneOperationalRows(loginDays = studentDays, { force = false } = {}) {
  const pruned = await db.$transaction(async tx => {
    const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(19237141, 1) AS acquired
    `;
    if (!lock.acquired) return null;
    const [claim] = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO "verification" AS gate ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt")
      VALUES (${maintenanceKey}, ${maintenanceKey}, '', '9999-01-01'::timestamptz, now(), now())
      ON CONFLICT ("id") DO UPDATE SET "updatedAt" = now()
      WHERE ${force} OR gate."updatedAt" <= now() - ${interval} * interval '1 second'
      RETURNING id
    `;
    if (!claim) return null;
    await tx.$executeRaw`SET LOCAL statement_timeout = '2500ms'`;
    const [counts] = await tx.$queryRaw<{ sessions: number; logs: number; verification: number }[]>`
      WITH sessions AS (
        DELETE FROM "session" WHERE "id" IN (
          SELECT "id" FROM "session" WHERE "expiresAt" <= now()
          ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED
        ) RETURNING 1
      ), logs AS (
        DELETE FROM "LoginAttempt" WHERE "id" IN (
          SELECT l."id" FROM "LoginAttempt" l
          LEFT JOIN "user" u ON u.id = l."userId"
          WHERE l."createdAt" < now() - LEAST(
            CASE WHEN ${loginDays} = 0 THEN 3651 ELSE ${loginDays} END,
            CASE WHEN ${adminDays} = 0 THEN 3651 ELSE ${adminDays} END
          ) * interval '1 day'
            AND CASE WHEN u.role = 'admin'
              THEN ${adminDays} > 0 AND l."createdAt" < now() - ${adminDays} * interval '1 day'
              ELSE ${loginDays} > 0 AND l."createdAt" < now() - ${loginDays} * interval '1 day'
            END
          ORDER BY l."createdAt", l.id LIMIT 1000 FOR UPDATE OF l SKIP LOCKED
        ) RETURNING 1
      ), expired_cutoffs AS (
        DELETE FROM "ResultDeletionCutoff" WHERE ("studentId", "dictationId") IN (
          SELECT "studentId", "dictationId" FROM "ResultDeletionCutoff"
          WHERE "expiresAt" < now()
          ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED
        )
      ), temporary AS (
        DELETE FROM "verification" WHERE "id" IN (
          SELECT "id" FROM "verification" WHERE "expiresAt" <= now()
            AND "identifier" NOT LIKE 'stenotype:%'
          ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED
        ) RETURNING 1
      )
      SELECT (SELECT count(*)::int FROM sessions) AS sessions,
             (SELECT count(*)::int FROM logs) AS logs,
             (SELECT count(*)::int FROM temporary) AS verification
    `;
    return counts;
  }, { maxWait: 1000, timeout: 4000 });
  if (!pruned || !force) return pruned;
  return { ...pruned, counters: await pruneExpiredAbuseBuckets({ force }) };
}

let nextOperationalCheck = 0;
let nextCounterCheck = 0;

export async function maintainDuringTraffic() {
  const now = Date.now();
  if (now >= nextCounterCheck) {
    nextCounterCheck = now + counterInterval * 1_000;
    await pruneExpiredAbuseBuckets().catch(() => undefined);
  }
  if (now >= nextOperationalCheck) {
    nextOperationalCheck = now + interval * 1_000;
    await pruneOperationalRows().catch(() => {
      nextOperationalCheck = Date.now() + 60_000;
    });
  }
}
