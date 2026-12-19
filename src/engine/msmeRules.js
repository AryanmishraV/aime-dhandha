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
import { addDays, isBlank, parseIsoDate, taxYearLabel, taxYearStartYear, toIsoDate, todayIso } from './dateUtils.js';

// Re-exported for backward compatibility; rates themselves live in regulatoryConfig.js.
export { BANK_RATE_SCHEDULE, SECTION_16_MULTIPLIER, RBI_BANK_RATE_ANNUAL, SECTION_16_ANNUAL_RATE };

export const BUSINESS_TYPES = {
  MANUFACTURER_MICRO_SMALL: 'manufacturer_micro_small',
  WHOLESALE_DISTRIBUTOR: 'wholesale_distributor',
  MEDIUM_OR_UNREGISTERED: 'medium_or_unregistered',
};

/** Whether the buyer objected in writing to the goods/services within 15 days of delivery (Section 2(b)). */
export const BUYER_OBJECTION = { NONE: 'none', RAISED: 'raised', UNKNOWN: 'unknown' };

/** How the legal acceptance date was arrived at. */
export const ACCEPTANCE_BASIS = {
  RECORDED: 'ACCEPTANCE_RECORDED',
  DEEMED_FROM_DELIVERY: 'DEEMED_FROM_DELIVERY',
  OBJECTION_REMOVED: 'OBJECTION_REMOVED',
};

const pct = (rate) => (rate * 100).toFixed(2);

const TAX_DISCLAIMER =
  'Awareness estimate only. The deduction year depends on the actual payment date and the buyer’s own facts; confirm with a Chartered Accountant. Not legal or tax advice.';

const CLOCK_NOTE = 'The order date and the invoice date do not start the Section 15 clock.';

/**
 * Estimates MSMED Act Section 16 interest: COMPOUND interest with monthly rests at three times the RBI Bank Rate.
 * Whole 30-day months are compounded (principal x (1 + annualRate/12)^months); the remaining days accrue simple
 * interest on the compounded sum, because that part has not yet reached a monthly rest.
 * This is an estimate: the Bank Rate can change during a delay, and real rests fall on calendar months, not 30 days.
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
 * Works out the date that starts the Section 15 clock, and how sure we are of it.
 *
 * MSMED Act, 2006, Section 15 counts the 45-day maximum (and the 15-day "appointed day" period) from the
 * DAY OF ACCEPTANCE OR DEEMED ACCEPTANCE, defined in the Explanation to Section 2(b):
 *  - the day of actual delivery of goods / rendering of services; or
 *  - if the buyer objects IN WRITING within 15 days of delivery, the day the supplier removes the objection.
 * If the buyer makes no written objection within 15 days of delivery, the day of actual delivery is the day of
 * deemed acceptance.
 *
 * The ORDER date and the INVOICE date are never used as the acceptance date. They are only checked for
 * consistency with the other dates.
 *
 * Statuses:
 *  - CONFIRMED          legal acceptance date known (dateIso set, confirmed true)
 *  - PROVISIONAL        delivery date known but the written-objection question is unanswered; dateIso is the
 *                       delivery date, confirmed false, and no tax-year result may rest on it
 *  - PENDING_OBJECTION  buyer objected and the objection is not removed yet: acceptance has not happened
 *  - MISSING            nothing usable was provided
 *  - INVALID            an unparseable date or dates that contradict each other (see `issues`)
 */
export function resolveAcceptanceDate({
  orderDateIso,
  invoiceDateIso,
  deliveryDateIso,
  acceptanceDateIso,
  buyerObjection = BUYER_OBJECTION.UNKNOWN,
  objectionRemovedDateIso,
} = {}) {
  const fields = { orderDateIso, invoiceDateIso, deliveryDateIso, acceptanceDateIso, objectionRemovedDateIso };
  const ms = {};
  const issues = [];
  for (const [field, raw] of Object.entries(fields)) {
    if (isBlank(raw)) {
      ms[field] = null;
      continue;
    }
    ms[field] = parseIsoDate(raw);
    if (ms[field] === null) issues.push({ field, reason: 'invalid_date' });
  }
  const mustNotPrecede = (later, earlier, reason) => {
    if (ms[later] !== null && ms[earlier] !== null && ms[later] < ms[earlier]) issues.push({ field: later, reason });
  };
  mustNotPrecede('deliveryDateIso', 'orderDateIso', 'before_order_date');
  mustNotPrecede('acceptanceDateIso', 'orderDateIso', 'before_order_date');
  mustNotPrecede('acceptanceDateIso', 'deliveryDateIso', 'before_delivery_date');
  mustNotPrecede('invoiceDateIso', 'orderDateIso', 'before_order_date');
  mustNotPrecede('objectionRemovedDateIso', 'deliveryDateIso', 'before_delivery_date');

  const result = (status, dateMs, basis, confirmed, note) => ({
    status,
    dateIso: dateMs === null ? null : toIsoDate(dateMs),
    basis,
    confirmed,
    issues,
    note,
  });

  if (issues.length > 0) {
    return result(
      'INVALID',
      null,
      null,
      false,
      'One or more dates are invalid or contradict each other (for example delivery before the order date), so no acceptance date, due date or tax-year result is shown. Check the dates entered.',
    );
  }

  const objection = buyerObjection === BUYER_OBJECTION.NONE || buyerObjection === BUYER_OBJECTION.RAISED
    ? buyerObjection
    : BUYER_OBJECTION.UNKNOWN;

  if (ms.acceptanceDateIso !== null) {
    return result(
      'CONFIRMED',
      ms.acceptanceDateIso,
      ACCEPTANCE_BASIS.RECORDED,
      true,
      `Acceptance date ${toIsoDate(ms.acceptanceDateIso)} used as entered (Section 2(b), MSMED Act).`,
    );
  }

  if (objection === BUYER_OBJECTION.RAISED) {
    if (ms.objectionRemovedDateIso !== null) {
      return result(
        'CONFIRMED',
        ms.objectionRemovedDateIso,
        ACCEPTANCE_BASIS.OBJECTION_REMOVED,
        true,
        `The buyer objected in writing, so the day of acceptance is the day the supplier removed the objection (${toIsoDate(ms.objectionRemovedDateIso)}) under Section 2(b).`,
      );
    }
    return result(
      'PENDING_OBJECTION',
      null,
      null,
      false,
      `The buyer objected in writing and the objection has not been removed, so acceptance has not happened and no Section 15 due date can be calculated. ${CLOCK_NOTE}`,
    );
  }

  if (ms.deliveryDateIso !== null) {
    const d = toIsoDate(ms.deliveryDateIso);
    if (objection === BUYER_OBJECTION.NONE) {
      return result(
        'CONFIRMED',
        ms.deliveryDateIso,
        ACCEPTANCE_BASIS.DEEMED_FROM_DELIVERY,
        true,
        `No written objection within 15 days of delivery, so the day of actual delivery (${d}) is the day of deemed acceptance under Section 2(b).`,
      );
    }
    return result(
      'PROVISIONAL',
      ms.deliveryDateIso,
      ACCEPTANCE_BASIS.DEEMED_FROM_DELIVERY,
      false,
      `Provisional: delivery was on ${d}, but it is not confirmed whether the buyer objected in writing within 15 days. With no objection, ${d} is the day of deemed acceptance; with one, the clock starts only when the objection is removed. Tax-year results stay conditional until this is confirmed. ${CLOCK_NOTE}`,
    );
  }

  return result(
    'MISSING',
    null,
    null,
    false,
    `Acceptance date not known. Enter the delivery date and whether the buyer objected in writing to see the Section 15 due date. ${CLOCK_NOTE}`,
  );
}

/** Timing result used when there is no usable acceptance date: no due date and no deduction year. */
function unavailableTiming({ status, note }) {
  const statusMap = { MISSING: 'ACCEPTANCE_DATE_MISSING', PENDING_OBJECTION: 'ACCEPTANCE_PENDING', INVALID: 'INVALID_DATE' };
  return {
    status: statusMap[status] || 'INVALID_DATE',
    isConditional: true,
    acceptanceConfirmed: false,
    statutoryDueDate: null,
    proposedDueDate: null,
    accrualTaxYear: null,
    deductionTaxYear: null,
    deferred: null,
    provision: null,
    note,
    disclaimer: TAX_DISCLAIMER,
  };
}

/**
 * Income-tax Act, 2025, Section 37 deduction timing for the BUYER.
 *
 * Rule modelled (see regulatoryConfig.LEGAL_REFERENCES):
 *  - Section 37(1): the sums listed in sub-section (2) are deductible only in the tax year they are actually paid.
 *  - Section 37(2)(g): an amount payable to a micro or small enterprise beyond the time limit specified in
 *    section 15 of the MSMED Act, 2006.
 *  - Section 37(3): payment after the liability year but on or before the return due date still counts for the
 *    liability year, but NOT for clause (g).
 *  - So paid within the Section 15 limit: no clause (g) restriction; the deduction follows the normal year.
 *
 * `acceptanceDateIso` must be the LEGAL acceptance / deemed-acceptance date (see resolveAcceptanceDate), never an
 * order or invoice date. Set `acceptanceConfirmed: false` when it is only provisional.
 *
 * A deduction year is returned ONLY when all of these hold: the acceptance date is valid and confirmed, an actual
 * payment date was entered, it is not before acceptance, and it is not after `asOfDateIso` (a future date is a plan,
 * not an actual payment). In every other case the result is conditional and `deductionTaxYear` is null.
 */
export function assessDeductionTiming({
  acceptanceDateIso,
  acceptanceConfirmed = true,
  statutoryLimitDays,
  proposedCreditDays,
  actualPaymentDateIso = null,
  asOfDateIso = todayIso(),
}) {
  if (isBlank(acceptanceDateIso)) {
    return unavailableTiming({
      status: 'MISSING',
      note: 'Enter the delivery date and whether the buyer objected in writing to check tax-year timing.',
    });
  }
  const acceptance = parseIsoDate(acceptanceDateIso);
  if (acceptance === null) {
    return unavailableTiming({ status: 'INVALID', note: 'Enter a valid acceptance date to check tax-year timing.' });
  }

  const confirmed = acceptanceConfirmed !== false;
  const asOf = parseIsoDate(asOfDateIso) ?? parseIsoDate(todayIso());
  const statutoryDue = addDays(acceptance, statutoryLimitDays);
  const proposedDue = addDays(acceptance, proposedCreditDays);
  const accrualStart = taxYearStartYear(acceptance);
  const accrualTaxYear = taxYearLabel(accrualStart);
  const provision =
    acceptance >= parseIsoDate(INCOME_TAX_ACT_2025_START)
      ? 'Section 37(2)(g), Income-tax Act, 2025'
      : 'Section 43B(h), Income-tax Act, 1961 (predecessor provision)';

  const base = {
    acceptanceDate: toIsoDate(acceptance),
    acceptanceConfirmed: confirmed,
    statutoryDueDate: toIsoDate(statutoryDue),
    proposedDueDate: toIsoDate(proposedDue),
    accrualTaxYear,
    provision,
    disclaimer: TAX_DISCLAIMER,
  };

  if (!isBlank(actualPaymentDateIso)) {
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
    if (actual > asOf) {
      return {
        ...base,
        status: 'FUTURE_PAYMENT_DATE',
        isConditional: true,
        deductionTaxYear: null,
        deferred: null,
        note: `The payment date ${toIsoDate(actual)} is after today's date (${toIsoDate(asOf)}), so it is a plan, not an actual payment. No deduction year is shown until the payment has actually been made.`,
      };
    }
    if (!confirmed) {
      return {
        ...base,
        status: 'ACCEPTANCE_NOT_CONFIRMED',
        isConditional: true,
        deductionTaxYear: null,
        deferred: null,
        note: `The acceptance date is only provisional (the buyer's written-objection status is not confirmed), so whether the payment on ${toIsoDate(actual)} was within the Section 15 limit cannot be stated. Confirm the objection status to see the deduction year.`,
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
      // The Act's wording does not say whether "beyond the limit" is tested at payment or at year-end. When the
      // limit lapsed only after the accrual year closed, flag that instead of presenting it as settled.
      const limitLapsedAfterYearEnd = statutoryDue >= Date.UTC(accrualStart + 1, 3, 1);
      const yearEndCaution = limitLapsedAfterYearEnd
        ? ` The ${statutoryLimitDays}-day limit ended after ${accrualTaxYear} had closed, and the Act's wording does not say whether lateness is tested at payment or at year-end, so confirm this year with a Chartered Accountant.`
        : '';
      return {
        ...base,
        status: 'DEFERRED_TO_PAYMENT_YEAR',
        isConditional: false,
        actualPaymentDate: toIsoDate(actual),
        deductionTaxYear: paidTaxYear,
        deferred: true,
        note: `Paid on ${toIsoDate(actual)}, beyond the ${statutoryLimitDays}-day limit (due ${base.statutoryDueDate}) and in a later tax year. ${provision} allows the buyer's deduction only in the year of actual payment (${paidTaxYear}) instead of ${accrualTaxYear}. Paying before the return due date does not help for this clause (Section 37(3) excludes clause (g)).${yearEndCaution}`,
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
  const provisionalPrefix = confirmed ? '' : 'Provisional acceptance date (written-objection status not confirmed). ';
  const proposedBeyondLimit = proposedCreditDays > statutoryLimitDays;
  const proposedTaxYearStart = taxYearStartYear(proposedDue);
  const marchEnd = `31 Mar ${accrualStart + 1}`;
  let note;
  let scenario;
  if (!proposedBeyondLimit) {
    scenario = 'WITHIN_LIMIT_IF_PAID_AS_PROPOSED';
    note = `${provisionalPrefix}Conditional estimate: if the buyer pays by the proposed date (${base.proposedDueDate}) it is within the ${statutoryLimitDays}-day limit and clause (g) does not restrict the deduction. If payment actually slips past ${base.statutoryDueDate}, enter the actual payment date to re-check.`;
  } else if (proposedTaxYearStart > accrualStart) {
    scenario = 'WOULD_DEFER_IF_PAID_AS_PROPOSED';
    note = `${provisionalPrefix}Conditional estimate (actual payment date not entered): the proposed ${proposedCreditDays}-day term is beyond the ${statutoryLimitDays}-day limit. If the buyer really pays on ${base.proposedDueDate}, that is after ${marchEnd}, so ${provision} would move the deduction from ${accrualTaxYear} to the year of payment (${taxYearLabel(proposedTaxYearStart)}). Paying before ${marchEnd} would avoid the shift. The actual payment date decides, not the proposed one.`;
  } else {
    scenario = 'BEYOND_LIMIT_SAME_YEAR_IF_PAID_AS_PROPOSED';
    note = `${provisionalPrefix}Conditional estimate (actual payment date not entered): the proposed ${proposedCreditDays}-day term is beyond the ${statutoryLimitDays}-day limit, but ${base.proposedDueDate} is still within tax year ${accrualTaxYear}, so no year shift if the buyer pays then. If payment slips past ${marchEnd}, ${provision} would defer the deduction to the year of actual payment, with no return-due-date relief (Section 37(3) excludes clause (g)). Section 16 interest applies to the delay either way.`;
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

/**
 * Evaluates statutory payment protections conditionally based on enterprise type,
 * pre-contract Udyam registration, written agreement status, and the legal acceptance date.
 *
 * Dates (all optional YYYY-MM-DD):
 *  - `orderDateIso`, `invoiceDateIso`: informational only; they never start the Section 15 clock.
 *  - `deliveryDateIso` + `buyerObjection` ('none' | 'raised' | 'unknown') + `objectionRemovedDateIso`:
 *    derive the acceptance / deemed-acceptance date (see resolveAcceptanceDate).
 *  - `acceptanceDateIso`: use directly when the acceptance date is already known.
 *  - `actualPaymentDateIso`: without it, tax-year effects are conditional estimates only.
 *  - `asOfDateIso`: selects the RBI Bank Rate and decides whether a payment date is in the future.
 * `proposedCreditDays` is read as days counted from acceptance.
 * Without a confirmed acceptance date the day-count comparison against the limit still runs, but no due date,
 * date-based lateness or deduction year is produced.
 */
export function evaluateMsmeStatutoryRules({
  businessType = BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL,
  hasPreContractUdyam = true,
  hasWrittenAgreement = true,
  proposedCreditDays = 60,
  balanceDueAmount = 0,
  orderDateIso = null,
  invoiceDateIso = null,
  deliveryDateIso = null,
  acceptanceDateIso = null,
  buyerObjection = BUYER_OBJECTION.UNKNOWN,
  objectionRemovedDateIso = null,
  actualPaymentDateIso = null,
  asOfDateIso = todayIso(),
}) {
  const credit = Number.isFinite(Number(proposedCreditDays)) ? Math.max(0, Number(proposedCreditDays)) : 0;
  // A written agreement may set a shorter payment period; 45 days is a ceiling, not an automatic entitlement.
  // The deal's proposed credit term is the agreed period when a written agreement exists.
  const statutoryLimitDays = hasWrittenAgreement ? Math.min(45, credit) : 15;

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
      acceptance: null,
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
      acceptance: null,
      estimatedInterestOnDelay: 0,
      interestAssumption: null,
      negotiationHook: null,
      odrPortalUrl: null,
      disclaimer: 'Informational awareness only; confirm eligibility with your CA.',
    };
  }

  const acceptance = resolveAcceptanceDate({
    orderDateIso,
    invoiceDateIso,
    deliveryDateIso,
    acceptanceDateIso,
    buyerObjection,
    objectionRemovedDateIso,
  });

  const timing = acceptance.dateIso
    ? assessDeductionTiming({
        acceptanceDateIso: acceptance.dateIso,
        acceptanceConfirmed: acceptance.confirmed,
        statutoryLimitDays,
        proposedCreditDays: credit,
        actualPaymentDateIso,
        asOfDateIso,
      })
    : unavailableTiming(acceptance);

  // Delay beyond the Section 15 limit: from the actual payment date when it is known and usable, otherwise from
  // the proposed term (days only, no dates).
  let overdueDays = Math.max(0, credit - statutoryLimitDays);
  let overdueBasis = 'PROPOSED_TERM';
  if (timing.actualPaymentDate) {
    const lateBy = (parseIsoDate(timing.actualPaymentDate) - parseIsoDate(timing.statutoryDueDate)) / 86_400_000;
    overdueDays = Math.max(0, Math.round(lateBy));
    overdueBasis = 'ACTUAL_PAYMENT';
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
    overdueBasis,
    caveat:
      'Uses the Bank Rate in force on the as-of date; if RBI changes the rate during the delay the actual interest can differ.',
  };

  const dueClause = timing.statutoryDueDate ? ` (statutory due date: ${timing.statutoryDueDate})` : '';

  if (!exceedsLimit) {
    return {
      isProtected: true,
      status: 'COMPLIANT',
      statutoryLimitDays,
      overdueDays: 0,
      headline: `Within Statutory ${statutoryLimitDays}-Day Cap (MSMED Sec. 15)`,
      explanation: hasWrittenAgreement
        ? `Proposed credit terms stay within the 45-day maximum written limit${dueClause} for eligible Micro/Small manufacturers.`
        : `Without a written credit agreement, payment is due within 15 days from acceptance${dueClause}.`,
      taxImpactNote: timing.actualPaymentDate ? timing.note : null,
      taxTiming: timing,
      acceptance,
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
    explanation: `For eligible Micro/Small manufacturers${hasWrittenAgreement ? ' with a written agreement' : ' without a written agreement'}, MSMED Act Section 15 caps payment at ${statutoryLimitDays} days from acceptance or deemed acceptance${timing.statutoryDueDate ? ` (due ${timing.statutoryDueDate})` : ''}—even if a buyer asks for ${credit} days.`,
    taxImpactNote: `${timing.note} ${interestSentence}`,
    taxTiming: timing,
    acceptance,
    estimatedInterestOnDelay: interestEstimate,
    interestAssumption,
    negotiationHook: `Use the ${statutoryLimitDays}-day statutory cap constructively to negotiate faster settlement and an upfront advance.`,
    odrPortalUrl: 'https://odr.msme.gov.in/',
    disclaimer:
      'Conditional on verified pre-contract Micro/Small Udyam status and acceptance date. Fresh delayed-payment disputes can be explored on the MSME ODR Portal (odr.msme.gov.in). Not legal advice.',
  };
}
