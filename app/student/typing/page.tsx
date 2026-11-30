import TypingClient from '@/components/typing/typing-client';
import { StudentHeader } from '@/components/student/student-header';
import { requireStudentPage } from '@/lib/student-session';
import { loadDictationPractice } from '@/lib/load-dictation-practice';
import { validDictationId } from '@/lib/dictation-catalog';

export default async function StudentTypingPage({ searchParams }: {
  searchParams: Promise<{ dictationId?: string; from?: string; mode?: string }>;
}) {
  const { profile } = await requireStudentPage();
  const { dictationId, from, mode: requestedMode } = await searchParams;
  const libraryHref = typeof from === 'string' && from.startsWith('/student/dictations?')
    ? '/student/dictations?' + new URLSearchParams(from.slice('/student/dictations?'.length))
    : undefined;
  const mode = requestedMode === 'custom' || requestedMode === 'free'
    ? requestedMode : requestedMode === 'dictation' || dictationId ? 'dictation' : 'free';
  const id = typeof dictationId === 'string' && validDictationId(dictationId) ? dictationId : undefined;
  const initialDictation = mode === 'dictation' && id
    ? await loadDictationPractice(id, profile.id)
    : null;

  return (
    <div className="min-w-0 space-y-4 pb-8 sm:space-y-5">
      <StudentHeader title="Typing" description="Practice with your own text, published dictations, or curated passages." />
      <TypingClient key={JSON.stringify([mode, id])} libraryHref={libraryHref}
        variant="student" initialMode={mode} initialDictationId={id} initialDictation={initialDictation} />
    </div>
  );
}
