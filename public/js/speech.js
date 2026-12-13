// Browser speech: push-to-talk recognition (Web Speech API) and spoken read-back
// (speechSynthesis). Never always-listening: the mic is only open while the button is
// held, or for one short reply window right after the app asks a question.

const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

export const speechSupported = Boolean(SR);
export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

const VOICE_LANG = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN' };

export function createRecognizer({ getLang, onInterim, onFinal, onState, onError }) {
  if (!SR) return null;
  let rec = null;
  let finalText = '';
  let alternatives = [];
  let active = false;
  let stopRequested = false;
  let delivered = false;

  function build(continuous) {
    const r = new SR();
    r.lang = getLang();
    r.interimResults = true;
    r.continuous = continuous;
    r.maxAlternatives = 3;
    r.onresult = (ev) => {
      let interim = '';
      finalText = '';
      alternatives = [];
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) {
          finalText += res[0].transcript;
          for (let k = 1; k < res.length; k++) alternatives.push(res[k].transcript);
        } else interim += res[0].transcript;
      }
      onInterim && onInterim((finalText + ' ' + interim).trim());
    };
    r.onerror = (ev) => {
      if (ev.error === 'no-speech' || ev.error === 'aborted') return;
      onError && onError(ev.error);
    };
    r.onend = () => {
      active = false;
      onState && onState('idle');
      if (!delivered) {
        delivered = true;
        onFinal && onFinal(finalText.trim(), alternatives);
      }
    };
    return r;
  }

  return {
    get active() { return active; },
    start({ autoStopMs, continuous = true } = {}) {
      if (active) return;
      finalText = ''; alternatives = []; stopRequested = false; delivered = false;
      rec = build(continuous);
      try {
        rec.start();
        active = true;
        onState && onState('listening');
        if (autoStopMs) setTimeout(() => { if (active && !stopRequested) this.stop(); }, autoStopMs);
      } catch (e) {
        onError && onError(e.message || 'start failed');
      }
    },
    stop() {
      if (!rec || !active) return;
      stopRequested = true;
      onState && onState('processing');
      try { rec.stop(); } catch { /* already stopped */ }
    },
    abort() {
      delivered = true;
      try { rec && rec.abort(); } catch { /* ignore */ }
      active = false;
    },
  };
}

let voicesCache = [];
function loadVoices() {
  if (!ttsSupported) return [];
  voicesCache = window.speechSynthesis.getVoices();
  return voicesCache;
}
if (ttsSupported) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

export function hasVoice(lang) {
  const tag = VOICE_LANG[lang] || lang;
  const voices = voicesCache.length ? voicesCache : loadVoices();
  return voices.some((v) => v.lang && v.lang.replace('_', '-').toLowerCase().startsWith(tag.toLowerCase().slice(0, 2)));
}

function pickVoice(lang) {
  const tag = (VOICE_LANG[lang] || lang).toLowerCase();
  const voices = voicesCache.length ? voicesCache : loadVoices();
  const norm = (v) => (v.lang || '').replace('_', '-').toLowerCase();
  return voices.find((v) => norm(v) === tag) || voices.find((v) => norm(v).startsWith(tag.slice(0, 2))) || null;
}

/**
 * What the speaker says for a reply: its `say` version (no running balance, so the counter doesn't hear it)
 * unless `full` (an earpiece is in), in the reply's language when the device has that voice, else English.
 * @param {{ text: string, en: string, lang?: string, say?: { text: string, en: string } }} reply
 * @param {{ full?: boolean, voiceFor?: (lang: string) => boolean }} [opts]
 */
export function spokenText(reply, { full = false, voiceFor = hasVoice } = {}) {
  const src = !full && reply.say ? reply.say : reply;
  let text = src.text;
  let lang = reply.lang || 'en';
  if (lang !== 'en' && !voiceFor(lang)) { text = src.en; lang = 'en'; }
  // Read the rupee sign naturally.
  text = text.replace(/₹\s?([\d,]+)/g, (_, n) => (lang === 'en' ? `${n} rupees` : `${n} ₹`));
  return { text, lang };
}

/**
 * Speak a reply (see `spokenText`). Resolves when speech ends.
 * @param {any} reply
 * @param {{ full?: boolean }} [opts]
 */
export function speak(reply, opts = {}) {
  return new Promise((done) => {
    if (!ttsSupported || !reply) return done();
    const synth = window.speechSynthesis;
    synth.cancel();
    const { text, lang } = spokenText(reply, opts);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = VOICE_LANG[lang] || 'en-IN';
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = 1.05;
    let finished = false;
    const end = () => { if (!finished) { finished = true; done(); } };
    u.onend = end;
    u.onerror = end;
    // Safety net: some Android builds never fire onend.
    setTimeout(end, Math.min(12000, 1500 + text.length * 90));
    synth.speak(u);
  });
}

export function stopSpeaking() {
  if (ttsSupported) window.speechSynthesis.cancel();
}

/** Short beep so the owner knows the mic opened without looking. */
let audioCtx = null;
export function beep(freq = 880, ms = 90) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = freq;
    g.gain.value = 0.08;
    o.connect(g); g.connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + ms / 1000);
  } catch { /* audio not available */ }
  if (navigator.vibrate) navigator.vibrate(40);
}
