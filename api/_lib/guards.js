// Request guards for api/extract-deal.js. Files starting with "_" under api/ are not deployed as routes.

export const MAX_CHARS = 600;
export const WINDOW_MS = 60_000;
export const MAX_PER_WINDOW = 10;
export const MAX_TRACKED_CLIENTS = 1000;

export const LIMITS = {
  orderValue: 1e10,
  rawMaterial: 1e10,
  labour: 1e10,
  transport: 1e10,
  electricity: 1e10,
  other: 1e10,
  totalCost: 1e10,
  creditDays: 730,
  advancePercent: 100,
};
export const FIELDS = Object.keys(LIMITS);

/**
 * Best-effort, in-memory sliding-window limiter.
 * LIMITATION: every serverless instance has its own counter and counters reset on cold start,
 * so the real limit is roughly (limit x number of warm instances). It deters casual abuse only;
 * set a spend limit on the Anthropic account for hard protection.
 */
export function createRateLimiter({ windowMs = WINDOW_MS, max = MAX_PER_WINDOW, maxClients = MAX_TRACKED_CLIENTS, now = Date.now } = {}) {
  const hits = new Map();
  return {
    isLimited(key) {
      const t = now();
      if (hits.size > maxClients) hits.clear();
      const recent = (hits.get(key) || []).filter((ts) => t - ts < windowMs);
      recent.push(t);
      hits.set(key, recent);
      return recent.length > max;
    },
    reset() {
      hits.clear();
    },
  };
}

/** Prefers platform-set headers; the first x-forwarded-for entry is only a fallback. */
export function clientIp(req) {
  const h = req.headers || {};
  const first = (v) => String(v || '').split(',')[0].trim();
  return first(h['x-vercel-forwarded-for']) || first(h['x-real-ip']) || first(h['x-forwarded-for']) || 'unknown';
}

/**
 * Browser same-origin check. This stops other websites from calling the endpoint from a visitor's browser,
 * but it is NOT authentication: any non-browser client can send a forged Origin header.
 */
export function sameOrigin(req) {
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** Returns the trimmed transcript string, or null if it is not a non-empty string within MAX_CHARS. */
export function validateTranscript(body) {
  if (!body || typeof body !== 'object') return null;
  const t = body.transcript;
  if (typeof t !== 'string') return null;
  const trimmed = t.trim();
  if (!trimmed || trimmed.length > MAX_CHARS) return null;
  return trimmed;
}

/** Keeps only finite, non-negative numbers within each field's allowed range. */
export function clean(raw) {
  const out = {};
  for (const f of FIELDS) {
    const v = raw?.[f];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= LIMITS[f]) out[f] = Math.round(v);
  }
  return out;
}
