/**
 * Plays the date's lines. Replies from the voice service come with a clip
 * reference; every other caption (beats, local replies, reactions) is
 * synthesized on demand through POST /v1/date/speech/say. The browser's own
 * speechSynthesis is only a last resort: the Quest browser has no voices, so
 * relying on it left the characters silent there.
 */
export function createNpcSpeech(persona, { fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  const audio = new Audio();
  audio.volume = .84;
  const base = new URL(import.meta.env?.VITE_DATE_VOICE_URL || '/', location.href);
  let source;
  let request;
  let objectUrl;
  let serverVoice = true;

  function clearObjectUrl() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  function stop() {
    request?.abort();
    request = null;
    if (!source) return;
    source = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    clearObjectUrl();
    globalThis.speechSynthesis?.cancel();
  }

  function browserSpeech(text) {
    if (!globalThis.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    const portuguese = globalThis.speechSynthesis.getVoices().find(voice =>
      voice.lang?.toLowerCase() === 'pt-br');
    if (portuguese) utterance.voice = portuguese;
    utterance.rate = { caio: .92, rafa: 1.04, bia: 1.02, luiza: .98 }[persona] ?? .96;
    utterance.pitch = { caio: .94, rafa: .96, bia: 1.07, luiza: 1.02 }[persona] ?? 1;
    globalThis.speechSynthesis.speak(utterance);
  }

  async function synthesize(key, text) {
    if (!serverVoice || !fetchImpl) return browserSpeech(text);
    const controller = new AbortController();
    request = controller;
    try {
      const response = await fetchImpl(new URL('v1/date/speech/say', base), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ persona, text }), signal: controller.signal
      });
      if (source !== key) return;
      // No voice configured on the server: stop asking for this date.
      if (response.status === 404) serverVoice = false;
      if (!response.ok) throw new Error('speech ' + response.status);
      const blob = await response.blob();
      if (source !== key) return;
      clearObjectUrl();
      objectUrl = URL.createObjectURL(blob);
      audio.src = objectUrl;
      await audio.play();
    } catch (error) {
      if (error?.name === 'AbortError' || source !== key) return;
      browserSpeech(text);
    } finally {
      if (request === controller) request = null;
    }
  }

  function say(view, repeat = false) {
    if (!view || !view.caption || (!view.speechRef && (view.gesture === 'none' ||
      view.caption === view.beat?.presentation.line))) return;
    const ref = /^\/v1\/date\/speech\/clip\/[a-z0-9-]+$/.test(view.speechRef ?? '') ? view.speechRef : null;
    if (!ref) {
      const key = 'line:' + persona + ':' + view.caption;
      if (!repeat && source === key) return;
      stop();
      source = key;
      void synthesize(key, view.caption);
      return;
    }
    const url = new URL(ref, base).href;
    if (!repeat && source === url) return;
    stop();
    source = url;
    audio.src = url;
    void audio.play().catch(() => {});
  }

  return { say, stop, playing: () => Boolean(source && (request ||
    (globalThis.speechSynthesis?.speaking ?? false) || (!audio.paused && !audio.ended))) };
}
