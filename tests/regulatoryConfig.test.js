import test from 'node:test';
import assert from 'node:assert/strict';
import { BANK_RATE_SCHEDULE, getBankRate, getSection16Rate, SECTION_16_MULTIPLIER } from '../src/engine/regulatoryConfig.js';

test('Bank Rate is 6.25% from 4 December 2026 with an RBI source reference', () => {
  const r = getBankRate('2026-12-04');
  assert.equal(r.annualRate, 0.0625);
  assert.equal(r.verified, true);
  assert.equal(r.source.pressRelease, '2026-2027/1638');
  assert.match(r.source.url, /rbi\.org\.in/);
});

test('dates before the revision use the previous, unverified rate', () => {
  const r = getBankRate('2026-12-03');
  assert.equal(r.annualRate, 0.0575);
  assert.equal(r.verified, false);
});

test('Section 16 rate is exactly three times the Bank Rate in force', () => {
  assert.equal(SECTION_16_MULTIPLIER, 3);
  assert.equal(getSection16Rate('2026-12-19').annualRate, 0.1875);
  assert.equal(getSection16Rate('2026-06-01').annualRate, 0.0575 * 3);
});

test('missing or invalid as-of date falls back to the newest rate', () => {
  assert.equal(getBankRate(undefined).annualRate, 0.0625);
  assert.equal(getBankRate('not-a-date').annualRate, 0.0625);
});

test('a future rate can be added by prepending to a schedule', () => {
  const schedule = [
    { effectiveFrom: '2027-02-01', annualRate: 0.06, verified: true, source: {} },
    ...BANK_RATE_SCHEDULE,
  ];
  assert.equal(getBankRate('2027-02-01', schedule).annualRate, 0.06);
  assert.equal(getBankRate('2027-01-31', schedule).annualRate, 0.0625);
});

test('schedule is ordered newest first with a single open-ended oldest entry', () => {
  const dated = BANK_RATE_SCHEDULE.filter((e) => e.effectiveFrom !== null).map((e) => e.effectiveFrom);
  assert.deepEqual([...dated].sort().reverse(), dated);
  assert.equal(BANK_RATE_SCHEDULE.at(-1).effectiveFrom, null);
});
