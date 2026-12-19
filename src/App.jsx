import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Send,
  FileText,
  Upload,
  Sliders,
  Users,
  History,
  Calculator,
  ExternalLink,
  KeyRound,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BUSINESS_TYPES } from './engine/msmeRules';
import { runDealCheck, formatINR } from './engine/dealCheckEngine';
import {
  buildNegotiationMessage,
  buildOverdueReminder,
  buildSpokenSummary,
  buildWhatsAppLink,
} from './engine/negotiationTemplates';
import {
  parseIndianAmount,
  parseCreditDays,
  extractFromPurchaseOrderText,
} from './engine/voiceParser';
import {
  mergeFollowUp,
  missingExtras,
  buildReadBack,
  followUpQuestion,
  detectLanguageCommand,
  missingRequired,
} from './engine/voiceAssistant';
import { understandDeal } from './engine/aiExtract';
import { parseDealUtterance, totalCost } from './engine/voiceAssistant';
import {
  MODULES,
  t5,
  detectModule,
  startModule,
  nextSlot,
  slotQuestion,
  answerSlot,
  parseNumber,
  moduleResult,
  detectAfterIntent,
} from './engine/voiceModules';
import { makeT } from './i18n/labels';
import Hero3D from './ui/Hero3D.js';
import { todayIso } from './engine/dateUtils.js';
import { msg } from './i18n/messages';
import {
  DEMO_PRESETS,
  INITIAL_WHOLESALE_BUYERS,
  SAMPLE_WHATSAPP_PO,
  SAMPLE_LEDGER_CSV,
} from './data/demoData';

const LANG_CONFIG = {
  en: {
    label: 'English',
    speechLocale: 'en-IN',
    q1: '1. What is the order value? (e.g., "2 lakh")',
    q2: '2. What is your total expected cost? (e.g., "1.45 lakh")',
    q3: '3. When will the customer pay? (e.g., "60 days")',
  },
  ta: {
    label: 'தமிழ்',
    speechLocale: 'ta-IN',
    q1: '1. ஆர்டர் மதிப்பு எவ்வளவு? (உதா: "2 lakh")',
    q2: '2. மொத்த உற்பத்தி செலவு எவ்வளவு? (உதா: "1.45 lakh")',
    q3: '3. வாடிக்கையாளர் எத்தனை நாட்களில் பணம் தருவார்? (உதா: "60 days")',
  },
  hi: {
    label: 'हिन्दी',
    speechLocale: 'hi-IN',
    q1: '1. ऑर्डर की कुल कीमत कितनी है? (जैसे: "2 lakh")',
    q2: '2. कुल खर्च कितना आएगा? (जैसे: "1.45 lakh")',
    q3: '3. ग्राहक कितने दिन बाद पेमेंट करेगा? (जैसे: "60 days")',
  },
};

LANG_CONFIG.te = {
  label: 'తెలుగు',
  speechLocale: 'te-IN',
  q1: '1. ఆర్డర్ విలువ ఎంత? (ఉదా: "2 lakh")',
  q2: '2. మొత్తం ఖర్చు ఎంత? (ఉదా: "1.45 lakh")',
  q3: '3. కస్టమర్ ఎన్ని రోజుల్లో చెల్లిస్తారు? (ఉదా: "60 days")',
};
LANG_CONFIG.hg = {
  label: 'Hinglish',
  speechLocale: 'en-IN',
  q1: '1. Order ki value kitni hai? (jaise "2 lakh")',
  q2: '2. Total kharcha kitna aayega? (jaise "1.45 lakh")',
  q3: '3. Customer kitne din mein payment karega? (jaise "60 days")',
};

const STORAGE_KEY = 'aime_dhandha_saved_deals_v1';

// Splits one CSV line, respecting "quoted, fields" and "" escapes.
function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

export default function App() {
  const [activeTab, setActiveTab] = useState('dealcheck');
  const [language, setLanguage] = useState('en');
  const t = makeT(language);

  // Core DealCheck state (pre-filled with Demo 1 so judges see value immediately)
  const [form, setForm] = useState({
    customerName: 'Apex Industrial Corp',
    businessType: BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL,
    hasPreContractUdyam: true,
    hasWrittenAgreement: true,
    orderValue: 200000,
    expectedCost: 145000,
    creditDays: 60,
    advancePercent: 0,
    availableCash: '',
    buyerPastDueAmount: '',
    buyerAvgDelayDays: '',
    hasDetailedCosts: false,
    // Dates are optional and start blank: none is assumed. Only delivery / objection / acceptance information
    // starts the Section 15 clock; the order and invoice dates are informational and used for consistency checks.
    orderDateIso: '',
    invoiceDateIso: '',
    deliveryDateIso: '',
    buyerObjection: 'unknown', // 'unknown' | 'none' | 'raised' (written objection within 15 days of delivery)
    objectionRemovedDateIso: '',
    actualPaymentDateIso: '', // optional: set only when payment has actually been made
  });

  // Voice & UI helpers
  const [listeningField, setListeningField] = useState(null);
  const [voiceFeedback, setVoiceFeedback] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [showOptionalContext, setShowOptionalContext] = useState(false);
  const [showPoDrawer, setShowPoDrawer] = useState(false);
  const [poText, setPoText] = useState('');
  const [poNotice, setPoNotice] = useState('');
  const [isExample, setIsExample] = useState(true); // form still shows example numbers
  const [askInput, setAskInput] = useState('');

  // Demo 2: Wholesale Overdue Buyers
  const [buyers, setBuyers] = useState(INITIAL_WHOLESALE_BUYERS);
  const [csvNotice, setCsvNotice] = useState('');

  // Business Memory (LocalStorage)
  const [savedDeals, setSavedDeals] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedDeals));
    } catch {
      // Ignore storage quota issues
    }
  }, [savedDeals]);

  // Deterministic DealCheck computation
  const result = useMemo(() => runDealCheck(form), [form]);

  const negotiationMessage = useMemo(
    () => buildNegotiationMessage(result, language, form.customerName),
    [result, language, form.customerName]
  );

  const spokenSummary = useMemo(
    () => buildSpokenSummary(result, language),
    [result, language]
  );

  // Voice assistant: one spoken sentence -> read-back -> follow-up -> result
  const [voiceSession, setVoiceSession] = useState(null); // { stage, parsed, transcript }
  const [voiceBreakdown, setVoiceBreakdown] = useState(null);
  const [assistantListening, setAssistantListening] = useState(false);

  const speak = (text, lang = language) => {
    if (!window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = LANG_CONFIG[lang].speechLocale;
    utter.rate = 0.96;
    window.speechSynthesis.speak(utter);
  };

  const listenOnce = (onText) => {
    window.speechSynthesis?.cancel(); // don't let the mic hear AIME's own voice
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setVoiceFeedback(msg('noSpeech', language));
      return;
    }
    try {
      const rec = new SR();
      rec.lang = LANG_CONFIG[language].speechLocale;
      rec.interimResults = true; // live transcription
      rec.maxAlternatives = 1;
      setAssistantListening(true);
      setVoiceFeedback(msg('listening', language, { lang: LANG_CONFIG[language].label }));
      rec.onresult = (event) => {
        const text = Array.from(event.results).map((r) => r[0].transcript).join(' ');
        setVoiceFeedback(`"${text}"`);
        if (event.results[event.results.length - 1].isFinal) onText(text);
      };
      rec.onerror = () => setVoiceFeedback(msg('micIssue', language));
      rec.onend = () => setAssistantListening(false);
      rec.start();
    } catch {
      setAssistantListening(false);
      setVoiceFeedback(msg('micIssue', language));
    }
  };

  // Spoken welcome on opening. Some browsers block sound until a tap; the button still works.
  useEffect(() => {
    speak(t5('welcome', language));
  }, []);

  const utteranceId = useRef(0); // ignores replies to older utterances

  const handleBusinessUtterance = async (transcript) => {
    const id = ++utteranceId.current;
    const switchTo = detectLanguageCommand(transcript);
    if (switchTo) {
      setLanguage(switchTo);
      setVoiceFeedback(msg('langChanged', switchTo, { lang: LANG_CONFIG[switchTo].label }));
      return;
    }
    const moduleId = detectModule(transcript);
    if (moduleId) {
      openModule(moduleId, transcript);
      return;
    }
    setCalc(null);
    setVoiceBreakdown(null);
    setVoiceSession(null);
    setVoiceFeedback(msg('understanding', language, { text: transcript }));
    const { parsed, source } = await understandDeal(transcript);
    if (id !== utteranceId.current) return;
    if (!parsed.found) {
      setVoiceFeedback(msg('noAmounts', language, { text: transcript }));
      return;
    }
    setVoiceFeedback(msg('heardCheck', language, { text: transcript, source: msg(`src_${source}`, language) }));
    advance({ parsed, transcript });
  };

  // Moves to the next step: transport/electricity, then any missing figure, then read-back.
  const extrasQuestion = (parsed) => {
    const open = missingExtras(parsed);
    return open.length === 1 ? msg(`ask_${open[0]}`, language) : followUpQuestion(language);
  };

  const advance = (session) => {
    const { parsed } = session;
    const missing = missingRequired(parsed);
    const stage = parsed.needsFollowUp ? 'followup' : missing ? 'ask' : 'confirm';
    setAskInput('');
    setVoiceSession({ ...session, stage, missing });
    if (stage === 'followup') speak(extrasQuestion(parsed));
    else if (stage === 'ask') speak(msg(`ask_${missing}`, language));
    else speak(buildReadBack(parsed, language));
  };

  const handleFollowUpReply = (transcript) => {
    if (!voiceSession) return;
    const merged = mergeFollowUp(voiceSession.parsed, transcript);
    if (!merged) {
      const open = missingExtras(voiceSession.parsed);
      say(open.length === 1 ? msg(`ask_${open[0]}`, language) : msg('askBoth', language));
      return;
    }
    advance({ ...voiceSession, parsed: merged });
  };

  const handleMissingReply = (transcript) => {
    if (!voiceSession?.missing) return;
    const key = voiceSession.missing;
    const onDelivery = key === 'creditDays' && /deliver|டெலிவரி|डिलीवरी|డెలివరీ/i.test(transcript);
    let value = onDelivery ? 0 : parseNumber(transcript);
    if (key === 'creditDays' && value !== null && /month|mahin|महीन|மாத|నెల/i.test(transcript)) value *= 30;
    if (value === null || (key !== 'creditDays' && value <= 0)) {
      say(t5('needNumber', language) + msg(`ask_${key}`, language));
      return;
    }
    const merged = { ...voiceSession.parsed, [key]: Math.round(value) };
    if (key === 'totalCost') {
      const said = totalCost({ ...voiceSession.parsed, totalCost: undefined });
      if (merged.totalCost < said) {
        say(msg('costTooLow', language, { sum: formatINR(said) }) + msg('ask_totalCost', language));
        return;
      }
      // The total already includes these.
      ['transport', 'electricity', 'other'].forEach((k) => delete merged[k]);
      Object.assign(merged, { expectedCost: merged.totalCost, hasBreakdown: false, needsFollowUp: false });
    }
    advance({ ...voiceSession, parsed: merged });
  };

  const skipFollowUp = () => {
    if (!voiceSession) return;
    advance({ ...voiceSession, skipped: true, parsed: { ...voiceSession.parsed, needsFollowUp: false } });
  };

  // Applies confirmed figures, then speaks the verdict and asks what to do next.
  // A new spoken order never inherits numbers or customer details from the screen.
  const applyDeal = (parsed, skipped, isNewOrder) => {
    const base = isNewOrder
      ? { ...form, customerName: '', availableCash: '', buyerPastDueAmount: '', buyerAvgDelayDays: '', advancePercent: 0 }
      : form;
    const nextForm = {
      ...base,
      orderValue: parsed.orderValue,
      expectedCost: parsed.expectedCost,
      creditDays: parsed.creditDays,
      advancePercent: parsed.advancePercent ?? base.advancePercent,
      hasDetailedCosts: Boolean(parsed.hasBreakdown) && !skipped,
    };
    setForm(nextForm);
    setIsExample(false);
    setVoiceBreakdown({ ...parsed, skipped });
    speak(`${buildSpokenSummary(runDealCheck(nextForm), language)} ${t5('afterAsk', language)}`);
  };

  const confirmVoiceInputs = () => {
    if (!voiceSession || missingRequired(voiceSession.parsed)) return;
    applyDeal(voiceSession.parsed, voiceSession.skipped, true);
    setVoiceSession(null);
    setVoiceFeedback(msg('confirmed', language));
  };

  // Voice calculators: trip cost, stock check, workforce cost
  const [calc, setCalc] = useState(null);
  const [calcInput, setCalcInput] = useState('');

  const say = (text) => {
    setVoiceFeedback(text);
    speak(text);
  };

  const openModule = (id, utterance = '') => {
    utteranceId.current += 1;
    setVoiceSession(null);
    setVoiceBreakdown(null);
    setCalcInput('');
    const state = startModule(id, utterance);
    setCalc(state);
    say(slotQuestion(state, language));
  };

  const handleModuleAnswer = (transcript) => {
    const switchTo = detectLanguageCommand(transcript);
    if (switchTo) {
      setLanguage(switchTo);
      setVoiceFeedback(msg('langChanged', switchTo, { lang: LANG_CONFIG[switchTo].label }));
      return;
    }
    const state = answerSlot(calc, transcript);
    if (!state) {
      say(t5('needNumber', language) + slotQuestion(calc, language));
      return;
    }
    setCalcInput('');
    setCalc(state);
    say(nextSlot(state) ? slotQuestion(state, language) : moduleResult(state, language).summary);
  };

  // After a verdict: change a cost, get the safe price message, or check another order
  const doAfterAction = (action) => {
    if (action === 'another') {
      setVoiceBreakdown(null);
      say(t5('sayOrder', language));
    } else if (action === 'change') {
      say(t5('sayChange', language));
    } else {
      document.getElementById('negotiation')?.scrollIntoView({ behavior: 'smooth' });
      say(t5('messageReady', language).replace('{price}', formatINR(result.recommendations?.minSafePrice || 0)));
    }
  };

  const handleAfterDecision = (transcript) => {
    if (detectLanguageCommand(transcript) || detectModule(transcript)) {
      handleBusinessUtterance(transcript);
      return;
    }
    const said = parseDealUtterance(transcript);
    const costKeys = ['rawMaterial', 'labour', 'transport', 'electricity', 'other'];
    const changed = Object.fromEntries(
      ['orderValue', ...costKeys, 'totalCost', 'creditDays', 'advancePercent']
        .filter((k) => said[k] !== undefined)
        .map((k) => [k, said[k]])
    );
    const changedCost = costKeys.some((k) => k in changed);
    if ('orderValue' in changed && (changedCost || 'totalCost' in changed)) {
      handleBusinessUtterance(transcript); // a complete new order
      return;
    }
    if (Object.keys(changed).length === 0) {
      const action = detectAfterIntent(transcript);
      if (action) doAfterAction(action);
      else say(t5('notUnderstood', language));
      return;
    }
    const usedTotalOnly = voiceBreakdown.totalCost !== undefined && voiceBreakdown.rawMaterial === undefined && voiceBreakdown.labour === undefined;
    if (changedCost && usedTotalOnly) {
      say(t5('sayTotal', language));
      return;
    }
    // Start from what is on screen now, so slider changes are kept.
    const merged = { ...voiceBreakdown, orderValue: form.orderValue, creditDays: form.creditDays, advancePercent: form.advancePercent, ...changed };
    if ('totalCost' in changed) costKeys.forEach((k) => delete merged[k]);
    else if (changedCost) delete merged.totalCost;
    merged.expectedCost = totalCost(merged) || voiceBreakdown.expectedCost;
    setVoiceFeedback(msg('updated', language, { text: transcript }));
    applyDeal(merged, voiceBreakdown.skipped && !('transport' in changed || 'electricity' in changed));
  };

  const onMicTap = () => {
    if (voiceSession?.stage === 'followup') return listenOnce(handleFollowUpReply);
    if (voiceSession?.stage === 'ask') return listenOnce(handleMissingReply);
    if (calc && nextSlot(calc)) return listenOnce(handleModuleAnswer);
    if (voiceBreakdown && !voiceSession) return listenOnce(handleAfterDecision);
    return listenOnce(handleBusinessUtterance);
  };

  // Web Speech Recognition (Voice QuickStart)
  const startVoiceCapture = (field) => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceFeedback(msg('noSpeech', language));
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = LANG_CONFIG[language].speechLocale;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      setListeningField(field);
      setVoiceFeedback(msg('listening', language, { lang: LANG_CONFIG[language].label }));

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (field === 'creditDays') {
          const parsedDays = parseCreditDays(transcript);
          if (parsedDays !== null) {
            setForm((prev) => ({ ...prev, creditDays: parsedDays }));
            setIsExample(false);
            setVoiceFeedback(msg('heardSet', language, { text: transcript, value: `${parsedDays} ${t('days')}` }));
          } else {
            setVoiceFeedback(msg('heardNone', language, { text: transcript }));
          }
        } else {
          const parsedAmt = parseIndianAmount(transcript);
          if (parsedAmt !== null) {
            setForm((prev) => ({ ...prev, [field]: parsedAmt }));
            setIsExample(false);
            setVoiceFeedback(msg('heardSet', language, { text: transcript, value: formatINR(parsedAmt) }));
          } else {
            setVoiceFeedback(msg('heardNone', language, { text: transcript }));
          }
        }
        setListeningField(null);
      };

      recognition.onerror = () => {
        setVoiceFeedback(msg('micIssue', language));
        setListeningField(null);
      };

      recognition.onend = () => {
        setListeningField(null);
      };

      recognition.start();
    } catch {
      setVoiceFeedback(msg('micIssue', language));
      setListeningField(null);
    }
  };

  // Web Speech Synthesis (Speak Verdict)
  const speakVerdict = () => {
    if (!window.speechSynthesis || !spokenSummary) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(spokenSummary);
    utter.lang = LANG_CONFIG[language].speechLocale;
    utter.rate = 0.96;
    window.speechSynthesis.speak(utter);
  };

  const applyPreset = (preset) => {
    setVoiceBreakdown(null);
    setVoiceSession(null);
    setForm((prev) => ({ ...prev, ...preset.data }));
    if (preset.data.availableCash !== '' || preset.data.buyerPastDueAmount !== '') {
      setShowOptionalContext(true);
    }
    setIsExample(true);
    setVoiceFeedback(msg('loaded', language, { name: t(preset.title) }));
  };

  const applyRecommendedTerms = () => {
    if (!result.recommendations) return;
    setForm((prev) => ({
      ...prev,
      advancePercent: result.recommendations.recommendedAdvancePct,
      creditDays: result.recommendations.recommendedCreditDays,
    }));
  };

  const handleCopyMessage = async () => {
    if (!negotiationMessage) return;
    try {
      await navigator.clipboard.writeText(negotiationMessage);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
    } catch {
      setVoiceFeedback(msg('copyBlocked', language));
    }
  };

  const handleExtractPo = (textToParse = poText) => {
    const parsed = extractFromPurchaseOrderText(textToParse);
    const updates = {};
    const found = [];

    if (parsed.customerName) {
      updates.customerName = parsed.customerName;
      found.push(`${t('Customer Name')}: ${parsed.customerName}`);
    }
    if (parsed.orderValue !== null) {
      updates.orderValue = parsed.orderValue;
      found.push(formatINR(parsed.orderValue));
    }
    if (parsed.creditDays !== null) {
      updates.creditDays = parsed.creditDays;
      found.push(`${parsed.creditDays} ${t('days')}`);
    }
    if (parsed.advancePercent !== null) {
      updates.advancePercent = parsed.advancePercent;
      found.push(`${parsed.advancePercent}% ${t('advanceShort')}`);
    }

    if (found.length > 0) {
      setForm((prev) => ({ ...prev, ...updates }));
      setPoNotice(msg('poFound', language, { list: found.join(' · ') }));
    } else {
      setPoNotice(msg('poNone', language));
    }
  };

  const handlePoFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      setPoText(content);
      handleExtractPo(content);
    };
    reader.readAsText(file);
  };

  const handleCsvUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const lines = String(ev.target?.result || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        setCsvNotice(msg('csvBad', language));
        return;
      }
      const imported = lines.slice(1).map((line, idx) => {
        const cols = parseCsvLine(line);
        return {
          id: `csv-${Date.now()}-${idx}`,
          name: cols[0] || `Buyer ${idx + 1}`,
          city: cols[1] || 'India',
          phone: '',
          invoiceCount: 1,
          totalOutstanding: Number(cols[2]) || 0,
          overdueAmount: Number(cols[3]) || 0,
          daysOverdue: Number(cols[4]) || 0,
          avgDelayDays: Number(cols[5]) || 0,
        };
      });
      setBuyers((prev) => [...imported, ...prev]);
      setCsvNotice(msg('csvOk', language, { n: imported.length }));
    };
    reader.readAsText(file);
  };

  const downloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_LEDGER_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'aime_sample_tally_ledger.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const saveCurrentDecision = () => {
    if (!result.metrics) return;
    const entry = {
      id: Date.now(),
      timestamp: new Date().toLocaleString('en-IN'),
      customerName: form.customerName,
      businessType: form.businessType,
      verdict: result.verdict,
      verdictLabel: result.verdictLabel,
      orderValue: result.metrics.orderValue,
      estimatedProfit: result.metrics.estimatedProfit,
      creditDays: result.metrics.creditDays,
      advancePercent: result.metrics.advancePercent,
      confidence: result.confidence.label,
    };
    setSavedDeals((prev) => [entry, ...prev].slice(0, 20));
  };

  const checkNewOrderForBuyer = (buyer) => {
    setForm((prev) => ({
      ...prev,
      customerName: buyer.name,
      businessType: BUSINESS_TYPES.WHOLESALE_DISTRIBUTOR,
      buyerPastDueAmount: buyer.overdueAmount,
      buyerAvgDelayDays: buyer.avgDelayDays,
      creditDays: 45,
      advancePercent: 0,
    }));
    setShowOptionalContext(true);
    setActiveTab('dealcheck');
    setVoiceFeedback(msg('loaded', language, { name: `${buyer.name} (${formatINR(buyer.overdueAmount)})` }));
  };

  // Wholesaler summary totals
  const ledgerSummary = useMemo(() => {
    const totalReceivable = buyers.reduce((s, b) => s + b.totalOutstanding, 0);
    const totalOverdue = buyers.reduce((s, b) => s + b.overdueAmount, 0);
    const creditHoldCount = buyers.filter((b) => b.overdueAmount >= 50000 || b.daysOverdue >= 25).length;
    return { totalReceivable, totalOverdue, creditHoldCount };
  }, [buyers]);

  const verdictStyles = {
    ACCEPT: {
      bg: 'bg-emerald-50 border-emerald-300',
      badge: 'bg-emerald-600 text-white',
      title: 'text-emerald-900',
      Icon: CheckCircle2,
    },
    NEGOTIATE: {
      bg: 'bg-amber-50 border-amber-300',
      badge: 'bg-amber-600 text-white',
      title: 'text-amber-900',
      Icon: AlertTriangle,
    },
    REJECT: {
      bg: 'bg-rose-50 border-rose-300',
      badge: 'bg-rose-600 text-white',
      title: 'text-rose-900',
      Icon: ShieldAlert,
    },
    NEED_INFO: {
      bg: 'bg-slate-100 border-slate-300',
      badge: 'bg-slate-700 text-white',
      title: 'text-slate-900',
      Icon: Calculator,
    },
  };

  const vStyle = verdictStyles[result.verdict] || verdictStyles.NEED_INFO;
  const VerdictIcon = vStyle.Icon;

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      {/* Top Bar (scrolls away; only the tabs stay fixed) */}
      <header className="bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
                AI
              </span>
              <div>
                <h1 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">
                  AIME – Dhandha Intelligence
                </h1>
                <p className="text-xs font-medium text-indigo-700">
                  Before You Say YES, Ask AIME.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Language Switcher */}
            <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
              {Object.entries(LANG_CONFIG).map(([code, cfg]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => { setLanguage(code); setVoiceFeedback(''); setPoNotice(''); setCsvNotice(''); }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    language === code
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cfg.label}
                </button>
              ))}
            </div>

            {/* Transparent Zero-API-Key Status */}
            <span
              title="All calculations run on your device. AI is only used to understand spoken sentences, when turned on."
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium bg-slate-100 text-slate-700"
            >
              <KeyRound className="h-3 w-3" />
              {t('Math done on your device')}
            </span>
          </div>
        </div>

      </header>

      <Hero3D asOfIso={todayIso()} lang={language} t={t} />

      {/* Navigation Tabs */}
      <nav className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 py-2">
          <button
            type="button"
            onClick={() => setActiveTab('dealcheck')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
              activeTab === 'dealcheck'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Calculator className="h-4 w-4" />
            {t('DealCheck (Voice QuickStart)')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('wholesaler')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
              activeTab === 'wholesaler'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Users className="h-4 w-4" />
            {t('Overdue Receivables')} ({buyers.filter((b) => b.overdueAmount > 0).length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('memory')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
              activeTab === 'memory'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="h-4 w-4" />
            {t('Business Memory')} ({savedDeals.length})
          </button>
        </div>
      </nav>

      <main className="mx-auto max-w-5xl px-4 pt-5">
        {/* TAB 1: AIME DEALCHECK */}
        {activeTab === 'dealcheck' && (
          <div className="space-y-5">
            {/* One-tap Demo Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t('Quick Scenarios:')}
              </span>
              {DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-700 shadow-sm hover:border-indigo-300 hover:text-indigo-700"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-indigo-500" />
                  <span>
                    <span className="block font-semibold text-indigo-600">{t(preset.badge)}</span>
                    {t(preset.title)}
                  </span>
                </button>
              ))}
            </div>

            <div className="grid gap-5 lg:grid-cols-12">
              {/* LEFT COLUMN: QuickStart Inputs */}
              <section className="space-y-4 lg:col-span-5">
                {/* Voice assistant: speak the whole deal in one sentence */}
                <div className="rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-4 shadow-sm">
                  <div className="mb-3 rounded-xl bg-white p-3 text-xs text-slate-700">
                    <p>{t5('welcome', language)}</p>
                    <button type="button" onClick={() => speak(t5('welcome', language))} className="mt-2 inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700">
                      <Volume2 className="h-3.5 w-3.5" /> {t5('hearWelcome', language)}
                    </button>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={onMicTap}
                      aria-label="Speak"
                      className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white shadow-lg transition ${
                        assistantListening ? 'animate-pulse bg-rose-600' : 'bg-indigo-600 hover:bg-indigo-700'
                      }`}
                    >
                      {assistantListening ? <MicOff className="h-7 w-7" /> : <Mic className="h-7 w-7" />}
                    </button>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">{t('Tap and tell AIME your deal')}</h2>
                      <p className="text-xs text-slate-600">
                        {voiceSession?.stage === 'followup'
                          ? extrasQuestion(voiceSession.parsed)
                          : t('e.g. "Order value 80,000, raw material 40,000, labour 15,000". Say "switch to Tamil" to change language.')}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {Object.entries(MODULES).map(([id, m]) => (
                      <button key={id} type="button" onClick={() => openModule(id)} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700">
                        {m.title[language] || m.title.en}
                      </button>
                    ))}
                  </div>

                  {voiceFeedback && (
                    <p className="mt-3 rounded-lg bg-indigo-100 px-3 py-2 text-xs font-medium text-indigo-900" aria-live="polite">
                      {voiceFeedback}
                    </p>
                  )}

                  {calc && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800">
                      <p className="text-sm font-bold">{MODULES[calc.id].title[language] || MODULES[calc.id].title.en}</p>
                      {nextSlot(calc) ? (
                        <form
                          className="mt-1"
                          onSubmit={(e) => { e.preventDefault(); handleModuleAnswer(calcInput); }}
                        >
                          <p className="font-semibold">{slotQuestion(calc, language)}</p>
                          <div className="mt-2 flex gap-2">
                            <input inputMode="decimal" value={calcInput} onChange={(e) => setCalcInput(e.target.value)} placeholder={t5('typeAnswer', language)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" />
                            <button type="submit" className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white">{t5('next', language)}</button>
                          </div>
                        </form>
                      ) : (
                        <div className="mt-1">
                          <p className="text-sm font-semibold">{moduleResult(calc, language).summary}</p>
                          {moduleResult(calc, language).lines.map((line) => (<p key={line} className="text-slate-500">{line}</p>))}
                        </div>
                      )}
                      <button type="button" onClick={() => { setCalc(null); setVoiceFeedback(''); }} className="mt-2 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">{t5('close', language)}</button>
                    </div>
                  )}

                  {voiceSession && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      {voiceSession.stage === 'followup' ? (
                        <>
                          <p className="font-semibold">{t('Missing costs: I will not guess. Tap the mic and answer.')}</p>
                          <button type="button" onClick={skipFollowUp} className="mt-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold">
                            {t('Skip (calculate without these)')}
                          </button>
                        </>
                      ) : voiceSession.stage === 'ask' ? (
                        <form onSubmit={(e) => { e.preventDefault(); handleMissingReply(askInput); }}>
                          <p className="text-sm font-bold">{msg(`ask_${voiceSession.missing}`, language)}</p>
                          <p className="mt-1">{msg('askNote', language)}</p>
                          <div className="mt-2 flex gap-2">
                            <input inputMode="decimal" value={askInput} onChange={(e) => setAskInput(e.target.value)} placeholder={t5('typeAnswer', language)} className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5" />
                            <button type="submit" className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white">{t5('next', language)}</button>
                          </div>
                          <button type="button" onClick={() => { setVoiceSession(null); setVoiceFeedback(msg('again', language)); }} className="mt-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold">{t('Speak again')}</button>
                        </form>
                      ) : (
                        <>
                          <p className="font-semibold">{buildReadBack(voiceSession.parsed, language)}</p>
                          {voiceSession.parsed.advancePercent === undefined && <p className="mt-1">{msg('noAdvance', language)}</p>}
                          <div className="mt-2 flex gap-2">
                            <button type="button" onClick={confirmVoiceInputs} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white">
                              {t('Confirm')}
                            </button>
                            <button type="button" onClick={() => { setVoiceSession(null); setVoiceFeedback(msg('again', language)); }} className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold">
                              {t('Speak again')}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {voiceBreakdown && result.metrics && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800">
                      <p className="mb-2 text-sm font-bold">{t(result.verdictLabel)}</p>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                        <dt className="text-slate-500">{t('Revenue')}</dt><dd className="text-right font-semibold">{formatINR(result.metrics.orderValue)}</dd>
                        <dt className="text-slate-500">{t('Expenses')}</dt><dd className="text-right font-semibold">{formatINR(result.metrics.expectedCost)}</dd>
                        <dt className="text-slate-500">{t('Estimated profit')}</dt><dd className="text-right font-semibold">{formatINR(result.metrics.estimatedProfit)}</dd>
                        <dt className="text-slate-500">{t('Margin')}</dt><dd className="text-right font-semibold">{result.metrics.marginPercent}% ({result.metrics.netMarginPercent}% {t('net of finance')})</dd>
                        <dt className="text-slate-500">{t('Minimum safe price')}</dt><dd className="text-right font-semibold">{formatINR(result.recommendations?.minSafePrice || 0)}</dd>
                      </dl>
                      <ul className="mt-2 list-disc space-y-0.5 pl-4 text-slate-700">
                        {result.riskFlags.slice(0, 3).map((f) => (<li key={f.code}>{msg(f.code, language, f.params)}</li>))}
                        {voiceBreakdown.totalCost === undefined && (voiceBreakdown.transport === undefined || voiceBreakdown.electricity === undefined) && (
                          <li>{msg(voiceBreakdown.transport === undefined && voiceBreakdown.electricity === undefined ? 'miss_both' : voiceBreakdown.transport === undefined ? 'miss_transport' : 'miss_electricity', language)}</li>
                        )}
                      </ul>
                      <button type="button" onClick={speakVerdict} className="mt-2 inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700">
                        <Volume2 className="h-3.5 w-3.5" /> {t('Speak verdict')}
                      </button>
                      <p className="mt-3 font-semibold">{t5('afterAsk', language)}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {[['change', 'changeCost'], ['message', 'safeMessage'], ['another', 'anotherOrder']].map(([action, key]) => (
                          <button key={action} type="button" onClick={() => doAfterAction(action)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold">
                            {t5(key, language)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {t('QuickStart — 3 Questions, 1 Decision')}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {t('Speak in {lang} or edit directly.').replace('{lang}', LANG_CONFIG[language].label)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPoDrawer((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {t('PO Upload')}
                    </button>
                  </div>

                  {/* Demo 3: WhatsApp PO / Quotation Extractor */}
                  {showPoDrawer && (
                    <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-xs">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-indigo-900">
                          {t('Paste WhatsApp Quote / Upload PO (.txt)')}
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPoText(SAMPLE_WHATSAPP_PO);
                              handleExtractPo(SAMPLE_WHATSAPP_PO);
                            }}
                            className="rounded bg-indigo-600 px-2 py-1 font-semibold text-white hover:bg-indigo-700"
                          >
                            {t('Load Sample PO')}
                          </button>
                          <label className="cursor-pointer rounded border border-indigo-300 bg-white px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-50">
                            {t('Upload File')}
                            <input
                              type="file"
                              accept=".txt,.csv"
                              onChange={handlePoFileUpload}
                              className="hidden"
                            />
                          </label>
                        </div>
                      </div>
                      <textarea
                        rows={4}
                        value={poText}
                        onChange={(e) => setPoText(e.target.value)}
                        placeholder="Paste WhatsApp order text (e.g., Order Value: ₹2,40,000, Payment Terms: 60 days)..."
                        className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                      />
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-indigo-800">{poNotice}</span>
                        <button
                          type="button"
                          onClick={() => handleExtractPo(poText)}
                          className="rounded-md bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                        >
                          {t('Extract Fields')}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Business Type & Conditional Udyam Controls */}
                  <div className="mb-4 rounded-xl bg-slate-50 p-3">
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {t('Your Business Type (drives MSMED 45-day rules)')}
                    </label>
                    <select
                      value={form.businessType}
                      onChange={(e) => setForm((p) => ({ ...p, businessType: e.target.value }))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value={BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL}>
                        {t('Micro / Small B2B Manufacturer (Udyam Eligible)')}
                      </option>
                      <option value={BUSINESS_TYPES.WHOLESALE_DISTRIBUTOR}>
                        {t('Wholesale Distributor / Trader (Commercial Risk Mode)')}
                      </option>
                      <option value={BUSINESS_TYPES.MEDIUM_OR_UNREGISTERED}>
                        {t('Medium Enterprise / Unregistered Unit')}
                      </option>
                    </select>

                    {form.businessType === BUSINESS_TYPES.MANUFACTURER_MICRO_SMALL && (
                      <div className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={form.hasPreContractUdyam}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, hasPreContractUdyam: e.target.checked }))
                            }
                            className="h-3.5 w-3.5 rounded text-indigo-600"
                          />
                          {t('Active Micro/Small Udyam before contract date')}
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={form.hasWrittenAgreement}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, hasWrittenAgreement: e.target.checked }))
                            }
                            className="h-3.5 w-3.5 rounded text-indigo-600"
                          />
                          {t('Written payment agreement exists (entered term applies, up to 45 days; 15 days if unchecked)')}
                        </label>
                      </div>
                    )}
                  </div>

                  {/* 3 Voice QuickStart Questions */}
                  {isExample && <p className="mb-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900">{msg('exampleNote', language)}</p>}
                  <div className="space-y-3" onInput={() => setIsExample(false)}>
                    {/* Q1 */}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {LANG_CONFIG[language].q1}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          value={form.orderValue}
                          onChange={(e) => setForm((p) => ({ ...p, orderValue: e.target.value }))}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                          placeholder="200000"
                        />
                        <button
                          type="button"
                          onClick={() => startVoiceCapture('orderValue')}
                          className={`inline-flex items-center justify-center rounded-xl px-3 py-2 text-white transition ${
                            listeningField === 'orderValue'
                              ? 'animate-pulse bg-rose-600'
                              : 'bg-indigo-600 hover:bg-indigo-700'
                          }`}
                          title="Speak Order Value"
                        >
                          {listeningField === 'orderValue' ? (
                            <MicOff className="h-4 w-4" />
                          ) : (
                            <Mic className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Q2 */}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {LANG_CONFIG[language].q2}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          value={form.expectedCost}
                          onChange={(e) => setForm((p) => ({ ...p, expectedCost: e.target.value }))}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                          placeholder="145000"
                        />
                        <button
                          type="button"
                          onClick={() => startVoiceCapture('expectedCost')}
                          className={`inline-flex items-center justify-center rounded-xl px-3 py-2 text-white transition ${
                            listeningField === 'expectedCost'
                              ? 'animate-pulse bg-rose-600'
                              : 'bg-indigo-600 hover:bg-indigo-700'
                          }`}
                          title="Speak Expected Cost"
                        >
                          {listeningField === 'expectedCost' ? (
                            <MicOff className="h-4 w-4" />
                          ) : (
                            <Mic className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Q3 */}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {LANG_CONFIG[language].q3}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          value={form.creditDays}
                          onChange={(e) => setForm((p) => ({ ...p, creditDays: e.target.value }))}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                          placeholder="60"
                        />
                        <button
                          type="button"
                          onClick={() => startVoiceCapture('creditDays')}
                          className={`inline-flex items-center justify-center rounded-xl px-3 py-2 text-white transition ${
                            listeningField === 'creditDays'
                              ? 'animate-pulse bg-rose-600'
                              : 'bg-indigo-600 hover:bg-indigo-700'
                          }`}
                          title="Speak Payment Days"
                        >
                          {listeningField === 'creditDays' ? (
                            <MicOff className="h-4 w-4" />
                          ) : (
                            <Mic className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {voiceFeedback && (
                    <p className="mt-3 rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800">
                      {voiceFeedback}
                    </p>
                  )}

                  {/* Optional Context Toggle (Raises Confidence) */}
                  <div className="mt-4 border-t border-slate-200 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowOptionalContext((v) => !v)}
                      className="flex w-full items-center justify-between text-xs font-bold text-slate-700 hover:text-indigo-700"
                    >
                      <span>{t('+ Add Cash & Customer History (Boosts Confidence)')}</span>
                      <span>{t(showOptionalContext ? 'Hide' : 'Expand')}</span>
                    </button>

                    {showOptionalContext && (
                      <div className="mt-3 space-y-2.5 text-xs">
                        <div>
                          <label className="mb-1 block font-medium text-slate-600">
                            {t('Customer Name')}
                          </label>
                          <input
                            type="text"
                            value={form.customerName}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, customerName: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Available Cash (₹)')}
                            </label>
                            <input
                              type="number"
                              min="0"
                              placeholder={t('Optional')}
                              value={form.availableCash}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, availableCash: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Buyer Overdue (₹)')}
                            </label>
                            <input
                              type="number"
                              min="0"
                              placeholder={t('Optional')}
                              value={form.buyerPastDueAmount}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, buyerPastDueAmount: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Avg Buyer Delay (days)')}
                            </label>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={form.buyerAvgDelayDays}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, buyerAvgDelayDays: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Order Date (optional)')}
                            </label>
                            <input
                              type="date"
                              value={form.orderDateIso}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, orderDateIso: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Invoice Date (optional)')}
                            </label>
                            <input
                              type="date"
                              value={form.invoiceDateIso}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, invoiceDateIso: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Delivery Date (optional)')}
                            </label>
                            <input
                              type="date"
                              value={form.deliveryDateIso}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, deliveryDateIso: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Buyer objected in writing within 15 days of delivery?')}
                            </label>
                            <select
                              value={form.buyerObjection || 'unknown'}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, buyerObjection: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-slate-900"
                            >
                              <option value="unknown">{t('Not sure / not answered')}</option>
                              <option value="none">{t('No objection')}</option>
                              <option value="raised">{t('Yes, objected in writing')}</option>
                            </select>
                          </div>
                          {form.buyerObjection === 'raised' && (
                            <div>
                              <label className="mb-1 block font-medium text-slate-600">
                                {t('Objection removed on (optional)')}
                              </label>
                              <input
                                type="date"
                                value={form.objectionRemovedDateIso}
                                onChange={(e) =>
                                  setForm((p) => ({ ...p, objectionRemovedDateIso: e.target.value }))
                                }
                                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-slate-900"
                              />
                            </div>
                          )}
                          <p className="col-span-2 text-[11px] text-slate-500">
                            {t('The 45-day clock runs from acceptance or deemed acceptance (usually the delivery date), not from the order or invoice date. Without this information no due date or tax year is shown.')}
                          </p>
                          <div>
                            <label className="mb-1 block font-medium text-slate-600">
                              {t('Actual Payment Date (optional)')}
                            </label>
                            <input
                              type="date"
                              value={form.actualPaymentDateIso}
                              onChange={(e) =>
                                setForm((p) => ({ ...p, actualPaymentDateIso: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-slate-900"
                            />
                            <p className="mt-1 text-[11px] text-slate-500">
                              {t('Leave blank if not paid yet: tax-year effects then show as an estimate only.')}
                            </p>
                          </div>
                        </div>
                        <label className="flex items-center gap-2 pt-1 text-slate-700">
                          <input
                            type="checkbox"
                            checked={form.hasDetailedCosts}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, hasDetailedCosts: e.target.checked }))
                            }
                            className="h-3.5 w-3.5 rounded text-indigo-600"
                          />
                          {t('Cost includes verified raw material, labour & transport')}
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* RIGHT COLUMN: Verdict, Regulatory Rule, What-If Sliders & Negotiation */}
              <section className="space-y-4 lg:col-span-7">
                {/* Main Verdict Card */}
                <div className={`rounded-2xl border-2 p-4 shadow-sm ${vStyle.bg}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <VerdictIcon className={`mt-0.5 h-6 w-6 shrink-0 ${vStyle.title}`} />
                      <div>
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${vStyle.badge}`}
                        >
                          AIME DealCheck · {t(result.confidence.label)}
                        </span>
                        <h2 className={`mt-1 text-lg font-extrabold ${vStyle.title}`}>
                          {t(result.verdictLabel)}
                        </h2>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={speakVerdict}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        {t('Listen')}
                      </button>
                      <button
                        type="button"
                        onClick={saveCurrentDecision}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        {t('Save')}
                      </button>
                    </div>
                  </div>

                  {/* Financial Metrics Grid */}
                  {result.metrics && (
                    <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-xl bg-white/90 p-2.5">
                        <div className="text-[11px] font-medium text-slate-500">{t('Paper Profit')}</div>
                        <div className="text-sm font-bold text-slate-900">
                          {formatINR(result.metrics.estimatedProfit)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {result.metrics.marginPercent}% {t('gross margin')}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white/90 p-2.5">
                        <div className="text-[11px] font-medium text-slate-500">
                          {t('Cash Locked Upfront')}
                        </div>
                        <div className="text-sm font-bold text-rose-700">
                          {formatINR(result.metrics.upfrontCashRequired)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t('Advance:')} {formatINR(result.metrics.advanceAmount)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white/90 p-2.5">
                        <div className="text-[11px] font-medium text-slate-500">{t('Wait & Carry Cost')}</div>
                        <div className="text-sm font-bold text-slate-900">
                          {result.metrics.effectiveWaitDays} {t('days')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          ~{formatINR(result.metrics.financeCostEstimate)} {t('finance cost')} · {t('illustrative 18% p.a.')}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white/90 p-2.5">
                        <div className="text-[11px] font-medium text-slate-500">
                          {t('Net Profit (Real)')}
                        </div>
                        <div className={`text-sm font-bold ${result.metrics.netProfitAfterFinance > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {formatINR(result.metrics.netProfitAfterFinance)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {result.metrics.netMarginPercent}% {t('real margin')}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Risk Flags */}
                  {result.riskFlags.length > 0 && (
                    <ul className="mt-3 space-y-1 text-xs font-medium text-slate-800">
                      {result.riskFlags.map((flag) => (
                        <li key={flag.code} className="flex items-start gap-1.5">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" />
                          <span>{msg(flag.code, language, flag.params)}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Missing Assumptions Transparency */}
                  {result.confidence.missing.length > 0 && (
                    <p className="mt-3 rounded-lg bg-white/70 px-2.5 py-1.5 text-[11px] text-slate-600">
                      <span className="font-semibold text-slate-800">{t('Missing context:')}</span>{' '}
                      {result.confidence.missing.map(t).join(' · ')}. {t(result.confidence.note)}
                    </p>
                  )}
                </div>

                {/* Indian Regulatory Card (MSMED Section 15 / 16 + Section 37(2)(g)) */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                      {t('Indian MSME Payment-Rule Intelligence')}
                    </h3>
                    {result.statutory.odrPortalUrl && (
                      <a
                        href={result.statutory.odrPortalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
                      >
                        MSME ODR Portal
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {msg(['COMMERCIAL_ONLY', 'ELIGIBILITY_UNVERIFIED', 'EXCEEDS_STATUTORY_LIMIT'].includes(result.statutory.status) ? `law_${result.statutory.status}` : 'law_ok', language, { limit: result.statutory.statutoryLimitDays })}
                  </p>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-semibold text-indigo-700">{msg('lawDetails', language)}</summary>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {result.statutory.headline}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {result.statutory.explanation}
                  </p>
                  {result.statutory.acceptance && result.statutory.acceptance.status !== 'CONFIRMED' && (
                    <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700">
                      {result.statutory.acceptance.note}
                    </p>
                  )}
                  {result.statutory.taxImpactNote && (
                    <div className="mt-2.5 rounded-xl bg-amber-50 p-2.5 text-xs text-amber-900">
                      {result.statutory.taxImpactNote}
                      {result.statutory.estimatedInterestOnDelay > 0 && (
                        <span className="mt-1 block font-semibold">
                          Illustrative Sec. 16 interest for {result.statutory.overdueDays} extra
                          days: ~{formatINR(result.statutory.estimatedInterestOnDelay)}
                        </span>
                      )}
                    </div>
                  )}
                  <p className="mt-2 text-[10px] text-slate-400">{result.statutory.disclaimer}</p>
                  </details>
                </div>

                {/* Live What-If Simulator Sliders */}
                {result.metrics && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Sliders className="h-4 w-4 text-indigo-600" />
                        <h3 className="text-sm font-bold text-slate-900">
                          {t('Live What-If Simulator')}
                        </h3>
                      </div>
                      {result.verdict !== 'ACCEPT' && result.metrics.netProfitAfterFinance > 0 && (
                        <button
                          type="button"
                          onClick={applyRecommendedTerms}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          {t('Apply Safe Terms')} ({result.recommendations.recommendedAdvancePct}% {t('advanceShort')},{' '}
                          {result.recommendations.recommendedCreditDays} {t('days')})
                        </button>
                      )}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 flex justify-between text-xs font-semibold">
                          <span className="text-slate-700">{t('Customer Advance')}</span>
                          <span className="text-indigo-700">
                            {form.advancePercent}% ({formatINR(result.metrics.advanceAmount)})
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="60"
                          step="5"
                          value={form.advancePercent}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, advancePercent: Number(e.target.value) }))
                          }
                          className="w-full accent-indigo-600"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-xs font-semibold">
                          <span className="text-slate-700">{t('Payment Period')}</span>
                          <span className="text-indigo-700">{form.creditDays} {t('days')}</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="90"
                          step="5"
                          value={form.creditDays}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, creditDays: Number(e.target.value) }))
                          }
                          className="w-full accent-indigo-600"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* WhatsApp Negotiation Assistant */}
                {negotiationMessage && (
                  <div id="negotiation" className="scroll-mt-16 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {t('WhatsApp Negotiation Message')} ({LANG_CONFIG[language].label})
                      </h3>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleCopyMessage}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {copiedMsg ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              {t('Copied')}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              {t('Copy')}
                            </>
                          )}
                        </button>
                        <a
                          href={buildWhatsAppLink(negotiationMessage)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Send className="h-3.5 w-3.5" />
                          WhatsApp
                        </a>
                      </div>
                    </div>
                    <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800">
                      {negotiationMessage}
                    </p>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: DEMO 2 WHOLESALE OVERDUE LEDGER */}
        {activeTab === 'wholesaler' && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium text-slate-500">{t('Total to be received')}</div>
                <div className="mt-1 text-xl font-extrabold text-slate-900">
                  {formatINR(ledgerSummary.totalReceivable)}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-sm">
                <div className="text-xs font-medium text-rose-700">{t('Late payments')}</div>
                <div className="mt-1 text-xl font-extrabold text-rose-800">
                  {formatINR(ledgerSummary.totalOverdue)}
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
                <div className="text-xs font-medium text-amber-800">{t('Customers to stop credit')}</div>
                <div className="mt-1 text-xl font-extrabold text-amber-900">
                  {ledgerSummary.creditHoldCount} / {buyers.length}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {t('Who owes you money')}
                </h2>
                <p className="text-xs text-slate-500">
                  {t('Sample customers are shown. Upload your own file or send a reminder.')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={downloadSampleCsv}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {t('Sample file')}
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700">
                  <Upload className="h-3.5 w-3.5" />
                  {t('Upload list')}
                  <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
                </label>
              </div>
            </div>

            {csvNotice && (
              <p className="rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800">
                {csvNotice}
              </p>
            )}

            <div className="space-y-3">
              {buyers.map((buyer) => {
                const isCreditHold = buyer.overdueAmount >= 50000 || buyer.daysOverdue >= 25;
                const reminderText = buildOverdueReminder(buyer, language);
                return (
                  <div
                    key={buyer.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{buyer.name}</h3>
                        <span className="text-xs text-slate-500">· {buyer.city}</span>
                        {isCreditHold ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                            {t('STOP CREDIT')}
                          </span>
                        ) : buyer.overdueAmount > 0 ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                            {t('REMIND')}
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            {t('ON TIME')}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          {t('Total due')}: <strong className="text-slate-900">{formatINR(buyer.totalOutstanding)}</strong>
                        </span>
                        <span>
                          {t('Late amount')}:{' '}
                          <strong className={buyer.overdueAmount > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                            {formatINR(buyer.overdueAmount)}
                          </strong>
                        </span>
                        <span>{t('Days late')}: {buyer.daysOverdue}</span>
                        <span>{t('Usual delay')}: {buyer.avgDelayDays} {t('days')}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => checkNewOrderForBuyer(buyer)}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        {t('Check new order')}
                      </button>
                      {buyer.overdueAmount > 0 && (
                        <a
                          href={buildWhatsAppLink(reminderText, buyer.phone)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {t('Send reminder')}
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: SAVED BUSINESS MEMORY */}
        {activeTab === 'memory' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{t('Business Memory')}</h2>
                <p className="text-xs text-slate-500">
                  {t('Saved on this device only.')}
                </p>
              </div>
              {savedDeals.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSavedDeals([])}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('Clear')}
                </button>
              )}
            </div>

            {savedDeals.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                {t('Nothing saved yet. Check an order and tap Save.')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {savedDeals.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {d.customerName || t('Unnamed customer')} · {formatINR(d.orderValue)} ({d.creditDays} {t('days')}, {d.advancePercent}% {t('advanceShort')})
                      </div>
                      <div className="text-slate-500">
                        {d.timestamp} · {t('Profit')}: {formatINR(d.estimatedProfit)} · {t(d.confidence)}
                      </div>
                    </div>
                    <span className="rounded-full bg-slate-900 px-2.5 py-1 font-bold text-white">
                      {t(d.verdictLabel)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
