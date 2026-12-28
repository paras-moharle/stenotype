import { z } from 'zod';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/admin/require-admin';
import { authorizedAdminMutation } from '@/lib/admin/authorized-mutation';
import { timeAdminMutation } from '@/lib/admin/mutation-timing';
import { readJson } from '@/lib/mutation-request';
import type { Prisma } from '@/generated/prisma/client';

const pageSize = 25;

async function readDevices(client: Prisma.TransactionClient, userId: string, limit: number | null, after?: string) {
  const devices = await client.studentDevice.findMany({
    where: { userId },
    take: pageSize + 1,
    ...(after && { cursor: { id: after }, skip: 1 }),
    orderBy: [{ lastUsedAt: 'desc' }, { id: 'asc' }],
    select: {
      id: true, createdAt: true, lastUsedAt: true, browser: true, operatingSystem: true,
      _count: { select: { sessions: { where: { expiresAt: { gt: new Date() } } } } },
    },
  });
  const page = devices.slice(0, pageSize);
  return { limit, devices: page.map(({ _count, ...device }) => ({ ...device, active: _count.sessions > 0 })),
    nextCursor: devices.length > pageSize ? page.at(-1)?.id : undefined };
}

async function target(id: string) {
  return db.studentProfile.findFirst({
    where: { id, user: { role: 'student' } },
    select: { userId: true, deviceLimit: true },
  });
}

const privateHeaders = { 'Cache-Control': 'private, no-store' };
const missing = () => Response.json({ error: 'Student or device not found.' }, { status: 404, headers: privateHeaders });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin();
  if (!gate.ok) return gate.response;
  const student = await target((await params).id);
  if (!student) return missing();
  const after = z.uuid().optional().safeParse(new URL(request.url).searchParams.get('after') ?? undefined);
  if (!after.success) return Response.json({ error: 'Invalid device page.' }, { status: 400, headers: privateHeaders });
  if (after.data && !await db.studentDevice.findFirst({ where: { id: after.data, userId: student.userId }, select: { id: true } })) return missing();
  return Response.json(await readDevices(db, student.userId, student.deviceLimit, after.data), { headers: privateHeaders });
}

const deviceLimitSchema = z.number().int().min(1).max(10).nullable();
const limitLabel = (limit: number | null) => limit === null ? 'Unlimited' : String(limit);

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('limit'), limit: deviceLimitSchema, expectedLimit: deviceLimitSchema }),
  z.object({ action: z.literal('remove'), deviceId: z.uuid() }),
  z.object({ action: z.literal('reset') }),
]);

async function update(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin(request);
  if (!gate.ok) return gate.response;
  const body = await readJson(request, 4096);
  if (!body.ok) return body.response;
  const parsed = actionSchema.safeParse(body.data);
  if (!parsed.success) return Response.json({ error: 'Invalid device action.' }, { status: 400, headers: privateHeaders });
  const { id } = await params;
  const action = parsed.data;
  const result = await authorizedAdminMutation(gate, async tx => {
    const [profile] = await tx.$queryRaw<{ id: string; email: string }[]>`
      SELECT u.id, u.email
      FROM "StudentProfile" p JOIN "user" u ON u.id = p."userId"
      WHERE p.id = ${id} AND u.role = 'student'
      FOR UPDATE OF u
    `;
    if (!profile) return null;
    // A joined profile read can predate a wait on the user lock. Read the
    // limit in a fresh statement after taking the same lock as sign-in.
    const current = await tx.studentProfile.findUnique({
      where: { id, userId: profile.id }, select: { deviceLimit: true },
    });
    if (!current) return null;
    const { deviceLimit } = current;
    const audit = (reason: string, details: string, deviceId?: string) => tx.loginAttempt.create({
      data: { email: profile.email, userId: profile.id, success: true, actorId: gate.userId, reason, details, deviceId },
      select: { id: true },
    });
    if (action.action === 'limit') {
      if (action.expectedLimit !== deviceLimit) return 'changed';
      if (action.limit !== deviceLimit) {
        if (action.limit !== null && (await tx.studentDevice.count({ where: { userId: profile.id } })) > action.limit) {
          return 'too-many-devices';
        }
        await tx.studentProfile.update({ where: { id }, data: { deviceLimit: action.limit } });
        await audit('DEVICE_ADMIN_LIMIT', limitLabel(deviceLimit) + ' → ' + limitLabel(action.limit));
      }
      return readDevices(tx, profile.id, action.limit);
    }

    const deviceId = action.action === 'remove' ? action.deviceId : undefined;
    const removed = await tx.studentDevice.deleteMany({
      where: { userId: profile.id, ...(deviceId && { id: deviceId }) },
    });
    if (deviceId && !removed.count) return null;
    if (removed.count) await audit(deviceId ? 'DEVICE_ADMIN_REMOVE' : 'DEVICE_ADMIN_RESET', 'Removed registrations: ' + removed.count, deviceId);
    const session = await tx.session.findUnique({
      where: { userId: profile.id, expiresAt: { gt: new Date() }, deviceDigest: { not: null } },
      select: { id: true },
    });
    return { ...await readDevices(tx, profile.id, deviceLimit), hasActiveSession: Boolean(session) };
  });

  if (result === null) return missing();
  if (typeof result === 'string') return Response.json({
    error: result === 'changed' ? 'The device limit changed. Review the current settings.' : 'Remove registered devices before lowering the limit.',
  }, { status: 409, headers: privateHeaders });
  return Response.json(result, { headers: privateHeaders });
}

export const POST = timeAdminMutation('student.devices', update);
