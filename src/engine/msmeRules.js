// Layer 2: Deterministic Indian MSME Statutory Payment-Rule Engine
// Awareness tool only — never legal or tax advice.

export const RBI_BANK_RATE_ANNUAL = 0.0575; // 5.75% RBI Bank Rate
export const SECTION_16_MULTIPLIER = 3;
export const SECTION_16_ANNUAL_RATE = RBI_BANK_RATE_ANNUAL * SECTION_16_MULTIPLIER; // 17.25% p.a.

export const BUSINESS_TYPES = {
  MANUFACTURER_MICRO_SMALL: 'manufacturer_micro_small',
  WHOLESALE_DISTRIBUTOR: 'wholesale_distributor',
  MEDIUM_OR_UNREGISTERED: 'medium_or_unregistered',
};

/**
 * Evaluates actual transaction dates against the financial-year boundary (31 March).
 * Under Section 37(2)(g) of the Income-tax Act, 2025 (effective 1 April 2026) and Section 37(3):
 * - Paying within the MSMED Sec. 15 limit (15/45 days) preserves deduction in the tax year of accrual,
 *   even if the payment lands in April of the next tax year.
 * - Paying BEYOND the Sec. 15 limit in a later tax year (past 31 March) defers the buyer's deduction
 *   to the tax year of actual payment; paying before the ITR filing due date does NOT rescue clause (g).
 */
function checkFiscalYearEndExposure(orderDateIso, statutoryLimitDays, proposedCreditDays) {
  const start = orderDateIso ? new Date(orderDateIso) : new Date();
  if (Number.isNaN(start.getTime())) {
    return {
      defersTaxDeduction: false,
      statutoryDueDate: null,
      proposedDueDate: null,
      fyEndLabel: '31 Mar',
    };
  }

  const statutoryDue = new Date(start);
  statutoryDue.setDate(statutoryDue.getDate() + statutoryLimitDays);

  const proposedDue = new Date(start);
  proposedDue.setDate(proposedDue.getDate() + proposedCreditDays);

  // Indian tax year runs 1 April to 31 March
  const fyEndYear = start.getMonth() >= 3 ? start.getFullYear() + 1 : start.getFullYear();
  const march31 = new Date(fyEndYear, 2, 31, 23, 59, 59);

  const exceedsStatutoryLimit = proposedCreditDays > statutoryLimitDays;
  const paidInNextTaxYear = proposedDue > march31;
  const defersTaxDeduction = exceedsStatutoryLimit && paidInNextTaxYear;

  return {
    defersTaxDeduction,
    statutoryDueDate: statutoryDue.toISOString().slice(0, 10),
    proposedDueDate: proposedDue.toISOString().slice(0, 10),
    fyEndLabel: `31 Mar ${fyEndYear}`,
  };
}

/**
 * Estimates compound interest with monthly rests under Section 16 of MSMED Act, 2006.
 */
export function estimateSection16Interest(unpaidAmount, overdueDays) {
  if (unpaidAmount <= 0 || overdueDays <= 0) return 0;
  const monthsOverdue = overdueDays / 30;
  const monthlyRate = SECTION_16_ANNUAL_RATE / 12;
  const compounded = unpaidAmount * Math.pow(1 + monthlyRate, monthsOverdue);
  return Math.round(compounded - unpaidAmount);
}

/**
 * Evaluates statutory payment protections conditionally based on enterprise type,
 * pre-contract Udyam registration, written agreement status, and actual acceptance date.
 */
export function evaluateMsmeStatutoryRules({
  businessType = BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL,
  hasPreContractUdyam = true,
  hasWrittenAgreement = true,
  proposedCreditDays = 60,
  balanceDueAmount = 0,
  orderDateIso = new Date().toISOString().slice(0, 10),
}) {
  const statutoryLimitDays = hasWrittenAgreement ? 45 : 15;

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
      estimatedInterestOnDelay: 0,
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
      estimatedInterestOnDelay: 0,
      negotiationHook: null,
      odrPortalUrl: null,
      disclaimer: 'Informational awareness only; confirm eligibility with your CA.',
    };
  }

  const exceedsLimit = proposedCreditDays > statutoryLimitDays;
  const overdueDays = Math.max(0, proposedCreditDays - statutoryLimitDays);
  const interestEstimate = estimateSection16Interest(balanceDueAmount, overdueDays);
  const fyCheck = checkFiscalYearEndExposure(orderDateIso, statutoryLimitDays, proposedCreditDays);

  if (!exceedsLimit) {
    return {
      isProtected: true,
      status: 'COMPLIANT',
      statutoryLimitDays,
      overdueDays: 0,
      headline: `Within Statutory ${statutoryLimitDays}-Day Cap (MSMED Sec. 15)`,
      explanation: hasWrittenAgreement
        ? `Proposed credit terms stay within the 45-day maximum written limit (statutory due date: ${fyCheck.statutoryDueDate || 'N/A'}) for eligible Micro/Small manufacturers.`
        : `Without a written credit agreement, payment is due within 15 days from acceptance (statutory due date: ${fyCheck.statutoryDueDate || 'N/A'}).`,
      taxImpactNote: null,
      estimatedInterestOnDelay: 0,
      negotiationHook: null,
      odrPortalUrl: 'https://odr.msme.gov.in/',
      disclaimer: 'Conditional on verified Micro/Small Udyam registration and acceptance date. Not legal advice.',
    };
  }

  const taxImpactNote = fyCheck.defersTaxDeduction
    ? `Tax-year deduction deferral (${fyCheck.proposedDueDate} crosses ${fyCheck.fyEndLabel}): Because payment exceeds the ${statutoryLimitDays}-day Section 15 limit and lands in the next tax year, Section 37(2)(g) of the Income-tax Act, 2025 allows the buyer's expense deduction only in the tax year of actual payment—and Section 37(3) excludes clause (g) from the ITR filing-deadline relief.`
    : `Buyer compliance leverage: Based on this order date, payment on ${fyCheck.proposedDueDate} falls within the same tax year (before ${fyCheck.fyEndLabel}), but delaying past ${statutoryLimitDays} days (${fyCheck.statutoryDueDate}) triggers non-deductible Section 16 compound interest at 3x RBI Bank Rate (~${(SECTION_16_ANNUAL_RATE * 100).toFixed(2)}% p.a. monthly rests). If actual payment slips past ${fyCheck.fyEndLabel}, Section 37(2)(g) defers the buyer's deduction to the year of payment without ITR-deadline relief.`;

  return {
    isProtected: true,
    status: 'EXCEEDS_STATUTORY_LIMIT',
    statutoryLimitDays,
    overdueDays,
    headline: `${proposedCreditDays} Days Exceeds Statutory ${statutoryLimitDays}-Day Cap`,
    explanation: `For eligible Micro/Small manufacturers${hasWrittenAgreement ? ' with a written agreement' : ' without a written agreement'}, MSMED Act Section 15 caps payment at ${statutoryLimitDays} days from acceptance (due ${fyCheck.statutoryDueDate})—even if a buyer asks for ${proposedCreditDays} days.`,
    taxImpactNote,
    estimatedInterestOnDelay: interestEstimate,
    negotiationHook: `Use the ${statutoryLimitDays}-day statutory cap constructively to negotiate faster settlement and an upfront advance.`,
    odrPortalUrl: 'https://odr.msme.gov.in/',
    disclaimer:
      'Conditional on verified pre-contract Micro/Small Udyam status and acceptance date. Fresh delayed-payment disputes can be explored on the MSME ODR Portal (odr.msme.gov.in). Not legal advice.',
  };
}
