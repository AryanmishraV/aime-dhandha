import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daysBetween, isBlank, parseIsoDate, taxYearLabel, taxYearStartYear, toIsoDate } from '../src/engine/dateUtils.js';

test('parseIsoDate accepts valid dates and rejects invalid ones', () => {
  assert.notEqual(parseIsoDate('2028-02-29'), null); // leap day
  for (const bad of ['2027-02-29', '2026-13-01', '2026-02-31', '26-01-01', '', null, undefined, 20260101]) {
    assert.equal(parseIsoDate(bad), null, String(bad));
  }
});

test('addDays crosses month, year and leap-day boundaries', () => {
  const add = (d, n) => toIsoDate(addDays(parseIsoDate(d), n));
  assert.equal(add('2026-03-01', 45), '2026-04-15');
  assert.equal(add('2027-12-31', 1), '2028-01-01');
  assert.equal(add('2028-02-28', 1), '2028-02-29');
  assert.equal(add('2028-02-28', 2), '2028-03-01');
  assert.equal(daysBetween(parseIsoDate('2026-01-01'), parseIsoDate('2026-12-31')), 364);
});

test('tax year runs 1 April to 31 March', () => {
  const y = (d) => taxYearLabel(taxYearStartYear(parseIsoDate(d)));
  assert.equal(y('2027-03-31'), '2026-27');
  assert.equal(y('2027-04-01'), '2027-28');
  assert.equal(y('2026-04-01'), '2026-27');
  assert.equal(y('2026-01-01'), '2025-26');
  assert.equal(taxYearLabel(2099), '2099-00');
});

test('leap-year rules: 2028 and 2000 are leap years, 2100 and 2027 are not', () => {
  assert.notEqual(parseIsoDate('2000-02-29'), null);
  assert.notEqual(parseIsoDate('2028-02-29'), null);
  assert.equal(parseIsoDate('2100-02-29'), null); // century year not divisible by 400
  assert.equal(parseIsoDate('2027-02-29'), null);
});

test('day counts across a leap February differ by exactly one day', () => {
  const span = (a, b) => daysBetween(parseIsoDate(a), parseIsoDate(b));
  assert.equal(span('2028-02-20', '2028-03-02'), 11);
  assert.equal(span('2027-02-20', '2027-03-02'), 10);
  assert.equal(span('2028-01-01', '2029-01-01'), 366);
  assert.equal(span('2027-01-01', '2028-01-01'), 365);
});

test('29 February belongs to the tax year that started the previous April', () => {
  assert.equal(taxYearLabel(taxYearStartYear(parseIsoDate('2028-02-29'))), '2027-28');
  assert.equal(taxYearLabel(taxYearStartYear(parseIsoDate('2028-03-31'))), '2027-28');
  assert.equal(taxYearLabel(taxYearStartYear(parseIsoDate('2028-04-01'))), '2028-29');
});

test('isBlank separates "not provided" from "provided but invalid"', () => {
  for (const blank of [undefined, null, '', '   ']) assert.equal(isBlank(blank), true, JSON.stringify(blank));
  for (const given of ['2026-01-01', 'garbage', 0, false]) assert.equal(isBlank(given), false, String(given));
});
