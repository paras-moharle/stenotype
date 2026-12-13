import assert from 'node:assert/strict';
import test from 'node:test';
import { align, DICTATION_SCORE_VERSION, scoreFromAlignment, splitMissedNotReached } from '../lib/typing/scoring.ts';
import { attemptSnapshot } from '../lib/typing/attempt-snapshot.ts';

// Keep the historical V2 expectations frozen.
const evaluate = (reference, typed, elapsed = 12_000) => {
  const alignment = align(reference, typed, 2);
  return { alignment, score: scoreFromAlignment(alignment, elapsed), changes: splitMissedNotReached(alignment) };
};
const matches = alignment => alignment.tokenOps.filter(op => op.type === 'equal')
  .map(op => [op.refIndex, op.typedIndex]);
const summarize = rows => rows.map(row => [row.index, row.expected, row.actual]);

test('a short unrelated transcription cannot pick up a nearly identical distant suffix', () => {
  const reference = 'Against the judgment of trial court, Civil Appeal no. 23/2013 was preferred. ' +
    'The court had considered all of the evidence before it. '.repeat(42) +
    'The live version of the website is so bad.';
  const typed = 'The live version of the website is so bad';
  const legacy = align(reference, typed);
  assert.equal(legacy.words.correct, 9);
  assert.equal(legacy.words.missed, 433);
  const { alignment, changes, score } = evaluate(reference, typed);
  assert.deepEqual(matches(alignment), [[3, 3]]);
  assert.deepEqual(summarize(changes.wrong), [
    [0, 'Against', 'The'], [1, 'the', 'live'], [2, 'judgment', 'version'],
    [4, 'trial', 'the'], [5, 'court', 'website'], [7, 'Civil', 'is'],
    [8, 'Appeal', 'so'], [9, 'no', 'bad'],
  ]);
  assert.deepEqual(summarize(changes.missed), [[6, ',', null]]);
  assert.deepEqual(score.words, { total: 442, correct: 1, incorrect: 8, missed: 0, extra: 0 });
  assert.deepEqual(score.punctuation, { total: 47, correct: 0, incorrect: 0, missed: 1, extra: 0 });
  assert.equal(changes.notReached.length, 479);
  assert.equal(changes.notReached[0].index, 10);
  assert.equal(score.accuracy, 10);
  assert.equal(score.completion, 1);
  assert.equal(attemptSnapshot(score).wordsMissed, 0);
});

test('unrelated words are substitutions at the opening even if those words recur at the end', () => {
  const { alignment, score, changes } = evaluate('First opening ends here. After many distinct markers, wrong repeated', 'wrong repeated');
  assert.deepEqual(matches(alignment), []);
  assert.deepEqual(summarize(changes.wrong), [[0, 'First', 'wrong'], [1, 'opening', 'repeated']]);
  assert.equal(changes.notReached.length, 10);
  assert.equal(changes.notReached[0].index, 2);
  assert.equal(score.accuracy, 0);
  assert.equal(score.netWpm, 0);
});

test('short exact prefixes exclude the untouched reference from accuracy and do not imply completion', () => {
  const reference = 'Start here. ' + 'Keep repeating this. '.repeat(100);
  const short = evaluate(reference, 'Start');
  assert.deepEqual(matches(short.alignment), [[0, 0]]);
  assert.equal(short.score.accuracy, 100);
  assert.equal(short.score.completion, 0);
  assert.equal(short.score.scored, false);
  assert.equal(short.score.netWpm, 0);
  const longer = evaluate(reference, 'Start here.');
  assert.deepEqual(matches(longer.alignment), [[0, 0], [1, 1], [2, 2]]);
  assert.equal(longer.score.accuracy, 100);
  assert.equal(longer.score.completion, 0);
  assert.equal(longer.score.netWpm, 11);
  assert.equal(longer.changes.notReached.length, 400);
  assert.equal(longer.score.items.missed, 0);
});

test('a genuine omission between anchors is charged once and a trailing word stays untouched', () => {
  const { alignment, score, changes } = evaluate('One two three four five six seven', 'One two four five six');
  assert.deepEqual(matches(alignment), [[0, 0], [1, 1], [3, 2], [4, 3], [5, 4]]);
  assert.deepEqual(summarize(changes.missed), [[2, 'three', null]]);
  assert.deepEqual(summarize(changes.notReached), [[6, 'seven', null]]);
  assert.equal(score.items.missed, 1);
  assert.equal(score.accuracy, 83);
  assert.equal(score.completion, 63);
});

test('extras retain position and cannot cover a missing punctuation token', () => {
  const extra = evaluate('One two three four five', 'One two wow three four five!');
  assert.deepEqual(summarize(extra.changes.extra), [[2, null, 'wow'], [5, null, '!']]);
  assert.equal(extra.score.words.extra, 1);
  assert.equal(extra.score.punctuation.extra, 1);
  assert.equal(extra.score.completion, 100);
  const omitted = evaluate('Do this now.', 'Do this now extra');
  assert.deepEqual(summarize(omitted.changes.missed), [[3, '.', null]]);
  assert.deepEqual(summarize(omitted.changes.extra), [[3, null, 'extra']]);
  assert.equal(omitted.score.accuracy, 60);
  assert.equal(omitted.score.completion, 91);
});

test('a local omission is still found with a single following anchor and extra punctuation', () => {
  const short = evaluate('Alpha beta delta', 'Alpha delta');
  assert.deepEqual(matches(short.alignment), [[0, 0], [2, 1]]);
  assert.deepEqual(summarize(short.changes.missed), [[1, 'beta', null]]);
  assert.equal(short.changes.notReached.length, 0);

  const punct = evaluate('Alpha beta delta', 'Alpha ! delta');
  assert.deepEqual(matches(punct.alignment), [[0, 0], [2, 2]]);
  assert.deepEqual(summarize(punct.changes.missed), [[1, 'beta', null]]);
  assert.deepEqual(summarize(punct.changes.extra), [[2, null, '!']]);
  assert.equal(punct.score.words.incorrect, 0);
  assert.equal(punct.score.punctuation.extra, 1);
  assert.equal(punct.changes.notReached.length, 0);
});

test('repeated phrases retain their first valid position', () => {
  const { alignment, changes } = evaluate('Go now then go now and finish', 'Go now go now and finish');
  assert.deepEqual(matches(alignment), [[0, 0], [1, 1], [3, 2], [4, 3], [5, 4], [6, 5]]);
  assert.deepEqual(summarize(changes.missed), [[2, 'then', null]]);
  assert.equal(changes.notReached.length, 0);
});

test('perfect long dictation covers every token and character; a local wrong word remains local', () => {
  const reference = Array.from({ length: 150 }, (_, i) => `Statement ${i + 1} supports the appeal.`).join(' ');
  const perfect = evaluate(reference, reference, 240_000);
  assert.equal(perfect.score.accuracy, 100);
  assert.equal(perfect.score.completion, 100);
  assert.equal(perfect.alignment.matches, reference.length);
  assert.equal(perfect.score.words.correct, 750);
  assert.equal(perfect.score.punctuation.correct, 150);
  const wrong = evaluate(reference, reference.replace('Statement 120 supports the appeal.', 'Statement 120 contests the appeal.'), 240_000);
  assert.equal(wrong.score.words.correct, 749);
  assert.equal(wrong.score.words.incorrect, 1);
  assert.deepEqual(summarize(wrong.changes.wrong), [[716, 'supports', 'contests']]);
  assert.equal(wrong.changes.notReached.length, 0);
});

test('V3 separates reached position, correctness and credited speed', () => {
  const ref = 'The court reviewed the evidence and issued a final judgment today.';
  const score = typed => scoreFromAlignment(align(ref, typed, DICTATION_SCORE_VERSION), 30_000);
  assert.equal(DICTATION_SCORE_VERSION, 3);
  assert.equal(score(ref).netWpm, 26);
  for (const length of [1, 2, 5, 12, 40, 100, 250]) {
    const extra = score(ref + ' ' + 'x'.repeat(length));
    assert.equal(extra.netWpm, 26);
    assert.equal(extra.accuracy, 92);
    const wrong = score(ref.replace('reviewed', 'x'.repeat(length)));
    assert.equal(wrong.netWpm, 22);
    assert.equal(wrong.completion, 100);
    assert.equal(wrong.accuracy, 91);
    assert.ok(wrong.rawWpm >= wrong.netWpm);
  }
  assert.equal(score(ref.slice(0, -1)).completion, 100);
  assert.equal(score(ref.slice(0, -1)).accuracy, 91);
  assert.equal(score('The court reviewed').completion, 27);
  assert.equal(score('The court reviewed').accuracy, 100);
  assert.equal(score(ref.replace('reviewed ', '')).words.missed, 1);
  assert.equal(score(ref.replace('reviewed ', '')).completion, 100);
  assert.equal(score(ref.replaceAll(' ', '   ')).netWpm, 26);
  assert.equal(score('completely unrelated words').netWpm, 0);
});

test('V3 separates attempted items from passage progression and resists padding', () => {
  const sentence = "We've cross-checked every entry, twice.";
  const ref = Array(40).fill(sentence).join(' ');
  for (let n = 1; n <= 40; n++) {
    const text = Array(n).fill(sentence).join(' ');
    const exact = scoreFromAlignment(align(ref, text, 3), 60_000);
    assert.equal(exact.netWpm, Math.round(text.length / 5));
    assert.equal(exact.accuracy, 100);
    assert.equal(exact.attemptedCoverage, Math.floor(100 * n / 40));
    assert.equal(exact.completion, Math.min(100, Math.floor(100 * n * 7 / 279)));
    const typo = scoreFromAlignment(align(ref, text.replace('every', 'x'.repeat(n * 3)), 3), 60_000);
    assert.equal(typo.netWpm, Math.round((text.length - 7) / 5));
    assert.equal(typo.words.incorrect, 1);
    assert.equal(typo.completion, exact.completion);
    assert.equal(typo.attemptedCoverage, exact.attemptedCoverage);
  }
  const omitted = scoreFromAlignment(align(sentence, sentence.replace('every ', ''), 3), 60_000);
  assert.equal(omitted.attemptedCoverage, 85);
  assert.equal(omitted.completion, 100);
  assert.equal(omitted.accuracy, 85);
});
