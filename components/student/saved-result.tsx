import { measureDbAcquisition } from '@/lib/db-timing';
import { WorkspaceLink } from '@/components/ui/workspace-link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { formatISTDateTime } from '@/lib/datetime';
import { requireStudentPage } from '@/lib/student-session';
import { StudentHeader } from '@/components/student/student-header';
import { HistoricalReview } from '@/components/typing/historical-review';

async function loadSavedResult({ id, dictationId }: { id: string; dictationId?: never } | { dictationId: string; id?: never }) {
  const trace = crypto.randomUUID();
  const started = performance.now();
  const attempt = await measureDbAcquisition(async acquisition => {
    const { profile, sessionMs, profileMs } = await requireStudentPage();
    const authorized = performance.now();
    const saved = await db.typingAttempt.findUnique({
      where: dictationId !== undefined ? { studentId_dictationId: { studentId: profile.id, dictationId } } : { id, studentId: profile.id },
      select: {
        typedText: true, scoreVersion: true, referenceSnapshot: true, reference: { select: { transcript: true } },
        rawWpm: true, wpm: true, accuracy: true, completion: true, createdAt: true,
        dictation: { select: { title: true } },
      },
    });
    const finished = performance.now();
    if (finished - started >= 500) console.info('Slow result read', {
      trace, sessionMs, profileMs, authorizationWaitMs: authorized - started, lookupMs: finished - authorized,
      totalMs: finished - started, acquisition,
    });
    return saved;
  });
  return { attempt, trace };
}

export async function SavedResult({ id, dictationId }: { id: string; dictationId?: never } | { dictationId: string; id?: never }) {
  const { attempt, trace } = await loadSavedResult(dictationId !== undefined ? { dictationId } : { id });
  if (!attempt) {
    if (dictationId === undefined) notFound();
    return <section><StudentHeader title="My result" description="You have no saved result for this dictation." />
      <WorkspaceLink href="/student/dictations" className="inline-flex items-center gap-1.5">Dictation library</WorkspaceLink></section>;
  }
  const reference = attempt.reference?.transcript ?? attempt.referenceSnapshot;

  return (
    <div className="space-y-6" data-result-request={trace}>
      <WorkspaceLink href="/student/results" className="shell-nav-link">All results</WorkspaceLink>
      <StudentHeader title={attempt.dictation?.title ?? 'Dictation result'} description={formatISTDateTime(attempt.createdAt)} />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Net WPM', attempt.wpm], ['Gross WPM', attempt.rawWpm ?? '—'],
          ['Attempted accuracy', `${attempt.accuracy}%`], ['Passage completion', `${attempt.completion}%`],
        ].map(([label, value]) => <div key={label} className="stat"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="stat-value mt-2">{value}</dd></div>)}
      </dl>
      {reference != null ? <HistoricalReview reference={reference} typed={attempt.typedText} scoreVersion={attempt.scoreVersion} trace={trace} /> : (
        <section className="panel space-y-3 p-5">
          <h2 className="text-h2 font-semibold">Saved transcription</h2>
          <p className="text-sm text-muted-foreground">The historical reference was unavailable for this attempt.</p>
          <p className="whitespace-pre-wrap wrap-break-word font-mono">{attempt.typedText}</p>
        </section>
      )}
    </div>
  );
}
