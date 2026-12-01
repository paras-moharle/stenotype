import { dbAcquisitionTiming, dbRoundTripTiming, measureDbAcquisition } from '@/lib/db-timing';

export function timeAdminMutation<Args extends unknown[]>(
  operation: string,
  handler: (...args: Args) => Promise<Response>,
) {
  return (...args: Args) => measureDbAcquisition(async timing => {
    const start = performance.now();
    const trace = crypto.randomUUID();
    const response = await handler(...args);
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
