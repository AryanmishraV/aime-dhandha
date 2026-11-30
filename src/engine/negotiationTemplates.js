// Layer 3 (Deterministic Advisory): Localized Negotiation Scripts & Spoken Verdicts
// Works offline with zero API keys in English, Tamil, and Hindi.

import { formatINR } from './dealCheckEngine';

export function buildNegotiationMessage(result, language = 'en', customerName = 'Sir/Madam') {
  if (!result || !result.metrics || !result.recommendations) return '';

  const { metrics, recommendations, statutory } = result;
  const orderStr = formatINR(metrics.orderValue);
  const advStr = formatINR(recommendations.recommendedAdvanceAmount);
  const advPct = recommendations.recommendedAdvancePct;
  const balanceStr = formatINR(metrics.orderValue - recommendations.recommendedAdvanceAmount);
  const safeDays = recommendations.recommendedCreditDays;
  const overdueStr = formatINR(metrics.buyerPastDueAmount);
  const name = customerName?.trim() || 'Sir/Madam';

  // Loss-making after finance cost: ask for a better price instead of offering to dispatch.
  if (metrics.netProfitAfterFinance <= 0) {
    const price = formatINR(recommendations.minSafePrice);
    const adv = formatINR(Math.round((recommendations.minSafePrice * advPct) / 100));
    const od = (text) => (recommendations.clearOverdueFirst ? text : '');
    const withAdv = (text) => (advPct > 0 ? text : '');
    const messages = {
      en: `Hello ${name}, thank you for the ${orderStr} order. ${od(`Kindly clear the pending overdue balance of ${overdueStr} first. `)}We are unable to accept it at this price. We can confirm it at a revised price of at least ${price}, ${withAdv(`with a ${advPct}% advance (${adv}) and `)}payment of the balance within ${safeDays} days. Please let us know if this works for you.`,
      ta: `வணக்கம் ${name}, ${orderStr} ஆர்டருக்கு நன்றி. ${od(`முதலில் நிலுவையில் உள்ள ${overdueStr} தொகையைத் தீர்க்க வேண்டுகிறோம். `)}இந்த விலையில் ஆர்டரை ஏற்க இயலாது. குறைந்தது ${price} விலையில், ${withAdv(`${advPct}% முன்பணம் (${adv}) மற்றும் `)}மீதித் தொகையை ${safeDays} நாட்களுக்குள் செலுத்தினால் ஆர்டரை உறுதி செய்யலாம். உங்கள் பதிலைத் தெரிவிக்கவும்.`,
      te: `నమస్కారం ${name}, ${orderStr} ఆర్డర్‌కి ధన్యవాదాలు. ${od(`ముందుగా బకాయి ${overdueStr} చెల్లించగలరు. `)}ఈ ధరకు ఆర్డర్ అంగీకరించలేము. కనీసం ${price} ధరతో, ${withAdv(`${advPct}% అడ్వాన్స్ (${adv}) మరియు `)}మిగిలిన మొత్తం ${safeDays} రోజుల్లో చెల్లిస్తే ఆర్డర్ నిర్ధారిస్తాము. మీ అభిప్రాయం తెలియజేయండి.`,
      hi: `नमस्ते ${name}, ${orderStr} के ऑर्डर के लिए धन्यवाद। ${od(`कृपया पहले बकाया ${overdueStr} का भुगतान क्लियर कर दें। `)}इस कीमत पर हम ऑर्डर स्वीकार नहीं कर सकते। कम से कम ${price} की संशोधित कीमत, ${withAdv(`${advPct}% एडवांस (${adv}) और `)}${safeDays} दिनों के भीतर बाकी भुगतान पर हम ऑर्डर कन्फर्म कर सकते हैं। कृपया बताएँ।`,
      hg: `Hello ${name}, ${orderStr} ke order ke liye thank you. ${od(`Pehle pending ${overdueStr} clear kar dein. `)}Is price par hum order accept nahi kar sakte. Kam se kam ${price} ka revised price, ${withAdv(`${advPct}% advance (${adv}) aur `)}${safeDays} din ke andar baaki payment par hum order confirm kar sakte hain. Please batayein.`,
    };
    return messages[language] || messages.en;
  }

  // No advance: leave the advance clause out instead of saying "0% advance".
  if (advPct === 0) {
    const od = (text) => (recommendations.clearOverdueFirst ? text : '');
    const due = (later, onDelivery) => (safeDays > 0 ? later : onDelivery);
    const messages = {
      en: `Hello ${name}, thank you for the ${orderStr} order. ${od(`Kindly clear the pending overdue balance of ${overdueStr} first. `)}We can confirm it with payment of ${orderStr} ${due(`within ${safeDays} days`, 'on delivery')}.`,
      ta: `வணக்கம் ${name}, ${orderStr} ஆர்டருக்கு நன்றி. ${od(`முதலில் நிலுவையில் உள்ள ${overdueStr} தொகையைத் தீர்க்க வேண்டுகிறோம். `)}${orderStr} தொகையை ${due(`${safeDays} நாட்களுக்குள்`, 'டெலிவரியின் போது')} செலுத்தினால் ஆர்டரை உறுதி செய்யலாம்.`,
      te: `నమస్కారం ${name}, ${orderStr} ఆర్డర్‌కి ధన్యవాదాలు. ${od(`ముందుగా బకాయి ${overdueStr} చెల్లించగలరు. `)}${orderStr} మొత్తాన్ని ${due(`${safeDays} రోజుల్లో`, 'డెలివరీ సమయంలో')} చెల్లిస్తే ఆర్డర్ నిర్ధారిస్తాము.`,
      hi: `नमस्ते ${name}, ${orderStr} के ऑर्डर के लिए धन्यवाद। ${od(`कृपया पहले बकाया ${overdueStr} का भुगतान क्लियर कर दें। `)}${due(`${safeDays} दिनों के भीतर`, 'डिलीवरी पर')} ${orderStr} के भुगतान पर हम ऑर्डर कन्फर्म कर सकते हैं।`,
      hg: `Hello ${name}, ${orderStr} ke order ke liye thank you. ${od(`Pehle pending ${overdueStr} clear kar dein. `)}${due(`${safeDays} din ke andar`, 'Delivery par')} ${orderStr} payment par hum order confirm kar sakte hain.`,
    };
    return messages[language] || messages.en;
  }

  if (language === 'ta') {
    const overdueClause = recommendations.clearOverdueFirst
      ? `முதலில் நிலுவையில் உள்ள ${overdueStr} தொகையைத் தீர்க்க வேண்டுகிறோம். `
      : '';
    const msmeClause = statutory.isProtected
      ? `MSME விதிகளின்படி மீதி ${balanceStr} தொகையை ${safeDays} நாட்களுக்குள் செலுத்த உறுதி செய்தால் உடனே உற்பத்தியைத் தொடங்கலாம்.`
      : `மீதி ${balanceStr} தொகையை ${safeDays} நாட்களுக்குள் செலுத்த உறுதி செய்தால் உடனே அனுப்பி வைக்கலாம்.`;

    return `வணக்கம் ${name}, ${orderStr} மதிப்புள்ள உங்கள் ஆர்டருக்கு நன்றி. ${overdueClause}மூலப்பொருள் மற்றும் உற்பத்தி செலவுகளுக்காக ${advPct}% முன்பணம் (${advStr}) வழங்கவும். ${msmeClause}`;
  }

  if (language === 'te') {
    const od = recommendations.clearOverdueFirst ? `ముందుగా బకాయి ${overdueStr} చెల్లించగలరు. ` : '';
    return `నమస్కారం ${name}, ${orderStr} ఆర్డర్‌కి ధన్యవాదాలు. ${od}ముడిసరుకు మరియు ఉత్పత్తి ఖర్చుల కోసం ${advPct}% అడ్వాన్స్ (${advStr}) ఇవ్వండి. మిగిలిన ${balanceStr} ${safeDays} రోజుల్లో చెల్లించేలా నిర్ధారిస్తే వెంటనే పంపిస్తాము.`;
  }

  if (language === 'hg') {
    const od = recommendations.clearOverdueFirst ? `Pehle pending ${overdueStr} clear kar dein. ` : '';
    return `Hello ${name}, ${orderStr} ke order ke liye thank you. ${od}Raw material aur production ke liye ${advPct}% advance (${advStr}) chahiye, aur baaki ${balanceStr} ${safeDays} din ke andar. Confirm karein toh hum turant dispatch kar denge.`;
  }

  if (language === 'hi') {
    const overdueClause = recommendations.clearOverdueFirst
      ? `कृपया पहले बकाया ${overdueStr} का भुगतान क्लियर कर दें। `
      : '';
    const msmeClause = statutory.isProtected
      ? `MSME भुगतान नियमों के अनुसार शेष ${balanceStr} का भुगतान ${safeDays} दिनों के भीतर तय होने पर हम तुरंत प्रोडक्शन शुरू कर देंगे।`
      : `शेष ${balanceStr} का भुगतान ${safeDays} दिनों के भीतर तय होने पर हम ऑर्डर तुरंत डिस्पैच कर देंगे।`;

    return `नमस्ते ${name}, ${orderStr} के ऑर्डर के लिए धन्यवाद। ${overdueClause}कच्चे माल और प्रोडक्शन लागत के लिए ${advPct}% एडवांस (${advStr}) का अनुरोध है। ${msmeClause}`;
  }

  const overdueClause = recommendations.clearOverdueFirst
    ? `Kindly clear the pending overdue balance of ${overdueStr} first. `
    : '';
  const msmeClause = statutory.isProtected
    ? `and the remaining ${balanceStr} within ${safeDays} days in line with standard MSME payment norms.`
    : `and the remaining ${balanceStr} within ${safeDays} days of delivery.`;

  return `Hello ${name}, thank you for the ${orderStr} order. ${overdueClause}To cover raw material and production commitments, we can confirm dispatch with a ${advPct}% advance (${advStr}) ${msmeClause}`;
}

export function buildOverdueReminder(buyer, language = 'en') {
  const amt = formatINR(buyer.overdueAmount);
  if (language === 'ta') {
    return `வணக்கம் ${buyer.name}, உங்கள் கணக்கில் ${amt} தொகை ${buyer.daysOverdue} நாட்களாக நிலுவையில் உள்ளது. அடுத்த ஆர்டரைத் தடையின்றி அனுப்ப இந்தத் தொகையை விரைவில் UPI/NEFT மூலம் செலுத்த வேண்டுகிறோம்.`;
  }
  if (language === 'hi') {
    return `नमस्ते ${buyer.name}, आपके खाते में ${amt} की राशि ${buyer.daysOverdue} दिनों से बकाया है। अगले ऑर्डर के सुचारु डिस्पैच के लिए कृपया जल्द भुगतान करें।`;
  }
  if (language === 'te') {
    return `నమస్కారం ${buyer.name}, మీ ఖాతాలో ${amt} బాకీ ${buyer.daysOverdue} రోజులుగా ఉంది. తదుపరి ఆర్డర్ పంపడానికి దయచేసి త్వరగా చెల్లించండి.`;
  }
  if (language === 'hg') {
    return `Hello ${buyer.name}, aapke account mein ${amt} ${buyer.daysOverdue} din se baaki hai. Agla order bhejne ke liye please jaldi payment karein.`;
  }
  return `Hello ${buyer.name}, a gentle reminder that ${amt} is overdue by ${buyer.daysOverdue} days on your account. Kindly settle this balance so we can release your next dispatch without credit hold.`;
}

export function buildSpokenSummary(result, language = 'en') {
  if (!result || !result.metrics) return '';
  const { metrics, recommendations, statutory, verdict } = result;
  const profit = formatINR(metrics.estimatedProfit);
  const adv = formatINR(recommendations.recommendedAdvanceAmount);
  const days = recommendations.recommendedCreditDays;

  if (metrics.netProfitAfterFinance <= 0) {
    const loss = formatINR(Math.abs(metrics.netProfitAfterFinance));
    const price = formatINR(recommendations.minSafePrice);
    const summaries = {
      en: `Do not accept at this price. After finance cost, this order makes no profit. The loss is ${loss}. Ask for a price of at least ${price}.`,
      ta: `இந்த விலையில் ஆர்டரை ஏற்க வேண்டாம். நிதிச் செலவுக்குப் பிறகு லாபம் இல்லை, நஷ்டம் ${loss}. குறைந்தது ${price} விலை கேட்கவும்.`,
      te: `ఈ ధరకు ఆర్డర్ అంగీకరించవద్దు. ఫైనాన్స్ ఖర్చు తర్వాత లాభం లేదు, నష్టం ${loss}. కనీసం ${price} ధర అడగండి.`,
      hi: `इस कीमत पर ऑर्डर स्वीकार न करें। फाइनेंस खर्च के बाद कोई मुनाफा नहीं है, नुकसान ${loss} है। कम से कम ${price} की कीमत माँगें।`,
      hg: `Is price par order accept mat karein. Finance cost ke baad koi profit nahi hai, nuksaan ${loss} hai. Kam se kam ${price} price maangein.`,
    };
    return summaries[language] || summaries.en;
  }

  // Negotiation needed but no advance recommended: never say "ask for ₹0 advance".
  if (verdict !== 'ACCEPT' && recommendations.recommendedAdvancePct === 0) {
    const overdue = formatINR(metrics.buyerPastDueAmount);
    const od = (text) => (recommendations.clearOverdueFirst ? text : '');
    const due = (later, onDelivery) => (days > 0 ? later : onDelivery);
    const summaries = {
      en: `Negotiate before saying yes. Estimated profit is ${profit}. ${od(`First collect the overdue ${overdue}. `)}Ask for payment ${due(`within ${days} days`, 'on delivery')}.`,
      ta: `ஒப்புக்கொள்வதற்கு முன் பேச்சுவார்த்தை செய்யவும். மதிப்பிடப்பட்ட லாபம் ${profit}. ${od(`முதலில் நிலுவையில் உள்ள ${overdue} தொகையை வசூலிக்கவும். `)}${due(`${days} நாட்களுக்குள்`, 'டெலிவரியின் போது')} பணம் செலுத்தக் கேட்கவும்.`,
      te: `అంగీకరించే ముందు చర్చించండి. అంచనా లాభం ${profit}. ${od(`ముందుగా బకాయి ${overdue} వసూలు చేయండి. `)}${due(`${days} రోజుల్లో`, 'డెలివరీ సమయంలో')} చెల్లింపు అడగండి.`,
      hi: `हाँ कहने से पहले बातचीत करें। अनुमानित मुनाफा ${profit} है। ${od(`पहले बकाया ${overdue} वसूल करें। `)}${due(`${days} दिनों के भीतर`, 'डिलीवरी पर')} भुगतान माँगें।`,
      hg: `Haan bolne se pehle negotiate karein. Andaza profit ${profit} hai. ${od(`Pehle pending ${overdue} collect karein. `)}${due(`${days} din ke andar`, 'Delivery par')} payment maangein.`,
    };
    return summaries[language] || summaries.en;
  }

  if (language === 'ta') {
    if (verdict === 'ACCEPT') {
      return `இந்த ஆர்டரில் சுமார் ${profit} லாபம் உள்ளது. பணப்புழக்கம் பாதுகாப்பாக உள்ளது, ஆர்டரை ஏற்கலாம்.`;
    }
    return `இந்த ஆர்டரில் ${profit} லாபம் தெரிந்தாலும் ${metrics.creditDays} நாட்கள் காத்திருக்க வேண்டும். ${adv} முன்பணம் மற்றும் ${days} நாட்கள் கெடு கேட்டு பேச்சுவார்த்தை செய்யவும்.`;
  }

  if (language === 'te') {
    if (verdict === 'ACCEPT') {
      return `ఈ ఆర్డర్‌లో సుమారు ${profit} లాభం ఉంది. నగదు ప్రవాహం సురక్షితంగా ఉంది, ఆర్డర్ అంగీకరించవచ్చు.`;
    }
    return `ఈ ఆర్డర్‌లో ${profit} లాభం ఉంది, కానీ ${metrics.creditDays} రోజుల క్రెడిట్ ప్రమాదకరం. ${adv} అడ్వాన్స్ మరియు ${days} రోజుల చెల్లింపు గడువుపై చర్చించండి.`;
  }

  if (language === 'hg') {
    if (verdict === 'ACCEPT') {
      return `Order safe hai. Andaza profit ${profit} hai aur payment terms theek lag rahe hain.`;
    }
    return `Haan bolne se pehle negotiate karein. Profit ${profit} hai, lekin ${metrics.creditDays} din ka credit risky hai. ${adv} advance aur ${days} din ka payment maangein.`;
  }

  if (language === 'hi') {
    if (verdict === 'ACCEPT') {
      return `इस ऑर्डर में लगभग ${profit} का मुनाफा है और कैश फ्लो सुरक्षित है। आप यह ऑर्डर स्वीकार कर सकते हैं।`;
    }
    return `इस ऑर्डर में ${profit} का मुनाफा है, लेकिन ${metrics.creditDays} दिन का क्रेडिट जोखिम भरा है। ${adv} एडवांस और ${days} दिन की भुगतान अवधि पर बातचीत करें।`;
  }

  if (verdict === 'ACCEPT') {
    return `Safe to accept. Estimated profit is ${profit} and your payment terms look manageable.`;
  }
  const legalTip =
    statutory.status === 'EXCEEDS_STATUTORY_LIMIT'
      ? ` The ${metrics.creditDays}-day credit exceeds the ${statutory.statutoryLimitDays}-day MSME limit.`
      : '';
  return `Hold on, negotiate before saying yes. Estimated profit is ${profit}, but you must finance ${formatINR(metrics.upfrontCashRequired)} upfront.${legalTip} Ask for ${adv} advance and ${days}-day payment.`;
}

export function buildWhatsAppLink(message, phone = '') {
  const cleanPhone = String(phone).replace(/[^\d]/g, '');
  const base = cleanPhone ? `https://wa.me/${cleanPhone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}
