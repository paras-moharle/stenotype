import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
import { db } from './db';
import { getStorageCapacity } from './db-capacity';
import { lockStudentAccount } from './student-account-lock';
import { signInSnapshot } from './admitted-sign-in';
import { deviceDigest, sessionDeviceCookie } from './device-cookie';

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
      const { userId } = input.data as { userId?: unknown };
      if (!admission || admission.id !== userId) throw ineligible();
      if (admission.role === 'admin') return adapter.create<T, R>(input);
      if (admission.role !== 'student' || !admission.deviceToken) throw ineligible();

      const digest = deviceDigest(admission.id, admission.deviceToken);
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
        const known = await tx.studentDevice.findUnique({ where: key, select: { id: true } });
        let deviceId: string;
        if (known) {
          deviceId = known.id;
          await tx.studentDevice.update({ where: key, data: { lastUsedAt: new Date() } });
        } else {
          const registered = await tx.studentDevice.count({ where: { userId: account.id } });
          if (registered >= profile.deviceLimit) throw new APIError('FORBIDDEN', {
            code: 'DEVICE_LIMIT_REACHED', message: 'This account has reached its registered device limit.',
          });
          if (!mayRegister) throw new APIError('SERVICE_UNAVAILABLE', {
            code: 'DEVICE_STORAGE_UNAVAILABLE', message: 'A new device could not be registered.',
          });
          const device = await tx.studentDevice.create({
            data: { userId: account.id, digest }, select: { id: true },
          });
          deviceId = device.id;
        }

        // The existing session trigger runs inside this same transaction.
        const session = await prismaAdapter(tx, config)(options).create<T, R>({
          ...input, data: { ...input.data, deviceDigest: digest },
        });
        return { session, deviceId, isNew: !known };
      });
      admission.deviceEvent = { id: entered.deviceId, isNew: entered.isNew };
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
