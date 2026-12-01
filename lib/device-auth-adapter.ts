import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
import { db } from './db';
import { getStorageCapacity } from './db-capacity';
import { lockStudentAccount } from './student-account-lock';
import { signInSnapshot } from './admitted-sign-in';
import { deviceDigest, sessionDeviceCookie } from './device-cookie';
import { deviceLabels } from './device-labels';

export const deviceAuthAdapter: ReturnType<typeof prismaAdapter> = options => {
  const config = { provider: 'postgresql' } as const;
  const adapter = prismaAdapter(db, config)(options);
  const ineligible = () => new APIError('FORBIDDEN', {
    code: 'STUDENT_INELIGIBLE', message: 'Student access is unavailable.',
  });

  return {
    ...adapter,
    async create<T extends Record<string, unknown>, R = T>(input: {
      model: string;
      data: Omit<T, 'id'>;
      select?: string[];
      forceAllowId?: boolean;
    }): Promise<R> {
      if (input.model !== 'session') return adapter.create<T, R>(input);
      const admission = signInSnapshot.getStore();
      const { userId, userAgent } = input.data as { userId?: unknown; userAgent?: unknown };
      if (!admission || admission.id !== userId) throw ineligible();
      if (admission.role === 'admin') return adapter.create<T, R>(input);
      if (admission.role !== 'student' || !admission.deviceToken) throw ineligible();

      const digest = deviceDigest(admission.id, admission.deviceToken);
      // Coarse display labels never take part in recognizing a browser.
      const labels = deviceLabels(typeof userAgent === 'string' ? userAgent : '');
      // Run the cached capacity check outside the transaction. A known
      // device can still sign in when new registry entries are blocked.
      const mayRegister = await getStorageCapacity()
        .then(capacity => capacity.level !== 'restricted', () => false);

      const entered = await db.$transaction(async tx => {
        const account = await lockStudentAccount(tx, admission.id);
        if (!account || account.banned || account.updatedAt.getTime() !== admission.updatedAt) throw ineligible();
        const profile = await tx.studentProfile.findUnique({
          where: { userId: account.id }, select: { status: true, deviceLimit: true },
        });
        if (profile?.status !== 'ACTIVE') throw ineligible();

        const key = { userId_digest: { userId: account.id, digest } };
        const [activity] = await tx.$queryRaw<{ knownId: string | null; lastId: string | null; replaced: boolean }[]>`
          SELECT
            (SELECT id FROM "StudentDevice" WHERE "userId" = ${account.id} AND digest = ${digest}) AS "knownId",
            (SELECT id FROM "StudentDevice" WHERE "userId" = ${account.id}
              ORDER BY "lastUsedAt" DESC, id ASC LIMIT 1) AS "lastId",
            EXISTS (SELECT 1 FROM "session" WHERE "userId" = ${account.id} AND "expiresAt" > now()) AS replaced
        `;
        let deviceId: string;
        if (activity.knownId) {
          deviceId = activity.knownId;
          await tx.studentDevice.update({ where: key, data: { ...labels, lastUsedAt: new Date() } });
        } else {
          const limit = profile.deviceLimit;
          if (limit !== null && (await tx.studentDevice.count({ where: { userId: account.id } })) >= limit) throw new APIError('FORBIDDEN', {
            code: 'DEVICE_LIMIT_REACHED', message: 'This account has reached its registered device limit.',
          });
          if (!mayRegister) throw new APIError('SERVICE_UNAVAILABLE', {
            code: 'DEVICE_STORAGE_UNAVAILABLE', message: 'A new device could not be registered.',
          });
          const device = await tx.studentDevice.create({
            data: { userId: account.id, digest, ...labels }, select: { id: true },
          });
          deviceId = device.id;
        }

        // The existing session trigger runs inside this same transaction.
        const session = await prismaAdapter(tx, config)(options).create<T, R>({
          ...input, data: { ...input.data, deviceDigest: digest },
        });
        return { session, event: {
          id: deviceId, isNew: !activity.knownId, replaced: activity.replaced,
          switched: activity.lastId !== null && activity.lastId !== deviceId,
        } };
      });
      admission.deviceEvent = entered.event;
      return entered.session;
    },
    async findOne<T>(input: Parameters<typeof adapter.findOne>[0]): Promise<T | null> {
      const row = await adapter.findOne<T & { userId?: string; deviceDigest?: string | null; user?: { role?: string } }>(input);
      if (input.model !== 'session' || !row) return row;
      // All public session reads use the joined user and request-scoped
      // device cookie. Return null before Better Auth can renew a mismatch.
      if (row.user?.role === 'admin') return row.deviceDigest == null ? row : null;
      const token = sessionDeviceCookie.getStore();
      return row.user?.role === 'student' && row.userId && token && row.deviceDigest === deviceDigest(row.userId, token) ? row : null;
    },
  };
};
