import { authorizedAdminMutation, AdminSessionEnded } from '@/lib/admin/authorized-mutation';
import { timeAdminMutation } from '@/lib/admin/mutation-timing';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/admin/require-admin';
import { resultRevision } from '@/lib/admin/result-revision';
import { lockStudentAccount } from '@/lib/student-account-lock';
import { PRACTICE_TICKET_LIFETIME_MS } from '@/lib/dictation-practice-ticket';
import { validDictationId } from '@/lib/dictation-catalog';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin();
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (!validDictationId(id)) return new Response(null, { status: 404 });
  const result = await db.typingAttempt.findUnique({
    where: { id }, select: { id: true, createdAt: true, submissionKey: true },
  });
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!result) return new Response(null, { status: 404, headers });
  return Response.json({ revision: resultRevision(result) }, { headers });
}

async function deleteRoute(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin(request);
  if (!gate.ok) return gate.response;
  const { id } = await params;
  const revision = request.headers.get('if-match')?.match(/^"([a-f0-9]{64})"$/)?.[1];
  if (!validDictationId(id) || !revision) return Response.json({ error: 'A result revision is required.' }, { status: 400 });

  try {
    const outcome = await authorizedAdminMutation(gate, async tx => {
      const target = await tx.typingAttempt.findUnique({
        where: { id }, select: { student: { select: { userId: true } } },
      });
      if (!target) return 'absent';
      if (!await lockStudentAccount(tx, target.student.userId)) return 'absent';
      const current = await tx.typingAttempt.findUnique({
        where: { id }, select: { id: true, createdAt: true, submissionKey: true, studentId: true, dictationId: true },
      });
      if (!current) return 'absent';
      if (resultRevision(current) !== revision) return 'changed';

      // Submission also locks the account before taking a shared dictation lock.
      const parent = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Dictation" WHERE id = ${current.dictationId} FOR SHARE
      `;
      if (!parent.length) return 'absent';
      // Dictation purge can finish while we wait on the parent lock. Recheck
      // before writing a cutoff, and acquire it only for a result we deleted.
      if (!(await tx.typingAttempt.deleteMany({ where: { id } })).count) return 'absent';
      await tx.$executeRaw`
        INSERT INTO "ResultDeletionCutoff" ("studentId", "dictationId", "expiresAt")
        VALUES (${current.studentId}, ${current.dictationId},
          date_trunc('milliseconds', clock_timestamp()) + ${PRACTICE_TICKET_LIFETIME_MS} * interval '1 millisecond')
        ON CONFLICT ("studentId", "dictationId") DO UPDATE
        SET "expiresAt" = GREATEST("ResultDeletionCutoff"."expiresAt", EXCLUDED."expiresAt")
      `;
      return 'deleted';
    });
    if (outcome === 'changed') {
      return Response.json({ error: 'A newer result replaced this one. Refresh the list before confirming again.' }, { status: 409 });
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof AdminSessionEnded) throw error;
    return Response.json({ error: 'Deletion could not be confirmed. Check the result before trying again.' }, { status: 503 });
  }
}

export const DELETE = timeAdminMutation('result.delete', deleteRoute);
