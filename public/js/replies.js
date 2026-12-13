// Spoken / on-screen replies in English, Tamil and Hindi.
// Every reply is short and states the customer, the amount and the new total.
// Each reply carries an English version too, shown small under the main text.

import { rupees, formatQty, unitLabel } from './numbers.js';

const T = {
  // The chat's first message of the day (on screen only, never spoken on load).
  greet_morning: {
    en: "Good morning! Here's today so far.",
    ta: 'காலை வணக்கம்! இன்று இதுவரை:',
    hi: 'सुप्रभात! आज अब तक का हिसाब:',
  },
  greet_afternoon: {
    en: "Good afternoon! Here's today so far.",
    ta: 'மதிய வணக்கம்! இன்று இதுவரை:',
    hi: 'नमस्ते! आज अब तक का हिसाब:',
  },
  greet_evening: {
    en: "Good evening! Here's today so far.",
    ta: 'மாலை வணக்கம்! இன்று இதுவரை:',
    hi: 'शुभ संध्या! आज अब तक का हिसाब:',
  },
  readback: {
    en: '{name}, {items}, {amount}. Total due {total}. Correct?',
    ta: '{name}, {items}, {amount}. மொத்த பாக்கி {total}. சரியா?',
    hi: '{name}, {items}, {amount}. कुल बाकी {total}. ठीक है?',
  },
  // Spoken on the phone's speaker (`<key>Say`): no running balance, so customers at the counter don't hear
  // each other's dues. The screen keeps the full reply; an earpiece hears the full reply too.
  readbackSay: {
    en: '{name}, {items}, {amount}. Correct?',
    ta: '{name}, {items}, {amount}. சரியா?',
    hi: '{name}, {items}, {amount}. ठीक है?',
  },
  paymentReadbackSay: {
    en: '{name} paid {amount}. Correct?',
    ta: '{name} {amount} கொடுத்தார். சரியா?',
    hi: '{name} ने {amount} दिए. ठीक है?',
  },
  openingReadbackSay: {
    en: '{name}, old balance {amount} from {date}. Correct?',
    ta: '{name}, பழைய பாக்கி {amount}, {date} முதல். சரியா?',
    hi: '{name}, पुराना बाकी {amount}, {date} से. ठीक है?',
  },
  savedSay: {
    en: 'Saved.',
    ta: 'சேமித்தேன்.',
    hi: 'सेव हो गया.',
  },
  paymentSavedSay: {
    en: 'Saved. {name} paid {amount}.',
    ta: 'சேமித்தேன். {name} {amount} கொடுத்தார்.',
    hi: 'सेव हो गया. {name} ने {amount} दिए.',
  },
  paymentReadback: {
    en: '{name} paid {amount}. Balance {total}. Correct?',
    ta: '{name} {amount} கொடுத்தார். பாக்கி {total}. சரியா?',
    hi: '{name} ने {amount} दिए. बाकी {total}. ठीक है?',
  },
  large: {
    en: '{amount}. That is large. Confirm?',
    ta: '{amount}. பெரிய தொகை. உறுதியா?',
    hi: '{amount}. बड़ी रकम है. पक्का?',
  },
  saved: {
    en: 'Saved. {name} total due {total}.',
    ta: 'சேமித்தேன். {name} மொத்தம் {total}.',
    hi: 'सेव हो गया. {name} कुल बाकी {total}.',
  },
  paymentSaved: {
    en: 'Saved. {name} paid {amount}. Balance {total}.',
    ta: 'சேமித்தேன். {name} {amount} கொடுத்தார். பாக்கி {total}.',
    hi: 'सेव हो गया. {name} ने {amount} दिए. बाकी {total}.',
  },
  sorry: {
    en: 'Sorry, say again?',
    ta: 'மன்னிக்கவும், மீண்டும் சொல்லுங்கள்?',
    hi: 'माफ़ कीजिए, फिर से बोलिए?',
  },
  earpieceArmed: {
    en: 'Earpiece ready. Press its button and speak.',
    ta: 'இயர்பீஸ் தயார். பட்டனை அழுத்திப் பேசுங்கள்.',
    hi: 'ईयरपीस तैयार. बटन दबाकर बोलिए.',
  },
  askOpeningDate: {
    en: 'Since when has {name} owed this? Say a date or how long ago.',
    ta: '{name} இந்த பாக்கி எப்போதிலிருந்து? தேதி அல்லது எத்தனை நாள் முன்பு என்று சொல்லுங்கள்.',
    hi: '{name} का यह बाकी कब से है? तारीख या कितने दिन पहले, बताइए.',
  },
  askOpeningAmount: {
    en: "How much is {name}'s old balance?",
    ta: '{name} பழைய பாக்கி எவ்வளவு?',
    hi: '{name} का पुराना बाकी कितना है?',
  },
  openingReadback: {
    en: '{name}, old balance {amount} from {date}. Total due {total}. Correct?',
    ta: '{name}, பழைய பாக்கி {amount}, {date} முதல். மொத்த பாக்கி {total}. சரியா?',
    hi: '{name}, पुराना बाकी {amount}, {date} से. कुल बाकी {total}. ठीक है?',
  },
  futureDate: {
    en: 'That date is in the future. Say since when it is owed.',
    ta: 'அந்த தேதி இன்னும் வரவில்லை. பாக்கி எப்போதிலிருந்து என்று சொல்லுங்கள்.',
    hi: 'वह तारीख अभी आई नहीं है. बताइए बाकी कब से है.',
  },
  dateDefaulted: {
    en: 'I did not get the date, so I used today.',
    ta: 'தேதி புரியவில்லை, இன்றைய தேதியை வைத்தேன்.',
    hi: 'तारीख समझ नहीं आई, आज की तारीख रखी.',
  },
  micBusy: {
    en: 'The mic was busy. Press and say it again.',
    ta: 'மைக் பிஸியாக இருந்தது. மீண்டும் அழுத்திச் சொல்லுங்கள்.',
    hi: 'माइक व्यस्त था. फिर से दबाकर बोलिए.',
  },
  sorryEdit: {
    en: 'Sorry, I did not get that. Fix the text or tap a suggestion.',
    ta: 'புரியவில்லை. எழுத்தைத் திருத்துங்கள் அல்லது தட்டுங்கள்.',
    hi: 'समझ नहीं आया. टेक्स्ट ठीक करें या सुझाव पर टैप करें.',
  },
  which: {
    en: '{a} or {b}?',
    ta: '{a}-ஆ, {b}-ஆ?',
    hi: '{a} या {b}?',
  },
  heardName: {
    en: 'I heard {name}. What was taken, or how much was paid?',
    ta: '{name} என்று கேட்டேன். என்ன வாங்கினார், அல்லது எவ்வளவு கொடுத்தார்?',
    hi: 'मैंने {name} सुना. क्या लिया, या कितने दिए?',
  },
  whichCustomer: {
    en: 'Which customer?',
    ta: 'எந்த வாடிக்கையாளர்?',
    hi: 'कौन सा ग्राहक?',
  },
  newCustomer: {
    en: 'New customer {name}. Add?',
    ta: 'புதிய வாடிக்கையாளர் {name}. சேர்க்கவா?',
    hi: 'नया ग्राहक {name}. जोड़ें?',
  },
  askPhone: {
    en: 'Phone number for {name}?',
    ta: '{name} போன் நம்பர் சொல்லுங்கள்?',
    hi: '{name} का फ़ोन नंबर?',
  },
  phoneAgain: {
    en: 'Please say all 10 digits, or say skip.',
    ta: '10 எண்களையும் சொல்லுங்கள், அல்லது skip.',
    hi: 'पूरे 10 अंक बोलिए, या skip बोलिए.',
  },
  customerAdded: {
    en: 'Added {name}.',
    ta: '{name} சேர்த்தேன்.',
    hi: '{name} जोड़ दिया.',
  },
  askPrice: {
    en: 'Price for {item}, per {unit}?',
    ta: '{item} விலை, ஒரு {unit}க்கு?',
    hi: '{item} का दाम, एक {unit} का?',
  },
  priceSaved: {
    en: '{item} {price} per {unit} saved.',
    ta: '{item} {unit} {price} சேமித்தேன்.',
    hi: '{item} {price} प्रति {unit} सेव.',
  },
  askAmount: {
    en: 'How much did {name} pay?',
    ta: '{name} எவ்வளவு கொடுத்தார்?',
    hi: '{name} ने कितने दिए?',
  },
  askItems: {
    en: 'What did {name} take?',
    ta: '{name} என்ன வாங்கினார்?',
    hi: '{name} ने क्या लिया?',
  },
  noCustomer: {
    en: 'No customer named {name}.',
    ta: '{name} என்ற வாடிக்கையாளர் இல்லை.',
    hi: '{name} नाम का कोई ग्राहक नहीं.',
  },
  askChange: {
    en: 'Okay. Say the change, or say cancel.',
    ta: 'சரி. மாற்றத்தைச் சொல்லுங்கள், அல்லது cancel.',
    hi: 'ठीक है. बदलाव बोलिए, या cancel बोलिए.',
  },
  cancelled: {
    en: 'Cancelled. Nothing saved.',
    ta: 'ரத்து. எதுவும் சேமிக்கவில்லை.',
    hi: 'रद्द. कुछ सेव नहीं हुआ.',
  },
  priceChangeAsk: {
    en: '{item}: {old} to {price} per {unit}. Correct?',
    ta: '{item}: {old} இருந்து ஒரு {unit} {price}. சரியா?',
    hi: '{item}: {old} से {price} प्रति {unit}. सही है?',
  },
  slipsNone: {
    en: 'Nobody bought on credit or paid today.',
    ta: 'இன்று யாரும் கடன் வாங்கவில்லை, பணமும் கொடுக்கவில்லை.',
    hi: 'आज किसी ने उधार नहीं लिया, न पैसे दिए.',
  },
  slipsOpen: {
    en: '{count} {people} today. Opening their slips: tap Send for each.',
    ta: 'இன்று {count} வாடிக்கையாளர்கள். ரசீதுகளைத் திறக்கிறேன்: ஒவ்வொருவருக்கும் Send தட்டுங்கள்.',
    hi: 'आज {count} ग्राहक. उनकी पर्चियाँ खोल रहा हूँ: हर एक के लिए Send दबाएं.',
  },
  slipsOffer: {
    en: 'Shop day ended. {count} {people} today: say "today\'s slips" to send their slips.',
    ta: 'கடை நாள் முடிந்தது. இன்று {count} வாடிக்கையாளர்கள்: ரசீது அனுப்ப "inniku bill anuppu" சொல்லுங்கள்.',
    hi: 'दुकान का दिन खत्म. आज {count} ग्राहक: पर्चियाँ भेजने के लिए "aaj ke bill bhejo" बोलें.',
  },
  ratesAsk: {
    en: 'New rates: {list}. Correct?',
    ta: 'புதிய விலை: {list}. சரியா?',
    hi: 'नए रेट: {list}. सही है?',
  },
  ratesSaved: {
    en: 'Saved new rates: {list}.',
    ta: 'புதிய விலை சேமித்தேன்: {list}.',
    hi: 'नए रेट सेव हो गए: {list}.',
  },
  priceNewAsk: {
    en: '{item} {price} per {unit}. Correct?',
    ta: '{item} ஒரு {unit} {price}. சரியா?',
    hi: '{item} {price} प्रति {unit}. सही है?',
  },
  queueAt: {
    en: '{name}, {amount} due.',
    ta: '{name}, பாக்கி {amount}.',
    hi: '{name}, बाकी {amount}.',
  },
  queueDone: {
    en: 'All reminders done.',
    ta: 'எல்லா நினைவூட்டல்களும் முடிந்தது.',
    hi: 'सारे रिमाइंडर हो गए.',
  },
  queueTapSend: {
    en: 'Tap Send bill to open WhatsApp.',
    ta: 'WhatsApp திறக்க Send bill தொடுங்கள்.',
    hi: 'WhatsApp खोलने के लिए Send bill दबाइए.',
  },
  learned: {
    en: 'I will remember "{from}" means {to}.',
    ta: '"{from}" என்றால் {to} என்று நினைவில் வைக்கிறேன்.',
    hi: 'याद रखूँगा, "{from}" मतलब {to}.',
  },
  duplicate: {
    en: '{name} already has this same entry from a moment ago. Save it again?',
    ta: '{name}-க்கு இதே பதிவு இப்போதுதான் சேமிக்கப்பட்டது. மீண்டும் சேமிக்கவா?',
    hi: '{name} की यही एंट्री अभी-अभी सेव हुई है. फिर से सेव करूँ?',
  },
  askQty: {
    en: '{item} is sold per {unit}. How many {units}?',
    ta: '{item} {unit} கணக்கில் விற்கப்படுகிறது. எத்தனை {unit}?',
    hi: '{item} {unit} के हिसाब से बिकता है. कितने {unit}?',
  },
  yesOrNo: {
    en: 'Say yes to go ahead, or no to cancel.',
    ta: 'தொடர சரி சொல்லுங்கள், வேண்டாம் என்றால் வேண்டாம் சொல்லுங்கள்.',
    hi: 'आगे बढ़ने के लिए हाँ बोलिए, रद्द करने के लिए नहीं.',
  },
  confirmPrompt: {
    en: 'Say yes to save, or say the change.',
    ta: 'சேமிக்க சரி சொல்லுங்கள், அல்லது மாற்றத்தைச் சொல்லுங்கள்.',
    hi: 'सेव के लिए हाँ बोलिए, या बदलाव बोलिए.',
  },
  balance: {
    en: '{name} owes {total}.',
    ta: '{name} பாக்கி {total}.',
    hi: '{name} का बाकी {total}.',
  },
  overList: {
    en: '{count} customers owe more than {amount}: {list}.',
    ta: '{amount}க்கு மேல் {count} பேர்: {list}.',
    hi: '{amount} से ज़्यादा {count} लोग: {list}.',
  },
  overNone: {
    en: 'Nobody owes more than {amount}.',
    ta: '{amount}க்கு மேல் யாரும் இல்லை.',
    hi: '{amount} से ज़्यादा किसी का बाकी नहीं.',
  },
  totalDue: {
    en: 'Total due {total} from {count} customers. Highest: {list}.',
    ta: 'மொத்த பாக்கி {total}, {count} பேர். அதிகம்: {list}.',
    hi: 'कुल बाकी {total}, {count} ग्राहक. सबसे ज़्यादा: {list}.',
  },
  undoAsk: {
    en: 'Delete {name} {amount} {kind}? Correct?',
    ta: '{name} {amount} {kind} நீக்கவா? சரியா?',
    hi: '{name} {amount} {kind} हटाएँ? ठीक है?',
  },
  undoDone: {
    en: 'Deleted. {name} total due {total}.',
    ta: 'நீக்கினேன். {name} மொத்தம் {total}.',
    hi: 'हटा दिया. {name} कुल बाकी {total}.',
  },
  nothingToUndo: {
    en: 'Nothing to undo.',
    ta: 'நீக்க எதுவும் இல்லை.',
    hi: 'हटाने को कुछ नहीं.',
  },
  reminder: {
    en: 'WhatsApp bill ready for {name}, {total} due.',
    ta: '{name}க்கு WhatsApp பில் தயார், பாக்கி {total}.',
    hi: '{name} के लिए WhatsApp बिल तैयार, बाकी {total}.',
  },
  reminderAll: {
    en: 'WhatsApp bills ready for {count} customers.',
    ta: '{count} பேருக்கு WhatsApp பில் தயார்.',
    hi: '{count} ग्राहकों के WhatsApp बिल तैयार.',
  },
  chaseList: {
    en: 'Chase {count} today: {list}.',
    ta: 'இன்று {count} பேரிடம் கேளுங்கள்: {list}.',
    hi: 'आज {count} लोगों से माँगिए: {list}.',
  },
  chaseNone: {
    en: 'No one to chase today.',
    ta: 'இன்று யாரிடமும் கேட்க வேண்டியதில்லை.',
    hi: 'आज किसी से माँगने की ज़रूरत नहीं.',
  },
  noDue: {
    en: '{name} has nothing due.',
    ta: '{name} பாக்கி எதுவும் இல்லை.',
    hi: '{name} का कुछ बाकी नहीं.',
  },
  notSaved: {
    en: 'Not saved on this phone: storage is full. Free some space; entries still go to the server when online.',
    ta: 'இந்த போனில் சேமிக்க முடியவில்லை: இடம் நிரம்பிவிட்டது. இடத்தை காலி செய்யுங்கள்; இணையம் வந்ததும் சர்வரில் சேமிக்கப்படும்.',
    hi: 'इस फ़ोन पर सेव नहीं हुआ: जगह भर गई है. थोड़ी जगह खाली करें; इंटरनेट आने पर एंट्री सर्वर पर जाएगी.',
  },
};

const KIND = {
  credit: { en: 'credit', ta: 'கடன்', hi: 'उधार' },
  payment: { en: 'payment', ta: 'வரவு', hi: 'जमा' },
};

function fill(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));
}

/** Build a reply in `lang` plus its English version. */
export function say(key, lang, vars = {}) {
  const t = T[key];
  if (!t) return { text: key, en: key, lang: 'en' };
  const l = t[lang] ? lang : 'en';
  const fmt = (v) => {
    const out = { ...v };
    for (const k of ['amount', 'total', 'price']) if (typeof out[k] === 'number') out[k] = rupees(out[k]);
    return out;
  };
  const kindVars = (lng) => (vars.kind && KIND[vars.kind] ? { kind: KIND[vars.kind][lng] } : {});
  // A var may be given per language ({ en, ta, hi }), e.g. a spoken list with "days" / "நாள்" / "दिन".
  const perLang = (lng) => {
    const out = {};
    for (const [k, v] of Object.entries(vars)) if (v && typeof v === 'object' && 'en' in v) out[k] = v[lng] ?? v.en;
    return out;
  };
  return {
    text: fill(t[l], { ...fmt(vars), ...kindVars(l), ...perLang(l) }),
    en: fill(t.en, { ...fmt(vars), ...kindVars('en'), ...perLang('en') }),
    lang: l,
  };
}

/** The speaker version of a reply (`<key>Say`, without the balance), or null when the reply has none. */
export function spoken(key, lang, vars = {}) {
  return T[`${key}Say`] ? say(`${key}Say`, lang, vars) : null;
}

/** "2 kilo ponni rice, 1 Aavin milk" (or "4 items" when long, to keep speech short). */
export function describeLines(lines) {
  if (lines.length > 3) return `${lines.length} items`;
  return lines.map((l) => {
    if (l.qty == null && l.amount != null) return `${l.name} ${rupees(l.amount)}`; // bought by rupee value
    const q = formatQty(l.qty);
    const u = unitLabel(l.unit, l.qty);
    const showUnit = u && !(l.unit === 'packet' || l.unit === 'piece');
    return `${q}${showUnit ? ' ' + u : ''} ${l.name}`.trim();
  }).join(', ');
}
