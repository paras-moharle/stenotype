import { z } from 'zod';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/admin/require-admin';
import { timeAdminMutation } from '@/lib/admin/mutation-timing';
import { readJson } from '@/lib/mutation-request';
import { lockStudentAccount } from '@/lib/student-account-lock';
import type { Prisma } from '@/generated/prisma/client';

async function readDevices(client: Prisma.TransactionClient, userId: string, limit: number) {
  const devices = await client.studentDevice.findMany({
    where: { userId },
    orderBy: [{ lastUsedAt: 'desc' }, { id: 'asc' }],
    select: {
      id: true, createdAt: true, lastUsedAt: true,
      _count: { select: { sessions: { where: { expiresAt: { gt: new Date() } } } } },
    },
  });
  return { limit, devices: devices.map(({ _count, ...device }) => ({ ...device, active: _count.sessions > 0 })) };
}

async function target(id: string) {
  return db.studentProfile.findFirst({
    where: { id, user: { role: 'student' } },
    select: { userId: true, deviceLimit: true },
  });
}

const privateHeaders = { 'Cache-Control': 'private, no-store' };
const missing = () => Response.json({ error: 'Student or device not found.' }, { status: 404, headers: privateHeaders });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin();
  if (!gate.ok) return gate.response;
  const student = await target((await params).id);
  if (!student) return missing();
  return Response.json(await readDevices(db, student.userId, student.deviceLimit), { headers: privateHeaders });
}

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('limit'), limit: z.number().int().min(1).max(10), expectedLimit: z.number().int().min(1).max(10) }),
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
  const student = await target(id);
  if (!student) return missing();

  const action = parsed.data;
  const result = await db.$transaction(async tx => {
    const account = await lockStudentAccount(tx, student.userId);
    if (!account) return null;
    const { deviceLimit } = await tx.studentProfile.findUniqueOrThrow({ where: { id }, select: { deviceLimit: true } });
    let limit = deviceLimit;
    if (action.action === 'limit') {
      if (action.expectedLimit !== deviceLimit) return 'changed';
      const count = await tx.studentDevice.count({ where: { userId: student.userId } });
      if (count > action.limit) return 'too-many-devices';
      await tx.studentProfile.update({ where: { id }, data: { deviceLimit: action.limit } });
      limit = action.limit;
    } else {
      const removed = await tx.studentDevice.deleteMany({
        where: { userId: student.userId, ...(action.action === 'remove' && { id: action.deviceId }) },
      });
      if (action.action === 'remove' && !removed.count) return null;
    }
    return readDevices(tx, student.userId, limit);
  });

  if (result === null) return missing();
  if (typeof result === 'string') return Response.json({
    error: result === 'changed' ? 'The device limit changed. Review the current settings.' : 'Remove registered devices before lowering the limit.',
  }, { status: 409, headers: privateHeaders });
  return Response.json(result, { headers: privateHeaders });
}

export const POST = timeAdminMutation('student.devices', update);
