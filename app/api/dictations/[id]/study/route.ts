import { dbAcquisitionTiming, dbRoundTripTiming, measureDbAcquisition } from '@/lib/db-timing';
import { requireUser, studentProfileAccessError } from '@/lib/api-guard';
import { db } from '@/lib/db';
import { validDictationId, type DictationMetadata } from '@/lib/dictation-catalog';

type StudyRow = { status: string; dictation: DictationMetadata | null; transcript: string | null };
const revision = process.env.VERCEL_GIT_COMMIT_SHA?.match(/^[0-9a-f]{7,40}$/i)?.[0].slice(0, 12);

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return measureDbAcquisition(async acquisition => {
    const started = performance.now();
    const trace = crypto.randomUUID();
    const gate = await requireUser();
    const lookupStart = performance.now();
    let response: Response;
    let lookupMs = 0;
    if (!gate.ok) response = gate.response;
    else {
      const { id } = await params;
      // Join only published text and only to an eligible student. A left
      // join preserves the distinct missing-profile and unavailable cases.
      const [row] = await db.$queryRaw<StudyRow[]>`
        SELECT p.status::text AS status, d."referenceTranscript" AS transcript,
          CASE WHEN d.id IS NOT NULL THEN jsonb_build_object(
            'id', d.id, 'title', d.title, 'category', d.category,
            'youtubeId', d."youtubeId", 'durationSeconds', d."durationSeconds"
          ) END AS dictation
        FROM "StudentProfile" p
        LEFT JOIN "Dictation" d ON d.id = ${validDictationId(id) ? id : null}
          AND p.status = 'ACTIVE' AND d.status = 'PUBLISHED'
        WHERE p."userId" = ${gate.userId}
      `;
      lookupMs = performance.now() - lookupStart;
      response = row?.status !== 'ACTIVE' ? studentProfileAccessError(row?.status)
        : row.dictation && row.transcript !== null
        ? Response.json({ transcript: row.transcript, dictation: row.dictation })
        : Response.json({ error: 'Dictation is unavailable.' }, { status: 404 });
    }
    const total = performance.now() - started;
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Request-Id', trace);
    if (revision) response.headers.set('X-Steno-Revision', revision);
    const sessionMs = lookupStart - started;
    response.headers.set('Server-Timing', [
      `session;dur=${sessionMs.toFixed(1)}`, `eligibility_lookup;dur=${lookupMs.toFixed(1)}`,
      dbAcquisitionTiming(acquisition), dbRoundTripTiming(acquisition), `handler;dur=${total.toFixed(1)}`,
    ].join(', '));
    if (total >= 500) console.info('Slow study request', { trace, revision, sessionMs, lookupMs, total, acquisition });
    return response;
  });
}
