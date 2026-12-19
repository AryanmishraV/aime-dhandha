// Regulatory parameters that change over time live here, with their effective dates and sources,
// so an update is a one-line addition rather than an edit scattered across the engine.
//
// To record a new RBI Bank Rate: add an entry at the TOP of BANK_RATE_SCHEDULE with the new
// effective date, rate and the RBI press-release reference, then run `npm test`.

import { parseIsoDate } from './dateUtils.js';

/** MSMED Act, 2006, Section 16: compound interest at three times the Bank Rate notified by RBI, monthly rests. */
export const SECTION_16_MULTIPLIER = 3;

/**
 * RBI Bank Rate history, newest first.
 * `effectiveFrom` is the date the rate applies from (null = open-ended/older than the record).
 * `verified` is true only when the value was checked against an official RBI document.
 */
export const BANK_RATE_SCHEDULE = [
  {
    effectiveFrom: '2026-12-04',
    annualRate: 0.0625,
    verified: true,
    // RBI's resolution states the Bank Rate "stands adjusted at 6.25 per cent" and does not give a
    // separate effective date, so the announcement date (4 Dec 2026) is used.
    source: {
      title: 'Monetary Policy Statement, 2026-27: Resolution of the Monetary Policy Committee, December 2 to 4, 2026',
      pressRelease: '2026-2027/1638',
      date: '2026-12-04',
      url: 'https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=64116',
    },
  },
  {
    effectiveFrom: null,
    annualRate: 0.0575,
    verified: false,
    // Carried over from earlier versions of this app; not re-verified against an RBI document.
    source: {
      title: 'Previous Bank Rate used by earlier versions of this app (5.75%); not independently re-verified',
      pressRelease: null,
      date: null,
      url: 'https://www.rbi.org.in/',
    },
  },
];

/**
 * Returns the Bank Rate entry in force on `asOfIso` (YYYY-MM-DD).
 * Falls back to the newest entry if the date is missing or invalid.
 */
export function getBankRate(asOfIso, schedule = BANK_RATE_SCHEDULE) {
  const asOf = parseIsoDate(asOfIso);
  if (asOf === null) return schedule[0];
  for (const entry of schedule) {
    if (entry.effectiveFrom === null) return entry;
    if (asOf >= parseIsoDate(entry.effectiveFrom)) return entry;
  }
  return schedule[schedule.length - 1];
}

/** Section 16 annual interest rate (3x Bank Rate) in force on `asOfIso`, with its provenance. */
export function getSection16Rate(asOfIso, schedule = BANK_RATE_SCHEDULE) {
  const bank = getBankRate(asOfIso, schedule);
  return {
    bankRate: bank.annualRate,
    annualRate: bank.annualRate * SECTION_16_MULTIPLIER,
    multiplier: SECTION_16_MULTIPLIER,
    effectiveFrom: bank.effectiveFrom,
    verified: bank.verified,
    source: bank.source,
  };
}

// Backward-compatible constants: the newest known rate. Prefer getBankRate()/getSection16Rate().
export const RBI_BANK_RATE_ANNUAL = BANK_RATE_SCHEDULE[0].annualRate;
export const SECTION_16_ANNUAL_RATE = RBI_BANK_RATE_ANNUAL * SECTION_16_MULTIPLIER;

/** Official references for the provisions this engine describes. */
export const LEGAL_REFERENCES = {
  taxAct2025: {
    provision: 'Income-tax Act, 2025, Section 37(2)(g) and 37(3)',
    url: 'https://www.incometaxindia.gov.in/',
    note:
      'Section 37(2)(g): amount payable to a micro or small enterprise beyond the time limit in Section 15 of the MSMED Act, 2006 is deductible only on actual payment. Section 37(3) (payment on or before the return due date) applies to sub-section (2) amounts except clause (g).',
  },
  taxAct1961: {
    provision: 'Income-tax Act, 1961, Section 43B(h) (predecessor, tax years before 2026-27)',
    url: 'https://www.incometaxindia.gov.in/',
  },
  msmedAct: {
    provision: 'MSMED Act, 2006, Sections 15 and 16',
    url: 'https://odr.msme.gov.in/',
  },
};

/** First tax year of the Income-tax Act, 2025: 1 April 2026. */
export const INCOME_TAX_ACT_2025_START = '2026-04-01';
