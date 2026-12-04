import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError } from 'better-auth/api';
import { db } from './db';
import { getStorageCapacity } from './db-capacity';
import { lockStudentAccount } from './student-account-lock';
import { measureSignInPhase, signInSnapshot } from './admitted-sign-in';
import { deviceDigest, sessionReadContext, type PageProfileRead } from './device-cookie';
import { deviceLabels } from './device-labels';

async function readSessionAndProfile(token: string, read: PageProfileRead) {
  const row = await db.session.findUnique({
    where: { token },
    include: { user: { include: { studentProfile: { select: { id: true, status: true } } } } },
  });
  if (!row) return null;
  const { studentProfile, ...user } = row.user;
  read.profile = studentProfile;
  return { ...row, user };
}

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
      const verified = admission?.account;
      if (!admission || !verified || verified.id !== userId) throw ineligible();
      if (verified.role === 'admin') return measureSignInPhase('session_write', () => adapter.create<T, R>(input));
      if (verified.role !== 'student') throw ineligible();

      const digest = deviceDigest(verified.id, admission.deviceToken);
      // Coarse display labels never take part in recognizing a browser.
      const labels = deviceLabels(typeof userAgent === 'string' ? userAgent : '');
      // Run the cached capacity check outside the transaction. A known
      // device can still sign in when new registry entries are blocked.
      const mayRegister = await getStorageCapacity()
        .then(capacity => capacity.level !== 'restricted', () => false);

      const entered = await measureSignInPhase('device_session', () => db.$transaction(async tx => {
        const account = await lockStudentAccount(tx, verified.id);
        if (!account || account.banned || account.updatedAt.getTime() !== verified.updatedAt.getTime()) throw ineligible();
        // Read registry state after the account lock, so queued sign-ins
        // see changes made by the transaction that just released the lock.
        const [activity] = await tx.$queryRaw<{
          status: string; deviceLimit: number | null; count: number;
          knownId: string | null; lastId: string | null; replaced: boolean;
        }[]>`
          SELECT p.status::text AS status, p."deviceLimit",
            CASE WHEN known.id IS NULL AND p."deviceLimit" IS NOT NULL
              THEN (SELECT count(*)::int FROM "StudentDevice" WHERE "userId" = p."userId")
              ELSE 0
            END AS count,
            known.id AS "knownId",
            (SELECT id FROM "StudentDevice" WHERE "userId" = p."userId"
              ORDER BY "lastUsedAt" DESC, id ASC LIMIT 1) AS "lastId",
            EXISTS (SELECT 1 FROM "session" WHERE "userId" = p."userId" AND "expiresAt" > now()) AS replaced
          FROM "StudentProfile" p
          LEFT JOIN "StudentDevice" known ON known."userId" = p."userId" AND known.digest = ${digest}
          WHERE p."userId" = ${account.id}
        `;
        if (activity?.status !== 'ACTIVE') throw ineligible();
        let deviceId: string;
        if (activity.knownId) {
          deviceId = activity.knownId;
          await tx.studentDevice.update({ where: { id: deviceId }, data: { ...labels, lastUsedAt: new Date() } });
        } else {
          const limit = activity.deviceLimit;
          if (limit !== null && activity.count >= limit) throw new APIError('FORBIDDEN', {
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
      }));
      admission.deviceEvent = entered.event;
      return entered.session;
    },
    async findOne<T>(input: Parameters<typeof adapter.findOne>[0]): Promise<T | null> {
      const request = sessionReadContext.getStore();
      const where = input.where[0];
      // Only the canonical signed-token lookup for an authorized student page or API needs
      // the profile. Better Auth still owns cookie, expiry and renewal
      // policy. Its other adapter queries follow the usual path.
      const token = request?.pageProfile && input.model === 'session' && input.join?.user &&
        !input.select && input.where.length === 1 && where?.field === 'token' &&
        (!where.operator || where.operator === 'eq') && where.mode !== 'insensitive' &&
        typeof where.value === 'string'
        ? where.value : null;
      const admission = signInSnapshot.getStore();
      const isCredentialLookup = admission && input.model === 'user' && input.join?.account &&
        input.where.length === 1 && input.where[0].field === 'email' &&
        input.where[0].value === admission.email;
      const load = () => adapter.findOne<T & {
        id?: string; email?: string; updatedAt?: Date; role?: string;
        userId?: string; deviceDigest?: string | null; user?: { role?: string };
      }>(input);
      const row = token && request?.pageProfile
        ? await readSessionAndProfile(token, request.pageProfile) as Awaited<ReturnType<typeof load>>
        : await (isCredentialLookup ? measureSignInPhase('credential_lookup', load) : load());
      // Capture the exact account row used by Better Auth for credential
      // verification. Enrollment still requires a successful session create
      // and rechecks the account revision under its database lock.
      if (isCredentialLookup && row && row.email === admission.email &&
          row.id && row.updatedAt instanceof Date && row.role) {
        admission.account = { id: row.id, updatedAt: row.updatedAt, role: row.role };
      }
      if (input.model !== 'session' || !row) return row;
      // All public session reads use the joined user and request-scoped
      // device cookie. Return null before Better Auth can renew a mismatch.
      if (row.user?.role === 'admin') return row.deviceDigest == null ? row : null;
      const deviceToken = request?.deviceToken;
      return row.user?.role === 'student' && row.userId && deviceToken &&
        row.deviceDigest === deviceDigest(row.userId, deviceToken) ? row : null;
    },
  };
};
