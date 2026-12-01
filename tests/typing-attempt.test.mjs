import test from 'node:test';
import assert from 'node:assert/strict';
import { attemptReducer, initialAttempt } from '../lib/typing/attempt.ts';

const config = { mode: 'free', reference: 'Original passage', duration: 15, showReference: true };

test('an attempt pins its first-key configuration and excludes late input', () => {
  let attempt = attemptReducer(initialAttempt, { type: 'input', id: 0, typed: 'O', now: 25, config });
  attempt = attemptReducer(attempt, {
    type: 'input', id: 0, typed: 'Original', now: 100,
    config: { mode: 'custom', reference: 'Different passage', duration: 30, showReference: false },
  });
  attempt = attemptReducer(attempt, { type: 'input', id: 0, typed: 'Original late key', now: 15_050, config });
  assert.deepEqual(attempt, { phase: 'finished', id: 0, config, typed: 'Original', elapsedMs: 15_000 });
  assert.equal(attemptReducer(attempt, { type: 'finish', id: 0, now: 20_000 }), attempt);
});

test('restart invalidates old clock and input callbacks and pins the fresh dictation ticket', () => {
  const first = { mode: 'dictation', passageId: 'one', ticket: { submissionKey: 'old', practiceTicket: 'old' } };
  const started = attemptReducer(initialAttempt, { type: 'input', id: 0, typed: 'old draft', now: 50, config: first });
  const reset = attemptReducer(started, { type: 'reset', id: 0 });
  assert.deepEqual(reset, { phase: 'ready', id: 1 });
  assert.equal(attemptReducer(reset, { type: 'finish', id: 0, now: 500 }), reset);
  assert.equal(attemptReducer(reset, { type: 'input', id: 0, typed: 'stale', now: 500, config: first }), reset);
  const next = { ...first, ticket: { submissionKey: 'new', practiceTicket: 'new' } };
  const retry = attemptReducer(reset, { type: 'input', id: 1, typed: 'new draft', now: 600, config: next });
  assert.deepEqual(attemptReducer(retry, { type: 'finish', id: 1, now: 4650 }),
    { phase: 'finished', id: 1, config: next, typed: 'new draft', elapsedMs: 4050 });
});
