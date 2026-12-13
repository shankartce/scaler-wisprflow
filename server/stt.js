// Speech-to-text provider for /api/transcribe-parse: Gemini audio (transcript + parse in one call) or Groq Whisper
// (transcript only, then Gemini's text parse when that key is set). STT_PROVIDER picks; the keys decide what works.

/**
 * @param {{ requested?: string, geminiOn: boolean, groqOn: boolean }} o
 * @returns {'gemini'|'groq'|'off'}
 */
export function resolveStt({ requested = '', geminiOn, groqOn }) {
  const want = String(requested).trim().toLowerCase();
  if (want === 'groq' && groqOn) return 'groq';
  if (geminiOn) return 'gemini';
  if (groqOn) return 'groq';
  return 'off';
}

/**
 * One clip → `{ transcript, source, ...parse }`. With Groq and no Gemini key, `intent` is null and the phone
 * parses the transcript with its rules. Throws when the provider fails (the route answers 502, the phone falls back).
 * @param {{ stt: 'gemini'|'groq', llmOn: boolean,
 *   body: { audio: string, mimeType?: string, customers?: any[], items?: any[] },
 *   callGeminiAudio: (a: any) => Promise<any>, callGemini: (t: string, c: any, i: any) => Promise<any>,
 *   callGroqWhisper: (a: any) => Promise<{ transcript: string }> }} deps
 */
export async function transcribeClip({ stt, llmOn, body, callGeminiAudio, callGemini, callGroqWhisper }) {
  const args = { audioBase64: body.audio, mimeType: body.mimeType, customers: body.customers, items: body.items };
  if (stt === 'gemini') return callGeminiAudio(args);
  const { transcript } = await callGroqWhisper(args);
  if (!transcript) return { transcript: '', intent: null, source: 'groq-whisper' };
  if (!llmOn) return { transcript, intent: null, source: 'groq-whisper' };
  try {
    const parsed = await callGemini(transcript, body.customers, body.items);
    return { ...parsed, transcript, source: 'groq-whisper' };
  } catch {
    return { transcript, intent: null, source: 'groq-whisper' }; // the transcript alone still beats Chrome's
  }
}
