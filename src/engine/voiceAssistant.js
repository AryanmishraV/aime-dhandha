// Layer 1b: Multi-field voice understanding, read-back and follow-up questions.
// Deterministic (no LLM): English, Hindi, Tamil, Telugu and Hinglish keywords, code-switching friendly.
import { parseIndianAmount, nativeWordsToDigits, AMOUNT_UNITS } from './voiceParser.js';

const KEYWORDS = {
  orderValue: ['order value', 'order amount', 'po value', 'selling price', 'sale value', 'order', 'ऑर्डर', 'ஆர்டர்', 'ఆర్డర్'],
  rawMaterial: ['raw material', 'raw materials', 'material', 'kaccha maal', 'kachcha maal', 'कच्चा माल', 'மூலப்பொருள்', 'ముడిసరుకు', 'ముడి సరుకు'],
  labour: ['labour', 'labor', 'wages', 'mazdoori', 'majdoori', 'मजदूरी', 'मज़दूरी', 'கூலி', 'லேபர்', 'కూలీ', 'లేబర్'],
  transport: ['transportation', 'transport', 'freight', 'bhada', 'भाड़ा', 'போக்குவரத்து', 'రవాణా'],
  electricity: ['electricity', 'power', 'bijli', 'बिजली', 'மின்சாரம்', 'కరెంట్', 'విద్యుత్'],
  other: ['packing', 'other costs', 'other cost', 'other expenses', 'misc'],
  totalCost: ['total cost', 'total expenses', 'total expense', 'expected cost', 'kharcha', 'kharch', 'खर्च', 'செலவு', 'ఖర్చు'],
};

const AMOUNT = `(?:₹|rs\\.?\\s*)?\\d[\\d,]*(?:\\.\\d+)?\\s*(?:${AMOUNT_UNITS})?(?![a-z])`;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Pairs each spoken amount with its nearest field keyword. Works for both
 * "raw material 40,000" and "40,000 raw material" orders, with or without commas.
 */
function pairFields(text, keys) {
  const kws = [];
  for (const key of keys) {
    for (const raw of [...KEYWORDS[key]].sort((x, y) => y.length - x.length)) {
      const word = raw.normalize('NFC'); // the text is NFC too, so nukta letters like ज़ match
      for (const m of text.matchAll(new RegExp(escape(word), 'gi'))) {
        const s = m.index, e = s + word.length;
        if (!kws.some((k) => s < k.e && e > k.s)) kws.push({ key, s, e });
      }
    }
  }
  const amts = [...text.matchAll(new RegExp(AMOUNT, 'gi'))]
    .map((m) => ({ v: parseIndianAmount(m[0]), s: m.index, e: m.index + m[0].length }))
    .filter((a) => a.v !== null && a.v !== undefined);
  const cands = [];
  for (const k of kws) {
    for (const a of amts) {
      if (k.e <= a.s) {
        const gap = text.slice(k.e, a.s);
        if (!/\d/.test(gap) && gap.length <= 30) cands.push({ k, a, gap: gap.length, dir: 'kw' });
      } else if (a.e <= k.s) {
        const gap = text.slice(a.e, k.s);
        if (!/\d/.test(gap) && gap.length <= 14) cands.push({ k, a, gap: gap.length, dir: 'amt' });
      }
    }
  }
  if (!cands.length) return {};
  const first = cands.reduce((best, c) => {
    const pos = Math.min(c.k.s, c.a.s);
    return pos < best.pos ? { pos, dir: c.k.s < c.a.s ? 'kw' : 'amt' } : best;
  }, { pos: Infinity, dir: 'kw' });
  const out = {};
  const usedA = new Set();
  cands
    .filter((c) => c.dir === first.dir)
    .sort((x, y) => x.gap - y.gap)
    .forEach((c) => {
      if (out[c.k.key] === undefined && !usedA.has(c.a.s)) { out[c.k.key] = c.a.v; usedA.add(c.a.s); }
    });
  return out;
}

export function totalCost(p) {
  if (p.totalCost !== undefined && p.rawMaterial === undefined && p.labour === undefined) return p.totalCost;
  return ['rawMaterial', 'labour', 'transport', 'electricity', 'other'].reduce((s, k) => s + (p[k] || 0), 0);
}

const DAYS_RE = /(\d+)\s*(?:days?|din|दिनों|दिन|நாட்களில்|நாட்கள்|நாள்|రోజుల్లో|రోజులు|రోజు)/;
const ADV_RE = /(\d+)\s*(?:%|percent|pratishat|प्रतिशत|சதவீதம்|శాతం)\s*(?:advance|एडवांस|முன்பணம்|అడ్వాన్స్)?/;

export function parseDealUtterance(rawText) {
  let text = nativeWordsToDigits(String(rawText || '').toLowerCase());
  const p = {};
  const days = text.match(DAYS_RE);
  if (days) { p.creditDays = parseInt(days[1], 10); text = text.replace(DAYS_RE, ' '); }
  const adv = text.match(ADV_RE);
  if (adv) { p.advancePercent = Math.min(100, parseInt(adv[1], 10)); text = text.replace(ADV_RE, ' '); }
  Object.assign(p, pairFields(text, ['rawMaterial', 'labour', 'transport', 'electricity', 'other', 'totalCost', 'orderValue']));
  return finalizeParsed(p);
}

/** Adds derived values to extracted fields (shared by the offline and AI parsers). */
export function finalizeParsed(p) {
  p.expectedCost = totalCost(p);
  p.hasBreakdown = ['rawMaterial', 'labour', 'transport', 'electricity'].filter((k) => p[k] !== undefined).length >= 2;
  p.needsFollowUp =
    (p.rawMaterial !== undefined || p.labour !== undefined) &&
    (p.transport === undefined || p.electricity === undefined) && p.totalCost === undefined;
  p.found = p.orderValue !== undefined || p.expectedCost > 0;
  return p;
}

/** The figure AIME still needs before it can judge an order, or null. Nothing is ever filled in. */
export function missingRequired(p) {
  if (p.orderValue === undefined) return 'orderValue';
  // Transport, electricity or other costs alone are not the cost of an order.
  if (p.rawMaterial === undefined && p.labour === undefined && p.totalCost === undefined) return 'totalCost';
  if (p.creditDays === undefined) return 'creditDays';
  return null;
}

/** Which of transport and electricity are still unanswered. */
export const missingExtras = (p) => ['transport', 'electricity'].filter((k) => p[k] === undefined);

/** Adds a follow-up answer without overwriting figures with an assumed zero. Null if nothing usable. */
export function mergeFollowUp(parsed, rawText) {
  const text = nativeWordsToDigits(String(rawText || '').toLowerCase());
  const open = missingExtras(parsed);
  let reply = parseFollowUp(text);
  if (NONE.test(text) && !/\d/.test(text)) reply = Object.fromEntries(open.map((k) => [k, 0]));
  if (!Object.keys(reply).length && open.length === 1) {
    const nums = [...text.matchAll(new RegExp(AMOUNT, 'gi'))].map((m) => parseIndianAmount(m[0])).filter((n) => n != null);
    if (nums.length === 1) reply = { [open[0]]: nums[0] };
  }
  if (!Object.keys(reply).length) return null;
  const merged = { ...parsed, ...reply, hasBreakdown: true };
  merged.needsFollowUp = missingExtras(merged).length > 0;
  merged.expectedCost = totalCost(merged);
  return merged;
}

const NONE = /\b(none|no|zero|nothing|nil|nahi|nahin|illai|illa|ledu)\b|இல்லை|नहीं|లేదు/i;

export function parseFollowUp(rawText) {
  const text = nativeWordsToDigits(String(rawText || '').toLowerCase());
  if (NONE.test(text) && !/\d/.test(text)) return { transport: 0, electricity: 0 };
  const out = pairFields(text, ['transport', 'electricity']);
  if (out.transport === undefined && out.electricity === undefined) {
    const nums = [...text.matchAll(new RegExp(AMOUNT, 'gi'))].map((m) => parseIndianAmount(m[0])).filter((n) => n != null);
    if (nums.length >= 2) { out.transport = nums[0]; out.electricity = nums[1]; }
  }
  return out;
}

const LANG_WORDS = {
  en: ['english', 'इंग्लिश', 'ஆங்கிலம்', 'ఇంగ్లీష్'],
  hi: ['hindi', 'हिंदी', 'हिन्दी', 'ஹிந்தி', 'హిందీ'],
  ta: ['tamil', 'தமிழ்', 'तमिल', 'తమిళం'],
  te: ['telugu', 'తెలుగు', 'तेलुगु', 'தெலுங்கு'],
  hg: ['hinglish', 'हिंग्लिश'],
};
export function detectLanguageCommand(rawText) {
  const text = String(rawText || '').toLowerCase();
  if (!/(switch|change|set|badlo|badal|maaro|மாற்று|మార్చు|बदल|use|speak)/i.test(text) && text.split(/\s+/).length > 3) return null;
  for (const code of ['hg', 'en', 'hi', 'ta', 'te']) {
    if (LANG_WORDS[code].some((w) => text.includes(w))) return code;
  }
  return null;
}

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const LABELS = {
  en: { orderValue: 'order value', rawMaterial: 'raw material', labour: 'labour', transport: 'transport', electricity: 'electricity', other: 'other costs', totalCost: 'total cost', creditDays: 'days payment', advance: 'advance' },
  hg: { orderValue: 'order value', rawMaterial: 'raw material', labour: 'labour', transport: 'transport', electricity: 'bijli', other: 'other kharcha', totalCost: 'total kharcha', creditDays: 'din payment', advance: 'advance' },
  hi: { orderValue: 'ऑर्डर वैल्यू', rawMaterial: 'कच्चा माल', labour: 'मजदूरी', transport: 'ट्रांसपोर्ट', electricity: 'बिजली', other: 'अन्य खर्च', totalCost: 'कुल खर्च', creditDays: 'दिन पेमेंट', advance: 'एडवांस' },
  ta: { orderValue: 'ஆர்டர் மதிப்பு', rawMaterial: 'மூலப்பொருள்', labour: 'கூலி', transport: 'போக்குவரத்து', electricity: 'மின்சாரம்', other: 'மற்ற செலவு', totalCost: 'மொத்த செலவு', creditDays: 'நாள் பணம்', advance: 'முன்பணம்' },
  te: { orderValue: 'ఆర్డర్ విలువ', rawMaterial: 'ముడిసరుకు', labour: 'కూలీ', transport: 'రవాణా', electricity: 'కరెంట్', other: 'ఇతర ఖర్చులు', totalCost: 'మొత్తం ఖర్చు', creditDays: 'రోజుల చెల్లింపు', advance: 'అడ్వాన్స్' },
};
const FRAME = {
  en: (s) => `Did you say ${s}? Tap Confirm, or speak again.`,
  hg: (s) => `Kya aapne kaha: ${s}? Confirm dabayein ya dobara bolein.`,
  hi: (s) => `क्या आपने कहा: ${s}? कन्फर्म दबाएँ या दोबारा बोलें।`,
  ta: (s) => `நீங்கள் சொன்னது: ${s}? உறுதி செய்யவும் அல்லது மீண்டும் சொல்லவும்.`,
  te: (s) => `మీరు చెప్పింది: ${s}? కన్ఫర్మ్ నొక్కండి లేదా మళ్ళీ చెప్పండి.`,
};
const FOLLOW = {
  en: 'What is your transportation and electricity cost for this order?',
  hg: 'Is order ke liye transport aur bijli ka kharcha kitna hai?',
  hi: 'इस ऑर्डर के लिए ट्रांसपोर्ट और बिजली का खर्च कितना है?',
  ta: 'இந்த ஆர்டருக்கான போக்குவரத்து மற்றும் மின்சார செலவு எவ்வளவு?',
  te: 'ఈ ఆర్డర్‌కు రవాణా మరియు కరెంట్ ఖర్చు ఎంత?',
};
export const followUpQuestion = (lang = 'en') => FOLLOW[lang] || FOLLOW.en;

export function buildReadBack(p, lang = 'en') {
  const L = LABELS[lang] || LABELS.en;
  const parts = [];
  for (const k of ['orderValue', 'rawMaterial', 'labour', 'transport', 'electricity', 'other', 'totalCost']) {
    if (p[k] !== undefined) parts.push(`${L[k]} ${inr(p[k])}`);
  }
  if (p.creditDays !== undefined) parts.push(`${p.creditDays} ${L.creditDays}`);
  if (p.advancePercent !== undefined) parts.push(`${p.advancePercent}% ${L.advance}`);
  return (FRAME[lang] || FRAME.en)(parts.join(', '));
}
