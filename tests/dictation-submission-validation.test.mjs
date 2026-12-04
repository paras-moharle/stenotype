import assert from 'node:assert/strict';
import test from 'node:test';
import { align, dictationSubmissionProblem, scoreFromAlignment } from '../lib/typing/scoring.ts';

test('dictation submission checks the normalized minimum before any reference is needed', () => {
  assert.match(dictationSubmissionProblem(' \t ', 6000), /Nothing was typed/);
  assert.match(dictationSubmissionProblem('123456789', 3000), /at least 3 seconds and 10 characters/);
  assert.match(dictationSubmissionProblem('1234567890', 2999), /at least 3 seconds and 10 characters/);
  assert.equal(dictationSubmissionProblem(' \t1234567890  ', 3000), null);
});

test('dictation submission uses the unrounded 350 gross WPM boundary', () => {
  assert.equal(dictationSubmissionProblem('a'.repeat(87), 3000), null);
  assert.match(dictationSubmissionProblem('a'.repeat(88), 3000), /realistically possible/);
  assert.equal(dictationSubmissionProblem('a'.repeat(175), 6000), null);
});

test('dictation treats internal apostrophes and hyphens as word units', () => {
  const score = scoreFromAlignment(align("Don't re-enter, Alex.", 'Dont re-enter, Alex.', 2), 12_000);
  assert.deepEqual(score.words, { total: 3, correct: 2, incorrect: 1, missed: 0, extra: 0 });
  assert.deepEqual(score.punctuation, { total: 2, correct: 2, incorrect: 0, missed: 0, extra: 0 });
  assert.equal(score.accuracy, 80);
  assert.equal(score.completion, 95);
});
