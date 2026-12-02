import { dbAcquisitionTiming, dbRoundTripTiming, measureDbAcquisition } from '@/lib/db-timing';
import { after } from 'next/server';
import { getStorageCapacity } from '@/lib/db-capacity';
import { scheduleDatabaseMaintenance } from '@/lib/schedule-database-maintenance';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { readJson, rejectCrossOriginMutation } from '@/lib/mutation-request';
import { takeSharedQuota } from '@/lib/shared-rate-limit';
import { signInSnapshot } from '@/lib/admitted-sign-in';
import { newDeviceCookie, readDeviceCookie, serializeDeviceCookie, sessionDeviceCookie } from '@/lib/device-cookie';
import { db } from '@/lib/db';
import { auth, type User } from '@/lib/auth';
import { isPublicAuthPath } from '@/lib/auth-config';
import { toNextJsHandler } from 'better-auth/next-js';
import { POST as signOut } from '../logout/route';

const handler = toNextJsHandler(auth.handler);

function browserIdentity(user: Pick<User, 'id' | 'name' | 'email' | 'role' | 'banned'>) {
  return { id: user.id, name: user.name, email: user.email, role: user.role, banned: user.banned };
}

async function handlePublicAuth(request: Request) {
  const { pathname } = new URL(request.url);
  if (!isPublicAuthPath(pathname)) {
    return new Response(null, { status: 404 });
  }

  if (request.method === 'POST' && /\/sign-out\/?$/.test(pathname)) {
    return signOut(request);
  }
  if (request.method === 'POST' && /\/sign-in\/email\/?$/.test(pathname)) {
    const rejected = rejectCrossOriginMutation(request);
    if (rejected) return rejected;
    const payload = await readJson(request.clone(), 16_384);
    if (!payload.ok) return payload.response;
    const data = payload.data;
    if (data && typeof data === 'object' && 'email' in data && typeof data.email === 'string') {
      const email = data.email.trim().toLowerCase();
      const browserToken = readDeviceCookie(request.headers);
      if (!browserToken) {
        // Establish the registration cookie independently of credentials.
        // Concurrent requests without a cookie cannot enroll any browser.
        return Response.json({ code: 'BROWSER_COOKIE_REQUIRED' }, {
          status: 428, headers: { 'Cache-Control': 'private, no-store', 'Set-Cookie': serializeDeviceCookie(newDeviceCookie()) },
        });
      }
      return measureDbAcquisition(async timing => {
        const quotaStarted = performance.now();
        const secret = (await auth.$context).secret;
        const windowMs = 5 * 60_000;
        const throttle = () => Response.json({ message: 'Too many sign-in attempts. Try again in a few minutes.' }, {
          status: 429, headers: { 'Retry-After': String(windowMs / 1000), 'Cache-Control': 'no-store' },
        });
        const key = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
        const vercelIp = process.env.VERCEL === '1'
          ? request.headers.get('x-vercel-forwarded-for')?.trim()
          : undefined;
        if (process.env.VERCEL === '1' && (!vercelIp || !isIP(vercelIp))) {
          return Response.json({ code: 'AUTH_UNAVAILABLE' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
        }
        const ipKey = vercelIp ? key(vercelIp) : null;
        const failureKey = ipKey ? `login-fail-ip:${ipKey}` : null;
        const account = { key: `login:${key(email)}`, limit: 20 };
        // An already throttled account should not spend the address's
        // allowance. The atomic account charge below still handles races.
        if (ipKey && failureKey && !await takeSharedQuota(`login-ip:${ipKey}`, 160, windowMs, [
          { key: failureKey, limit: 24 }, account,
        ])) return throttle();
        if (!(await takeSharedQuota(account.key, account.limit, windowMs))) {
          return throttle();
        }
        const lookupStarted = performance.now();
        const user = await db.user.findUnique({
          where: { email },
          select: { id: true, role: true, updatedAt: true },
        });
        const admissionStarted = performance.now();
        const deviceToken = user?.role === 'student' ? browserToken : null;
        const admission = user ? { id: user.id, updatedAt: user.updatedAt.getTime(), role: user.role, deviceToken } : null;
        const result = await signInSnapshot.run(admission, () => handler.POST(request));
        if (result.status === 401 && failureKey) {
          await takeSharedQuota(failureKey, 24, windowMs);
        }
        const completed = performance.now();
        scheduleDatabaseMaintenance();
        if (user && (result.status === 401 || result.status === 403 || result.status === 503)) {
          const failure = await result.clone().json().catch(() => null);
          const reason = failure?.code === 'DEVICE_LIMIT_REACHED' || failure?.code === 'DEVICE_STORAGE_UNAVAILABLE' ? failure.code : null;
          after(async () => {
            try {
              if ((await getStorageCapacity()).level === 'restricted') return;
              // Select by stable ID inside the write. A deleted account cannot
              // leave a new detached audit row after its deletion has committed.
              await db.$executeRaw`
                INSERT INTO "LoginAttempt" ("id", "email", "userId", "success", "reason")
                SELECT gen_random_uuid()::text, email, id, false, ${reason}
                FROM "user" WHERE id = ${user.id} FOR KEY SHARE
              `;
            } catch {
              // Audit logging cannot change the authentication outcome.
            }
          });
        }
        const headers = new Headers(result.headers);
        if (result.ok && deviceToken) headers.append('Set-Cookie', serializeDeviceCookie(deviceToken));
        headers.set('Cache-Control', 'private, no-store');
        headers.set('Server-Timing', [
          ['quota', lookupStarted - quotaStarted],
          ['account', admissionStarted - lookupStarted],
          ['admission', completed - admissionStarted],
        ].map(([name, duration]) => `${name};dur=${Number(duration).toFixed(1)}`).concat(dbAcquisitionTiming(timing), dbRoundTripTiming(timing)).join(', '));
        if (!result.ok) return new Response(result.body, { status: result.status, headers });
        const { user: signedInUser } = await result.json();
        headers.delete('content-length');
        return Response.json({ user: browserIdentity(signedInUser) }, { status: result.status, headers });
      });
    }
  }
  if (request.method !== 'GET') return handler.POST(request);
  const result = await sessionDeviceCookie.run(readDeviceCookie(request.headers), () => handler.GET(request));
  if (result.status >= 500) {
    // Better Auth can respond with its own 500 instead of throwing. A
    // failed lookup is temporary unavailability, never an ended session.
    return Response.json({ code: 'AUTH_UNAVAILABLE' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const headers = new Headers(result.headers);
  headers.set('Cache-Control', 'private, no-store');
  if (!result.ok) return new Response(result.body, { status: result.status, headers });
  const session = await result.json();
  headers.delete('content-length');
  return Response.json(session === null ? null : {
    user: browserIdentity(session.user),
    session: { id: session.session.id, updatedAt: session.session.updatedAt, expiresAt: session.session.expiresAt },
  }, { status: result.status, headers });
}

async function publicAuth(request: Request) {
  try {
    return await handlePublicAuth(request);
  } catch (error) {
    const failure = error as {
      code?: unknown;
      meta?: { code?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown; kind?: unknown } } };
      cause?: { code?: unknown };
    } | null;
    const driver = failure?.meta?.driverAdapterError?.cause;
    const missingSchema = [failure?.code, failure?.meta?.code, failure?.cause?.code, driver?.originalCode, driver?.kind]
      .some(code => ['42P01', '42703', 'P2021', 'P2022', 'TableDoesNotExist', 'ColumnNotFound'].some(value => value === code));
    return Response.json({ code: missingSchema ? 'AUTH_DATABASE_SCHEMA' : 'AUTH_UNAVAILABLE' }, { status: 503 });
  }
}

export { publicAuth as GET, publicAuth as POST };
