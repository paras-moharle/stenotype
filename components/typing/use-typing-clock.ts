import { useEffect, useState, type Dispatch } from 'react';
import { attemptDeadline, type Attempt, type AttemptAction } from '@/lib/typing/attempt';

export function useTypingClock(attempt: Attempt, dispatch: Dispatch<AttemptAction>) {
  const [sample, setSample] = useState<{ id: number; now: number }>();
  const id = attempt.id;
  const startedAt = attempt.phase === 'running' ? attempt.startedAt : null;
  const deadline = attempt.phase === 'running' ? attemptDeadline(attempt) : null;

  useEffect(() => {
    if (startedAt === null) return;
    const tick = () => {
      const now = performance.now();
      if (deadline !== null && now >= deadline) dispatch({ type: 'finish', id, now });
      else setSample({ id, now });
    };
    const timer = window.setInterval(tick, 250);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, startedAt, deadline, dispatch]);

  if (attempt.phase === 'finished') return attempt.elapsedMs;
  if (startedAt === null || sample?.id !== id) return 0;
  return Math.max(0, Math.round(sample.now - startedAt));
}
