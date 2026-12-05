import { dbAcquisitionTiming, dbRoundTripTiming, measureDbAcquisition } from '@/lib/db-timing';
import { auth } from '@/lib/auth';
import { rejectCrossOriginMutation } from '@/lib/mutation-request';
import { logoutTraceHeader } from '@/lib/session-intent';

const incidentTiming = process.env.STENO_INCIDENT_TIMING === '1';
const revision = process.env.VERCEL_GIT_COMMIT_SHA?.match(/^[0-9a-f]{7,40}$/i)?.[0];

export async function POST(request: Request) {
  const rejection = rejectCrossOriginMutation(request);
  if (rejection) return rejection;

  const started = performance.now();
  const id = request.headers.get(logoutTraceHeader)?.match(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)?.[0]
    ?? crypto.randomUUID();
  if (incidentTiming) console.info('Logout entered', { id, revision });

  try {
    return await measureDbAcquisition(async timing => {
      const result = await auth.api.signOutCurrentSession({ headers: request.headers, asResponse: true });
      const duration = performance.now() - started;
      const headers = new Headers(result.headers);
      headers.set('Cache-Control', 'private, no-store');
      headers.set('X-Request-Id', id);
      headers.set('Server-Timing', [
        `invalidate;dur=${duration.toFixed(1)}`, dbAcquisitionTiming(timing), dbRoundTripTiming(timing),
      ].join(', '));
      if (incidentTiming) {
        const data = result.ok ? await result.clone().json().catch(() => null) : null;
        console.info('Logout finished', { id, revision, status: result.status, revoked: data?.revoked, duration, timing });
      }
      return new Response(result.body, { status: result.status, headers });
    });
  } catch {
    if (incidentTiming) console.info('Logout finished', { id, revision, status: 503, duration: performance.now() - started });
    return Response.json({ error: 'Sign-out could not be confirmed.' }, {
      status: 503,
      headers: { 'Cache-Control': 'private, no-store', 'X-Request-Id': id },
    });
  }
}
