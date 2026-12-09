// Wispr Flow (or any dictation app) support for the command box. Dictation apps insert text without
// key presses, so text that arrives with no recent keydown is treated as dictation and submitted
// automatically after `quietMs` of quiet (source 'wispr'). Typed text (the Android keyboard sends
// keydown with keyCode 229) submits only on Enter / Go (source 'typed').
// Keep the box a plain type="text" field: Wispr Flow hides itself in numeric and phone fields.

export function createDictationWatcher({
  input,
  onSubmit,
  quietMs = 700,
  keyWindowMs = 80,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  pollMs = 0,
  resume = null, // snapshot() of the watcher this one replaces (the screen re-rendered the box)
}) {
  let lastKey = -Infinity;
  if (resume && resume.value) input.value = resume.value;
  let lastSeen = input.value;
  let timer = null;
  let dictated = Boolean(resume && resume.dictated); // some of the current text came from dictation
  let poller = null;

  const cancel = () => { if (timer != null) clearTimer(timer); timer = null; };

  function submit(source = dictated ? 'wispr' : 'typed') {
    cancel();
    const text = String(input.value || '').trim();
    input.value = '';
    lastSeen = '';
    dictated = false;
    if (text) onSubmit(text, source);
  }

  function dictation() {
    dictated = true;
    cancel();
    timer = setTimer(() => { timer = null; submit('wispr'); }, quietMs);
  }

  function onKeydown(e) {
    lastKey = now();
    if (e.key === 'Enter' || e.keyCode === 13) {
      if (e.preventDefault) e.preventDefault();
      submit();
      return;
    }
    cancel(); // the owner is editing: wait for Enter
  }

  // Keyboard suggestions and IME composition are typing too (no keydown on some keyboards).
  const onComposition = () => { lastKey = now(); cancel(); };

  function onInput(e) {
    lastSeen = input.value;
    if ((e && e.isComposing) || now() - lastKey <= keyWindowMs) return; // typed
    dictation();
  }

  input.addEventListener('keydown', onKeydown);
  input.addEventListener('input', onInput);
  for (const c of ['compositionstart', 'compositionupdate', 'compositionend']) input.addEventListener(c, onComposition);
  if (pollMs > 0) {
    poller = setInterval(() => {
      if (input.value === lastSeen) return;
      lastSeen = input.value;
      if (now() - lastKey <= keyWindowMs + pollMs) return; // a key press explains the change
      dictation();
    }, pollMs);
  }

  if (resume && resume.pending && input.value.trim()) dictation(); // restart the quiet timer

  return {
    submit: () => submit(),
    /** Put text in the box on the app's behalf (a customer chip). It is neither dictation nor typing, so
     *  it never auto-submits; whatever the owner dictates or types after it is judged as usual. */
    setText(text) {
      cancel();
      input.value = text;
      lastSeen = text;
      dictated = false;
    },
    /** Text in the box and whether it is waiting to auto-submit, to carry across a re-render. */
    snapshot: () => ({ value: input.value, dictated, pending: timer != null }),
    dispose() {
      cancel();
      if (poller) clearInterval(poller);
      input.removeEventListener('keydown', onKeydown);
      input.removeEventListener('input', onInput);
      for (const c of ['compositionstart', 'compositionupdate', 'compositionend']) input.removeEventListener(c, onComposition);
    },
  };
}
