import { dbAcquisitionTiming, dbRoundTripTiming, measureDbAcquisition } from '@/lib/db-timing';
import { after } from 'next/server';
import { getStorageCapacity } from '@/lib/db-capacity';
import { scheduleDatabaseMaintenance } from '@/lib/schedule-database-maintenance';
import { isIP } from 'node:net';
import { readJson, rejectCrossOriginMutation } from '@/lib/mutation-request';
import { admitSignIn, signInQuotaKeys, signInWindowSeconds } from '@/lib/sign-in-quota';
import { signInSnapshot, type SignInAdmission } from '@/lib/admitted-sign-in';
import { newDeviceCookie, readDeviceCookie, serializeDeviceCookie, sessionReadContext } from '@/lib/device-cookie';
import { db } from '@/lib/db';
import { auth, type User } from '@/lib/auth';
import { isPublicAuthPath } from '@/lib/auth-config';
import { toNextJsHandler } from 'better-auth/next-js';
import { POST as signOut } from '../logout/route';

const handler = toNextJsHandler(auth.handler);
const maxActiveSignIns = 128;
let activeSignIns = 0;

function throttle(retryAfter = signInWindowSeconds) {
  return Response.json({ message: 'Too many sign-in attempts. Try again shortly.' }, {
    status: 429, headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store' },
  });
}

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
      if (activeSignIns >= maxActiveSignIns) return throttle(1);
      activeSignIns++;
      try {
        return await measureDbAcquisition(async timing => {
          const quotaStarted = performance.now();
          const secret = (await auth.$context).secret;
          const vercelIp = process.env.VERCEL === '1'
            ? request.headers.get('x-vercel-forwarded-for')?.trim()
            : undefined;
          if (process.env.VERCEL === '1' && (!vercelIp || !isIP(vercelIp))) {
            return Response.json({ code: 'AUTH_UNAVAILABLE' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
          }
          const quotas = signInQuotaKeys(email, vercelIp ?? null, secret);
          if (!await admitSignIn(quotas)) return throttle();
          const admissionStarted = performance.now();
          const admission: SignInAdmission = { email, deviceToken: browserToken, timings: {} };
          const result = await signInSnapshot.run(admission, () => handler.POST(request));
          const { account: user } = admission;
          const completed = performance.now();
          // Successful session creation schedules maintenance after its audit.
          if (!result.ok) scheduleDatabaseMaintenance();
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
          if (result.ok && user?.role === 'student') headers.append('Set-Cookie', serializeDeviceCookie(browserToken));
          headers.set('Cache-Control', 'private, no-store');
          headers.set('Server-Timing', [
            ['quota', admissionStarted - quotaStarted],
            ['admission', completed - admissionStarted],
            ...Object.entries(admission.timings),
          ].map(([name, duration]) => `${name};dur=${Number(duration).toFixed(1)}`).concat(dbAcquisitionTiming(timing), dbRoundTripTiming(timing)).join(', '));
          if (!result.ok) return new Response(result.body, { status: result.status, headers });
          const { user: signedInUser } = await result.json();
          headers.delete('content-length');
          return Response.json({ user: browserIdentity(signedInUser) }, { status: result.status, headers });
        });
      } finally {
        activeSignIns--;
      }
    }
  }
  if (request.method !== 'GET') return handler.POST(request);
  const result = await sessionReadContext.run({ deviceToken: readDeviceCookie(request.headers) }, () => handler.GET(request));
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
