// Landing page text in English, Tamil and Hindi. landing.html ships the English text as its default (so the page
// reads correctly before any script runs); landing.js swaps in the chosen language through data-i18n keys.
// Facts only: every number here comes from the pilot design or the handbook, and every quoted reply is what the
// app really says for the demo data. Tamil and Hindi need a native speaker's read before the pitch.

export const LANGS = /** @type {const} */ (['en', 'ta', 'hi']);

/** @type {Record<'en'|'ta'|'hi', Record<string, string>>} */
export const COPY = {
  en: {
    langGroup: 'Language',
    navDemo: 'Try the demo',
    bannerText: 'You are signed in to your shop.',
    bannerLink: 'Continue to your shop',
    heroTitle: 'Speak the udhaar. Hear it back.',
    heroLead: 'BolKhata is a credit book for kirana shops that you talk to, in Tamil, Hindi or English. It reads every entry back and saves it only when you say sari.',
    ctaDemo: 'Try the demo',
    ctaInstall: 'Install BolKhata',
    installIos: 'On iPhone: tap Share, then Add to Home Screen.',
    heroNote: 'The demo needs no sign-up. It runs on your phone with sample customers.',
    problemTitle: 'The notebook on the counter works, until the day it doesn\'t.',
    problem1T: 'Pages smudge and go missing',
    problem1: 'One notebook holds months of credit. A wet page or a torn corner, and nobody can prove what is owed.',
    problem2T: 'Totals by hand, at the busiest hour',
    problem2: 'Adding up one customer\'s dues while three more wait at the counter is where mistakes creep in.',
    problem3T: 'Asking for money is awkward',
    problem3: 'Reminding a regular customer feels rude, so dues quietly grow.',
    howTitle: 'Three steps, while you pack the bag',
    step1T: 'Speak',
    step1: 'Press the earpiece button or the mic and say the entry the way you always would.',
    step2T: 'Hear it back',
    step2: 'BolKhata reads the entry and the new total aloud.',
    step3T: 'Say sari',
    step3: 'Only then is it written in the book. Say no to fix it.',
    sayOwner1: 'Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar',
    sayApp1: 'Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147. Total due ₹1,865. Correct?',
    sayOwner2: 'Sari',
    sayApp2: 'Saved. Lakshmi akka total due ₹1,865.',
    safetyTitle: 'Built so the book never changes behind your back',
    safe1T: 'Nothing is saved until you say sari',
    safe1: 'Every entry is read back first. Silence or a no means nothing is written.',
    safe2T: 'Big entries are asked twice',
    safe2: 'Anything above ₹3,000 needs a second sari.',
    safe3T: 'Works with no signal',
    safe3: 'Entries are saved on the phone first and sync when the network comes back.',
    safe4T: 'Reminders go only when you tap',
    safe4: 'BolKhata prepares the WhatsApp bill. You decide whether to send it; nothing goes out on its own.',
    langsTitle: 'Speak the way your shop speaks',
    langsLead: 'Tamil, Hindi, English, or all three in one sentence. Names, numbers and units are understood in each.',
    exTaLabel: 'Tamil',
    exHiLabel: 'Hindi',
    exEnLabel: 'English',
    pilotTitle: 'The pilot: 50 shops in Tamil Nadu, 8 weeks',
    pilotLead: 'Field staff set up each shop in under half an hour: customers from the phone\'s contacts, a starter list of items, and old dues entered once.',
    pilot1: 'Runs on an Android phone with Chrome. A Bluetooth earpiece is optional.',
    pilot2: 'Each shop\'s book belongs to that shop alone, and is backed up whenever the phone is online.',
    pilot3: 'Mistakes are crossed out, never erased: every entry keeps its history.',
    joinTitle: 'Join the pilot',
    joinLead: 'Run a kirana shop in Tamil Nadu, or know one that should try BolKhata? Leave a number and our field team will call.',
    footerText: 'BolKhata · a voice-first udhaar book for kirana shops',
    footerDemo: 'Open the demo',
    footerStaff: 'Field staff sign-in',
  },
  ta: {
    langGroup: 'மொழி',
    navDemo: 'டெமோ பாருங்கள்',
    bannerText: 'நீங்கள் உங்கள் கடையில் உள்நுழைந்துள்ளீர்கள்.',
    bannerLink: 'உங்கள் கடைக்குச் செல்லுங்கள்',
    heroTitle: 'கடனைச் சொல்லுங்கள். திரும்பக் கேளுங்கள்.',
    heroLead: 'BolKhata கிராணா கடைகளுக்கான கடன் கணக்குப் புத்தகம். தமிழ், இந்தி அல்லது ஆங்கிலத்தில் பேசினாலே போதும். ஒவ்வொரு பதிவையும் திரும்பப் படித்துக் காட்டும்; நீங்கள் "சரி" என்றால் மட்டுமே சேமிக்கும்.',
    ctaDemo: 'டெமோ பாருங்கள்',
    ctaInstall: 'BolKhata-வை நிறுவுங்கள்',
    installIos: 'iPhone-இல்: Share-ஐத் தட்டி, Add to Home Screen-ஐத் தேர்ந்தெடுங்கள்.',
    heroNote: 'டெமோவுக்குப் பதிவு தேவையில்லை. மாதிரி வாடிக்கையாளர்களுடன் உங்கள் போனிலேயே இயங்கும்.',
    problemTitle: 'கவுண்டரில் உள்ள கணக்கு நோட்டு நன்றாகத்தான் வேலை செய்கிறது, ஒரு நாள் வரை.',
    problem1T: 'பக்கங்கள் அழியும், காணாமல் போகும்',
    problem1: 'ஒரு நோட்டில் மாதக்கணக்கான கடன். ஒரு பக்கம் நனைந்தாலோ கிழிந்தாலோ, யார் எவ்வளவு தர வேண்டும் என்று நிரூபிக்க முடியாது.',
    problem2T: 'கூட்ட நேரத்தில் கையால் கூட்டல்',
    problem2: 'மூன்று பேர் காத்திருக்கும்போது ஒருவரின் பாக்கியைக் கூட்டுவதில்தான் தவறுகள் நுழைகின்றன.',
    problem3T: 'பணம் கேட்பது சங்கடம்',
    problem3: 'வழக்கமான வாடிக்கையாளரிடம் நினைவூட்டுவது மரியாதைக் குறைவாகத் தோன்றும்; அதனால் பாக்கி அமைதியாக வளர்கிறது.',
    howTitle: 'மூன்று படிகள், பொருள் கட்டும்போதே',
    step1T: 'சொல்லுங்கள்',
    step1: 'இயர்பீஸ் பட்டனையோ மைக்கையோ அழுத்தி, வழக்கமாகச் சொல்வது போலவே சொல்லுங்கள்.',
    step2T: 'திரும்பக் கேளுங்கள்',
    step2: 'BolKhata பதிவையும் புதிய மொத்தத்தையும் சத்தமாகப் படிக்கும்.',
    step3T: '"சரி" சொல்லுங்கள்',
    step3: 'அப்போதுதான் புத்தகத்தில் எழுதப்படும். திருத்த "இல்லை" சொல்லுங்கள்.',
    sayOwner1: 'Lakshmi akka, rendu kilo ponni rice, oru Aavin milk, udhaar',
    sayApp1: 'Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147. மொத்த பாக்கி ₹1,865. சரியா?',
    sayOwner2: 'சரி',
    sayApp2: 'சேமித்தேன். Lakshmi akka மொத்தம் ₹1,865.',
    safetyTitle: 'உங்களுக்குத் தெரியாமல் கணக்கு மாறாது',
    safe1T: '"சரி" சொல்லும் வரை எதுவும் சேமிக்கப்படாது',
    safe1: 'ஒவ்வொரு பதிவும் முதலில் படித்துக் காட்டப்படும். மௌனமோ "இல்லை"யோ என்றால் எதுவும் எழுதப்படாது.',
    safe2T: 'பெரிய தொகைக்கு இரண்டு முறை கேட்கும்',
    safe2: '₹3,000-க்கு மேல் உள்ள பதிவுக்கு இரண்டாவது "சரி" தேவை.',
    safe3T: 'சிக்னல் இல்லாமலும் வேலை செய்யும்',
    safe3: 'பதிவுகள் முதலில் போனில் சேமிக்கப்பட்டு, நெட்வொர்க் வந்ததும் ஒத்திசைக்கப்படும்.',
    safe4T: 'நீங்கள் தட்டினால் மட்டுமே நினைவூட்டல்',
    safe4: 'BolKhata WhatsApp பில்லைத் தயார் செய்யும். அனுப்புவதா என்பதை நீங்களே முடிவு செய்யுங்கள்; தானாக எதுவும் போகாது.',
    langsTitle: 'உங்கள் கடை பேசும் விதத்திலேயே பேசுங்கள்',
    langsLead: 'தமிழ், இந்தி, ஆங்கிலம், அல்லது மூன்றும் ஒரே வாக்கியத்தில். பெயர்கள், எண்கள், அளவுகள் எல்லாம் புரியும்.',
    exTaLabel: 'தமிழ்',
    exHiLabel: 'இந்தி',
    exEnLabel: 'ஆங்கிலம்',
    pilotTitle: 'பைலட்: தமிழ்நாட்டில் 50 கடைகள், 8 வாரங்கள்',
    pilotLead: 'எங்கள் களப் பணியாளர்கள் ஒவ்வொரு கடையையும் அரை மணி நேரத்துக்குள் அமைத்துத் தருவார்கள்: போன் தொடர்புகளிலிருந்து வாடிக்கையாளர்கள், பொருட்களின் தொடக்கப் பட்டியல், பழைய பாக்கிகள் ஒரே முறை.',
    pilot1: 'Chrome உள்ள Android போனில் இயங்கும். Bluetooth இயர்பீஸ் கட்டாயமில்லை.',
    pilot2: 'ஒவ்வொரு கடையின் கணக்கும் அந்தக் கடைக்கு மட்டுமே; இணையம் இருக்கும்போது பேக்கப் ஆகும்.',
    pilot3: 'தவறுகள் அடித்துத் திருத்தப்படும், அழிக்கப்படாது: ஒவ்வொரு பதிவின் வரலாறும் இருக்கும்.',
    joinTitle: 'பைலட்டில் சேருங்கள்',
    joinLead: 'தமிழ்நாட்டில் கிராணா கடை நடத்துகிறீர்களா, அல்லது BolKhata பயன்படுத்த வேண்டிய ஒரு கடை தெரியுமா? எண்ணைக் கொடுங்கள்; எங்கள் குழு அழைக்கும்.',
    footerText: 'BolKhata · கிராணா கடைகளுக்கான குரல் கடன் புத்தகம்',
    footerDemo: 'டெமோவைத் திறக்கவும்',
    footerStaff: 'களப் பணியாளர் உள்நுழைவு',
  },
  hi: {
    langGroup: 'भाषा',
    navDemo: 'डेमो आज़माएँ',
    bannerText: 'आप अपनी दुकान में साइन इन हैं।',
    bannerLink: 'अपनी दुकान पर जाएँ',
    heroTitle: 'उधार बोलिए। वापस सुनिए।',
    heroLead: 'BolKhata किराना दुकानों के लिए उधार की बही है, जिससे आप बात करते हैं: तमिल, हिंदी या अंग्रेज़ी में। यह हर एंट्री पढ़कर सुनाती है और तभी सेव करती है जब आप "हाँ" कहें।',
    ctaDemo: 'डेमो आज़माएँ',
    ctaInstall: 'BolKhata इंस्टॉल करें',
    installIos: 'iPhone पर: Share दबाएँ, फिर Add to Home Screen चुनें।',
    heroNote: 'डेमो के लिए साइन-अप नहीं चाहिए। यह नमूना ग्राहकों के साथ आपके फ़ोन पर चलता है।',
    problemTitle: 'काउंटर की बही काम करती है, उस दिन तक जब तक कि न करे।',
    problem1T: 'पन्ने धुंधले होते हैं, खो जाते हैं',
    problem1: 'एक कॉपी में महीनों का उधार। एक पन्ना भीगा या फटा, और कोई साबित नहीं कर सकता कि किसका कितना बाकी है।',
    problem2T: 'सबसे व्यस्त समय में हाथ से जोड़',
    problem2: 'तीन ग्राहक इंतज़ार कर रहे हों और किसी एक का हिसाब जोड़ना हो, गलतियाँ यहीं होती हैं।',
    problem3T: 'पैसे माँगना अटपटा लगता है',
    problem3: 'रोज़ के ग्राहक को याद दिलाना बुरा लगता है, इसलिए बाकी चुपचाप बढ़ता जाता है।',
    howTitle: 'तीन कदम, सामान बाँधते-बाँधते',
    step1T: 'बोलिए',
    step1: 'ईयरपीस का बटन या माइक दबाइए और वैसे ही बोलिए जैसे आप हमेशा बोलते हैं।',
    step2T: 'वापस सुनिए',
    step2: 'BolKhata एंट्री और नया कुल बाकी ज़ोर से पढ़ती है।',
    step3T: '"हाँ" कहिए',
    step3: 'तभी बही में लिखा जाता है। सुधारने के लिए "नहीं" कहिए।',
    sayOwner1: 'Lakshmi akka, do kilo ponni rice, ek Aavin milk, udhaar',
    sayApp1: 'Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147. कुल बाकी ₹1,865. ठीक है?',
    sayOwner2: 'हाँ',
    sayApp2: 'सेव हो गया. Lakshmi akka कुल बाकी ₹1,865.',
    safetyTitle: 'बही आपकी जानकारी के बिना कभी नहीं बदलती',
    safe1T: '"हाँ" कहने तक कुछ सेव नहीं होता',
    safe1: 'हर एंट्री पहले पढ़कर सुनाई जाती है। चुप रहें या "नहीं" कहें, तो कुछ नहीं लिखा जाता।',
    safe2T: 'बड़ी रकम पर दो बार पूछती है',
    safe2: '₹3,000 से ऊपर की एंट्री के लिए दूसरी बार "हाँ" चाहिए।',
    safe3T: 'बिना सिग्नल के भी चलती है',
    safe3: 'एंट्री पहले फ़ोन में सेव होती है और नेटवर्क आने पर सिंक हो जाती है।',
    safe4T: 'याद दिलाना सिर्फ़ आपके टैप पर',
    safe4: 'BolKhata WhatsApp बिल तैयार करती है। भेजना है या नहीं, यह आप तय करते हैं; अपने-आप कुछ नहीं जाता।',
    langsTitle: 'जैसे आपकी दुकान बोलती है, वैसे ही बोलिए',
    langsLead: 'तमिल, हिंदी, अंग्रेज़ी, या तीनों एक ही वाक्य में। नाम, संख्याएँ और नाप-तौल सब समझती है।',
    exTaLabel: 'तमिल',
    exHiLabel: 'हिंदी',
    exEnLabel: 'अंग्रेज़ी',
    pilotTitle: 'पायलट: तमिलनाडु की 50 दुकानें, 8 हफ़्ते',
    pilotLead: 'हमारी फ़ील्ड टीम हर दुकान को आधे घंटे के अंदर सेट करती है: फ़ोन के कॉन्टैक्ट्स से ग्राहक, सामान की शुरुआती सूची, और पुराना बाकी एक बार में।',
    pilot1: 'Chrome वाले Android फ़ोन पर चलती है। Bluetooth ईयरपीस ज़रूरी नहीं।',
    pilot2: 'हर दुकान की बही सिर्फ़ उसी दुकान की है, और इंटरनेट होने पर बैकअप हो जाती है।',
    pilot3: 'गलती काटी जाती है, मिटाई नहीं जाती: हर एंट्री का इतिहास रहता है।',
    joinTitle: 'पायलट से जुड़िए',
    joinLead: 'तमिलनाडु में किराना दुकान चलाते हैं, या कोई दुकान जानते हैं जिसे BolKhata आज़माना चाहिए? नंबर छोड़िए, हमारी टीम कॉल करेगी।',
    footerText: 'BolKhata · किराना दुकानों के लिए बोलकर लिखी जाने वाली उधार बही',
    footerDemo: 'डेमो खोलें',
    footerStaff: 'फ़ील्ड स्टाफ़ साइन इन',
  },
};

/** The text for a language, with English for anything missing. */
export function copyFor(lang) {
  return { ...COPY.en, ...(COPY[/** @type {'en'|'ta'|'hi'} */ (lang)] || {}) };
}

/** The saved choice if it is a known language, else the browser's language (ta-IN → ta), else English. */
export function pickLang(saved, browserLang) {
  if (LANGS.includes(/** @type {any} */ (saved))) return /** @type {'en'|'ta'|'hi'} */ (saved);
  const prefix = String(browserLang || '').slice(0, 2).toLowerCase();
  return LANGS.includes(/** @type {any} */ (prefix)) ? /** @type {'en'|'ta'|'hi'} */ (prefix) : 'en';
}

/**
 * Put a language's text into the page: data-i18n sets the text, data-i18n-aria the aria-label and
 * data-i18n-placeholder the placeholder. Text goes in as textContent, never as HTML.
 * @param {ParentNode} root
 * @param {Record<string, string>} dict
 */
export function applyCopy(root, dict) {
  for (const el of /** @type {any[]} */ (Array.from(root.querySelectorAll('[data-i18n]')))) {
    if (dict[el.dataset.i18n]) el.textContent = dict[el.dataset.i18n];
  }
  for (const el of /** @type {any[]} */ (Array.from(root.querySelectorAll('[data-i18n-aria]')))) {
    if (dict[el.dataset.i18nAria]) el.setAttribute('aria-label', dict[el.dataset.i18nAria]);
  }
  for (const el of /** @type {any[]} */ (Array.from(root.querySelectorAll('[data-i18n-placeholder]')))) {
    if (dict[el.dataset.i18nPlaceholder]) el.setAttribute('placeholder', dict[el.dataset.i18nPlaceholder]);
  }
}
