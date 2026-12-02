import { dbAcquisitionTiming, dbRoundTripTiming, measureDbAcquisition } from '@/lib/db-timing';

import { AdminSessionEnded } from './authorized-mutation';

export function timeAdminMutation<Args extends unknown[]>(
  operation: string,
  handler: (...args: Args) => Promise<Response>,
) {
  return (...args: Args) => measureDbAcquisition(async timing => {
    const start = performance.now();
    const trace = crypto.randomUUID();
    let response: Response;
    try {
      response = await handler(...args);
    } catch (error) {
      if (!(error instanceof AdminSessionEnded)) throw error;
      response = Response.json({ error: 'Your administrator session ended. Sign in and try again.' }, {
        status: 401, headers: { 'Cache-Control': 'no-store' },
      });
    }
    const duration = performance.now() - start;
    response.headers.set('X-Request-Id', trace);
    response.headers.append('Server-Timing', [
      `mutation;dur=${duration.toFixed(1)}`,
      `auth_gate;dur=${timing.authGateMs.toFixed(1)}`,
      dbAcquisitionTiming(timing),
      dbRoundTripTiming(timing),
    ].join(', '));
    if (duration >= 500) console.info('Slow admin mutation', { operation, status: response.status, trace, duration, timing });
    return response;
  });
}
