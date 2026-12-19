// Spoken welcome, after-decision follow-up, and small voice calculators (trip, stock, workforce).
// Deterministic and offline: no API key needed.
import { parseDealUtterance } from './voiceAssistant.js';
import { runDealCheck } from './dealCheckEngine.js';

const pick = (map, lang) => map[lang] || map.en;
const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const num = (n) => Number(n.toFixed(1)).toLocaleString('en-IN');

export const TEXT = {
  welcome: {
    en: 'Welcome to AIME Voice. Tell me what business decision you need help with. You can speak in Hindi, Tamil, English or your preferred language.',
    ta: 'AIME Voice-க்கு வரவேற்கிறோம். எந்த வணிக முடிவுக்கு உதவி வேண்டும் என்று சொல்லுங்கள். இந்தி, தமிழ், ஆங்கிலம் அல்லது உங்கள் விருப்ப மொழியில் பேசலாம்.',
    hi: 'AIME Voice में आपका स्वागत है। बताइए, किस व्यापारिक फैसले में मदद चाहिए। आप हिंदी, तमिल, अंग्रेज़ी या अपनी पसंद की भाषा में बोल सकते हैं।',
    te: 'AIME Voice కి స్వాగతం. ఏ వ్యాపార నిర్ణయంలో సహాయం కావాలో చెప్పండి. మీరు హిందీ, తమిళం, ఇంగ్లీష్ లేదా మీకు నచ్చిన భాషలో మాట్లాడవచ్చు.',
    hg: 'AIME Voice mein aapka swagat hai. Bataiye kis business decision mein madad chahiye. Aap Hindi, Tamil, English ya apni pasand ki language mein bol sakte hain.',
  },
  hearWelcome: { en: 'Hear welcome', ta: 'வரவேற்பைக் கேள்', hi: 'स्वागत सुनें', te: 'స్వాగతం వినండి', hg: 'Welcome sunein' },
  afterAsk: {
    en: 'Do you want to change a cost, get a safe price message, or check another order?',
    ta: 'ஒரு செலவை மாற்ற வேண்டுமா, பாதுகாப்பான விலைச் செய்தி வேண்டுமா, அல்லது வேறு ஆர்டரைப் பார்க்க வேண்டுமா?',
    hi: 'क्या आप कोई खर्च बदलना चाहते हैं, सुरक्षित कीमत का संदेश चाहते हैं, या दूसरा ऑर्डर जाँचना चाहते हैं?',
    te: 'ఏదైనా ఖర్చు మార్చాలా, సురక్షిత ధర సందేశం కావాలా, లేదా మరో ఆర్డర్ చూడాలా?',
    hg: 'Kya aap koi cost change karna chahte hain, safe price message chahiye, ya dusra order check karna hai?',
  },
  changeCost: { en: 'Change a cost', ta: 'செலவை மாற்று', hi: 'खर्च बदलें', te: 'ఖర్చు మార్చు', hg: 'Cost badlein' },
  safeMessage: { en: 'Safe price message', ta: 'விலைச் செய்தி', hi: 'कीमत संदेश', te: 'ధర సందేశం', hg: 'Safe price message' },
  anotherOrder: { en: 'Check another order', ta: 'வேறு ஆர்டர்', hi: 'दूसरा ऑर्डर', te: 'మరో ఆర్డర్', hg: 'Dusra order' },
  sayChange: {
    en: 'Tap the mic and say the new figure, for example: labour 20,000.',
    ta: 'மைக்கைத் தட்டி புதிய தொகையைச் சொல்லுங்கள். உதா: கூலி 20,000.',
    hi: 'माइक दबाकर नई रकम बोलें, जैसे: मजदूरी 20,000।',
    te: 'మైక్ నొక్కి కొత్త మొత్తం చెప్పండి. ఉదా: కూలీ 20,000.',
    hg: 'Mic dabakar naya amount bolein, jaise: labour 20,000.',
  },
  sayTotal: {
    en: 'This order used a total cost. Please say the new total cost.',
    ta: 'இந்த ஆர்டரில் மொத்தச் செலவு பயன்படுத்தப்பட்டது. புதிய மொத்தச் செலவைச் சொல்லுங்கள்.',
    hi: 'इस ऑर्डर में कुल खर्च लिया गया था। नया कुल खर्च बोलें।',
    te: 'ఈ ఆర్డర్‌లో మొత్తం ఖర్చు వాడాము. కొత్త మొత్తం ఖర్చు చెప్పండి.',
    hg: 'Is order mein total kharcha liya tha. Naya total kharcha bolein.',
  },
  sayOrder: {
    en: 'Tap the mic and tell me the next order.',
    ta: 'மைக்கைத் தட்டி அடுத்த ஆர்டரைச் சொல்லுங்கள்.',
    hi: 'माइक दबाकर अगला ऑर्डर बताएँ।',
    te: 'మైక్ నొక్కి తదుపరి ఆర్డర్ చెప్పండి.',
    hg: 'Mic dabakar agla order batayein.',
  },
  messageReady: {
    en: 'Minimum safe price is {price}. Your message is ready below.',
    ta: 'குறைந்தபட்ச பாதுகாப்பான விலை {price}. உங்கள் செய்தி கீழே தயார்.',
    hi: 'न्यूनतम सुरक्षित कीमत {price} है। आपका संदेश नीचे तैयार है।',
    te: 'కనీస సురక్షిత ధర {price}. మీ సందేశం కింద సిద్ధంగా ఉంది.',
    hg: 'Minimum safe price {price} hai. Aapka message neeche ready hai.',
  },
  notUnderstood: {
    en: 'I did not understand. Choose a button, or say a new cost.',
    ta: 'புரியவில்லை. ஒரு பொத்தானைத் தேர்ந்தெடுக்கவும் அல்லது புதிய செலவைச் சொல்லவும்.',
    hi: 'समझ नहीं आया। कोई बटन चुनें या नया खर्च बोलें।',
    te: 'అర్థం కాలేదు. ఒక బటన్ ఎంచుకోండి లేదా కొత్త ఖర్చు చెప్పండి.',
    hg: 'Samajh nahi aaya. Button chunein ya naya kharcha bolein.',
  },
  needNumber: {
    en: 'I need a valid number. ', ta: 'சரியான எண் தேவை. ', hi: 'एक सही संख्या चाहिए। ', te: 'సరైన సంఖ్య కావాలి. ', hg: 'Sahi number chahiye. ',
  },
  typeAnswer: { en: 'Or type the number', ta: 'அல்லது எண்ணைத் தட்டச்சு செய்யவும்', hi: 'या संख्या लिखें', te: 'లేదా సంఖ్య టైప్ చేయండి', hg: 'Ya number type karein' },
  next: { en: 'Next', ta: 'அடுத்து', hi: 'आगे', te: 'తర్వాత', hg: 'Next' },
  close: { en: 'Close', ta: 'மூடு', hi: 'बंद करें', te: 'మూసివేయి', hg: 'Close' },
};

export const t5 = (key, lang) => pick(TEXT[key], lang);

export const MODULES = {
  cash: {
    title: {"en": "Money left", "ta": "மீதிப் பணம்", "hi": "बचा पैसा", "te": "మిగిలే డబ్బు", "hg": "Bacha paisa"},
    slots: [
      { key: 'cash', min: 0, q: {"en": "How much money do you have now?", "ta": "இப்போது உங்களிடம் எவ்வளவு பணம் உள்ளது?", "hi": "अभी आपके पास कितना पैसा है?", "te": "ప్రస్తుతం మీ వద్ద ఎంత డబ్బు ఉంది?", "hg": "Abhi aapke paas kitna paisa hai?"} },
      { key: 'spend', min: 0, q: {"en": "How much do you have to pay out?", "ta": "நீங்கள் எவ்வளவு செலுத்த வேண்டும்?", "hi": "आपको कितना खर्च या भुगतान करना है?", "te": "మీరు ఎంత చెల్లించాలి?", "hg": "Aapko kitna kharcha karna hai?"} },
    ],
  },
  compare: {
    title: {"en": "Compare 2 orders", "ta": "2 ஆர்டர் ஒப்பீடு", "hi": "2 ऑर्डर तुलना", "te": "2 ఆర్డర్ల పోలిక", "hg": "2 order compare"},
    slots: [
      { key: 'value1', min: 1, q: {"en": "First order: what is the order amount?", "ta": "முதல் ஆர்டர்: தொகை எவ்வளவு?", "hi": "पहले ऑर्डर की रकम कितनी है?", "te": "మొదటి ఆర్డర్ మొత్తం ఎంత?", "hg": "Pehle order ka amount kitna hai?"} },
      { key: 'cost1', min: 0, q: {"en": "First order: what is your total cost?", "ta": "முதல் ஆர்டர்: மொத்தச் செலவு எவ்வளவு?", "hi": "पहले ऑर्डर का कुल खर्च कितना है?", "te": "మొదటి ఆర్డర్ మొత్తం ఖర్చు ఎంత?", "hg": "Pehle order ka total kharcha kitna hai?"} },
      { key: 'days1', min: 0, q: {"en": "First order: after how many days is payment?", "ta": "முதல் ஆர்டர்: எத்தனை நாட்களில் பணம் வரும்?", "hi": "पहले ऑर्डर का पैसा कितने दिन में मिलेगा?", "te": "మొదటి ఆర్డర్ డబ్బు ఎన్ని రోజుల్లో వస్తుంది?", "hg": "Pehle order ka paisa kitne din mein?"} },
      { key: 'value2', min: 1, q: {"en": "Second order: what is the order amount?", "ta": "இரண்டாவது ஆர்டர்: தொகை எவ்வளவு?", "hi": "दूसरे ऑर्डर की रकम कितनी है?", "te": "రెండవ ఆర్డర్ మొత్తం ఎంత?", "hg": "Dusre order ka amount kitna hai?"} },
      { key: 'cost2', min: 0, q: {"en": "Second order: what is your total cost?", "ta": "இரண்டாவது ஆர்டர்: மொத்தச் செலவு எவ்வளவு?", "hi": "दूसरे ऑर्डर का कुल खर्च कितना है?", "te": "రెండవ ఆర్డర్ మొత్తం ఖర్చు ఎంత?", "hg": "Dusre order ka total kharcha kitna hai?"} },
      { key: 'days2', min: 0, q: {"en": "Second order: after how many days is payment?", "ta": "இரண்டாவது ஆர்டர்: எத்தனை நாட்களில் பணம் வரும்?", "hi": "दूसरे ऑर्डर का पैसा कितने दिन में मिलेगा?", "te": "రెండవ ఆర్డర్ డబ్బు ఎన్ని రోజుల్లో వస్తుంది?", "hg": "Dusre order ka paisa kitne din mein?"} },
    ],
  },
  trip: {
    title: { en: 'Trip cost', ta: 'பயணச் செலவு', hi: 'ट्रिप खर्च', te: 'ట్రిప్ ఖర్చు', hg: 'Trip cost' },
    slots: [
      { key: 'km', min: 1, q: { en: 'How many kilometres is the trip?', ta: 'பயணம் எத்தனை கிலோமீட்டர்?', hi: 'ट्रिप कितने किलोमीटर की है?', te: 'ట్రిప్ ఎన్ని కిలోమీటర్లు?', hg: 'Trip kitne kilometre ki hai?' } },
      { key: 'rate', min: 0.1, q: { en: 'What is the cost per kilometre, in rupees?', ta: 'ஒரு கிலோமீட்டருக்கு எத்தனை ரூபாய்?', hi: 'प्रति किलोमीटर कितने रुपये लगते हैं?', te: 'కిలోమీటరుకు ఎన్ని రూపాయలు?', hg: 'Per kilometre kitne rupaye lagte hain?' } },
      { key: 'tolls', min: 0, q: { en: 'How much for tolls and other charges? Say zero if none.', ta: 'சுங்கம் மற்றும் பிற கட்டணம் எவ்வளவு? இல்லையெனில் zero என்று சொல்லவும்.', hi: 'टोल और बाकी खर्च कितना? नहीं हो तो zero बोलें।', te: 'టోల్ మరియు ఇతర ఖర్చులు ఎంత? లేకపోతే zero చెప్పండి.', hg: 'Toll aur baaki charges kitne? Nahi ho toh zero bolein.' } },
    ],
  },
  stock: {
    title: { en: 'Stock check', ta: 'இருப்புச் சரிபார்ப்பு', hi: 'स्टॉक जाँच', te: 'స్టాక్ తనిఖీ', hg: 'Stock check' },
    slots: [
      { key: 'stock', min: 0, q: { en: 'How much raw material is in stock now, in units or kilos?', ta: 'இப்போது இருப்பில் எவ்வளவு மூலப்பொருள் உள்ளது (அலகு அல்லது கிலோ)?', hi: 'अभी स्टॉक में कितना कच्चा माल है (यूनिट या किलो)?', te: 'ప్రస్తుతం స్టాక్‌లో ఎంత ముడిసరుకు ఉంది (యూనిట్లు లేదా కిలోలు)?', hg: 'Abhi stock mein kitna raw material hai (units ya kilo)?' } },
      { key: 'daily', min: 0.1, q: { en: 'How much do you use per day, in the same unit?', ta: 'ஒரு நாளைக்கு எவ்வளவு பயன்படுத்துகிறீர்கள் (அதே அலகில்)?', hi: 'रोज़ कितना इस्तेमाल होता है (उसी यूनिट में)?', te: 'రోజుకు ఎంత వాడతారు (అదే యూనిట్‌లో)?', hg: 'Roz kitna use hota hai (usi unit mein)?' } },
      { key: 'days', min: 1, q: { en: 'For how many days should the stock last?', ta: 'இருப்பு எத்தனை நாட்களுக்குப் போதுமானதாக இருக்க வேண்டும்?', hi: 'स्टॉक कितने दिन चलना चाहिए?', te: 'స్టాక్ ఎన్ని రోజులు సరిపోవాలి?', hg: 'Stock kitne din chalna chahiye?' } },
    ],
  },
  workforce: {
    title: { en: 'Workforce cost', ta: 'தொழிலாளர் செலவு', hi: 'मजदूर खर्च', te: 'కార్మికుల ఖర్చు', hg: 'Workforce cost' },
    slots: [
      { key: 'workers', min: 1, q: { en: 'How many workers do you need?', ta: 'எத்தனை தொழிலாளர்கள் தேவை?', hi: 'कितने मजदूर चाहिए?', te: 'ఎంత మంది కార్మికులు కావాలి?', hg: 'Kitne workers chahiye?' } },
      { key: 'wage', min: 1, q: { en: 'What is the daily wage per worker, in rupees?', ta: 'ஒரு தொழிலாளருக்கு தினக்கூலி எத்தனை ரூபாய்?', hi: 'हर मजदूर की दिहाड़ी कितने रुपये है?', te: 'ఒక్కో కార్మికుడి రోజు కూలీ ఎన్ని రూపాయలు?', hg: 'Har worker ki daily wage kitni hai?' } },
      { key: 'days', min: 1, q: { en: 'How many working days will it take?', ta: 'எத்தனை வேலை நாட்கள் ஆகும்?', hi: 'काम कितने दिन का है?', te: 'ఎన్ని పని దినాలు పడుతుంది?', hg: 'Kaam kitne din ka hai?' } },
    ],
  },
};

const KM_WORDS = '(?:km|kms|kilomet(?:er|re)s?|किलोमीटर|கிலோமீட்டர்|కిలోమీటర్)';
const INTENTS = {
  compare: /\bcompare\b|\b(?:two|2) orders\b|which\b.*\border\b.*\b(?:better|more|best|higher)\b.*\bprofit|तुलना|ஒப்பிடு|ஒப்பீடு|పోల్చ|పోలిక/i,
  cash: /(?:money|cash) (?:will |would )?(?:be )?(?:left|remain(?:ing|s)?\b)|remaining (?:money|cash)|kitna (?:paisa )?bach|कितना (?:पैसा )?बचे|बचा पैसा|மீதி ?பணம்|மிகுதி|మిగిలే డబ్బు/i,
  trip: new RegExp(`\\btrip\\b|(?<![a-z])${KM_WORDS}(?![a-z])|ट्रिप|பயண|ట్రిప్`, 'i'),
  stock: /\bstock\b|\binventory\b|\breorder\b|स्टॉक|ஸ்டாக்|இருப்பு|స్టాక్/i,
  workforce: /\bworkers?\b|\bworkforce\b|how much labou?r|labou?r cost will|kitne (?:majdoor|mazdoor)|कितने मजदूर|தொழிலாளர்|కార్మికు/i,
};

/** Returns a calculator id for a business question, or null when it is an order-profit sentence. */
export function detectModule(text) {
  const deal = parseDealUtterance(text);
  if (deal.orderValue !== undefined || deal.rawMaterial !== undefined) return null;
  return Object.keys(INTENTS).find((id) => INTENTS[id].test(text)) || null;
}

export function startModule(id, utterance = '') {
  const text = String(utterance).toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  const values = {};
  const km = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${KM_WORDS}`));
  if (id === 'trip' && km) values.km = Number(km[1]);
  if (id === 'stock' && /next week|अगले हफ्ते|அடுத்த வாரம்|వచ్చే వారం|agle hafte/.test(text)) values.days = 7;
  return { id, values };
}

export const nextSlot = (state) => MODULES[state.id].slots.find((s) => state.values[s.key] === undefined) || null;
export const slotQuestion = (state, lang) => (nextSlot(state) ? pick(nextSlot(state).q, lang) : '');

const ZERO = /\b(zero|none|nothing|nil|nahi|nahin|illai|illa|ledu)\b|இல்லை|नहीं|లేదు|शून्य/i;
const SCALE = [[/^(?:crores?|cr(?![a-z])|करोड़|கோடி)/, 1e7], [/^(?:lakhs?|lacs?|लाख|லட்சம்|లక్ష)/, 1e5], [/^(?:thousand|hazaar|hazar|k(?![a-z])|हज़ार|हजार|ஆயிரம்|వేల)/, 1e3]];

/** First number in an answer; keeps decimals and never reads "km" or "kg" as thousand. */
export function parseNumber(text) {
  const s = String(text).toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  const m = s.match(/(-)?(\d+(?:\.\d+)?)\s*/);
  if (!m) return ZERO.test(s) ? 0 : null;
  if (m[1]) return null;
  const rest = s.slice(m.index + m[0].length);
  const scale = SCALE.find(([re]) => re.test(rest));
  return Number(m[2]) * (scale ? scale[1] : 1);
}

/** Fills the next open slot; returns null when the answer is not usable. */
export function answerSlot(state, text) {
  const slot = nextSlot(state);
  const value = parseNumber(text);
  if (!slot || value === null || value < slot.min) return null;
  return { ...state, values: { ...state.values, [slot.key]: value } };
}

export function moduleResult(state, lang = 'en') {
  const v = state.values;
  const L = (m) => pick(m, lang);
  if (state.id === 'trip') {
    const total = v.km * v.rate + v.tolls;
    return {
      lines: [`${num(v.km)} km × ₹${num(v.rate)}`, `+ ${inr(v.tolls)}`],
      summary: L({ en: `Estimated trip cost is ${inr(total)}.`, ta: `மதிப்பிடப்பட்ட பயணச் செலவு ${inr(total)}.`, hi: `अनुमानित ट्रिप खर्च ${inr(total)} है।`, te: `అంచనా ట్రిప్ ఖర్చు ${inr(total)}.`, hg: `Andaza trip cost ${inr(total)} hai.` }),
      total,
    };
  }
  if (state.id === 'workforce') {
    const total = v.workers * v.wage * v.days;
    return {
      lines: [`${num(v.workers)} × ${inr(v.wage)} × ${num(v.days)}`],
      summary: L({ en: `Estimated labour cost is ${inr(total)}.`, ta: `மதிப்பிடப்பட்ட கூலிச் செலவு ${inr(total)}.`, hi: `अनुमानित मजदूरी खर्च ${inr(total)} है।`, te: `అంచనా కూలీ ఖర్చు ${inr(total)}.`, hg: `Andaza labour cost ${inr(total)} hai.` }),
      total,
    };
  }
  if (state.id === 'cash') {
    const left = v.cash - v.spend;
    const amount = inr(Math.abs(left));
    return {
      lines: [`${inr(v.cash)} − ${inr(v.spend)}`],
      summary: left >= 0
        ? L({ en: `You will have ${amount} left.`, ta: `உங்களிடம் ${amount} மீதம் இருக்கும்.`, hi: `आपके पास ${amount} बचेंगे।`, te: `మీ వద్ద ${amount} మిగులుతుంది.`, hg: `Aapke paas ${amount} bachenge.` })
        : L({ en: `You are short by ${amount}.`, ta: `${amount} பற்றாக்குறை.`, hi: `${amount} कम पड़ेंगे।`, te: `${amount} తక్కువ పడుతుంది.`, hg: `${amount} kam padenge.` }),
      total: left,
    };
  }
  if (state.id === 'compare') {
    // Same waiting-cost formula as DealCheck, with no advance.
    const [a, b] = [1, 2].map((n) => {
      const { metrics } = runDealCheck({ orderValue: v[`value${n}`], expectedCost: v[`cost${n}`], creditDays: v[`days${n}`], advancePercent: 0 });
      // metrics is null when a figure is missing/invalid; fall back to the plain order - cost difference.
      return metrics ? metrics.netProfitAfterFinance : (Number(v[`value${n}`]) || 0) - (Number(v[`cost${n}`]) || 0);
    });
    const best = a >= b ? 1 : 2;
    const money = (n) => `${n < 0 ? '−' : ''}${inr(Math.abs(n))}`;
    let summary;
    if (Math.max(a, b) <= 0) {
      summary = L({ en: 'Neither order makes a profit.', ta: 'இரண்டு ஆர்டரிலும் லாபம் இல்லை.', hi: 'दोनों ऑर्डर में मुनाफा नहीं है।', te: 'రెండు ఆర్డర్లలోనూ లాభం లేదు.', hg: 'Dono order mein profit nahi hai.' });
    } else if (a === b) {
      summary = L({ en: 'Both orders give the same profit.', ta: 'இரண்டிலும் ஒரே லாபம்.', hi: 'दोनों में बराबर मुनाफा है।', te: 'రెండింటిలో సమాన లాభం.', hg: 'Dono mein barabar profit hai.' });
    } else {
      summary = L({ en: `Order ${best} is better.`, ta: `ஆர்டர் ${best} சிறந்தது.`, hi: `ऑर्डर ${best} बेहतर है।`, te: `ఆర్డర్ ${best} మేలు.`, hg: `Order ${best} behtar hai.` });
    }
    const label = L({ en: 'real profit', ta: 'உண்மை லாபம்', hi: 'असली मुनाफा', te: 'నిజ లాభం', hg: 'asli profit' });
    return { lines: [`1: ${label} ${money(a)}`, `2: ${label} ${money(b)}`], summary: `${summary} 1: ${money(a)}, 2: ${money(b)}.`, best };
  }
  const lasts = v.stock / v.daily;
  const short = Math.max(0, v.days * v.daily - v.stock);
  return {
    lines: [`${num(v.stock)} ÷ ${num(v.daily)} = ${num(lasts)}`, `${num(v.daily)} × ${num(v.days)} − ${num(v.stock)}`],
    summary: short > 0
      ? L({ en: `Stock is not enough. It lasts ${num(lasts)} days. Order at least ${num(short)} more.`, ta: `இருப்பு போதாது. ${num(lasts)} நாட்களுக்கு மட்டுமே வரும். குறைந்தது ${num(short)} கூடுதலாக ஆர்டர் செய்யவும்.`, hi: `स्टॉक काफ़ी नहीं है। यह ${num(lasts)} दिन चलेगा। कम से कम ${num(short)} और मँगाएँ।`, te: `స్టాక్ సరిపోదు. ${num(lasts)} రోజులు మాత్రమే వస్తుంది. కనీసం ${num(short)} ఎక్కువ ఆర్డర్ చేయండి.`, hg: `Stock kaafi nahi hai. ${num(lasts)} din chalega. Kam se kam ${num(short)} aur mangayein.` })
      : L({ en: `Stock is enough. It lasts ${num(lasts)} days.`, ta: `இருப்பு போதும். ${num(lasts)} நாட்களுக்கு வரும்.`, hi: `स्टॉक काफ़ी है। यह ${num(lasts)} दिन चलेगा।`, te: `స్టాక్ సరిపోతుంది. ${num(lasts)} రోజులు వస్తుంది.`, hg: `Stock kaafi hai. ${num(lasts)} din chalega.` }),
    shortfall: short,
  };
}

export function detectAfterIntent(text) {
  if (/another|new order|next order|दूसरा|नया ऑर्डर|அடுத்த|வேறு|புதிய|మరో|కొత్త|naya order|dusra|agla/i.test(text)) return 'another';
  if (/change|update|badal|बदल|மாற்ற|మార్చ/i.test(text)) return 'change';
  if (/message|safe price|whatsapp|संदेश|मैसेज|कीमत|செய்தி|விலை|సందేశ|ధర/i.test(text)) return 'message';
  return null;
}
