// Records a short audio clip of the owner's command so a low-confidence command can be sent to
// Gemini (audio → transcript + parse in one call). The mic is released as soon as the clip stops.

const PREFERRED = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
export const MAX_CLIP_MS = 15000;

export function createClipRecorder({
  getUserMedia = (c) => navigator.mediaDevices.getUserMedia(c),
  MediaRecorder = globalThis.MediaRecorder,
} = {}) {
  let rec = null;
  let stream = null;
  let chunks = [];
  let limit = null;

  const release = () => {
    clearTimeout(limit);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; rec = null;
  };

  return {
    get active() { return Boolean(rec); },
    async start() {
      if (rec) return;
      const s = await getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mimeType = PREFERRED.find((t) => !MediaRecorder.isTypeSupported || MediaRecorder.isTypeSupported(t)) || '';
      stream = s;
      chunks = [];
      rec = new MediaRecorder(s, { mimeType });
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.start();
      limit = setTimeout(() => { if (rec) rec.stop(); }, MAX_CLIP_MS);
    },
    stop() {
      if (!rec) return Promise.resolve(null);
      const r = rec;
      return new Promise((done) => {
        r.onstop = () => {
          const blob = chunks.length ? new Blob(chunks, { type: r.mimeType || chunks[0].type }) : null;
          release();
          done(blob);
        };
        if (r.state === 'inactive') r.onstop(); else r.stop();
      });
    },
    abort() {
      if (rec) { rec.onstop = null; try { rec.stop(); } catch { /* ignore */ } }
      release();
    },
  };
}
