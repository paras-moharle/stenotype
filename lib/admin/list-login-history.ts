import { db } from '@/lib/db';
import type { Prisma } from '@/generated/prisma/client';
import { parsePageNumber } from '@/lib/pagination';

function historyQuery(params: URLSearchParams, defaultLimit: number) {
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
  if (successFilter === 'true' || successFilter === 'false') {
    where.success = successFilter === 'true';
  }

  return { page, limit, query: {
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * limit,
  } satisfies Prisma.LoginAttemptFindManyArgs };
}

export async function listLoginHistoryPage(params: URLSearchParams, limit: number) {
  const pagination = historyQuery(params, limit);
  const rows = await db.loginAttempt.findMany({
    ...pagination.query,
    take: pagination.limit + 1,
    select: { id: true, email: true, createdAt: true, success: true, ipAddress: true, reason: true, deviceId: true },
  });
  return { rows: rows.slice(0, pagination.limit), page: pagination.page, more: rows.length > pagination.limit };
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
