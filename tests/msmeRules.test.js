import test from 'node:test';
import assert from 'node:assert/strict';
import { BUSINESS_TYPES, assessDeductionTiming, estimateSection16Interest, evaluateMsmeStatutoryRules } from '../src/engine/msmeRules.js';

const rules = (over = {}) =>
  evaluateMsmeStatutoryRules({
    orderDateIso: '2026-06-01',
    asOfDateIso: '2026-12-19',
    balanceDueAmount: 100000,
    ...over,
  });

// ---- Section 15 day-limit boundaries -------------------------------------------------------------

test('written agreement: 45 days is within the cap, 46 days is not', () => {
  const at45 = rules({ proposedCreditDays: 45 });
  assert.equal(at45.status, 'COMPLIANT');
  assert.equal(at45.statutoryLimitDays, 45);
  assert.equal(at45.overdueDays, 0);

  const at46 = rules({ proposedCreditDays: 46 });
  assert.equal(at46.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(at46.overdueDays, 1);
});

test('no written agreement: 15 days is within the cap, 16 days is not', () => {
  const at15 = rules({ hasWrittenAgreement: false, proposedCreditDays: 15 });
  assert.equal(at15.status, 'COMPLIANT');
  assert.equal(at15.statutoryLimitDays, 15);

  const at16 = rules({ hasWrittenAgreement: false, proposedCreditDays: 16 });
  assert.equal(at16.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(at16.overdueDays, 1);
});

test('without a written agreement 45 days exceeds the 15-day limit by 30 days', () => {
  const r = rules({ hasWrittenAgreement: false, proposedCreditDays: 45 });
  assert.equal(r.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(r.overdueDays, 30);
});

test('zero credit days is compliant', () => {
  assert.equal(rules({ proposedCreditDays: 0 }).status, 'COMPLIANT');
});

// ---- Eligibility ---------------------------------------------------------------------------------

test('wholesale distributors are commercial-risk only: no statutory cap or tax note', () => {
  const r = rules({ businessType: BUSINESS_TYPES.WHOLESALE_DISTRIBUTOR, proposedCreditDays: 90 });
  assert.equal(r.status, 'COMMERCIAL_ONLY');
  assert.equal(r.isProtected, false);
  assert.equal(r.taxImpactNote, null);
  assert.equal(r.estimatedInterestOnDelay, 0);
});

test('medium/unregistered suppliers or missing pre-contract Udyam get no statutory protection', () => {
  assert.equal(rules({ businessType: BUSINESS_TYPES.MEDIUM_OR_UNREGISTERED, proposedCreditDays: 90 }).status, 'ELIGIBILITY_UNVERIFIED');
  assert.equal(rules({ hasPreContractUdyam: false, proposedCreditDays: 90 }).status, 'ELIGIBILITY_UNVERIFIED');
});

// ---- Interest: 3x Bank Rate ----------------------------------------------------------------------

test('Section 16 interest uses 3 x the 6.25% Bank Rate = 18.75% p.a. after 4 Dec 2026', () => {
  const r = rules({ proposedCreditDays: 75 }); // 30 days overdue on 100,000
  assert.equal(r.interestAssumption.bankRate, 0.0625);
  assert.equal(r.interestAssumption.annualRate, 0.1875);
  assert.equal(r.estimatedInterestOnDelay, 1563); // 100000 * 0.1875/12 = 1562.5
  assert.match(r.taxImpactNote, /6\.25%/);
  assert.match(r.taxImpactNote, /18\.75%/);
});

test('interest for an earlier as-of date uses the earlier (unverified) rate', () => {
  const r = rules({ proposedCreditDays: 75, asOfDateIso: '2026-06-01' });
  assert.equal(r.interestAssumption.bankRate, 0.0575);
  assert.equal(r.interestAssumption.rateVerified, false);
  assert.equal(r.estimatedInterestOnDelay, 1438); // 100000 * 0.1725/12 = 1437.5
});

test('estimateSection16Interest compounds monthly and accrues simple interest on the odd days', () => {
  const rate = 0.1875;
  assert.equal(estimateSection16Interest(100000, 30, rate), 1563);
  assert.equal(estimateSection16Interest(100000, 60, rate), 3149); // 1.015625^2
  assert.equal(estimateSection16Interest(100000, 45, rate), 2356); // 1 month + half month simple
});

test('estimateSection16Interest returns 0 for non-positive or invalid inputs', () => {
  for (const [amt, days] of [[0, 30], [-5, 30], [1000, 0], [1000, -3], [NaN, 30], [1000, NaN], ['x', 10]]) {
    assert.equal(estimateSection16Interest(amt, days), 0, `${amt}/${days}`);
  }
});

// ---- Tax timing: proposed date vs actual payment date --------------------------------------------

const timing = (over) =>
  assessDeductionTiming({ acceptanceDateIso: '2027-02-15', statutoryLimitDays: 45, proposedCreditDays: 60, ...over });

test('statutory due date is acceptance + limit; 45th day is within, 46th is beyond', () => {
  const t = timing({ actualPaymentDateIso: '2027-04-01' }); // 2027-02-15 + 45 days
  assert.equal(t.statutoryDueDate, '2027-04-01');
  assert.equal(t.status, 'PAID_WITHIN_LIMIT');
  assert.equal(t.deferred, false);
  assert.equal(t.deductionTaxYear, '2026-27'); // paid in April but within the limit: accrual year kept

  const beyond = timing({ actualPaymentDateIso: '2027-04-02' });
  assert.equal(beyond.status, 'DEFERRED_TO_PAYMENT_YEAR');
  assert.equal(beyond.deferred, true);
  assert.equal(beyond.deductionTaxYear, '2027-28');
});

test('financial-year boundary: payment on 31 Mar vs 1 Apr when beyond the limit', () => {
  // Accepted 1 Jan 2027, 45-day limit ends 15 Feb 2027, so any later payment is beyond the limit.
  const base = { acceptanceDateIso: '2027-01-01' };
  const onMarch31 = timing({ ...base, actualPaymentDateIso: '2027-03-31' });
  assert.equal(onMarch31.status, 'PAID_LATE_SAME_TAX_YEAR');
  assert.equal(onMarch31.deductionTaxYear, '2026-27');
  assert.equal(onMarch31.deferred, false);

  const onApril1 = timing({ ...base, actualPaymentDateIso: '2027-04-01' });
  assert.equal(onApril1.status, 'DEFERRED_TO_PAYMENT_YEAR');
  assert.equal(onApril1.deductionTaxYear, '2027-28');
});

test('late payment inside the same tax year does not move the deduction year', () => {
  const t = timing({ acceptanceDateIso: '2026-06-01', actualPaymentDateIso: '2026-08-01' });
  assert.equal(t.status, 'PAID_LATE_SAME_TAX_YEAR');
  assert.equal(t.deductionTaxYear, '2026-27');
});

test('the proposed date alone never yields a deduction year: it is a conditional estimate', () => {
  const t = timing({}); // 60 days from 2027-02-15 lands on 2027-04-16, next tax year
  assert.equal(t.status, 'CONDITIONAL_ESTIMATE');
  assert.equal(t.isConditional, true);
  assert.equal(t.deductionTaxYear, null);
  assert.equal(t.deferred, null);
  assert.equal(t.scenario, 'WOULD_DEFER_IF_PAID_AS_PROPOSED');
  assert.match(t.note, /actual payment date not entered/i);
  assert.match(t.disclaimer, /Chartered Accountant/);
});

test('conditional estimate when the proposed term is within the limit', () => {
  const t = timing({ proposedCreditDays: 45 });
  assert.equal(t.status, 'CONDITIONAL_ESTIMATE');
  assert.equal(t.scenario, 'WITHIN_LIMIT_IF_PAID_AS_PROPOSED');
  assert.equal(t.deductionTaxYear, null);
});

test('conditional estimate when the proposed term is beyond the limit but stays in the same tax year', () => {
  const t = timing({ acceptanceDateIso: '2026-06-01', proposedCreditDays: 60 });
  assert.equal(t.scenario, 'BEYOND_LIMIT_SAME_YEAR_IF_PAID_AS_PROPOSED');
  assert.equal(t.deductionTaxYear, null);
  assert.match(t.note, /37\(3\) excludes clause \(g\)/);
});

test('invalid or impossible dates produce no deduction year', () => {
  assert.equal(timing({ acceptanceDateIso: 'nope' }).status, 'INVALID_DATE');
  assert.equal(timing({ acceptanceDateIso: '2027-02-31' }).deductionTaxYear, null);
  const before = timing({ actualPaymentDateIso: '2027-01-01' }); // before acceptance
  assert.equal(before.status, 'INVALID_DATE');
  assert.equal(before.deductionTaxYear, null);
  assert.equal(timing({ actualPaymentDateIso: '2027-99-99' }).status, 'INVALID_DATE');
});

test('provision label follows the Income-tax Act 2025 start date (1 April 2026)', () => {
  assert.match(timing({ acceptanceDateIso: '2026-04-01' }).provision, /Section 37\(2\)\(g\).*2025/);
  assert.match(timing({ acceptanceDateIso: '2026-03-31' }).provision, /43B\(h\).*1961/);
});

test('tax-year transition: acceptance on 31 Mar and 1 Apr fall in different accrual years', () => {
  assert.equal(timing({ acceptanceDateIso: '2027-03-31' }).accrualTaxYear, '2026-27');
  assert.equal(timing({ acceptanceDateIso: '2027-04-01' }).accrualTaxYear, '2027-28');
});

// ---- Integration with the rule evaluator ---------------------------------------------------------

test('exceeding the limit without an actual payment date shows a conditional tax note', () => {
  const r = rules({ orderDateIso: '2027-02-15', proposedCreditDays: 60 });
  assert.equal(r.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(r.taxTiming.status, 'CONDITIONAL_ESTIMATE');
  assert.equal(r.taxTiming.deductionTaxYear, null);
  assert.match(r.taxImpactNote, /Conditional estimate/);
});

test('an actual payment date drives the tax result and the interest days', () => {
  const r = rules({ orderDateIso: '2027-02-15', proposedCreditDays: 60, actualPaymentDateIso: '2027-05-01' });
  assert.equal(r.taxTiming.status, 'DEFERRED_TO_PAYMENT_YEAR');
  assert.equal(r.taxTiming.deductionTaxYear, '2027-28');
  assert.equal(r.overdueDays, 30); // 2027-04-01 due, paid 2027-05-01
  assert.doesNotMatch(r.taxImpactNote, /Conditional estimate/);
});

test('compliant terms but late actual payment is reported as exceeding the limit', () => {
  const r = rules({ orderDateIso: '2026-06-01', proposedCreditDays: 30, actualPaymentDateIso: '2026-08-01' });
  assert.equal(r.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(r.overdueDays, 16); // due 2026-07-16
});

test('invalid order date does not throw and yields no tax-year claim', () => {
  const r = rules({ orderDateIso: 'garbage', proposedCreditDays: 60 });
  assert.equal(r.taxTiming.status, 'INVALID_DATE');
  assert.equal(r.taxTiming.deductionTaxYear, null);
});

test('non-numeric credit days are treated as 0 rather than producing NaN', () => {
  const r = rules({ proposedCreditDays: 'abc' });
  assert.equal(r.status, 'COMPLIANT');
  assert.ok(Number.isFinite(r.estimatedInterestOnDelay));
});
