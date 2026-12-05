import { maintainDuringTraffic } from './db-maintenance';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { after } from 'next/server';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { measureSignInPhase, signInSnapshot } from './admitted-sign-in';
import { developmentOrigins, exactOrigin } from './auth-origins';
import { betterAuth } from 'better-auth';
import { deviceAuthAdapter } from './device-auth-adapter';
import { sessionChangedMessage, sessionIntentHeader } from './session-intent';
import { readDeviceCookie, sessionReadContext, type PageProfileRead } from './device-cookie';
import { admin } from 'better-auth/plugins';
import { db } from './db';
import { getStorageCapacity } from './db-capacity';
import { rateLimitConfig, SESSION_RENEWAL_SECONDS, signUpPolicy } from './auth-config';

// The adapter admits verified devices and the database trigger replaces
// the prior session inside the same transaction.
export const auth = betterAuth({
  baseURL: exactOrigin(process.env.BETTER_AUTH_URL),
  trustedOrigins: developmentOrigins(),
  database: deviceAuthAdapter,

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    password: {
      hash: value => measureSignInPhase('password_work', () => hashPassword(value)),
      verify: input => measureSignInPhase('password_work', () => verifyPassword(input)),
    },
    // No public sign-up: admins create every account.
    ...signUpPolicy,
  },

  session: {
    // 7-day expiry slides forward on activity
    // (updateAge) so an active user is not kicked mid-test.
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: SESSION_RENEWAL_SECONDS,
    additionalFields: {
      deviceDigest: { type: 'string', required: false, input: false, returned: false },
    },
    // Cookie cache DISABLED: with it on, get-session trusts a
    // signed cookie for up to 5 minutes without hitting the DB,
    // so banned/revoked users keep access and a second device
    // shares the account. Off = every check hits the DB.
    cookieCache: {
      enabled: false,
    },
  },

  // Rate limiting — see lib/auth-config.ts for why storage must stay
  // 'memory' and why /get-session + /sign-out are exempt.
  rateLimit: rateLimitConfig,

  advanced: {
    // Prisma relation joins keep session and account reads in one PostgreSQL statement.
    database: { joins: true },
    ipAddress: {
      // Only Vercel's platform-provided address is used for IP buckets.
      ipAddressHeaders: process.env.VERCEL === '1' ? ['x-vercel-forwarded-for'] : [],
    },
  },

  plugins: [
    {
      id: 'authoritative-sign-out',
      endpoints: {
        signOutCurrentSession: createAuthEndpoint('/stenotype/sign-out', {
          method: 'POST', requireHeaders: true,
        }, async (ctx) => {
          const token = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
          let revoked = false;
          if (token) {
            const device = readDeviceCookie(ctx.headers);
            const expected = ctx.headers.get(sessionIntentHeader);
            const [outcome] = await db.$queryRaw<{ mismatch: boolean; revoked: boolean }[]>`
              WITH current_session AS MATERIALIZED (
                SELECT s.id
                FROM "session" s JOIN "user" u ON u.id = s."userId"
                WHERE s."token" = ${token}
                  AND (u.role = 'admin' OR s."deviceDigest" = encode(
                    sha256(convert_to('stenotype/device/v1:' || u.id || ':' || ${device}::text, 'UTF8')), 'hex'
                  ))
              ), revoked AS (
                DELETE FROM "session"
                WHERE "token" = ${token} AND id IN (
                  SELECT id FROM current_session WHERE ${expected}::text IS NULL OR id = ${expected}
                )
                RETURNING 1
              )
              SELECT EXISTS (SELECT FROM current_session WHERE id <> ${expected}) AS mismatch,
                     EXISTS (SELECT FROM revoked) AS revoked
            `;
            if (outcome?.mismatch) throw new APIError('CONFLICT', { message: sessionChangedMessage });
            revoked = outcome?.revoked ?? false;
          }
          deleteSessionCookie(ctx);
          return ctx.json({ success: true, revoked });
        }),
      },
    },
    admin({
      // Admins are identified by the `admin` role value.
      adminRoles: ['admin'],
      defaultRole: 'student',
    }),
  ],

  databaseHooks: {
    session: {
      create: {
        async after(session) {
          const device = signInSnapshot.getStore()?.deviceEvent;
          after(async () => {
            try {
              if ((await getStorageCapacity()).level === 'restricted') return;
              await db.$executeRaw`
                INSERT INTO "LoginAttempt" ("id", "email", "userId", "success", "ipAddress", "userAgent", "deviceId", "reason", "deviceSwitched", "sessionReplaced")
                SELECT gen_random_uuid()::text, "email", "id", true,
                       ${session.ipAddress?.slice(0, 64) ?? null}, ${session.userAgent?.slice(0, 512) ?? null},
                       ${device?.id ?? null}, ${device ? device.isNew ? 'DEVICE_NEW' : 'DEVICE_RECOGNIZED' : null},
                       ${device?.switched ?? false}, ${device?.replaced ?? false}
                FROM "user" WHERE "id" = ${session.userId} FOR KEY SHARE
              `;
            } catch {
              // Audit logging must never break sign-in.
            } finally {
              // One background task at a time, particularly while the
              // browser opens the workspace on a freshly opened pool.
              await maintainDuringTraffic();
            }
          });
        },
      },
    },
  },
});

export function readSession(headers: Headers, pageProfile?: PageProfileRead) {
  return sessionReadContext.run({ deviceToken: readDeviceCookie(headers), pageProfile }, () => auth.api.getSession({
    headers,
    query: { disableRefresh: true },
  }));
}

export type Session = typeof auth.$Infer.Session;
export type User = typeof auth.$Infer.Session.user;

