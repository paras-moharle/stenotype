import { db } from '@/lib/db';

export async function loadStudentDashboard(profileId: string) {
  const [dashboard] = await db.$queryRaw<{
    recentAttempts: { id: string; wpm: number; accuracy: number; createdAt: string; title: string }[];
    availableDictations: { id: string; title: string; category: string }[];
  }[]>`
    WITH recent AS (
      SELECT a.id, a.wpm, a.accuracy, a."createdAt", d.title
      FROM "TypingAttempt" a JOIN "Dictation" d ON d.id = a."dictationId"
      WHERE a."studentId" = ${profileId}
      ORDER BY a."createdAt" DESC, a.id DESC LIMIT 5
    ), available AS (
      SELECT id, title, category, "createdAt"
      FROM "Dictation" WHERE status = 'PUBLISHED'
      ORDER BY "createdAt" DESC, id DESC LIMIT 6
    )
    SELECT
      COALESCE(
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC, r.id DESC) FROM recent r),
        '[]'::jsonb
      ) AS "recentAttempts",
      COALESCE(
        (SELECT jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'category', d.category)
          ORDER BY d."createdAt" DESC, d.id DESC) FROM available d),
        '[]'::jsonb
      ) AS "availableDictations"
  `;
  return dashboard;
}
