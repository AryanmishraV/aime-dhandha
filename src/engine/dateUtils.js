// Calendar-date helpers. All arithmetic is done in UTC on plain YYYY-MM-DD dates so results
// do not change with the device time zone or daylight-saving rules.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** True for undefined, null and blank strings: "not provided", as opposed to provided-but-invalid. */
export function isBlank(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

/** Parses a strict YYYY-MM-DD string into UTC-midnight milliseconds, or null if invalid. */
export function parseIsoDate(value) {
  if (typeof value !== 'string') return null;
  const m = ISO_DATE.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  // Reject roll-overs such as 2026-02-31.
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return ms;
}

export function toIsoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(ms, days) {
  return ms + days * DAY_MS;
}

export function daysBetween(fromMs, toMs) {
  return Math.round((toMs - fromMs) / DAY_MS);
}

/** Today's calendar date on the device (local date, not UTC), as YYYY-MM-DD. */
export function todayIso() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${mm}-${dd}`;
}

/**
 * Indian tax year (and financial year) runs 1 April to 31 March.
 * Returns the calendar year in which the tax year starts, e.g. 2026 for 1 Apr 2026 - 31 Mar 2027.
 */
export function taxYearStartYear(ms) {
  const d = new Date(ms);
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

/** "2026-27" style label for the tax year starting in the given calendar year. */
export function taxYearLabel(startYear) {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}
