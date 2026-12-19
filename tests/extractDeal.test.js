import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/extract-deal.js';
import {
  MAX_CHARS,
  MAX_PER_WINDOW,
  clean,
  clientIp,
  createRateLimiter,
  sameOrigin,
  validateTranscript,
} from '../api/_lib/guards.js';

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
let ipCounter = 0;
const makeReq = (over = {}) => ({
  method: 'POST',
  headers: { origin: 'https://app.example.com', host: 'app.example.com', 'x-vercel-forwarded-for': `10.0.0.${++ipCounter}` },
  body: { transcript: 'order value 80000 raw material 40000 labour 15000 sixty days' },
  ...over,
});

const realFetch = globalThis.fetch;
const realKey = process.env.ANTHROPIC_API_KEY;
beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test-key-not-real'; });
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = realKey;
});

const okUpstream = (fields) => async () => ({
  ok: true,
  json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(fields) }] }),
  text: async () => '',
});

test('rejects non-POST, cross-origin and missing-origin requests', async () => {
  let res = makeRes(); await handler(makeReq({ method: 'GET' }), res);
  assert.equal(res.statusCode, 405); assert.equal(res.headers.Allow, 'POST');
  res = makeRes(); await handler(makeReq({ headers: { origin: 'https://evil.example', host: 'app.example.com' } }), res);
  assert.equal(res.statusCode, 403);
  res = makeRes(); await handler(makeReq({ headers: { host: 'app.example.com' } }), res);
  assert.equal(res.statusCode, 403);
});

test('returns 503 when no API key is configured, without calling upstream', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  let called = false; globalThis.fetch = async () => { called = true; };
  const res = makeRes(); await handler(makeReq(), res);
  assert.equal(res.statusCode, 503); assert.equal(called, false);
});

test('validates the transcript before any upstream call', async () => {
  let called = false; globalThis.fetch = async () => { called = true; };
  for (const body of [undefined, null, 'str', {}, { transcript: 5 }, { transcript: '   ' }, { transcript: 'x'.repeat(MAX_CHARS + 1) }]) {
    const res = makeRes(); await handler(makeReq({ body }), res);
    assert.equal(res.statusCode, 400, JSON.stringify(body)?.slice(0, 40));
  }
  assert.equal(called, false);
});

test('a malformed JSON body (body getter throws) returns 400', async () => {
  const req = makeReq(); Object.defineProperty(req, 'body', { get() { throw new SyntaxError('bad json'); } });
  const res = makeRes(); await handler(req, res);
  assert.equal(res.statusCode, 400); assert.equal(res.body.error, 'invalid_json');
});

test('happy path: sends the key server-side only and returns cleaned numeric fields', async () => {
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return okUpstream({ orderValue: 80000, rawMaterial: 40000, labour: 15000, creditDays: 60, advancePercent: null, transport: -5, other: 1e12 })(); };
  const res = makeRes(); await handler(makeReq(), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.fields, { orderValue: 80000, rawMaterial: 40000, labour: 15000, creditDays: 60 });
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen.init.headers['x-api-key'], 'test-key-not-real');
  assert.ok(seen.init.signal, 'upstream call has a timeout signal');
  assert.equal(JSON.stringify(res.body).includes('test-key-not-real'), false);
});

test('upstream errors, bad JSON and unexpected stop reasons all become 502 without leaking details', async () => {
  const cases = [
    async () => ({ ok: false, status: 500, text: async () => 'upstream secret detail' }),
    async () => ({ ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }) }),
    async () => ({ ok: true, json: async () => ({ stop_reason: 'max_tokens', content: [] }) }),
  ];
  const originalError = console.error; console.error = () => {};
  try {
    for (const f of cases) {
      globalThis.fetch = f;
      const res = makeRes(); await handler(makeReq(), res);
      assert.equal(res.statusCode, 502);
      assert.deepEqual(res.body, { error: 'ai_unavailable' });
    }
  } finally { console.error = originalError; }
});

test('an upstream timeout returns 504', async () => {
  globalThis.fetch = async () => { const e = new Error('timed out'); e.name = 'TimeoutError'; throw e; };
  const originalError = console.error; console.error = () => {};
  try { const res = makeRes(); await handler(makeReq(), res); assert.equal(res.statusCode, 504); assert.equal(res.body.error, 'ai_timeout'); }
  finally { console.error = originalError; }
});

test('the handler rate-limits one client after the per-window maximum', async () => {
  globalThis.fetch = okUpstream({ orderValue: 1 });
  const headers = { origin: 'https://app.example.com', host: 'app.example.com', 'x-vercel-forwarded-for': '203.0.113.9' };
  let last;
  for (let i = 0; i <= MAX_PER_WINDOW; i += 1) { last = makeRes(); await handler(makeReq({ headers }), last); }
  assert.equal(last.statusCode, 429);
  assert.equal(last.headers['Retry-After'], '60');
});

// ---- guards -------------------------------------------------------------------------------------

test('rate limiter is per-key, sliding-window and bounded in memory', () => {
  let t = 0; const lim = createRateLimiter({ windowMs: 1000, max: 2, maxClients: 3, now: () => t });
  assert.equal(lim.isLimited('a'), false); assert.equal(lim.isLimited('a'), false); assert.equal(lim.isLimited('a'), true);
  assert.equal(lim.isLimited('b'), false);
  t = 1500; assert.equal(lim.isLimited('a'), false); // window slid
  for (const k of ['c', 'd', 'e', 'f']) lim.isLimited(k); // exceeds maxClients: map cleared, no unbounded growth
  assert.equal(lim.isLimited('a'), false);
});

test('clientIp prefers platform headers over x-forwarded-for', () => {
  assert.equal(clientIp({ headers: { 'x-vercel-forwarded-for': '1.1.1.1', 'x-forwarded-for': '9.9.9.9' } }), '1.1.1.1');
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '2.2.2.2, 3.3.3.3' } }), '2.2.2.2');
  assert.equal(clientIp({ headers: {} }), 'unknown');
});

test('sameOrigin compares the Origin host to the Host header', () => {
  assert.equal(sameOrigin({ headers: { origin: 'https://a.com', host: 'a.com' } }), true);
  assert.equal(sameOrigin({ headers: { origin: 'https://a.com', host: 'b.com' } }), false);
  assert.equal(sameOrigin({ headers: { origin: 'null', host: 'a.com' } }), false);
  assert.equal(sameOrigin({ headers: {} }), false);
});

test('validateTranscript trims and bounds input; clean() drops out-of-range values', () => {
  assert.equal(validateTranscript({ transcript: '  hello ' }), 'hello');
  assert.equal(validateTranscript({ transcript: 'x'.repeat(MAX_CHARS) })?.length, MAX_CHARS);
  assert.equal(validateTranscript({ transcript: 'x'.repeat(MAX_CHARS + 1) }), null);
  assert.deepEqual(clean({ creditDays: 731, advancePercent: 100, orderValue: '5', labour: NaN, other: 12.6 }), { advancePercent: 100, other: 13 });
  assert.deepEqual(clean(null), {});
});
