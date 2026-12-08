// THROWAWAY phone spike for the BolKhata pilot (Task 1). Deleted after the results are recorded.
const $ = (id) => document.getElementById(id);
const t0 = performance.now();
const lines = [`UA: ${navigator.userAgent}`];
function log(...a) {
  const line = `[${((performance.now() - t0) / 1000).toFixed(2)}s] ` + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  lines.push(line);
  $('log').textContent = lines.join('\n');
  $('log').scrollTop = 1e9;
}
window.addEventListener('error', (e) => log('ERROR', e.message));
window.addEventListener('unhandledrejection', (e) => log('REJECT', String(e.reason)));

// A short silent WAV (mono 16-bit 8 kHz, 1 s) built in memory.
function wav(seconds = 1, rate = 8000, tone = 0) {
  const n = seconds * rate, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, tone ? Math.sin(i * tone * 2 * Math.PI / rate) * 8000 : 0, true);
  return new Blob([buf], { type: 'audio/wav' });
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let audio = null;
let recogOnPress = false;

function recognise(lang = 'ta-IN') {
  if (!SR) return log('No SpeechRecognition');
  const r = new SR();
  r.lang = lang; r.interimResults = false; r.maxAlternatives = 1;
  r.onstart = () => log('recog start', lang);
  r.onresult = (e) => log('recog result:', e.results[0][0].transcript, 'conf', e.results[0][0].confidence);
  r.onerror = (e) => log('recog error:', e.error);
  r.onend = () => log('recog end');
  try { r.start(); } catch (err) { log('recog start threw', err.message); }
  return r;
}

async function arm() {
  if (!('mediaSession' in navigator)) return log('No mediaSession');
  if (!audio) {
    audio = new Audio(URL.createObjectURL(wav(1)));
    audio.loop = true;
  }
  await audio.play().then(() => log('silent audio playing')).catch((e) => log('audio.play failed', e.message));
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'BolKhata', artist: 'Shop day' });
  for (const a of ['play', 'pause', 'nexttrack', 'previoustrack', 'stop']) {
    try {
      navigator.mediaSession.setActionHandler(a, () => {
        log('EARPIECE action:', a);
        navigator.mediaSession.playbackState = 'playing';
        if (audio.paused) audio.play().catch(() => {});
        if (recogOnPress) recognise('ta-IN');
      });
    } catch (e) { log('setActionHandler failed', a, e.message); }
  }
  navigator.mediaSession.playbackState = 'playing';
  log('armed. Press the earpiece button now (also try with the screen dimmed).');
}

$('c1').onclick = () => { recogOnPress = false; arm(); };
$('c2').onclick = () => { recogOnPress = true; arm(); };

$('c3').onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    const tr = s.getAudioTracks()[0];
    log('active track label:', tr.label, tr.getSettings());
    s.getTracks().forEach((x) => x.stop());
    const devs = await navigator.mediaDevices.enumerateDevices();
    devs.filter((d) => d.kind === 'audioinput').forEach((d) => log('audioinput:', d.label || '(no label)', d.deviceId.slice(0, 8)));
  } catch (e) { log('mic error', e.message); }
};

$('c4').onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const rec = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => { const b = new Blob(chunks); log('recorder blob bytes:', b.size, 'type', rec.mimeType); s.getTracks().forEach((x) => x.stop()); };
    rec.start();
    log('recorder started', rec.mimeType);
    const r = recognise('en-IN');
    setTimeout(() => { rec.stop(); try { r && r.stop(); } catch {} }, 4000);
  } catch (e) { log('check 4 error', e.message); }
};

$('c5').onclick = async () => {
  const file = new File([wav(2, 8000, 440)], 'bolkhata-bill.wav', { type: 'audio/wav' });
  const data = { files: [file], text: 'BolKhata test bill' };
  log('canShare files:', navigator.canShare ? navigator.canShare(data) : 'no canShare');
  try { await navigator.share(data); log('share resolved'); } catch (e) { log('share failed', e.name, e.message); }
};

$('c6').onclick = async () => {
  log('contacts in navigator:', 'contacts' in navigator);
  if (!('contacts' in navigator)) return;
  try {
    log('supported props:', await navigator.contacts.getProperties());
    const res = await navigator.contacts.select(['name', 'tel'], { multiple: true });
    log('picked:', res.length, res.slice(0, 3));
  } catch (e) { log('contacts error', e.name, e.message); }
};

const box = $('c7');
box.addEventListener('keydown', (e) => log('keydown', e.key, e.keyCode));
box.addEventListener('beforeinput', (e) => log('beforeinput', e.inputType, JSON.stringify(e.data)));
box.addEventListener('input', (e) => log('input', e.inputType, JSON.stringify(box.value)));
box.addEventListener('change', () => log('change', JSON.stringify(box.value)));
box.addEventListener('focus', () => log('focus'));
let last = '';
setInterval(() => { if (box.value !== last) { log('poll value', JSON.stringify(box.value)); last = box.value; } }, 250);

$('c8').onclick = () => {
  const show = () => {
    const vs = speechSynthesis.getVoices().filter((v) => /^(ta|hi|en-IN)/i.test(v.lang));
    log('voices:', vs.map((v) => `${v.lang}:${v.name}${v.localService ? '' : '(net)'}`));
  };
  show(); speechSynthesis.onvoiceschanged = show;
};

$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(lines.join('\n')); log('copied'); } catch (e) { log('copy failed; long-press the log to select', e.message); }
};
$('clear').onclick = () => { lines.length = 1; $('log').textContent = ''; };
log('spike ready');
