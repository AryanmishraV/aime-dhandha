import test from 'node:test';
import assert from 'node:assert/strict';
import { getHeroFacts } from '../src/ui/heroFacts.js';
import { getSection16Rate, BANK_RATE_SCHEDULE } from '../src/engine/regulatoryConfig.js';

test('hero shows the same Section 16 rate the engine uses', () => {
  const facts = getHeroFacts('2026-12-19');
  const s16 = getSection16Rate('2026-12-19');
  assert.equal(facts.faces.length, 4);
  assert.match(facts.faces[2].big, new RegExp(`^${Number((s16.annualRate * 100).toFixed(2))}%$`));
  assert.equal(facts.rateVerified, s16.verified);
});

test('hero rate follows the dated schedule', () => {
  const older = getHeroFacts('2026-01-01'); // before the newest entry took effect
  const oldRate = BANK_RATE_SCHEDULE.at(-1).annualRate * 3;
  assert.match(older.faces[2].big, new RegExp(`^${Number((oldRate * 100).toFixed(2))}%$`));
});

test('hero states the statutory payment periods', () => {
  const [a, b] = getHeroFacts('2026-12-19').faces;
  assert.equal(a.big, '45 days');
  assert.equal(b.big, '15 days');
});
