import { db } from '@/lib/db';
import { dictationReferenceDigest, issuePracticeTicket } from '@/lib/dictation-practice-ticket';
import type { DictationMetadata } from '@/lib/dictation-catalog';
import { scoringEnvelope } from '@/lib/typing/scoring';

export async function loadDictationPractice(id: string, profileId: string) {
  const [dictation] = await db.$queryRaw<(DictationMetadata & {
    referenceTranscript: string; publishedAt: Date | null; issuedAt: Date;
  })[]>`
    SELECT id, title, category, "youtubeId", "durationSeconds", "referenceTranscript",
           "publishedAt", statement_timestamp() AS "issuedAt"
    FROM "Dictation" WHERE id = ${id} AND status = 'PUBLISHED'
  `;
  if (!dictation) return null;
  const { referenceTranscript, publishedAt, issuedAt, ...metadata } = dictation;
  const practice = issuePracticeTicket({
    profileId, passageId: id, digest: dictationReferenceDigest(referenceTranscript),
    youtubeId: metadata.youtubeId, publishedAt: publishedAt?.toISOString() ?? null,
  }, undefined, issuedAt.getTime());
  return { dictation: metadata, practice, envelope: scoringEnvelope(referenceTranscript) };
}
