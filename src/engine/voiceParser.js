// Layer 1: Forgiving Indian Voice & WhatsApp PO Parser
// Understands lakh, crore, thousand, hazaar, latcham, and multi-field spoken sentences.

const WORD_NUMBERS = {
  one: 1, ek: 1, onnu: 1,
  two: 2, do: 2, rendu: 2,
  three: 3, teen: 3, moonu: 3,
  four: 4, char: 4, naalu: 4,
  five: 5, paanch: 5, anju: 5,
  six: 6, che: 6, aaru: 6,
  ten: 10, das: 10, pathu: 10,
  fifteen: 15, pandrah: 15,
  thirty: 30, tees: 30,
  forty: 40, chalis: 40,
  fortyfive: 45, thirtyfive: 35, fiftyfive: 55, sixtyfive: 65, seventyfive: 75,
  twenty: 20, seventy: 70, eighty: 80, seven: 7, eight: 8, nine: 9,
  fifty: 50, pachas: 50,
  sixty: 60, saath: 60, aruvathu: 60,
  ninety: 90, nabbe: 90,
};

const TENS = new Set([20, 30, 40, 50, 60, 70, 80, 90]);

/**
 * Finds a spoken number as a WHOLE word (so "sixty" is never read as "six").
 * Longest words are tried first, and "forty five" / "fortyfive" are combined.
 */
function findWordNumber(text) {
  const tokens = text.split(/[^a-z]+/).filter(Boolean);
  const entries = Object.entries(WORD_NUMBERS).sort((a, b) => b[0].length - a[0].length);
  const values = [];
  for (const token of tokens) {
    const hit = entries.find(([word]) => word === token);
    if (hit) values.push(hit[1]);
  }
  if (values.length === 0) return null;
  // "forty five" -> 45 (tens word followed by a single-digit word)
  if (values.length >= 2 && TENS.has(values[0]) && values[1] < 10) return values[0] + values[1];
  return values[0];
}

/**
 * Parses Indian spoken currency phrases into numeric INR.
 * Examples: "2 lakh", "1.45 lakh", "1 lakh 45 thousand", "₹2,00,000", "50k", "2.5 lac"
 */
export function parseIndianAmount(rawText) {
  if (rawText === null || rawText === undefined) return null;
  const text = String(rawText).toLowerCase().replace(/₹|rs\.?|inr/g, '').trim();
  if (!text) return null;

  // Compound: "1 lakh 45 thousand"
  const compoundMatch = text.match(
    /(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|लाख|லட்சம்|latcham)\s*(?:and\s*)?(\d+(?:\.\d+)?)\s*(?:thousand|k|hazaar|hazar|हजार|ஆயிரம்)/
  );
  if (compoundMatch) {
    return Math.round(parseFloat(compoundMatch[1]) * 100000 + parseFloat(compoundMatch[2]) * 1000);
  }

  // Single crore
  const croreMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:crore|crores|cr|करोड़|கோடி)/);
  if (croreMatch) {
    return Math.round(parseFloat(croreMatch[1]) * 10000000);
  }

  // Single lakh
  const lakhMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|लाख|லட்சம்|latcham)/);
  if (lakhMatch) {
    return Math.round(parseFloat(lakhMatch[1]) * 100000);
  }

  // Spoken word + lakh (e.g., "two lakh", "do lakh", "rendu latcham")
  for (const [word, val] of Object.entries(WORD_NUMBERS)) {
    const regex = new RegExp(`\\b${word}\\s+(?:lakh|lakhs|lac|latcham)\\b`);
    if (regex.test(text)) {
      return val * 100000;
    }
  }

  // Thousand / k
  const thousandMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:thousand|k|hazaar|hazar|हजार|ஆயிரம்)/);
  if (thousandMatch) {
    return Math.round(parseFloat(thousandMatch[1]) * 1000);
  }

  // Plain formatted number e.g. 2,00,000 or 145000
  const plainMatch = text.replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  if (plainMatch) {
    return Math.round(parseFloat(plainMatch[0]));
  }

  return null;
}

/**
 * Parses payment duration in days from voice/text.
 * Examples: "60 days", "2 months", "45 din", "after 60 days"
 */
export function parseCreditDays(rawText) {
  if (rawText === null || rawText === undefined) return null;
  const text = String(rawText).toLowerCase().trim();
  if (!text) return null;

  const monthMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:month|months|mahina|mahine|மாதம்)/);
  if (monthMatch) {
    return Math.round(parseFloat(monthMatch[1]) * 30);
  }
  // "one month", "do mahine", "two months"
  if (/(?:month|months|mahina|mahine|மாதம்)/.test(text)) {
    const n = findWordNumber(text);
    if (n !== null) return n * 30;
  }

  const dayMatch = text.match(/(\d+)\s*(?:day|days|din|நாள்|நாட்கள்)?/);
  if (dayMatch) {
    return parseInt(dayMatch[1], 10);
  }

  return findWordNumber(text);
}

/**
 * Extracts structured deal fields from an uploaded WhatsApp PO / quotation text.
 */
export function extractFromPurchaseOrderText(rawText) {
  const text = String(rawText || '');
  const extracted = {
    customerName: null,
    orderValue: null,
    creditDays: null,
    advancePercent: null,
  };

  const buyerMatch = text.match(/(?:buyer|customer|from|company|m\/s)[:\-\s]+([A-Za-z0-9 &.,]{3,45})/i);
  if (buyerMatch) {
    extracted.customerName = buyerMatch[1].trim().replace(/[\r\n]+.*/, '');
  }

  const valueMatch = text.match(
    /(?:order value|total amount|po value|total|amount|value)[:\-\s]*(?:rs\.?|inr|₹)?\s*([\d,\.]+\s*(?:lakh|lakhs|lac|k|thousand)?)/i
  );
  if (valueMatch) {
    extracted.orderValue = parseIndianAmount(valueMatch[1]);
  }

  const daysMatch = text.match(/(?:payment terms?|credit(?:\s*period)?|net|due)[:\-\s]*(\d+)\s*(?:days|day)?/i);
  if (daysMatch) {
    extracted.creditDays = parseInt(daysMatch[1], 10);
  }

  const advMatch = text.match(/(?:advance)[:\-\s]*(\d+)\s*%/i);
  if (advMatch) {
    extracted.advancePercent = parseInt(advMatch[1], 10);
  }

  return extracted;
}
