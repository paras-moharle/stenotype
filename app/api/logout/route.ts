import { dbAcquisitionTiming, measureDbAcquisition } from '@/lib/db-timing';
import { auth } from '@/lib/auth';
import { rejectCrossOriginMutation } from '@/lib/mutation-request';

export async function POST(request: Request) {
  const rejection = rejectCrossOriginMutation(request);
  if (rejection) return rejection;
  const started = performance.now();
  try {
    return await measureDbAcquisition(async timing => {
      const result = await auth.api.signOutCurrentSession({ headers: request.headers, asResponse: true });
      const headers = new Headers(result.headers);
      headers.set('Cache-Control', 'no-store');
      headers.set('Server-Timing', `invalidate;dur=${(performance.now() - started).toFixed(1)}, ${dbAcquisitionTiming(timing)}`);
      return new Response(result.body, { status: result.status, headers });
    });
  } catch {
    return Response.json({ error: 'Sign-out could not be confirmed.' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
