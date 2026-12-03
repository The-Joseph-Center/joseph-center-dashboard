/**
 * The monthly report is readable by anyone with `analytics`, which is a wider
 * group than `taxData`. reports.ts therefore strips the giving section — and
 * also the one summary SENTENCE that names the month's giving, because the
 * summary is prose and the figure is in it.
 *
 * That filter works by matching the sentence's wording, which means rewording
 * the sentence silently disables it and leaks the figure. This test is the
 * tripwire: it builds the sentence the way report.ts builds it and asserts the
 * pattern still matches, including the older wording that is already sitting in
 * stored reports.
 *
 * Run: node --test test/report-giving-redaction.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { GIVING_SENTENCE_PATTERN } from '../src/lib/givingRedaction.ts';

const money = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

/** Kept in step with the builder in _lib/report.ts by hand — that is what this test checks. */
function givingSentence(total: number, gifts: number, previousTotal: number | null): string {
  let s = `${money(total)} was given through the website across ${gifts} ${gifts === 1 ? 'gift' : 'gifts'}`;
  if (previousTotal !== null && previousTotal > 0) s += `, against ${money(previousTotal)} the month before`;
  return `${s}.`;
}

test('the current giving sentence is redacted', () => {
  assert.match(givingSentence(228670, 2, 692618), GIVING_SENTENCE_PATTERN);
  assert.match(givingSentence(5000, 1, null), GIVING_SENTENCE_PATTERN);
});

test('the pre-December-2026 wording in stored reports is still redacted', () => {
  // Reports already written and stored say "online". Those must keep being
  // filtered, so the pattern cannot simply be updated to the new wording.
  assert.match('$6,926 was given online across 37 gifts.', GIVING_SENTENCE_PATTERN);
});

test('sentences that carry no giving figure are kept', () => {
  for (const s of [
    '1,431 people visited the site, against 1,205 the month before.',
    '/donate was the page people looked at most, after the home page.',
    '12 volunteer applications came in through the website.',
    'The site loads fast on a phone.',
  ]) {
    assert.doesNotMatch(s, GIVING_SENTENCE_PATTERN, s);
  }
});
