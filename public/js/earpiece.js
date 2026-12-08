// Bluetooth earpiece trigger. Chrome routes a headset's media button to the Media Session API,
// but only while the page is playing audio, so "Start shop day" plays a silent loop and every
// play / pause / next / previous press becomes one "start or stop listening" press.
// arm() must run from a user tap (autoplay rules).

const ACTIONS = ['play', 'pause', 'nexttrack', 'previoustrack'];

/** A silent mono 16-bit WAV (8 kHz) as a Blob, built in memory. */
export function silentWav(seconds = 1, rate = 8000) {
  const n = seconds * rate;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  return new Blob([buf], { type: 'audio/wav' });
}

export function createEarpieceTrigger({
  mediaSession = typeof navigator !== 'undefined' ? navigator.mediaSession : null,
  makeAudio = () => new Audio(URL.createObjectURL(silentWav())),
  onPress,
  debounceMs = 600,
  now = Date.now,
}) {
  let audio = null;
  let armed = false;
  let lastPress = -Infinity;

  const keepPlaying = () => {
    if (mediaSession) mediaSession.playbackState = 'playing';
    if (audio && audio.paused) audio.play().catch(() => {});
  };

  const press = (action) => {
    keepPlaying();
    const t = now();
    if (t - lastPress < debounceMs) return;
    lastPress = t;
    onPress(action);
  };

  return {
    get armed() { return armed; },
    get supported() { return Boolean(mediaSession); },
    async arm() {
      if (!mediaSession) throw new Error('no-media-session');
      if (!audio) { audio = makeAudio(); audio.loop = true; }
      await audio.play();
      if (typeof MediaMetadata !== 'undefined') {
        mediaSession.metadata = new MediaMetadata({ title: 'BolKhata', artist: 'Shop day' });
      }
      for (const a of ACTIONS) {
        try { mediaSession.setActionHandler(a, () => press(a)); } catch { /* action unsupported */ }
      }
      mediaSession.playbackState = 'playing';
      armed = true;
    },
    disarm() {
      if (mediaSession) {
        for (const a of ACTIONS) {
          try { mediaSession.setActionHandler(a, null); } catch { /* ignore */ }
        }
        mediaSession.playbackState = 'none';
      }
      if (audio) audio.pause();
      armed = false;
    },
  };
}
