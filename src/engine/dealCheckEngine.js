// Layer 2: Deterministic Financial & Deal-Risk Calculator
// JavaScript computes all money, working capital, confidence, and thresholds — never an LLM.

import { evaluateMsmeStatutoryRules, BUSINESS_TYPES } from './msmeRules.js';

/** Illustrative informal/working-capital borrowing cost (p.a.). Not a lender quote; override via options. */
export const DEFAULT_FINANCING_RATE_ANNUAL = 0.18;
export const FINANCING_RATE_LABEL = 'Illustrative assumption (18% p.a.), not a lender quote';
/** Net margin (after financing cost) below which a deal is flagged thin and below which minSafePrice aims. */
export const TARGET_NET_MARGIN_PERCENT = 10;

export function formatINR(amount) {
  const num = Number.isFinite(Number(amount)) ? Math.round(Number(amount)) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

/**
 * Reads an optional numeric field. Blank/absent => { value: null, issue: null } (not provided).
 * Non-numeric or negative => { value: null, issue } so bad data is reported, never silently used.
 */
function readOptional(raw, field) {
  if (raw === '' || raw === null || raw === undefined) return { value: null, issue: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { value: null, issue: { field, reason: 'invalid_number' } };
  return { value: n, issue: null };
}

/**
 * Deterministic confidence indicator so AIME works with partial inputs
 * and transparently flags missing financial records.
 */
function computeConfidence({ hasCash, hasBuyerHistory, hasDetailedCosts }) {
  let score = 1; // Base: 3 QuickStart inputs
  const missing = [];

  if (hasCash) score += 1;
  else missing.push('Available cash buffer');

  if (hasBuyerHistory) score += 1;
  else missing.push('Customer payment history');

  if (hasDetailedCosts) score += 1;
  else missing.push('Itemized cost breakdown (raw material, labour, transport)');

  if (score <= 1) {
    return {
      level: 'PROVISIONAL',
      label: 'Provisional (QuickStart)',
      missing,
      note: 'Based on your 3 quick inputs. Add available cash or customer history to raise certainty.',
    };
  }
  if (score <= 3) {
    return {
      level: 'MODERATE',
      label: 'Moderate Confidence',
      missing,
      note: 'Includes partial financial context. Verify remaining assumptions before dispatching goods.',
    };
  }
  return {
    level: 'HIGH',
    label: 'High Confidence',
    missing: [],
    note: 'Backed by itemized costs, cash buffer, and customer payment history.',
  };
}

/**
 * Lowest selling price that still leaves TARGET_NET_MARGIN_PERCENT after financing cost, holding the
 * advance PERCENT and credit terms fixed (the advance, and so the financing need, scales with price).
 *
 *   net = P - cost - k * max(0, cost - a*P),   k = rate * waitDays / 365,  a = advance fraction
 *   need net >= m * P  =>  P >= cost (1 + k) / (1 - m + k*a)   while cost - a*P > 0, else P >= cost / (1 - m)
 *
 * Rounded UP so the target is never missed: to ₹100 for small orders, ₹1,000 otherwise.
 */
export function computeMinSafePrice({ expectedCost, advanceFraction, financingRate, waitDays, targetMargin = TARGET_NET_MARGIN_PERCENT / 100 }) {
  if (!(expectedCost > 0)) return null;
  const k = financingRate * (waitDays / 365);
  const keep = 1 - targetMargin;
  let price = (expectedCost * (1 + k)) / (keep + k * advanceFraction);
  if (advanceFraction * price >= expectedCost) price = expectedCost / keep; // advance covers all costs: no financing
  const step = expectedCost < 20000 ? 100 : 1000;
  return Math.ceil(price / step) * step;
}

/**
 * Evaluates a B2B order across 5 dimensions:
 * 1. Profit reality
 * 2. Customer payment behaviour
 * 3. Payment-term & regulatory risk
 * 4. Working-capital impact
 * 5. Negotiation intelligence
 *
 * Key modelling assumptions (also returned in `assumptions`): all production cost is paid up front;
 * any advance arrives on day 0; the balance arrives after creditDays + the buyer's average delay;
 * GST and other taxes are excluded; financing cost uses `options.financingRateAnnual`.
 */
export function runDealCheck(input = {}, options = {}) {
  const financingRate = Number.isFinite(options.financingRateAnnual) && options.financingRateAnnual >= 0
    ? options.financingRateAnnual
    : DEFAULT_FINANCING_RATE_ANNUAL;

  const inputIssues = [];
  const read = (raw, field) => {
    const r = readOptional(raw, field);
    if (r.issue) inputIssues.push(r.issue);
    return r.value;
  };

  const orderValue = read(input.orderValue, 'orderValue') ?? 0;
  const expectedCost = read(input.expectedCost, 'expectedCost') ?? 0;
  const creditDaysInput = read(input.creditDays, 'creditDays');
  const creditDays = creditDaysInput ?? 0;
  const advanceInput = read(input.advancePercent, 'advancePercent');
  const advancePercent = Math.min(100, advanceInput ?? 0);

  const availableCash = read(input.availableCash, 'availableCash');
  const pastDueInput = read(input.buyerPastDueAmount, 'buyerPastDueAmount');
  const delayInput = read(input.buyerAvgDelayDays, 'buyerAvgDelayDays');
  const buyerPastDueAmount = pastDueInput ?? 0;
  const buyerAvgDelayDays = delayInput ?? 0;

  const hasBuyerHistory = pastDueInput !== null || delayInput !== null;
  const confidence = computeConfidence({
    hasCash: availableCash !== null,
    hasBuyerHistory,
    hasDetailedCosts: Boolean(input.hasDetailedCosts),
  });

  // Defaults that silently assume statutory protection are recorded, not hidden.
  const assumptions = {
    financingRateAnnual: financingRate,
    financingRateLabel: FINANCING_RATE_LABEL,
    targetNetMarginPercent: TARGET_NET_MARGIN_PERCENT,
    costsPaidUpfront: true,
    advanceReceivedOnDay0: true,
    gstExcluded: true,
    defaultedInputs: [],
  };
  if (input.businessType === undefined) assumptions.defaultedInputs.push('businessType (assumed Micro/Small manufacturer)');
  if (input.hasPreContractUdyam === undefined) assumptions.defaultedInputs.push('hasPreContractUdyam (assumed true)');
  if (input.hasWrittenAgreement === undefined) assumptions.defaultedInputs.push('hasWrittenAgreement (assumed true)');
  if (creditDaysInput === null) assumptions.defaultedInputs.push('creditDays (not provided)');
  // No date is ever assumed: the Section 15 clock starts at acceptance / deemed acceptance, which is derived only
  // from delivery, objection and acceptance inputs. If those are missing, statutory.acceptance says so and no due
  // date or deduction year is produced.

  // 1. Profit reality
  const estimatedProfit = orderValue - expectedCost;
  const marginPercent = orderValue > 0 ? (estimatedProfit / orderValue) * 100 : 0;

  // 2. Working-capital impact
  const advanceAmount = Math.round((orderValue * advancePercent) / 100);
  const balanceReceivable = Math.max(0, orderValue - advanceAmount);
  const upfrontCashRequired = Math.max(0, expectedCost - advanceAmount);

  const effectiveWaitDays = creditDays + buyerAvgDelayDays;
  const financeCostEstimate = Math.round(upfrontCashRequired * financingRate * (effectiveWaitDays / 365));
  const netProfitAfterFinance = estimatedProfit - financeCostEstimate;
  const netMarginPercent = orderValue > 0 ? (netProfitAfterFinance / orderValue) * 100 : 0;

  const cashShortfall = availableCash !== null ? Math.max(0, upfrontCashRequired - availableCash) : null;

  // 3. Statutory / regulatory rules
  const statutory = evaluateMsmeStatutoryRules({
    businessType: input.businessType || BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL,
    hasPreContractUdyam: input.hasPreContractUdyam ?? true,
    hasWrittenAgreement: input.hasWrittenAgreement ?? true,
    proposedCreditDays: creditDays,
    balanceDueAmount: balanceReceivable,
    orderDateIso: input.orderDateIso,
    invoiceDateIso: input.invoiceDateIso,
    deliveryDateIso: input.deliveryDateIso,
    acceptanceDateIso: input.acceptanceDateIso,
    buyerObjection: input.buyerObjection,
    objectionRemovedDateIso: input.objectionRemovedDateIso,
    actualPaymentDateIso: input.actualPaymentDateIso ?? null,
    asOfDateIso: input.asOfDateIso || undefined,
  });

  // The three QuickStart inputs must all be present before any recommendation is shown.
  const missingQuickStart = [];
  if (!(orderValue > 0)) missingQuickStart.push('orderValue');
  if (!(expectedCost > 0)) missingQuickStart.push('expectedCost');
  if (creditDaysInput === null) missingQuickStart.push('creditDays');

  if (missingQuickStart.length > 0) {
    return {
      verdict: 'NEED_INFO',
      verdictLabel: 'Enter 3 QuickStart Answers',
      riskScore: 0,
      riskFlags: [{ code: 'risk_enter' }],
      metrics: null,
      recommendations: null,
      statutory,
      confidence,
      isConditional: true,
      missingQuickStart,
      inputIssues,
      assumptions,
    };
  }

  // 4. Risk flags & scoring
  const riskFlags = [];
  let riskScore = 0;

  if (estimatedProfit <= 0) {
    riskScore += 60;
    riskFlags.push({ code: 'risk_loss', params: { profit: formatINR(estimatedProfit) } });
  } else if (netMarginPercent < TARGET_NET_MARGIN_PERCENT) {
    riskScore += 25;
    riskFlags.push({ code: 'risk_thin', params: { pct: netMarginPercent.toFixed(1), cost: formatINR(financeCostEstimate) } });
  }

  if (statutory.status === 'EXCEEDS_STATUTORY_LIMIT') {
    riskScore += 25;
    riskFlags.push({ code: 'risk_law', params: { days: creditDays, limit: statutory.statutoryLimitDays } });
  } else if (creditDays > 45) {
    riskScore += 20;
    riskFlags.push({ code: 'risk_long', params: { days: creditDays, cash: formatINR(upfrontCashRequired) } });
  }

  if (upfrontCashRequired > 0 && advancePercent < 20 && creditDays >= 30) {
    riskScore += 20;
    riskFlags.push({ code: 'risk_selffund', params: { cash: formatINR(upfrontCashRequired) } });
  }

  if (cashShortfall !== null && cashShortfall > 0) {
    riskScore += 30;
    riskFlags.push({ code: 'risk_cash', params: { have: formatINR(availableCash), short: formatINR(cashShortfall) } });
  }

  if (buyerPastDueAmount > 0) {
    riskScore += 30;
    riskFlags.push({ code: 'risk_overdue', params: { due: formatINR(buyerPastDueAmount) } });
  }

  if (buyerAvgDelayDays >= 15) {
    riskScore += 15;
    riskFlags.push({ code: 'risk_late', params: { delay: buyerAvgDelayDays, wait: effectiveWaitDays } });
  }

  const cappedRiskScore = Math.min(100, riskScore);

  // 5. Negotiation intelligence (safe counter-offer terms)
  let recommendedAdvancePct = advancePercent;
  if (cashShortfall !== null && cashShortfall > 0) {
    const neededAdvance = expectedCost - availableCash;
    const neededPct = Math.ceil(((neededAdvance / orderValue) * 100) / 5) * 5;
    // Never recommend less advance than already offered; cap at 60% as a realistic ask.
    recommendedAdvancePct = Math.max(advancePercent, Math.min(60, Math.max(25, neededPct)));
  } else if (creditDays > 30 && advancePercent < 25) {
    recommendedAdvancePct = 25;
  }

  const recommendedAdvanceAmount = Math.round((orderValue * recommendedAdvancePct) / 100);
  const upfrontAtRecommended = Math.max(0, expectedCost - recommendedAdvanceAmount);
  // null when cash is unknown; false when even the recommended advance leaves the cash gap open.
  const recommendedAdvanceCoversShortfall = availableCash === null ? null : upfrontAtRecommended <= availableCash;

  const recommendedCreditDays =
    statutory.isProtected && statutory.statutoryLimitDays
      ? Math.min(creditDays, statutory.statutoryLimitDays)
      : Math.min(creditDays, 30);

  let verdict = 'ACCEPT';
  let verdictLabel = 'Safe to Accept';

  if (
    estimatedProfit <= 0 ||
    (buyerPastDueAmount > orderValue * 0.5 && advancePercent < 50) ||
    cappedRiskScore >= 80
  ) {
    verdict = 'REJECT';
    verdictLabel = 'Do Not Accept As-Is (High Risk)';
  } else if (cappedRiskScore >= 25) {
    verdict = 'NEGOTIATE';
    verdictLabel = 'Accept Only After Negotiation';
  }

  // A clean result built on missing cash or customer history is not "safe": the cash shortfall and
  // buyer-overdue checks could not run. Keep the ACCEPT direction but label it as unverified.
  let isConditional = false;
  if (verdict === 'ACCEPT' && (availableCash === null || !hasBuyerHistory)) {
    isConditional = true;
    verdictLabel = 'Looks OK, Verify Missing Details';
  }

  return {
    verdict,
    verdictLabel,
    riskScore: cappedRiskScore,
    riskFlags,
    metrics: {
      orderValue,
      expectedCost,
      estimatedProfit,
      marginPercent: Number(marginPercent.toFixed(1)),
      advancePercent,
      advanceAmount,
      balanceReceivable,
      upfrontCashRequired,
      creditDays,
      effectiveWaitDays,
      financeCostEstimate,
      netProfitAfterFinance,
      netMarginPercent: Number(netMarginPercent.toFixed(1)),
      cashShortfall,
      buyerPastDueAmount,
      // New exposure with this buyer if the order is accepted: old dues plus this order's unpaid balance.
      buyerTotalExposure: buyerPastDueAmount + balanceReceivable,
    },
    recommendations: {
      recommendedAdvancePct,
      recommendedAdvanceAmount,
      recommendedCreditDays,
      recommendedAdvanceCoversShortfall,
      clearOverdueFirst: buyerPastDueAmount > 0,
      // Lowest price that keeps the target net margin after carry cost at the CURRENT advance % and terms.
      minSafePrice: computeMinSafePrice({
        expectedCost,
        advanceFraction: advancePercent / 100,
        financingRate,
        waitDays: effectiveWaitDays,
      }),
    },
    statutory,
    confidence,
    isConditional,
    inputIssues,
    assumptions,
  };
}
