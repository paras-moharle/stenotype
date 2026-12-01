import { dbAcquisitionTiming, dbRoundTripTiming, measureDbAcquisition } from '@/lib/db-timing';
import { requireStudent } from '@/lib/api-guard';
import { db } from '@/lib/db';
import { catalogFields, validDictationId } from '@/lib/dictation-catalog';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return measureDbAcquisition(async acquisition => {
    const started = performance.now();
    const phases = { sessionMs: 0, profileMs: 0 };
    const trace = crypto.randomUUID();
    const gate = await requireStudent(phases);
    const queryStart = performance.now();
    const { id } = await params;
    const item = gate.ok && validDictationId(id) ? await db.dictation.findFirst({
      where: { id, status: 'PUBLISHED' },
      select: { ...catalogFields, referenceTranscript: true },
    }) : null;
    const queryMs = performance.now() - queryStart;
    let response: Response;
    if (!gate.ok) response = gate.response;
    else if (!item) response = Response.json({ error: 'Dictation is unavailable.' }, { status: 404 });
    else {
      const { referenceTranscript: transcript, ...dictation } = item;
      response = Response.json({ transcript, dictation });
    }
    const total = performance.now() - started;
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Request-Id', trace);
    response.headers.set('Server-Timing', [
      `session;dur=${phases.sessionMs.toFixed(1)}`, `profile;dur=${phases.profileMs.toFixed(1)}`,
      `lookup;dur=${queryMs.toFixed(1)}`, dbAcquisitionTiming(acquisition), dbRoundTripTiming(acquisition), `handler;dur=${total.toFixed(1)}`,
    ].join(', '));
    if (total >= 500) console.info('Slow study request', { trace, ...phases, queryMs, total, acquisition });
    return response;
  });
}
