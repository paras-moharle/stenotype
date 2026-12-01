import { createAuthEndpoint } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { after } from 'next/server';
import { signInSnapshot } from './admitted-sign-in';
import { developmentOrigins, exactOrigin } from './auth-origins';
import { betterAuth } from 'better-auth';
import { deviceAuthAdapter } from './device-auth-adapter';
import { readDeviceCookie, sessionDeviceCookie } from './device-cookie';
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
          if (token) {
            const device = readDeviceCookie(ctx.headers);
            await db.$executeRaw`
              DELETE FROM "session" s USING "user" u
              WHERE s."token" = ${token} AND s."userId" = u."id"
                AND (u."role" = 'admin' OR s."deviceDigest" = encode(
                  sha256(convert_to('stenotype/device/v1:' || u."id" || ':' || ${device}::text, 'UTF8')), 'hex'
                ))
            `;
          }
          deleteSessionCookie(ctx);
          return ctx.json({ success: true });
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
            }
          });
        },
      },
    },
  },
});

export function readSession(headers: Headers) {
  return sessionDeviceCookie.run(readDeviceCookie(headers), () => auth.api.getSession({
    headers,
    query: { disableRefresh: true },
  }));
}

export type Session = typeof auth.$Infer.Session;
export type User = typeof auth.$Infer.Session.user;

