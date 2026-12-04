import { useEffect, useMemo, useRef, useState } from 'react';
import { align, type AlignmentResult, type ScoreVersion } from '@/lib/typing/scoring';

type Input = { reference: string; typed: string; attemptId: number; version: ScoreVersion };
type Answer = { alignment?: AlignmentResult; error?: 'budget' | 'worker' };

function compute(input: Input): Answer {
  try {
    return { alignment: align(input.reference, input.typed, input.version) };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { error: 'budget' };
  }
}

export function useTypingAlignment(reference: string, typed: string, enabled: boolean, finished: boolean, attemptId = 0, version: ScoreVersion = 1) {
  const input = useMemo(() => enabled && reference ? { reference, typed, attemptId, version } : null, [enabled, reference, typed, attemptId, version]);
  const offload = Boolean(input && reference.length * typed.length > 300_000);
  const immediate = useMemo(() => input && !offload ? compute(input) : undefined, [input, offload]);
  const [answer, setAnswer] = useState<{ input: Input; answer: Answer }>();
  const [failedAttempt, setFailedAttempt] = useState<number>();
  const unavailable = failedAttempt === attemptId;
  const [generation, setGeneration] = useState(0);
  const enqueue = useRef<((input: Input | null) => void) | null>(null);

  useEffect(() => {
    if (!offload || unavailable) return;
    let worker: Worker;
    try {
      worker = new Worker(new URL('./alignment.worker.ts', import.meta.url));
    } catch {
      const timer = setTimeout(() => setFailedAttempt(attemptId), 0);
      return () => clearTimeout(timer);
    }

    let disposed = false;
    let active: { id: number; input: Input } | null = null;
    let latest: Input | null = null;
    let id = 0;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const fail = () => {
      if (disposed) return;
      clearTimeout(watchdog);
      setFailedAttempt(attemptId);
    };
    const pump = () => {
      if (disposed || active || !latest) return;
      active = { id: ++id, input: latest };
      latest = null;
      try {
        worker.postMessage({ id: active.id, ...active.input });
        // The bounded aligner completes far faster on supported input.
        // The watchdog handles a worker which never settles its message.
        watchdog = setTimeout(fail, 5_000);
      } catch {
        fail();
      }
    };
    enqueue.current = (input) => {
      latest = input;
      pump();
    };
    worker.onmessage = ({ data }: MessageEvent<Answer & { id: number }>) => {
      if (disposed || !active || active.id !== data.id) return;
      clearTimeout(watchdog);
      setAnswer({ input: active.input, answer: data });
      active = null;
      pump();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    return () => {
      disposed = true;
      enqueue.current = null;
      clearTimeout(watchdog);
      worker.terminate();
    };
  }, [generation, offload, unavailable, attemptId]);

  useEffect(() => {
    if (offload && input && !unavailable) enqueue.current?.(input);
  }, [generation, input, offload, unavailable]);

  const exact = immediate ?? (answer?.input === input ? answer?.answer : undefined);
  const previous = !finished && offload && answer?.input.attemptId === attemptId && answer.input.reference === reference && answer.input.version === version &&
    Math.abs(answer.input.typed.length - typed.length) <= 64
    ? answer?.answer.alignment
    : undefined;
  return {
    alignment: exact?.alignment ?? previous ?? null,
    pending: Boolean(input && offload && !exact && !unavailable),
    error: exact?.error ?? (offload && unavailable ? 'worker' : undefined),
    retry: () => {
      setFailedAttempt(undefined);
      setGeneration(value => value + 1);
    },
  };
}
