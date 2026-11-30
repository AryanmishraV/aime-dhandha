// Layer 2: Deterministic Financial & Deal-Risk Calculator
// JavaScript computes all money, working capital, confidence, and thresholds — never an LLM.

import { evaluateMsmeStatutoryRules, BUSINESS_TYPES } from './msmeRules';

export function formatINR(amount) {
  const num = Number.isFinite(Number(amount)) ? Math.round(Number(amount)) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

/**
 * Deterministic confidence indicator so AIME works with partial inputs
 * and transparently flags missing financial records.
 */
function computeConfidence({ availableCash, buyerPastDueAmount, buyerAvgDelayDays, hasDetailedCosts }) {
  let score = 1; // Base: 3 QuickStart inputs
  const missing = [];

  if (availableCash !== null && availableCash !== '' && Number(availableCash) >= 0) {
    score += 1;
  } else {
    missing.push('Available cash buffer');
  }

  const hasBuyerData =
    (buyerPastDueAmount !== null && buyerPastDueAmount !== '' && Number(buyerPastDueAmount) >= 0) ||
    (buyerAvgDelayDays !== null && buyerAvgDelayDays !== '' && Number(buyerAvgDelayDays) > 0);

  if (hasBuyerData) {
    score += 1;
  } else {
    missing.push('Customer payment history');
  }

  if (hasDetailedCosts) {
    score += 1;
  } else {
    missing.push('Itemized cost breakdown (raw material, labour, transport)');
  }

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
 * Evaluates a B2B order across 5 dimensions:
 * 1. Profit reality
 * 2. Customer payment behaviour
 * 3. Payment-term & regulatory risk
 * 4. Working-capital impact
 * 5. Negotiation intelligence
 */
export function runDealCheck(input) {
  const orderValue = Math.max(0, Number(input.orderValue) || 0);
  const expectedCost = Math.max(0, Number(input.expectedCost) || 0);
  const creditDays = Math.max(0, Number(input.creditDays) || 0);
  const advancePercent = Math.min(100, Math.max(0, Number(input.advancePercent) || 0));

  const availableCash =
    input.availableCash === '' || input.availableCash === null || input.availableCash === undefined
      ? null
      : Math.max(0, Number(input.availableCash));

  const buyerPastDueAmount =
    input.buyerPastDueAmount === '' || input.buyerPastDueAmount === null || input.buyerPastDueAmount === undefined
      ? 0
      : Math.max(0, Number(input.buyerPastDueAmount));

  const buyerAvgDelayDays =
    input.buyerAvgDelayDays === '' || input.buyerAvgDelayDays === null || input.buyerAvgDelayDays === undefined
      ? 0
      : Math.max(0, Number(input.buyerAvgDelayDays));

  // 1. Profit reality
  const estimatedProfit = orderValue - expectedCost;
  const marginPercent = orderValue > 0 ? (estimatedProfit / orderValue) * 100 : 0;

  // 2. Working-capital impact
  const advanceAmount = Math.round((orderValue * advancePercent) / 100);
  const balanceReceivable = Math.max(0, orderValue - advanceAmount);
  const upfrontCashRequired = Math.max(0, expectedCost - advanceAmount);

  // Illustrative 18% p.a. MSME informal/working-capital financing cost
  const effectiveWaitDays = creditDays + buyerAvgDelayDays;
  const financeCostEstimate = Math.round(upfrontCashRequired * 0.18 * (effectiveWaitDays / 365));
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
  });

  if (orderValue === 0) {
    return {
      verdict: 'NEED_INFO',
      verdictLabel: 'Enter 3 QuickStart Answers',
      riskScore: 0,
      riskFlags: ['Speak or enter order value, expected cost, and payment days to run DealCheck.'],
      metrics: null,
      recommendations: null,
      statutory,
      confidence: computeConfidence(input),
    };
  }

  // 4. Risk flags & scoring
  const riskFlags = [];
  let riskScore = 0;

  if (estimatedProfit <= 0) {
    riskScore += 60;
    riskFlags.push(`Order is loss-making or breakeven (${formatINR(estimatedProfit)}).`);
  } else if (netMarginPercent < 10) {
    riskScore += 25;
    riskFlags.push(
      `Thin net margin (${netMarginPercent.toFixed(1)}%) after ~${formatINR(financeCostEstimate)} working-capital carry cost.`
    );
  }

  if (statutory.status === 'EXCEEDS_STATUTORY_LIMIT') {
    riskScore += 25;
    riskFlags.push(
      `${creditDays}-day payment term exceeds the ${statutory.statutoryLimitDays}-day MSMED Act Section 15 cap.`
    );
  } else if (creditDays > 45) {
    riskScore += 20;
    riskFlags.push(`Long ${creditDays}-day credit cycle locks up ${formatINR(upfrontCashRequired)} in production cash.`);
  }

  if (upfrontCashRequired > 0 && advancePercent < 20 && creditDays >= 30) {
    riskScore += 20;
    riskFlags.push(
      `You must self-finance ${formatINR(upfrontCashRequired)} upfront before collecting customer payment.`
    );
  }

  if (cashShortfall !== null && cashShortfall > 0) {
    riskScore += 30;
    riskFlags.push(
      `Cash crunch alert: Upfront production cost exceeds your ${formatINR(availableCash)} cash buffer by ${formatINR(cashShortfall)}.`
    );
  }

  if (buyerPastDueAmount > 0) {
    riskScore += 30;
    riskFlags.push(
      `Customer already owes ${formatINR(buyerPastDueAmount)} overdue. Recommend credit hold until pending dues clear.`
    );
  }

  if (buyerAvgDelayDays >= 15) {
    riskScore += 15;
    riskFlags.push(
      `Customer typically pays ${buyerAvgDelayDays} days late (realistic wait: ~${effectiveWaitDays} days).`
    );
  }

  // 5. Negotiation intelligence (safe counter-offer terms)
  let recommendedAdvancePct = advancePercent;
  if (cashShortfall !== null && cashShortfall > 0 && orderValue > 0) {
    const neededAdvance = expectedCost - availableCash;
    recommendedAdvancePct = Math.min(60, Math.max(25, Math.ceil(((neededAdvance / orderValue) * 100) / 5) * 5));
  } else if (creditDays > 30 && advancePercent < 25) {
    recommendedAdvancePct = 25;
  }

  const recommendedAdvanceAmount = Math.round((orderValue * recommendedAdvancePct) / 100);
  const recommendedCreditDays =
    statutory.isProtected && statutory.statutoryLimitDays
      ? Math.min(creditDays, statutory.statutoryLimitDays)
      : Math.min(creditDays, 30);

  let verdict = 'ACCEPT';
  let verdictLabel = 'Safe to Accept';

  if (
    estimatedProfit <= 0 ||
    (buyerPastDueAmount > orderValue * 0.5 && advancePercent < 50) ||
    riskScore >= 80
  ) {
    verdict = 'REJECT';
    verdictLabel = 'Do Not Accept As-Is (High Risk)';
  } else if (riskScore >= 25) {
    verdict = 'NEGOTIATE';
    verdictLabel = 'Accept Only After Negotiation';
  }

  const confidence = computeConfidence({
    availableCash,
    buyerPastDueAmount: input.buyerPastDueAmount,
    buyerAvgDelayDays: input.buyerAvgDelayDays,
    hasDetailedCosts: Boolean(input.hasDetailedCosts),
  });

  return {
    verdict,
    verdictLabel,
    riskScore: Math.min(100, riskScore),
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
    },
    recommendations: {
      recommendedAdvancePct,
      recommendedAdvanceAmount,
      recommendedCreditDays,
      clearOverdueFirst: buyerPastDueAmount > 0,
      // Lowest price (rounded up to ₹1,000) that still leaves a 10% net margin after carry cost
      minSafePrice: Math.ceil((expectedCost + financeCostEstimate) / 0.9 / 1000) * 1000,
    },
    statutory,
    confidence,
  };
}
