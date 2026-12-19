import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUSINESS_TYPES,
  BUYER_OBJECTION,
  ACCEPTANCE_BASIS,
  assessDeductionTiming,
  estimateSection16Interest,
  evaluateMsmeStatutoryRules,
  resolveAcceptanceDate,
} from '../src/engine/msmeRules.js';

// Default fixture: goods delivered 2026-06-01 with no written objection, so deemed acceptance is 2026-06-01.
// (The order and invoice dates are deliberately NOT what starts the Section 15 clock.)
const rules = (over = {}) =>
  evaluateMsmeStatutoryRules({
    deliveryDateIso: '2026-06-01',
    buyerObjection: BUYER_OBJECTION.NONE,
    asOfDateIso: '2026-12-19',
    balanceDueAmount: 100000,
    ...over,
  });

const issueKeys = (r) => r.issues.map((i) => `${i.field}:${i.reason}`);

// ---- Section 15 day-limit boundaries -------------------------------------------------------------

test('written agreement: the agreed period applies up to the 45-day ceiling', () => {
  for (const days of [15, 30, 44, 45]) {
    const r = rules({ proposedCreditDays: days });
    assert.equal(r.status, 'COMPLIANT', `${days} days`);
    assert.equal(r.statutoryLimitDays, days, `${days} day agreed period`);
    assert.equal(r.overdueDays, 0, `${days} days`);
  }

  const at46 = rules({ proposedCreditDays: 46 });
  assert.equal(at46.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(at46.statutoryLimitDays, 45);
  assert.equal(at46.overdueDays, 1);
});

test('actual payment is late after a shorter written-agreement term', () => {
  const r = rules({ proposedCreditDays: 30, actualPaymentDateIso: '2026-07-05' });
  assert.equal(r.statutoryLimitDays, 30);
  assert.equal(r.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(r.overdueDays, 4);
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

// Expected values below were computed independently with exact decimal arithmetic
// (principal x (1 + rate/12)^wholeMonths x (1 + rate/12 x remainderDays/30)), not with the engine's code.
test('monthly-rest compounding matches independently computed figures', () => {
  const rate = 0.1875;
  const expected = [
    [29, 1510], // no whole month yet: simple on the odd days only
    [30, 1563], // exactly one rest
    [31, 1615], // one rest + 1 day
    [45, 2356],
    [60, 3149], // two rests
    [90, 4761], // three rests
    [180, 9749], // six rests
    [365, 20762], // twelve rests + 5 days
  ];
  for (const [days, want] of expected) {
    assert.equal(estimateSection16Interest(100000, days, rate), want, `${days} days`);
  }
  assert.equal(estimateSection16Interest(500000, 90, rate), 23806);
  assert.equal(estimateSection16Interest(250000, 120, 0.1725), 14688);
});

test('interest is COMPOUND, not simple: the second month earns interest on the first month', () => {
  const rate = 0.1875;
  const oneMonth = estimateSection16Interest(100000, 30, rate); // 1562.5 -> 1563
  const twoMonths = estimateSection16Interest(100000, 60, rate); // 3149.41 -> 3149
  assert.ok(twoMonths > 2 * 1562.5, 'two rests must exceed two months of simple interest (3125)');
  assert.ok(twoMonths - 2 * 1562.5 > 20, 'the gap is interest on interest (about 24.41)');
  assert.ok(oneMonth > 0);
  // After a year, annual compounding with monthly rests clearly beats the nominal 18.75% simple figure.
  assert.ok(estimateSection16Interest(100000, 360, rate) > 100000 * rate);
});

test('the multiplier is three times the Bank Rate, not one times', () => {
  // 1x Bank Rate (6.25%) for one month would be 521; the engine must use 3x (18.75%) = 1563.
  assert.equal(estimateSection16Interest(100000, 30, 0.0625), 521);
  assert.equal(rules({ proposedCreditDays: 75 }).estimatedInterestOnDelay, 1563);
});

test('interest never decreases as the delay grows and never produces NaN', () => {
  let previous = 0;
  for (let days = 1; days <= 400; days++) {
    const v = estimateSection16Interest(100000, days, 0.1875);
    assert.ok(Number.isFinite(v));
    assert.ok(v >= previous, `day ${days}`);
    previous = v;
  }
});

// ---- Acceptance / deemed acceptance (MSMED Act Sections 2(b) and 15) ------------------------------

test('no written objection: deemed acceptance is the day of actual delivery', () => {
  const a = resolveAcceptanceDate({ deliveryDateIso: '2026-06-01', buyerObjection: BUYER_OBJECTION.NONE });
  assert.equal(a.status, 'CONFIRMED');
  assert.equal(a.dateIso, '2026-06-01');
  assert.equal(a.basis, ACCEPTANCE_BASIS.DEEMED_FROM_DELIVERY);
  assert.equal(a.confirmed, true);
});

test('written objection: acceptance is the day the objection was removed, not the delivery day', () => {
  const a = resolveAcceptanceDate({
    deliveryDateIso: '2026-06-01',
    buyerObjection: BUYER_OBJECTION.RAISED,
    objectionRemovedDateIso: '2026-06-16',
  });
  assert.equal(a.status, 'CONFIRMED');
  assert.equal(a.dateIso, '2026-06-16');
  assert.equal(a.basis, ACCEPTANCE_BASIS.OBJECTION_REMOVED);

  const r = rules({ buyerObjection: BUYER_OBJECTION.RAISED, objectionRemovedDateIso: '2026-06-16', proposedCreditDays: 45 });
  assert.equal(r.taxTiming.statutoryDueDate, '2026-07-31'); // 2026-06-16 + 45, not 2026-07-16
});

test('written objection not yet removed: acceptance has not happened, so no due date at all', () => {
  const a = resolveAcceptanceDate({ deliveryDateIso: '2026-06-01', buyerObjection: BUYER_OBJECTION.RAISED });
  assert.equal(a.status, 'PENDING_OBJECTION');
  assert.equal(a.dateIso, null);

  const r = rules({ buyerObjection: BUYER_OBJECTION.RAISED, proposedCreditDays: 60 });
  assert.equal(r.taxTiming.status, 'ACCEPTANCE_PENDING');
  assert.equal(r.taxTiming.statutoryDueDate, null);
  assert.equal(r.taxTiming.deductionTaxYear, null);
});

test('delivery date without a confirmed objection status is only PROVISIONAL', () => {
  for (const objection of [undefined, null, '', 'unknown', 'maybe']) {
    const a = resolveAcceptanceDate({ deliveryDateIso: '2026-06-01', buyerObjection: objection });
    assert.equal(a.status, 'PROVISIONAL', String(objection));
    assert.equal(a.confirmed, false);
    assert.equal(a.dateIso, '2026-06-01');
    assert.match(a.note, /not confirmed/i);
  }
});

test('an explicitly entered acceptance date is used as given', () => {
  const a = resolveAcceptanceDate({ deliveryDateIso: '2026-06-01', acceptanceDateIso: '2026-06-10' });
  assert.equal(a.status, 'CONFIRMED');
  assert.equal(a.dateIso, '2026-06-10');
  assert.equal(a.basis, ACCEPTANCE_BASIS.RECORDED);
});

test('order and invoice dates alone never become the acceptance date', () => {
  const a = resolveAcceptanceDate({ orderDateIso: '2026-05-20', invoiceDateIso: '2026-06-02' });
  assert.equal(a.status, 'MISSING');
  assert.equal(a.dateIso, null);
  assert.match(a.note, /order date and the invoice date do not start the Section 15 clock/i);

  const r = rules({
    deliveryDateIso: undefined,
    buyerObjection: undefined,
    orderDateIso: '2026-05-20',
    invoiceDateIso: '2026-06-02',
    proposedCreditDays: 60,
    actualPaymentDateIso: '2026-09-30',
  });
  assert.equal(r.acceptance.status, 'MISSING');
  assert.equal(r.taxTiming.status, 'ACCEPTANCE_DATE_MISSING');
  assert.equal(r.taxTiming.statutoryDueDate, null);
  assert.equal(r.taxTiming.deductionTaxYear, null);
  assert.equal(r.taxTiming.deferred, null);
});

test('changing the order date or the invoice date does not move the statutory due date', () => {
  const due = (over) => rules({ proposedCreditDays: 60, ...over }).taxTiming.statutoryDueDate;
  const reference = due({});
  assert.equal(reference, '2026-07-16');
  assert.equal(due({ orderDateIso: '2026-01-05' }), reference);
  assert.equal(due({ orderDateIso: '2026-05-31', invoiceDateIso: '2026-06-01' }), reference);
  assert.equal(due({ invoiceDateIso: '2026-09-09' }), reference);
});

test('without a written agreement the 15-day appointed-day period runs from acceptance', () => {
  const r = rules({ hasWrittenAgreement: false, proposedCreditDays: 30 });
  assert.equal(r.statutoryLimitDays, 15);
  assert.equal(r.taxTiming.statutoryDueDate, '2026-06-16');
});

test('missing acceptance still runs the day-count check but invents no dates', () => {
  const r = rules({ deliveryDateIso: undefined, buyerObjection: undefined, proposedCreditDays: 60 });
  assert.equal(r.status, 'EXCEEDS_STATUTORY_LIMIT'); // 60 > 45 whatever the acceptance date is
  assert.equal(r.overdueDays, 15);
  assert.equal(r.interestAssumption.overdueBasis, 'PROPOSED_TERM');
  assert.equal(r.taxTiming.statutoryDueDate, null);
  assert.equal(r.taxTiming.proposedDueDate, null);
  for (const text of [r.explanation, r.taxImpactNote, r.headline]) {
    assert.doesNotMatch(text, /null|undefined|NaN/);
  }
});

test('provisional acceptance plus an actual payment date gives no deduction year and no date-based lateness', () => {
  const r = rules({ buyerObjection: undefined, proposedCreditDays: 60, actualPaymentDateIso: '2026-09-30' });
  assert.equal(r.acceptance.status, 'PROVISIONAL');
  assert.equal(r.taxTiming.status, 'ACCEPTANCE_NOT_CONFIRMED');
  assert.equal(r.taxTiming.isConditional, true);
  assert.equal(r.taxTiming.deductionTaxYear, null);
  assert.equal(r.taxTiming.deferred, null);
  assert.equal(r.interestAssumption.overdueBasis, 'PROPOSED_TERM'); // not computed from the unconfirmed date
});

test('provisional acceptance without a payment date is labelled provisional in the conditional note', () => {
  const r = rules({ buyerObjection: undefined, proposedCreditDays: 60 });
  assert.equal(r.taxTiming.status, 'CONDITIONAL_ESTIMATE');
  assert.equal(r.taxTiming.acceptanceConfirmed, false);
  assert.match(r.taxTiming.note, /^Provisional acceptance date/);
  assert.equal(r.taxTiming.deductionTaxYear, null);
});

// ---- Invalid date combinations -------------------------------------------------------------------

test('delivery before the order date is rejected', () => {
  const a = resolveAcceptanceDate({ orderDateIso: '2026-06-10', deliveryDateIso: '2026-06-09', buyerObjection: 'none' });
  assert.equal(a.status, 'INVALID');
  assert.deepEqual(issueKeys(a), ['deliveryDateIso:before_order_date']);
  assert.equal(a.dateIso, null);
});

test('acceptance before the order date or before delivery is rejected', () => {
  assert.deepEqual(
    issueKeys(resolveAcceptanceDate({ orderDateIso: '2026-06-10', acceptanceDateIso: '2026-06-09' })),
    ['acceptanceDateIso:before_order_date'],
  );
  assert.deepEqual(
    issueKeys(resolveAcceptanceDate({ deliveryDateIso: '2026-06-10', acceptanceDateIso: '2026-06-09' })),
    ['acceptanceDateIso:before_delivery_date'],
  );
});

test('invoice before the order date is rejected', () => {
  const a = resolveAcceptanceDate({ orderDateIso: '2026-06-10', invoiceDateIso: '2026-06-01', deliveryDateIso: '2026-06-12', buyerObjection: 'none' });
  assert.equal(a.status, 'INVALID');
  assert.deepEqual(issueKeys(a), ['invoiceDateIso:before_order_date']);
});

test('objection removed before delivery is rejected', () => {
  const a = resolveAcceptanceDate({
    deliveryDateIso: '2026-06-10',
    buyerObjection: 'raised',
    objectionRemovedDateIso: '2026-06-05',
  });
  assert.equal(a.status, 'INVALID');
  assert.deepEqual(issueKeys(a), ['objectionRemovedDateIso:before_delivery_date']);
});

test('unparseable or impossible dates are invalid, never guessed', () => {
  for (const bad of ['15/02/2027', '2027-2-5', 'tomorrow', '2027-13-01', '2027-02-29', '2027-02-31', '20270215']) {
    const a = resolveAcceptanceDate({ deliveryDateIso: bad, buyerObjection: 'none' });
    assert.equal(a.status, 'INVALID', bad);
    assert.deepEqual(issueKeys(a), ['deliveryDateIso:invalid_date'], bad);
    assert.equal(a.dateIso, null, bad);
  }
});

test('blank strings mean "not provided", not "invalid"', () => {
  const a = resolveAcceptanceDate({ orderDateIso: '', invoiceDateIso: '  ', deliveryDateIso: '', buyerObjection: '' });
  assert.equal(a.status, 'MISSING');
  assert.deepEqual(a.issues, []);
});

test('every problem is listed, not only the first', () => {
  const a = resolveAcceptanceDate({
    orderDateIso: '2026-06-10',
    invoiceDateIso: '2026-06-01',
    deliveryDateIso: 'nope',
    acceptanceDateIso: '2026-06-02',
  });
  assert.equal(a.status, 'INVALID');
  assert.deepEqual(issueKeys(a).sort(), ['acceptanceDateIso:before_order_date', 'deliveryDateIso:invalid_date', 'invoiceDateIso:before_order_date']);
});

test('the same day for order, delivery, acceptance and invoice is a valid combination', () => {
  const a = resolveAcceptanceDate({
    orderDateIso: '2026-06-01',
    invoiceDateIso: '2026-06-01',
    deliveryDateIso: '2026-06-01',
    acceptanceDateIso: '2026-06-01',
  });
  assert.equal(a.status, 'CONFIRMED');
  assert.deepEqual(a.issues, []);
});

test('an invalid date combination produces no due date, deduction year or interest-by-date', () => {
  const r = rules({ orderDateIso: '2026-06-10', deliveryDateIso: '2026-06-01', actualPaymentDateIso: '2026-10-01', proposedCreditDays: 45 });
  assert.equal(r.acceptance.status, 'INVALID');
  assert.equal(r.taxTiming.status, 'INVALID_DATE');
  assert.equal(r.taxTiming.statutoryDueDate, null);
  assert.equal(r.taxTiming.deductionTaxYear, null);
  assert.equal(r.interestAssumption.overdueBasis, 'PROPOSED_TERM');
});

// ---- Tax timing: proposed date vs actual payment date --------------------------------------------

// Fixed far-future as-of date so that the payment dates used below count as already made.
const timing = (over) =>
  assessDeductionTiming({
    acceptanceDateIso: '2027-02-15',
    statutoryLimitDays: 45,
    proposedCreditDays: 60,
    asOfDateIso: '2030-12-31',
    ...over,
  });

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

test('a missing acceptance date gives ACCEPTANCE_DATE_MISSING, not a guessed year', () => {
  for (const blank of [undefined, null, '', '   ']) {
    const t = timing({ acceptanceDateIso: blank, actualPaymentDateIso: '2027-05-01' });
    assert.equal(t.status, 'ACCEPTANCE_DATE_MISSING');
    assert.equal(t.deductionTaxYear, null);
    assert.equal(t.statutoryDueDate, null);
  }
});

test('provision label follows the Income-tax Act 2025 start date (1 April 2026)', () => {
  assert.match(timing({ acceptanceDateIso: '2026-04-01' }).provision, /Section 37\(2\)\(g\).*2025/);
  assert.match(timing({ acceptanceDateIso: '2026-03-31' }).provision, /43B\(h\).*1961/);
});

test('tax-year transition: acceptance on 31 Mar and 1 Apr fall in different accrual years', () => {
  assert.equal(timing({ acceptanceDateIso: '2027-03-31' }).accrualTaxYear, '2026-27');
  assert.equal(timing({ acceptanceDateIso: '2027-04-01' }).accrualTaxYear, '2027-28');
});

// ---- Payment-date boundaries ---------------------------------------------------------------------

const paid = (actualPaymentDateIso, over = {}) =>
  rules({ proposedCreditDays: 45, asOfDateIso: '2027-12-31', actualPaymentDateIso, ...over });

test('payment on the acceptance day, the due date and the day after the due date', () => {
  // Deemed acceptance 2026-06-01, 45-day limit, due 2026-07-16.
  const sameDay = paid('2026-06-01');
  assert.equal(sameDay.taxTiming.status, 'PAID_WITHIN_LIMIT');
  assert.equal(sameDay.overdueDays, 0);

  const onDue = paid('2026-07-16');
  assert.equal(onDue.taxTiming.status, 'PAID_WITHIN_LIMIT');
  assert.equal(onDue.status, 'COMPLIANT');
  assert.equal(onDue.overdueDays, 0);

  const dayAfter = paid('2026-07-17');
  assert.equal(dayAfter.taxTiming.status, 'PAID_LATE_SAME_TAX_YEAR');
  assert.equal(dayAfter.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(dayAfter.overdueDays, 1);
});

test('payment before acceptance is not accepted as an actual payment of this invoice', () => {
  const r = paid('2026-05-31');
  assert.equal(r.taxTiming.status, 'INVALID_DATE');
  assert.equal(r.taxTiming.deductionTaxYear, null);
});

test('a payment date in the future is a plan: no deduction year', () => {
  // As-of 2026-12-19: paying "today" is actual, paying tomorrow is not yet actual.
  const today = paid('2026-12-19', { asOfDateIso: '2026-12-19' });
  assert.equal(today.taxTiming.status, 'PAID_LATE_SAME_TAX_YEAR');
  assert.equal(today.taxTiming.deductionTaxYear, '2026-27');

  const tomorrow = paid('2026-12-20', { asOfDateIso: '2026-12-19' });
  assert.equal(tomorrow.taxTiming.status, 'FUTURE_PAYMENT_DATE');
  assert.equal(tomorrow.taxTiming.isConditional, true);
  assert.equal(tomorrow.taxTiming.deductionTaxYear, null);
  assert.equal(tomorrow.taxTiming.deferred, null);
  assert.match(tomorrow.taxTiming.note, /plan, not an actual payment/);
  assert.equal(tomorrow.interestAssumption.overdueBasis, 'PROPOSED_TERM');
});

test('31 March and 1 April payment boundary at the evaluator level', () => {
  // Delivered 2027-01-01 with no objection: due 2027-02-15.
  const common = { deliveryDateIso: '2027-01-01', asOfDateIso: '2027-12-31' };
  const mar31 = paid('2027-03-31', common);
  assert.equal(mar31.taxTiming.deductionTaxYear, '2026-27');
  assert.equal(mar31.taxTiming.deferred, false);
  assert.equal(mar31.overdueDays, 44);

  const apr1 = paid('2027-04-01', common);
  assert.equal(apr1.taxTiming.deductionTaxYear, '2027-28');
  assert.equal(apr1.taxTiming.deferred, true);
  assert.equal(apr1.overdueDays, 45);
});

test('the year-end caution appears only when the limit lapsed after the accrual year closed', () => {
  // Limit ended 2027-02-15, before 31 Mar 2027: a plain deferral.
  const early = timing({ acceptanceDateIso: '2027-01-01', actualPaymentDateIso: '2027-04-10' });
  assert.equal(early.status, 'DEFERRED_TO_PAYMENT_YEAR');
  assert.doesNotMatch(early.note, /year-end/);

  // Limit ended 2027-04-01, after the accrual year closed: still reported, but flagged for a CA.
  const late = timing({ acceptanceDateIso: '2027-02-15', actualPaymentDateIso: '2027-04-10' });
  assert.equal(late.status, 'DEFERRED_TO_PAYMENT_YEAR');
  assert.equal(late.deductionTaxYear, '2027-28');
  assert.match(late.note, /year-end/);
  assert.match(late.note, /Chartered Accountant/);
});

// ---- Leap years ----------------------------------------------------------------------------------

test('a leap February shifts the 45-day due date by one day', () => {
  const due = (iso) => timing({ acceptanceDateIso: iso, actualPaymentDateIso: undefined }).statutoryDueDate;
  assert.equal(due('2027-02-15'), '2027-04-01'); // non-leap
  assert.equal(due('2028-02-15'), '2028-03-31'); // leap
});

test('leap year: payment on 31 Mar vs 1 Apr 2028 (limit ends exactly on 31 Mar)', () => {
  const t = (iso) => timing({ acceptanceDateIso: '2028-02-15', actualPaymentDateIso: iso });
  const onLastDay = t('2028-03-31');
  assert.equal(onLastDay.status, 'PAID_WITHIN_LIMIT');
  assert.equal(onLastDay.deductionTaxYear, '2027-28');

  const nextDay = t('2028-04-01');
  assert.equal(nextDay.status, 'DEFERRED_TO_PAYMENT_YEAR');
  assert.equal(nextDay.deductionTaxYear, '2028-29');
});

test('a 29 February acceptance date works and belongs to tax year 2027-28', () => {
  const t = timing({ acceptanceDateIso: '2028-02-29', statutoryLimitDays: 15, proposedCreditDays: 15 });
  assert.equal(t.statutoryDueDate, '2028-03-15');
  assert.equal(t.accrualTaxYear, '2027-28');
  assert.equal(resolveAcceptanceDate({ deliveryDateIso: '2028-02-29', buyerObjection: 'none' }).dateIso, '2028-02-29');
  assert.equal(resolveAcceptanceDate({ deliveryDateIso: '2027-02-29', buyerObjection: 'none' }).status, 'INVALID');
});

test('lateness and interest across a leap day count the extra day', () => {
  // Due 20 Feb in both years; paid 2 March.
  const leap = rules({ deliveryDateIso: '2028-01-06', proposedCreditDays: 45, actualPaymentDateIso: '2028-03-02', asOfDateIso: '2028-12-31' });
  const plain = rules({ deliveryDateIso: '2027-01-06', proposedCreditDays: 45, actualPaymentDateIso: '2027-03-02', asOfDateIso: '2027-12-31' });
  assert.equal(leap.taxTiming.statutoryDueDate, '2028-02-20');
  assert.equal(plain.taxTiming.statutoryDueDate, '2027-02-20');
  assert.equal(leap.overdueDays, 11);
  assert.equal(plain.overdueDays, 10);
  assert.equal(leap.estimatedInterestOnDelay, 573); // 100000 x 0.015625 x 11/30 = 572.92
  assert.equal(plain.estimatedInterestOnDelay, 521); // 100000 x 0.015625 x 10/30 = 520.83
});

// ---- A missing or unconfirmed date can never produce a deduction year ------------------------------

test('no deduction year is ever shown without an actual payment date, across many inputs', () => {
  const deliveries = ['2026-04-01', '2027-01-01', '2027-02-15', '2027-03-31', '2028-02-15', undefined, 'bad'];
  for (const deliveryDateIso of deliveries) {
    for (const buyerObjection of ['none', 'raised', 'unknown', undefined]) {
      for (const proposedCreditDays of [0, 15, 45, 46, 60, 120]) {
        const r = rules({ deliveryDateIso, buyerObjection, proposedCreditDays, asOfDateIso: '2030-12-31' });
        assert.equal(r.taxTiming.deductionTaxYear, null, `${deliveryDateIso}/${buyerObjection}/${proposedCreditDays}`);
        assert.equal(r.taxTiming.deferred, null);
        assert.equal(r.taxTiming.isConditional, true);
      }
    }
  }
});

test('no deduction year is shown with a payment date unless the acceptance date is confirmed', () => {
  const unconfirmed = [
    { deliveryDateIso: undefined, buyerObjection: undefined },
    { deliveryDateIso: '2026-06-01', buyerObjection: undefined },
    { deliveryDateIso: '2026-06-01', buyerObjection: 'unknown' },
    { deliveryDateIso: '2026-06-01', buyerObjection: 'raised' }, // objection not removed
    { deliveryDateIso: 'bad', buyerObjection: 'none' },
    { orderDateIso: '2026-06-10', deliveryDateIso: '2026-06-01', buyerObjection: 'none' }, // contradiction
  ];
  for (const over of unconfirmed) {
    const r = rules({ proposedCreditDays: 60, actualPaymentDateIso: '2026-10-01', asOfDateIso: '2026-12-19', ...over });
    assert.equal(r.taxTiming.deductionTaxYear, null, JSON.stringify(over));
    assert.equal(r.taxTiming.deferred, null, JSON.stringify(over));
    assert.equal(r.taxTiming.isConditional, true, JSON.stringify(over));
  }
});

test('a confirmed acceptance date plus a past payment date does give a definite year', () => {
  const r = rules({ proposedCreditDays: 60, actualPaymentDateIso: '2026-10-01', asOfDateIso: '2026-12-19' });
  assert.equal(r.taxTiming.isConditional, false);
  assert.equal(r.taxTiming.deductionTaxYear, '2026-27');
});

// ---- Integration with the rule evaluator ---------------------------------------------------------

test('exceeding the limit without an actual payment date shows a conditional tax note', () => {
  const r = rules({ deliveryDateIso: '2027-02-15', proposedCreditDays: 60 });
  assert.equal(r.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(r.taxTiming.status, 'CONDITIONAL_ESTIMATE');
  assert.equal(r.taxTiming.deductionTaxYear, null);
  assert.match(r.taxImpactNote, /Conditional estimate/);
});

test('an actual payment date drives the tax result and the interest days', () => {
  const r = rules({ deliveryDateIso: '2027-02-15', proposedCreditDays: 60, actualPaymentDateIso: '2027-05-01', asOfDateIso: '2027-06-01' });
  assert.equal(r.taxTiming.status, 'DEFERRED_TO_PAYMENT_YEAR');
  assert.equal(r.taxTiming.deductionTaxYear, '2027-28');
  assert.equal(r.overdueDays, 30); // 2027-04-01 due, paid 2027-05-01
  assert.equal(r.interestAssumption.overdueBasis, 'ACTUAL_PAYMENT');
  assert.doesNotMatch(r.taxImpactNote, /Conditional estimate/);
});

test('compliant terms but late actual payment is reported as exceeding the limit', () => {
  const r = rules({ deliveryDateIso: '2026-06-01', proposedCreditDays: 30, actualPaymentDateIso: '2026-08-01' });
  assert.equal(r.status, 'EXCEEDS_STATUTORY_LIMIT');
  assert.equal(r.overdueDays, 31); // agreed 30-day term: due 2026-07-01, paid 2026-08-01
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
