import { Fragment } from 'react';
import { tokenizeScored, type AlignmentResult } from '@/lib/typing/scoring';
import type { referenceReview } from '@/lib/typing/reference-review';
import { MistakeTable } from './reference-review';

export function DictationReview({ alignment, review, typed, reference }: {
  alignment: AlignmentResult;
  review: ReturnType<typeof referenceReview>;
  typed: string;
  reference: string;
}) {
  const tokens = tokenizeScored(typed);
  const parts = alignment.tokenOps.flatMap(op => {
    if (op.type === 'delete') return [];
    const token = tokens[op.typedIndex];
    const previous = tokens[op.typedIndex - 1];
    return [{
      ...token,
      separator: typed.slice(previous?.end ?? 0, token.start),
      className: op.type === 'equal' ? 'text-typing-correct'
        : op.type === 'substitute' ? 'text-typing-incorrect typing-wrong' : 'text-typing-incorrect line-through',
    }];
  });

  return (
    <div className="rounded-2xl border border-border bg-background/70">
      <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">What you typed</h3>
      <div role="region" aria-label="Passage coloured by result" tabIndex={0}
        className="max-h-[min(26rem,55dvh)] overflow-y-auto whitespace-pre-wrap wrap-break-word px-4 py-3 font-mono text-sm leading-relaxed sm:text-base">
        {parts.map(part => <Fragment key={part.start}>
          {part.separator}<span className={part.className}>{part.text}</span>
        </Fragment>)}{typed.slice(parts.at(-1)?.end ?? 0)}
      </div>
      <MistakeTable items={review.attempted} />
      <details className="border-t border-border px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">
          Original transcript{review.remainingItems > 0 && ` · ${review.remainingItems} items not reached`}
        </summary>
        <p className="mt-3 whitespace-pre-wrap wrap-break-word font-mono leading-relaxed text-muted-foreground">{reference}</p>
      </details>
    </div>
  );
}
