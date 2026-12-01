import { db } from '@/lib/db';
import type { Prisma } from '@/generated/prisma/client';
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

export async function listLoginHistoryPage(params: URLSearchParams, limit: number) {
  const pagination = historyQuery(params, limit, true);
  const rows = await db.loginAttempt.findMany({
    ...pagination.query,
    take: pagination.limit + 1,
    select: {
      id: true, email: true, userId: true, createdAt: true, success: true, ipAddress: true,
      reason: true, deviceId: true, actorId: true, details: true, deviceSwitched: true, sessionReplaced: true,
    },
  });
  const visible = rows.slice(0, pagination.limit);
  const since = new Date(Date.now() - 15 * 60_000);
  const ids = [...new Set(visible.flatMap(row => row.userId && !row.actorId && row.createdAt >= since ? [row.userId] : []))];
  const grouped = ids.length ? await db.loginAttempt.groupBy({
    by: ['userId', 'success'],
    where: {
      userId: { in: ids }, actorId: null, createdAt: { gte: since },
      OR: [{ success: true }, { success: false, reason: 'DEVICE_LIMIT_REACHED' }],
    },
    _count: { _all: true },
  }) : [];
  const counts = new Map(grouped.map(row => [row.userId + ':' + row.success, row._count._all]));
  return {
    rows: visible.map(row => ({ ...row,
      recentSuccesses: row.createdAt >= since && row.success && !row.actorId ? counts.get(row.userId + ':true') ?? 0 : 0,
      recentBlocks: row.createdAt >= since && row.reason === 'DEVICE_LIMIT_REACHED' ? counts.get(row.userId + ':false') ?? 0 : 0,
    })),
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
