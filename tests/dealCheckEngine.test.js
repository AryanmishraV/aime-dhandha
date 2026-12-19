import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FINANCING_RATE_ANNUAL,
  TARGET_NET_MARGIN_PERCENT,
  computeMinSafePrice,
  formatINR,
  runDealCheck,
} from '../src/engine/dealCheckEngine.js';
import { BUSINESS_TYPES } from '../src/engine/msmeRules.js';

const base = { orderDateIso: '2026-06-01', businessType: BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL, hasPreContractUdyam: true, hasWrittenAgreement: true };

// Demo scenarios shipped in src/data/demoData.js (illustrative figures only).
const demo1 = { ...base, orderValue: 200000, expectedCost: 145000, creditDays: 60, advancePercent: 0, availableCash: '', buyerPastDueAmount: '', buyerAvgDelayDays: '', hasDetailedCosts: false };
const demo2 = { ...base, businessType: BUSINESS_TYPES.WHOLESALE_DISTRIBUTOR, hasPreContractUdyam: false, orderValue: 350000, expectedCost: 295000, creditDays: 45, advancePercent: 5, availableCash: 160000, buyerPastDueAmount: 145000, buyerAvgDelayDays: 22, hasDetailedCosts: true };
const demoSafe = { ...base, orderValue: 150000, expectedCost: 98000, creditDays: 30, advancePercent: 30, availableCash: 220000, buyerPastDueAmount: 0, buyerAvgDelayDays: 0, hasDetailedCosts: true };

const hasNaN = (v) =>
  v !== null && typeof v === 'object' ? Object.values(v).some(hasNaN) : typeof v === 'number' && !Number.isFinite(v);

// ---- Margin, working capital, advance, financing ------------------------------------------------

test('demo 1: margin, upfront cash, wait and financing cost', () => {
  const r = runDealCheck(demo1);
  const m = r.metrics;
  assert.equal(m.estimatedProfit, 55000);
  assert.equal(m.marginPercent, 27.5);
  assert.equal(m.advanceAmount, 0);
  assert.equal(m.balanceReceivable, 200000);
  assert.equal(m.upfrontCashRequired, 145000);
  assert.equal(m.effectiveWaitDays, 60);
  assert.equal(m.financeCostEstimate, 4290); // 145000 * 18% * 60/365
  assert.equal(m.netProfitAfterFinance, 50710);
  assert.equal(m.netMarginPercent, 25.4);
  assert.equal(m.cashShortfall, null); // cash not provided
  assert.equal(m.buyerTotalExposure, 200000);
});

test('advance reduces upfront cash and financing cost', () => {
  const m = runDealCheck({ ...demo1, advancePercent: 30 }).metrics;
  assert.equal(m.advanceAmount, 60000);
  assert.equal(m.balanceReceivable, 140000);
  assert.equal(m.upfrontCashRequired, 85000);
  assert.equal(m.financeCostEstimate, Math.round(85000 * 0.18 * (60 / 365)));
});

test('an advance larger than cost means no upfront cash and no financing cost', () => {
  const m = runDealCheck({ ...demo1, advancePercent: 100 }).metrics;
  assert.equal(m.upfrontCashRequired, 0);
  assert.equal(m.financeCostEstimate, 0);
  assert.equal(m.balanceReceivable, 0);
});

test('advance percent above 100 is capped at 100', () => {
  assert.equal(runDealCheck({ ...demo1, advancePercent: 250 }).metrics.advancePercent, 100);
});

test('the buyer average delay lengthens the wait and the carry cost', () => {
  const m = runDealCheck({ ...demo1, buyerAvgDelayDays: 30 }).metrics;
  assert.equal(m.effectiveWaitDays, 90);
  assert.equal(m.financeCostEstimate, Math.round(145000 * 0.18 * (90 / 365)));
});

test('the financing rate is configurable and labelled illustrative', () => {
  assert.equal(DEFAULT_FINANCING_RATE_ANNUAL, 0.18);
  const r0 = runDealCheck(demo1, { financingRateAnnual: 0 });
  assert.equal(r0.metrics.financeCostEstimate, 0);
  assert.equal(r0.assumptions.financingRateAnnual, 0);
  const r12 = runDealCheck(demo1, { financingRateAnnual: 0.12 });
  assert.equal(r12.metrics.financeCostEstimate, Math.round(145000 * 0.12 * (60 / 365)));
  const dflt = runDealCheck(demo1);
  assert.equal(dflt.assumptions.financingRateAnnual, 0.18);
  assert.match(dflt.assumptions.financingRateLabel, /Illustrative/);
  // An invalid override falls back to the default rather than producing NaN.
  assert.equal(runDealCheck(demo1, { financingRateAnnual: 'x' }).assumptions.financingRateAnnual, 0.18);
});

test('zero credit days is valid (cash on delivery) and incurs no financing cost', () => {
  const m = runDealCheck({ ...demo1, creditDays: 0 }).metrics;
  assert.equal(m.financeCostEstimate, 0);
  assert.equal(m.effectiveWaitDays, 0);
});

// ---- Cash shortfall, buyer overdue, risk, verdict -----------------------------------------------

test('demo 2: shortfall, overdue exposure, risk score and REJECT verdict', () => {
  const r = runDealCheck(demo2);
  assert.equal(r.metrics.upfrontCashRequired, 277500);
  assert.equal(r.metrics.cashShortfall, 117500);
  assert.equal(r.metrics.buyerPastDueAmount, 145000);
  assert.equal(r.metrics.buyerTotalExposure, 145000 + 332500);
  const codes = r.riskFlags.map((f) => f.code).sort();
  assert.deepEqual(codes, ['risk_cash', 'risk_late', 'risk_overdue', 'risk_selffund']);
  assert.equal(r.riskScore, 95);
  assert.equal(r.verdict, 'REJECT');
});

test('demo 1 needs negotiation: statutory breach and self-funding add to 45 points', () => {
  const r = runDealCheck(demo1);
  assert.equal(r.riskScore, 45);
  assert.equal(r.verdict, 'NEGOTIATE');
  assert.equal(r.statutory.status, 'EXCEEDS_STATUTORY_LIMIT');
});

test('a loss-making order is always REJECT', () => {
  const r = runDealCheck({ ...demoSafe, orderValue: 90000 });
  assert.equal(r.verdict, 'REJECT');
  assert.ok(r.riskFlags.some((f) => f.code === 'risk_loss'));
});

test('overdue more than half the order with under 50% advance forces REJECT', () => {
  const r = runDealCheck({ ...demoSafe, buyerPastDueAmount: 80000, advancePercent: 30 });
  assert.equal(r.verdict, 'REJECT');
});

test('risk score is capped at 100', () => {
  const r = runDealCheck({ ...demo2, orderValue: 100000, buyerAvgDelayDays: 40 });
  assert.ok(r.riskScore <= 100);
});

// ---- Missing inputs and confidence --------------------------------------------------------------

test('a clean deal with full context is Safe to Accept with High confidence', () => {
  const r = runDealCheck(demoSafe);
  assert.equal(r.verdict, 'ACCEPT');
  assert.equal(r.verdictLabel, 'Safe to Accept');
  assert.equal(r.isConditional, false);
  assert.equal(r.confidence.level, 'HIGH');
  assert.equal(r.riskScore, 0);
});

test('a clean-looking deal with missing cash and buyer history is NOT called safe', () => {
  const r = runDealCheck({ ...demoSafe, availableCash: '', buyerPastDueAmount: '', buyerAvgDelayDays: '', hasDetailedCosts: false });
  assert.equal(r.verdict, 'ACCEPT');
  assert.notEqual(r.verdictLabel, 'Safe to Accept');
  assert.equal(r.verdictLabel, 'Looks OK, Verify Missing Details');
  assert.equal(r.isConditional, true);
  assert.equal(r.confidence.level, 'PROVISIONAL');
  assert.deepEqual(r.confidence.missing.slice(0, 2), ['Available cash buffer', 'Customer payment history']);
});

test('missing only the customer history is still conditional; missing only itemized costs is not', () => {
  assert.equal(runDealCheck({ ...demoSafe, buyerPastDueAmount: '', buyerAvgDelayDays: '' }).isConditional, true);
  assert.equal(runDealCheck({ ...demoSafe, hasDetailedCosts: false }).isConditional, false);
});

test('an explicit zero past-due / zero delay counts as buyer history provided', () => {
  assert.equal(runDealCheck({ ...demoSafe, buyerPastDueAmount: 0, buyerAvgDelayDays: 0 }).isConditional, false);
});

test('confidence levels step PROVISIONAL -> MODERATE -> HIGH', () => {
  const q = { ...base, orderValue: 100000, expectedCost: 60000, creditDays: 30 };
  assert.equal(runDealCheck(q).confidence.level, 'PROVISIONAL');
  assert.equal(runDealCheck({ ...q, availableCash: 100000 }).confidence.level, 'MODERATE');
  assert.equal(runDealCheck({ ...q, availableCash: 100000, buyerPastDueAmount: 0 }).confidence.level, 'MODERATE');
  assert.equal(runDealCheck({ ...q, availableCash: 100000, buyerPastDueAmount: 0, hasDetailedCosts: true }).confidence.level, 'HIGH');
});

test('missing QuickStart inputs return NEED_INFO with no recommendation', () => {
  for (const patch of [{ orderValue: '' }, { orderValue: 0 }, { expectedCost: '' }, { expectedCost: 0 }, { creditDays: '' }, { creditDays: undefined }]) {
    const r = runDealCheck({ ...demo1, ...patch });
    assert.equal(r.verdict, 'NEED_INFO', JSON.stringify(patch));
    assert.equal(r.metrics, null);
    assert.equal(r.recommendations, null);
    assert.equal(r.isConditional, true);
  }
  assert.deepEqual(runDealCheck({}).missingQuickStart, ['orderValue', 'expectedCost', 'creditDays']);
  assert.doesNotThrow(() => runDealCheck());
});

test('an expected cost of zero is not accepted as a 100% margin', () => {
  assert.equal(runDealCheck({ ...demo1, expectedCost: 0 }).verdict, 'NEED_INFO');
});

test('defaulted statutory assumptions are recorded, not hidden', () => {
  const r = runDealCheck({ orderValue: 100000, expectedCost: 60000, creditDays: 30 });
  assert.ok(r.assumptions.defaultedInputs.some((s) => s.startsWith('businessType')));
  assert.ok(r.assumptions.defaultedInputs.some((s) => s.startsWith('hasWrittenAgreement')));
  // No date is assumed: a missing acceptance date is reported as missing, not defaulted to today.
  assert.ok(!r.assumptions.defaultedInputs.some((s) => /date/i.test(s)));
  assert.equal(r.statutory.acceptance.status, 'MISSING');
  assert.equal(r.statutory.taxTiming.statutoryDueDate, null);
  assert.equal(r.statutory.taxTiming.deductionTaxYear, null);
  assert.deepEqual(runDealCheck(demoSafe).assumptions.defaultedInputs, []);
});

test('the order date alone never starts the Section 15 clock in a full deal check', () => {
  const r = runDealCheck({ ...demo1, orderDateIso: '2026-06-01', asOfDateIso: '2026-12-19', actualPaymentDateIso: '2026-10-01' });
  assert.equal(r.statutory.acceptance.status, 'MISSING');
  assert.equal(r.statutory.taxTiming.deductionTaxYear, null);
  assert.equal(r.statutory.taxTiming.statutoryDueDate, null);
  // The day-count rule (60 days > 45) still applies, so the deal is still flagged.
  assert.equal(r.statutory.status, 'EXCEEDS_STATUTORY_LIMIT');
});

test('delivery, objection and payment dates flow through to the statutory result', () => {
  const r = runDealCheck({
    ...demo1,
    deliveryDateIso: '2026-06-01',
    buyerObjection: 'none',
    actualPaymentDateIso: '2026-10-01',
    asOfDateIso: '2026-12-19',
  });
  assert.equal(r.statutory.acceptance.status, 'CONFIRMED');
  assert.equal(r.statutory.taxTiming.statutoryDueDate, '2026-07-16');
  assert.equal(r.statutory.taxTiming.deductionTaxYear, '2026-27');
  assert.equal(r.statutory.overdueDays, 77); // 2026-07-16 to 2026-10-01
});

test('a future payment date or an unconfirmed objection status never yields a deduction year', () => {
  const future = runDealCheck({ ...demo1, deliveryDateIso: '2026-06-01', buyerObjection: 'none', actualPaymentDateIso: '2027-01-15', asOfDateIso: '2026-12-19' });
  assert.equal(future.statutory.taxTiming.status, 'FUTURE_PAYMENT_DATE');
  assert.equal(future.statutory.taxTiming.deductionTaxYear, null);

  const unconfirmed = runDealCheck({ ...demo1, deliveryDateIso: '2026-06-01', actualPaymentDateIso: '2026-10-01', asOfDateIso: '2026-12-19' });
  assert.equal(unconfirmed.statutory.taxTiming.status, 'ACCEPTANCE_NOT_CONFIRMED');
  assert.equal(unconfirmed.statutory.taxTiming.deductionTaxYear, null);
});

// ---- Invalid inputs -----------------------------------------------------------------------------

test('negative, non-numeric and non-finite inputs never produce NaN or Infinity', () => {
  const bad = ['abc', -5, NaN, Infinity, '1e999', {}, [], true === 1];
  for (const v of bad) {
    for (const field of ['orderValue', 'expectedCost', 'creditDays', 'advancePercent', 'availableCash', 'buyerPastDueAmount', 'buyerAvgDelayDays']) {
      const r = runDealCheck({ ...demo2, [field]: v });
      assert.equal(hasNaN(r.metrics), false, `${field}=${String(v)}`);
      assert.equal(hasNaN(r.recommendations), false, `${field}=${String(v)}`);
      assert.ok(Number.isFinite(r.riskScore));
    }
  }
});

test('invalid values are reported in inputIssues and treated as not provided', () => {
  const r = runDealCheck({ ...demoSafe, availableCash: 'abc', buyerPastDueAmount: -10 });
  assert.deepEqual(r.inputIssues.map((i) => i.field).sort(), ['availableCash', 'buyerPastDueAmount']);
  assert.equal(r.metrics.cashShortfall, null);
  assert.equal(r.metrics.buyerPastDueAmount, 0);
  assert.equal(r.isConditional, true); // cash and history were invalid, so the result is not "safe"
});

test('negative order value or cost is rejected as NEED_INFO', () => {
  assert.equal(runDealCheck({ ...demo1, orderValue: -1 }).verdict, 'NEED_INFO');
  assert.equal(runDealCheck({ ...demo1, expectedCost: -1 }).verdict, 'NEED_INFO');
  assert.equal(runDealCheck({ ...demo1, expectedCost: -1 }).inputIssues[0].field, 'expectedCost');
});

test('numeric strings from form fields are accepted', () => {
  const r = runDealCheck({ ...demo1, orderValue: '200000', expectedCost: '145000', creditDays: '60', advancePercent: '0' });
  assert.equal(r.metrics.estimatedProfit, 55000);
});

// ---- Recommendations ----------------------------------------------------------------------------

test('demo 2 recommended advance covers the cash gap', () => {
  const rec = runDealCheck(demo2).recommendations;
  assert.equal(rec.recommendedAdvancePct, 40); // (295000-160000)/350000 = 38.6% -> next 5%
  assert.equal(rec.recommendedAdvanceAmount, 140000);
  assert.equal(rec.recommendedAdvanceCoversShortfall, true);
  assert.equal(rec.recommendedCreditDays, 30); // not statutory-protected: commercial 30-day ask
  assert.equal(rec.clearOverdueFirst, true);
});

test('the recommended advance is never lower than the advance already offered', () => {
  const r = runDealCheck({ ...demo1, orderValue: 100000, expectedCost: 120000, advancePercent: 70, availableCash: 10000 });
  assert.ok(r.recommendations.recommendedAdvancePct >= 70);
});

test('when even the 60% cap cannot close the cash gap, the result says so', () => {
  const r = runDealCheck({ ...demo1, availableCash: 1000, advancePercent: 0 });
  assert.equal(r.recommendations.recommendedAdvancePct, 60);
  assert.equal(r.recommendations.recommendedAdvanceCoversShortfall, false);
});

test('recommendedAdvanceCoversShortfall is null when cash is unknown', () => {
  assert.equal(runDealCheck(demo1).recommendations.recommendedAdvanceCoversShortfall, null);
});

test('long credit with a small advance recommends a 25% advance and a statutory-capped term', () => {
  const rec = runDealCheck({ ...demoSafe, creditDays: 60, advancePercent: 10 }).recommendations;
  assert.equal(rec.recommendedAdvancePct, 25);
  assert.equal(rec.recommendedCreditDays, 45);
});

test('statutory cap on recommended credit days respects the 15-day rule without a written agreement', () => {
  const rec = runDealCheck({ ...demoSafe, hasWrittenAgreement: false, creditDays: 40 }).recommendations;
  assert.equal(rec.recommendedCreditDays, 15);
});

// ---- Minimum safe price -------------------------------------------------------------------------

test('minSafePrice keeps the target net margin at the same advance % and terms', () => {
  const rate = DEFAULT_FINANCING_RATE_ANNUAL;
  for (const cost of [5000, 19999, 20000, 145000, 987654]) {
    for (const advPct of [0, 10, 40, 100]) {
      for (const wait of [0, 30, 90, 400]) {
        const price = computeMinSafePrice({ expectedCost: cost, advanceFraction: advPct / 100, financingRate: rate, waitDays: wait });
        const net = (p) => p - cost - Math.max(0, cost - (advPct / 100) * p) * rate * (wait / 365);
        assert.ok(net(price) / price >= TARGET_NET_MARGIN_PERCENT / 100 - 1e-9, `margin at ${price} (cost ${cost}, adv ${advPct}, wait ${wait})`);
        const step = cost < 20000 ? 100 : 1000;
        const lower = price - step;
        if (lower > 0) assert.ok(net(lower) / lower < TARGET_NET_MARGIN_PERCENT / 100, `not minimal at ${price}`);
      }
    }
  }
});

test('minSafePrice for demo 1 (no advance) equals the hand-computed value and exceeds break-even', () => {
  const r = runDealCheck(demo1);
  assert.ok(r.recommendations.minSafePrice > 145000 / 0.9);
  assert.equal(r.recommendations.minSafePrice % 1000, 0);
  assert.equal(r.recommendations.minSafePrice, 166000); // 145000*(1+k)/0.9 = 165,878 with k = 0.18*60/365, rounded up to Rs 1,000
});

test('with an advance, minSafePrice is lower than the same deal with none (less cash tied up)', () => {
  const none = runDealCheck(demo1).recommendations.minSafePrice;
  const withAdvance = runDealCheck({ ...demo1, advancePercent: 40 }).recommendations.minSafePrice;
  assert.ok(withAdvance < none);
});

test('minSafePrice is null without a positive cost, and small orders round to 100', () => {
  assert.equal(computeMinSafePrice({ expectedCost: 0, advanceFraction: 0, financingRate: 0.18, waitDays: 30 }), null);
  assert.equal(computeMinSafePrice({ expectedCost: 3000, advanceFraction: 0, financingRate: 0, waitDays: 0 }), 3400); // 3000/0.9 = 3333.3
});

// ---- Output hygiene -----------------------------------------------------------------------------

test('all demo scenarios return finite numbers only', () => {
  for (const d of [demo1, demo2, demoSafe]) {
    const r = runDealCheck(d);
    assert.equal(hasNaN(r.metrics), false);
    assert.equal(hasNaN(r.recommendations), false);
    assert.equal(hasNaN(r.statutory.estimatedInterestOnDelay), false);
  }
});

test('formatINR uses Indian digit grouping and survives bad input', () => {
  assert.match(formatINR(1234567), /12,34,567/);
  assert.match(formatINR('abc'), /0/);
  assert.match(formatINR(undefined), /0/);
});
