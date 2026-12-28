import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { pageSlice, parsePageParams } from '@/lib/pagination';

type StudentListRow = {
  id: string;
  userId: string;
  phone: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  notes: string | null;
  deviceLimit: number | null;
  createdAt: Date;
  updatedAt: Date;
  userName: string;
  userEmail: string;
  userBanned: boolean;
  userCreatedAt: Date;
  userUpdatedAt: Date;
  sessionCount: number;
  attemptCount: number;
  lastLogin: Date | null;
};

export async function listAdminStudents(params: URLSearchParams) {
  const page = parsePageParams(params);
  const query = params.get('q')?.trim().slice(0, 200);
  const status = params.get('status');

  const conditions: Prisma.Sql[] = [];
  if (query) {
    const pattern = `%${query}%`;
    conditions.push(Prisma.sql`(u."name" ILIKE ${pattern} OR u."email" ILIKE ${pattern})`);
  }
  if (status === 'eligible') {
    conditions.push(Prisma.sql`(p."status" = 'ACTIVE' AND u."banned" = false)`);
  }
  if (status === 'disabled') {
    conditions.push(Prisma.sql`(p."status" <> 'ACTIVE' OR u."banned" = true)`);
  }

  const whereSql = conditions.length
    ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
    : Prisma.empty;

  const rows = await db.$queryRaw<StudentListRow[]>`
    SELECT
      p."id",
      p."userId",
      p."phone",
      p."status",
      p."notes",
      p."deviceLimit",
      p."createdAt",
      p."updatedAt",
      u."name" AS "userName",
      u."email" AS "userEmail",
      u."banned" AS "userBanned",
      u."createdAt" AS "userCreatedAt",
      u."updatedAt" AS "userUpdatedAt",
      (SELECT count(*)::int FROM "session" s WHERE s."userId" = u."id" AND s."expiresAt" > now()) AS "sessionCount",
      (SELECT count(*)::int FROM "TypingAttempt" t WHERE t."studentId" = p."id") AS "attemptCount",
      login."lastLogin"
    FROM "StudentProfile" p
    JOIN "user" u ON u."id" = p."userId"
    LEFT JOIN LATERAL (
      SELECT max(la."createdAt") AS "lastLogin"
      FROM "LoginAttempt" la
      WHERE la."userId" = u."id" AND la."success" = true AND la."actorId" IS NULL
    ) login ON true
    ${whereSql}
    ORDER BY p."createdAt" DESC, p."id" DESC
    LIMIT ${page.take + 1} OFFSET ${page.skip}
  `;

  const students = pageSlice(rows, page);

  return {
    students: students.map(row => ({
      id: row.id,
      userId: row.userId,
      phone: row.phone,
      status: row.status,
      notes: row.notes,
      deviceLimit: row.deviceLimit,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      user: {
        id: row.userId,
        name: row.userName,
        email: row.userEmail,
        banned: row.userBanned,
        createdAt: row.userCreatedAt.toISOString(),
        updatedAt: row.userUpdatedAt.toISOString(),
        _count: { sessions: row.sessionCount },
      },
      _count: { typingAttempts: row.attemptCount },
      lastLogin: row.lastLogin?.toISOString() ?? null,
    })),
    page: { limit: page.limit, offset: page.offset, hasMore: page.hasMore(rows) },
  };
}
