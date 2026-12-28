import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { parsePageNumber } from '@/lib/pagination';

function historyQuery(params: URLSearchParams, defaultLimit: number, includeChanges = false) {
  // parseInt('abc') is NaN, and Prisma rejects NaN skip/take with a 500.
  const requestedLimit = Number.parseInt(
    params.get('limit') ?? String(defaultLimit),
    10
  );
  const page = parsePageNumber(params.get('page') ?? undefined);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(100, Math.max(1, requestedLimit))
    : defaultLimit;
  const emailFilter = params.get('email')?.trim().slice(0, 200);
  const successFilter = params.get('success');

  const student = params.get('student');
  const where: Prisma.LoginAttemptWhereInput = student ? { userId: student.slice(0, 128) } : {};
  if (emailFilter) {
    where.email = { contains: emailFilter, mode: 'insensitive' };
  }
  if (!includeChanges || successFilter === 'true' || successFilter === 'false') where.actorId = null;
  if (successFilter === 'changes') where.actorId = { not: null };
  if (successFilter === 'true' || successFilter === 'false') where.success = successFilter === 'true';

  return { page, limit, query: {
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * limit,
  } satisfies Prisma.LoginAttemptFindManyArgs };
}

type LoginHistoryPageRow = {
  id: string;
  email: string;
  userId: string | null;
  createdAt: Date;
  success: boolean;
  ipAddress: string | null;
  reason: string | null;
  deviceId: string | null;
  actorId: string | null;
  details: string | null;
  deviceSwitched: boolean;
  sessionReplaced: boolean;
  recentSuccesses: number;
  recentBlocks: number;
};

export async function listLoginHistoryPage(params: URLSearchParams, limit: number) {
  const pagination = historyQuery(params, limit, true);
  const emailFilter = params.get('email')?.trim().slice(0, 200);
  const successFilter = params.get('success');
  const student = params.get('student')?.slice(0, 128);

  const conditions: Prisma.Sql[] = [];
  if (student) conditions.push(Prisma.sql`la."userId" = ${student}`);
  if (emailFilter) conditions.push(Prisma.sql`la."email" ILIKE ${`%${emailFilter}%`}`);
  if (successFilter === 'true' || successFilter === 'false') {
    conditions.push(Prisma.sql`la."actorId" IS NULL`);
    conditions.push(Prisma.sql`la."success" = ${successFilter === 'true'}`);
  } else if (successFilter === 'changes') {
    conditions.push(Prisma.sql`la."actorId" IS NOT NULL`);
  }

  const whereSql = conditions.length
    ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
    : Prisma.empty;

  const since = new Date(Date.now() - 15 * 60_000);
  const rows = await db.$queryRaw<LoginHistoryPageRow[]>`
    WITH page_rows AS (
      SELECT
        la."id", la."email", la."userId", la."createdAt", la."success",
        la."ipAddress", la."reason", la."deviceId", la."actorId",
        la."details", la."deviceSwitched", la."sessionReplaced"
      FROM "LoginAttempt" la
      ${whereSql}
      ORDER BY la."createdAt" DESC, la."id" DESC
      LIMIT ${pagination.limit + 1} OFFSET ${(pagination.page - 1) * pagination.limit}
    ),
    recent_counts AS (
      SELECT
        r."userId",
        count(*) FILTER (WHERE r."success" = true)::int AS "recentSuccesses",
        count(*) FILTER (WHERE r."success" = false AND r."reason" = 'DEVICE_LIMIT_REACHED')::int AS "recentBlocks"
      FROM "LoginAttempt" r
      WHERE r."actorId" IS NULL
        AND r."createdAt" >= ${since}
        AND r."userId" IN (
          SELECT DISTINCT p."userId" FROM page_rows p
          WHERE p."userId" IS NOT NULL AND p."actorId" IS NULL AND p."createdAt" >= ${since}
        )
      GROUP BY r."userId"
    )
    SELECT
      p."id", p."email", p."userId", p."createdAt", p."success",
      p."ipAddress", p."reason", p."deviceId", p."actorId",
      p."details", p."deviceSwitched", p."sessionReplaced",
      CASE WHEN p."createdAt" >= ${since} AND p."success" AND p."actorId" IS NULL
        THEN COALESCE(c."recentSuccesses", 0) ELSE 0 END AS "recentSuccesses",
      CASE WHEN p."createdAt" >= ${since} AND p."reason" = 'DEVICE_LIMIT_REACHED'
        THEN COALESCE(c."recentBlocks", 0) ELSE 0 END AS "recentBlocks"
    FROM page_rows p
    LEFT JOIN recent_counts c ON c."userId" = p."userId"
    ORDER BY p."createdAt" DESC, p."id" DESC
  `;

  return {
    rows: rows.slice(0, pagination.limit),
    page: pagination.page,
    more: rows.length > pagination.limit,
  };
}

// Preserve the API response for existing callers.
export async function listLoginHistory(params: URLSearchParams, defaultLimit = 50) {
  const { page, limit, query } = historyQuery(params, defaultLimit);
  const [attempts, total] = await Promise.all([
    db.loginAttempt.findMany({ ...query, take: limit, include: { user: { select: { name: true, role: true } } } }),
    db.loginAttempt.count({ where: query.where }),
  ]);
  return { attempts, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}
