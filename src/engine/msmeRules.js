// Layer 2: Deterministic Indian MSME Statutory Payment-Rule Engine
// Awareness tool only — never legal or tax advice.

import {
  BANK_RATE_SCHEDULE,
  SECTION_16_MULTIPLIER,
  RBI_BANK_RATE_ANNUAL,
  SECTION_16_ANNUAL_RATE,
  INCOME_TAX_ACT_2025_START,
  getSection16Rate,
} from './regulatoryConfig.js';
import { addDays, parseIsoDate, taxYearLabel, taxYearStartYear, toIsoDate, todayIso } from './dateUtils.js';

// Re-exported for backward compatibility; rates themselves live in regulatoryConfig.js.
export { BANK_RATE_SCHEDULE, SECTION_16_MULTIPLIER, RBI_BANK_RATE_ANNUAL, SECTION_16_ANNUAL_RATE };

export const BUSINESS_TYPES = {
  MANUFACTURER_MICRO_SMALL: 'manufacturer_micro_small',
  WHOLESALE_DISTRIBUTOR: 'wholesale_distributor',
  MEDIUM_OR_UNREGISTERED: 'medium_or_unregistered',
};

const pct = (rate) => (rate * 100).toFixed(2);

/**
 * Estimates MSMED Act Section 16 interest: three times the RBI Bank Rate, compounded with monthly rests.
 * Whole 30-day months are compounded; the remaining days accrue simple interest on the compounded sum.
 * This is an estimate: the Bank Rate can change during a delay, and actual month boundaries are calendar months.
 */
export function estimateSection16Interest(unpaidAmount, overdueDays, annualRate = getSection16Rate().annualRate) {
  const principal = Number(unpaidAmount);
  const days = Number(overdueDays);
  if (!Number.isFinite(principal) || !Number.isFinite(days) || principal <= 0 || days <= 0) return 0;
  const monthlyRate = annualRate / 12;
  const wholeMonths = Math.floor(days / 30);
  const remainderDays = days - wholeMonths * 30;
  const compounded = principal * Math.pow(1 + monthlyRate, wholeMonths);
  const withRemainder = compounded * (1 + monthlyRate * (remainderDays / 30));
  return Math.round(withRemainder - principal);
}

/**
 * Income-tax Act, 2025, Section 37(2)(g) / 37(3) deduction timing for the BUYER.
 *
 * Rule modelled (see regulatoryConfig.LEGAL_REFERENCES):
 *  - An amount payable to a micro or small enterprise "beyond the time limit specified in section 15"
 *    of the MSMED Act is deductible only in the tax year in which it is ACTUALLY paid (clause (g)).
 *  - Section 37(3)'s relief for payment on or before the return due date does not apply to clause (g).
 *  - Paid within the Section 15 limit: no clause (g) restriction; the deduction follows the normal year.
 *
 * The deduction year is decided by the ACTUAL payment date. A proposed credit period is only a plan,
 * so without an actual payment date this returns a conditional estimate and no deduction year.
 */
export function assessDeductionTiming({
  acceptanceDateIso,
  statutoryLimitDays,
  proposedCreditDays,
  actualPaymentDateIso = null,
}) {
  const acceptance = parseIsoDate(acceptanceDateIso);
  if (acceptance === null) {
    return {
      status: 'INVALID_DATE',
      isConditional: true,
      statutoryDueDate: null,
      proposedDueDate: null,
      accrualTaxYear: null,
      deductionTaxYear: null,
      deferred: null,
      provision: null,
      note: 'Enter a valid order/acceptance date to check tax-year timing.',
      disclaimer: TAX_DISCLAIMER,
    };
  }

  const statutoryDue = addDays(acceptance, statutoryLimitDays);
  const proposedDue = addDays(acceptance, proposedCreditDays);
  const accrualStart = taxYearStartYear(acceptance);
  const accrualTaxYear = taxYearLabel(accrualStart);
  const provision =
    acceptance >= parseIsoDate(INCOME_TAX_ACT_2025_START)
      ? 'Section 37(2)(g), Income-tax Act, 2025'
      : 'Section 43B(h), Income-tax Act, 1961 (predecessor provision)';

  const base = {
    statutoryDueDate: toIsoDate(statutoryDue),
    proposedDueDate: toIsoDate(proposedDue),
    accrualTaxYear,
    provision,
    disclaimer: TAX_DISCLAIMER,
  };

  const hasActual = actualPaymentDateIso !== null && actualPaymentDateIso !== undefined && actualPaymentDateIso !== '';
  if (hasActual) {
    const actual = parseIsoDate(actualPaymentDateIso);
    if (actual === null || actual < acceptance) {
      return {
        ...base,
        status: 'INVALID_DATE',
        isConditional: true,
        deductionTaxYear: null,
        deferred: null,
        note: 'The actual payment date is invalid or earlier than the acceptance date, so no deduction year is shown.',
      };
    }
    const paidTaxYear = taxYearLabel(taxYearStartYear(actual));
    const beyondLimit = actual > statutoryDue;
    if (!beyondLimit) {
      return {
        ...base,
        status: 'PAID_WITHIN_LIMIT',
        isConditional: false,
        actualPaymentDate: toIsoDate(actual),
        deductionTaxYear: accrualTaxYear,
        deferred: false,
        note: `Paid on ${toIsoDate(actual)}, within the ${statutoryLimitDays}-day Section 15 limit (due ${base.statutoryDueDate}). Clause (g) does not restrict the deduction; it follows the normal tax year (${accrualTaxYear}).`,
      };
    }
    if (taxYearStartYear(actual) > accrualStart) {
      return {
        ...base,
        status: 'DEFERRED_TO_PAYMENT_YEAR',
        isConditional: false,
        actualPaymentDate: toIsoDate(actual),
        deductionTaxYear: paidTaxYear,
        deferred: true,
        note: `Paid on ${toIsoDate(actual)}, beyond the ${statutoryLimitDays}-day limit (due ${base.statutoryDueDate}) and in a later tax year. ${provision} allows the buyer's deduction only in the year of actual payment (${paidTaxYear}) instead of ${accrualTaxYear}. Paying before the return due date does not help for this clause (Section 37(3) excludes clause (g)).`,
      };
    }
    return {
      ...base,
      status: 'PAID_LATE_SAME_TAX_YEAR',
      isConditional: false,
      actualPaymentDate: toIsoDate(actual),
      deductionTaxYear: accrualTaxYear,
      deferred: false,
      note: `Paid on ${toIsoDate(actual)}, beyond the ${statutoryLimitDays}-day limit but still in tax year ${accrualTaxYear}, so the deduction year does not move. Section 16 interest on the delay still applies.`,
    };
  }

  // No actual payment date: conditional estimate only, never a deduction year.
  const proposedBeyondLimit = proposedCreditDays > statutoryLimitDays;
  const proposedTaxYearStart = taxYearStartYear(proposedDue);
  const marchEnd = `31 Mar ${accrualStart + 1}`;
  let note;
  let scenario;
  if (!proposedBeyondLimit) {
    scenario = 'WITHIN_LIMIT_IF_PAID_AS_PROPOSED';
    note = `Conditional estimate: if the buyer pays by the proposed date (${base.proposedDueDate}) it is within the ${statutoryLimitDays}-day limit and clause (g) does not restrict the deduction. If payment actually slips past ${base.statutoryDueDate}, enter the actual payment date to re-check.`;
  } else if (proposedTaxYearStart > accrualStart) {
    scenario = 'WOULD_DEFER_IF_PAID_AS_PROPOSED';
    note = `Conditional estimate (actual payment date not entered): the proposed ${proposedCreditDays}-day term is beyond the ${statutoryLimitDays}-day limit. If the buyer really pays on ${base.proposedDueDate}, that is after ${marchEnd}, so ${provision} would move the deduction from ${accrualTaxYear} to the year of payment (${taxYearLabel(proposedTaxYearStart)}). Paying before ${marchEnd} would avoid the shift. The actual payment date decides, not the proposed one.`;
  } else {
    scenario = 'BEYOND_LIMIT_SAME_YEAR_IF_PAID_AS_PROPOSED';
    note = `Conditional estimate (actual payment date not entered): the proposed ${proposedCreditDays}-day term is beyond the ${statutoryLimitDays}-day limit, but ${base.proposedDueDate} is still within tax year ${accrualTaxYear}, so no year shift if the buyer pays then. If payment slips past ${marchEnd}, ${provision} would defer the deduction to the year of actual payment, with no return-due-date relief (Section 37(3) excludes clause (g)). Section 16 interest applies to the delay either way.`;
  }
  return {
    ...base,
    status: 'CONDITIONAL_ESTIMATE',
    isConditional: true,
    scenario,
    deductionTaxYear: null,
    deferred: null,
    note,
  };
}

const TAX_DISCLAIMER =
  'Awareness estimate only. The deduction year depends on the actual payment date and the buyer’s own facts; confirm with a Chartered Accountant. Not legal or tax advice.';

/**
 * Evaluates statutory payment protections conditionally based on enterprise type,
 * pre-contract Udyam registration, written agreement status, and actual acceptance date.
 *
 * `actualPaymentDateIso` is optional. Without it, tax-year effects are shown as conditional estimates.
 * `asOfDateIso` selects which RBI Bank Rate applies to interest estimates (defaults to today).
 */
export function evaluateMsmeStatutoryRules({
  businessType = BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL,
  hasPreContractUdyam = true,
  hasWrittenAgreement = true,
  proposedCreditDays = 60,
  balanceDueAmount = 0,
  orderDateIso = todayIso(),
  actualPaymentDateIso = null,
  asOfDateIso = todayIso(),
}) {
  const statutoryLimitDays = hasWrittenAgreement ? 45 : 15;
  const credit = Number.isFinite(Number(proposedCreditDays)) ? Math.max(0, Number(proposedCreditDays)) : 0;

  // Wholesale & retail traders: registered for Priority Sector Lending only.
  if (businessType === BUSINESS_TYPES.WHOLESALE_DISTRIBUTOR) {
    return {
      isProtected: false,
      status: 'COMMERCIAL_ONLY',
      statutoryLimitDays: null,
      overdueDays: 0,
      headline: 'Commercial Credit Risk Mode (Wholesale Distributor)',
      explanation:
        'Wholesale and retail traders can register on Udyam for Priority Sector Lending, so MSMED Section 15 45-day payment caps and buyer tax-disallowance rules do not automatically apply. Manage risk via upfront advances and credit holds.',
      taxImpactNote: null,
      taxTiming: null,
      estimatedInterestOnDelay: 0,
      interestAssumption: null,
      negotiationHook: null,
      odrPortalUrl: null,
      disclaimer: 'Commercial risk assessment only; not legal or tax advice.',
    };
  }

  // Medium units or suppliers without active Micro/Small Udyam before contract date.
  if (businessType !== BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL || !hasPreContractUdyam) {
    return {
      isProtected: false,
      status: 'ELIGIBILITY_UNVERIFIED',
      statutoryLimitDays: null,
      overdueDays: 0,
      headline: 'Statutory 45-Day Protection Not Active',
      explanation: !hasPreContractUdyam
        ? 'MSMED Section 15 delayed-payment protection generally requires active Micro or Small Udyam registration prior to the contract date. Complete registration before future credit deals.'
        : 'Section 15 payment caps and Section 37(2)(g) tax rules apply specifically to eligible Micro and Small enterprises, not Medium or unregistered units.',
      taxImpactNote: null,
      taxTiming: null,
      estimatedInterestOnDelay: 0,
      interestAssumption: null,
      negotiationHook: null,
      odrPortalUrl: null,
      disclaimer: 'Informational awareness only; confirm eligibility with your CA.',
    };
  }

  const timing = assessDeductionTiming({
    acceptanceDateIso: orderDateIso,
    statutoryLimitDays,
    proposedCreditDays: credit,
    actualPaymentDateIso,
  });

  // Delay beyond the Section 15 limit: from the actual payment date when known, else from the proposed term.
  let overdueDays = Math.max(0, credit - statutoryLimitDays);
  if (timing.actualPaymentDate) {
    const lateBy = (parseIsoDate(timing.actualPaymentDate) - parseIsoDate(timing.statutoryDueDate)) / 86_400_000;
    overdueDays = Math.max(0, Math.round(lateBy));
  }
  const exceedsLimit = overdueDays > 0;

  const rate = getSection16Rate(asOfDateIso);
  const interestEstimate = estimateSection16Interest(balanceDueAmount, overdueDays, rate.annualRate);
  const interestAssumption = {
    bankRate: rate.bankRate,
    annualRate: rate.annualRate,
    multiplier: rate.multiplier,
    rateEffectiveFrom: rate.effectiveFrom,
    rateVerified: rate.verified,
    source: rate.source,
    asOf: asOfDateIso,
    caveat:
      'Uses the Bank Rate in force on the as-of date; if RBI changes the rate during the delay the actual interest can differ.',
  };

  if (!exceedsLimit) {
    return {
      isProtected: true,
      status: 'COMPLIANT',
      statutoryLimitDays,
      overdueDays: 0,
      headline: `Within Statutory ${statutoryLimitDays}-Day Cap (MSMED Sec. 15)`,
      explanation: hasWrittenAgreement
        ? `Proposed credit terms stay within the 45-day maximum written limit (statutory due date: ${timing.statutoryDueDate || 'N/A'}) for eligible Micro/Small manufacturers.`
        : `Without a written credit agreement, payment is due within 15 days from acceptance (statutory due date: ${timing.statutoryDueDate || 'N/A'}).`,
      taxImpactNote: timing.actualPaymentDate ? timing.note : null,
      taxTiming: timing,
      estimatedInterestOnDelay: 0,
      interestAssumption,
      negotiationHook: null,
      odrPortalUrl: 'https://odr.msme.gov.in/',
      disclaimer: 'Conditional on verified Micro/Small Udyam registration and acceptance date. Not legal advice.',
    };
  }

  const headline = timing.actualPaymentDate
    ? `Paid ${overdueDays} Days After the Statutory ${statutoryLimitDays}-Day Cap`
    : `${credit} Days Exceeds Statutory ${statutoryLimitDays}-Day Cap`;

  const interestSentence = `Section 16 compound interest runs at 3x the RBI Bank Rate (${pct(rate.bankRate)}% as of ${asOfDateIso}, so ~${pct(rate.annualRate)}% p.a., monthly rests) and is not deductible for the buyer.`;

  return {
    isProtected: true,
    status: 'EXCEEDS_STATUTORY_LIMIT',
    statutoryLimitDays,
    overdueDays,
    headline,
    explanation: `For eligible Micro/Small manufacturers${hasWrittenAgreement ? ' with a written agreement' : ' without a written agreement'}, MSMED Act Section 15 caps payment at ${statutoryLimitDays} days from acceptance (due ${timing.statutoryDueDate})—even if a buyer asks for ${credit} days.`,
    taxImpactNote: `${timing.note} ${interestSentence}`,
    taxTiming: timing,
    estimatedInterestOnDelay: interestEstimate,
    interestAssumption,
    negotiationHook: `Use the ${statutoryLimitDays}-day statutory cap constructively to negotiate faster settlement and an upfront advance.`,
    odrPortalUrl: 'https://odr.msme.gov.in/',
    disclaimer:
      'Conditional on verified pre-contract Micro/Small Udyam status and acceptance date. Fresh delayed-payment disputes can be explored on the MSME ODR Portal (odr.msme.gov.in). Not legal advice.',
  };
}
