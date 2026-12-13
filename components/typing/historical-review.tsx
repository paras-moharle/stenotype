'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { DictationReview } from './dictation-review';
import { DICTATION_SCORE_VERSION } from '@/lib/typing/scoring';
import { referenceReview } from '@/lib/typing/reference-review';
import { useTypingAlignment } from './use-typing-alignment';

export function HistoricalReview({ reference, typed, scoreVersion, trace }: {
  reference: string;
  typed: string;
  scoreVersion: number | null;
  trace?: string;
}) {
  // Null predates version recording and was scored by the original scorer.
  const version = scoreVersion === 2 || scoreVersion === DICTATION_SCORE_VERSION ? scoreVersion : 1;
  const supported = scoreVersion === null || scoreVersion === 1 || scoreVersion === 2 || scoreVersion === DICTATION_SCORE_VERSION;
  const { alignment, pending, error, retry } = useTypingAlignment(reference, typed, supported, true, 0, version);
  useEffect(() => {
    if (!trace || pending) return;
    performance.clearMarks('stenotype:result-ready');
    performance.mark('stenotype:result-ready', { detail: { trace, comparison: Boolean(alignment) } });
  }, [trace, pending, alignment]);
  return (
    <section className="space-y-4">
      <h2 className="text-h2 font-semibold">Transcription review</h2>
      {pending ? <p role="status">Preparing the comparison…</p> : alignment ? <DictationReview alignment={alignment} review={referenceReview(alignment, false)} reference={reference} typed={typed} /> : (
        <div className="panel p-5">
          <p role="status">{supported ? 'The comparison is unavailable. Your saved transcription is shown below.' : 'This scoring version cannot be displayed. Your saved transcription is shown below.'}</p>
          <p className="mt-3 whitespace-pre-wrap wrap-break-word font-mono">{typed}</p>
          {error === 'worker' && <Button type="button" variant="outline" className="mt-3" onClick={retry}>Retry comparison</Button>}
        </div>
      )}
      {!alignment && <details className="panel p-4">
        <summary className="cursor-pointer font-medium">Official reference used for this attempt</summary>
        <p className="mt-4 whitespace-pre-wrap wrap-break-word font-mono">{reference}</p>
      </details>}
    </section>
  );
}
