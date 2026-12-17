/**
 * Plays the date's lines. Replies from the voice service come with a clip
 * reference; every other caption (beats, local replies, reactions) is
 * synthesized on demand through POST /v1/date/speech/say?format=json. The
 * response carries the audio (base64) and the character alignment used by
 * lip sync. The browser's own speechSynthesis is only a last resort: the
 * Quest browser has no voices, so relying on it left the characters silent.
 */
import { alignmentDuration, decodeBase64, envelopeLevel, estimateSpeechDuration,
  normalizeAlignment, smoothLevel } from './speech-timeline.js';
import { categoryBus, clearDuckSource, createFollowingEmitter, layerBus, setDuckSource }
  from '../audio-design.mjs';
import clips from '../../content/shared/speech-clips.json' with { type: 'json' };

// One AudioContext for every NPC player. A MediaElementAudioSourceNode can
// only exist once per Audio element, so the analyser graph is built lazily and
// kept for the lifetime of this player.
let sharedContext = null;

function audioContext() {
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedContext || sharedContext.state === 'closed') sharedContext = new Ctor();
  return sharedContext;
}

/**
 * Routes an already-built analyser to its output. When `spatial` is set the
 * date's voice goes through a PannerNode positioned at her head (updated every
 * frame by the caller's provider) and then into the diegetic bus. A suspended
 * or graph-less context returns `suspended: true` and connects nothing, which
 * leaves the <audio> element on its native output (never silent).
 */
export function connectSpeechGraph(context, analyser, { spatial = null, bus = null } = {}) {
  if (!context || !analyser) return { output: null, panner: null, voice: null, suspended: true };
  if (context.state !== 'running') return { output: null, panner: null, voice: null, suspended: true };
  let voice = null;
  if (spatial && spatial.enabled !== false) {
    try {
      voice = createFollowingEmitter(context, {
        position: typeof spatial?.position === 'function' ? spatial.position() : spatial?.position,
        cue: spatial.cue,
        category: 'dialogue',
        mode: 'object',
        provider: typeof spatial?.position === 'function' ? spatial.position : null
      });
    } catch { voice = null; }
  }
  const target = voice?.panner ?? bus ?? context.destination;
  if (voice) {
    try { voice.panner.connect(bus ?? context.destination); }
    catch {
      try { voice.panner.connect(context.destination); } catch { /* noop */ }
    }
  }
  try { analyser.connect(target); }
  catch {
    voice?.release();
    try { analyser.connect(bus ?? context.destination); } catch { /* nothing left to route */ }
    return { output: context.destination, panner: null, voice: null, suspended: false };
  }
  return { output: target, panner: voice?.panner ?? null, voice, suspended: false };
}

export function createNpcSpeech(persona, {
  fetchImpl = globalThis.fetch?.bind(globalThis),
  spatial = null,
  audio: audioElement = null,
  contextFactory = null
} = {}) {
  persona = typeof persona === 'string' ? persona : persona?.id;
  const audio = audioElement ?? new Audio();
  audio.volume = .84;
  const base = new URL(import.meta.env?.VITE_DATE_VOICE_URL || globalThis.document?.baseURI || '/', location.href);
  if (base.origin !== location.origin) audio.crossOrigin = 'anonymous';
  let source;
  let generation = 0;
  let startupTimer;
  let awaitingPlayback = false;
  let request;
  let prepared;
  let objectUrl;
  let serverVoice = true;
  let line = null;
  let level = 0;
  let analyser = null;
  let samples = null;
  let elementSource = null;
  let context = null;
  let speechVoice = null;
  let warp = null;
  let warpAmount = 0;
  const duckToken = Symbol(persona);

  function buildWarp(ctx) {
    try {
      const gain = value => { const g = ctx.createGain(); g.gain.value = value; return g; };
      const input = gain(1), output = gain(1), dry = gain(1), wet = gain(0);
      const delay = ctx.createDelay(.05);
      delay.delayTime.value = .007;
      const lfo = ctx.createOscillator(), lfoDepth = gain(.004);
      lfo.frequency.value = .45;
      lfo.connect(lfoDepth).connect(delay.delayTime);
      // Ring modulation: the wet branch's gain swings around zero at ~24 Hz.
      const ring = gain(0), ringOsc = ctx.createOscillator(), ringDepth = gain(1);
      ringOsc.frequency.value = 24;
      ringOsc.connect(ringDepth).connect(ring.gain);
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 5200;
      input.connect(dry).connect(output);
      input.connect(delay).connect(ring).connect(tone).connect(wet).connect(output);
      const flange = gain(0);
      delay.connect(flange).connect(output);
      lfo.start(); ringOsc.start();
      return { input, output, dry, wet, flange };
    } catch { return null; }
  }

  function applyWarp() {
    const a = Math.max(0, Math.min(1.5, warpAmount));
    // Slower and a little lower, like the voice is coming through syrup.
    try {
      const rate = 1 - .06 * Math.min(1, a) - .04 * Math.max(0, a - 1);
      audio.preservesPitch = a <= 0;
      // load() between lines resets playbackRate to the default, so set both.
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
    } catch { /* element without pitch control */ }
    if (!warp || !context) return;
    const now = context.currentTime;
    warp.dry.gain.setTargetAtTime(1 - .3 * Math.min(1, a), now, .2);
    warp.flange.gain.setTargetAtTime(.55 * Math.min(1, a), now, .2);
    warp.wet.gain.setTargetAtTime(.22 * a, now, .2);
  }

  /** 0 = clean (default), 1 = drugged, up to 1.5 for the nightmare. */
  function setDistortion(amount) {
    const next = Number.isFinite(amount) ? amount : 0;
    if (Math.abs(next - warpAmount) < .02) return;
    warpAmount = next;
    applyWarp();
  }

  // Dialogue drives the ducking bus: ambience and music drop while the date
  // speaks and return as soon as the clip ends, pauses or is replaced. The
  // token makes overlapping players (date + phone) additive, not cancelling.
  function beginDucking() {
    if (context?.state === 'running') {
      try { setDuckSource(context, duckToken, 1); } catch { /* graph not ready */ }
    }
  }
  function endDucking() {
    if (context) {
      try { clearDuckSource(context, duckToken); } catch { /* already gone */ }
    }
  }

  function clearObjectUrl() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  /**
   * Builds (once) the MediaElement -> Analyser -> destination graph. The node
   * reroutes all element audio through the context, so it is only created
   * when the context is already running; otherwise the element keeps its
   * native output (nothing goes silent) and level() uses the time envelope.
   * Never awaited: a suspended context must not delay or mute playback.
   */
  function ensureAnalyser() {
    try {
      if (analyser) {
        if (context.state === 'suspended') void context.resume().catch(() => {});
        return analyser;
      }
      context = contextFactory ? contextFactory() : audioContext();
      if (!context) return null;
      if (context.state !== 'running') {
        void context.resume().then(() => { if (source) ensureAnalyser(); }).catch(() => {});
        return null;
      }
      const node = context.createAnalyser();
      node.fftSize = 512;
      node.smoothingTimeConstant = .5;
      elementSource = context.createMediaElementSource(audio);
      // Optional warp stage (Pitizinha): dry by default, so normal dates sound
      // exactly as before. The wet branch is a slow flanger plus a light ring
      // modulation; setDistortion() blends it in.
      warp = buildWarp(context);
      if (warp) {
        elementSource.connect(warp.input);
        warp.output.connect(node);
        applyWarp();
      } else elementSource.connect(node);
      const routed = connectSpeechGraph(context, node, {
        spatial: spatial ? { ...spatial, enabled: true } : null,
        bus: categoryBus(context, 'dialogue', 'diegetic') ?? layerBus(context, 'diegetic')
      });
      if (routed.suspended) throw new Error('contexto suspenso');
      speechVoice = routed.voice;
      analyser = node;
      if (isAudioPlaying()) beginDucking();
      samples = new Float32Array(node.fftSize);
      return analyser;
    } catch {
      // Never leave the element muted: if the graph was half-built, route it
      // straight to the destination instead.
      try { elementSource?.disconnect(); } catch { /* ignore */ }
      try { elementSource?.connect(context.destination); } catch { /* ignore */ }
      analyser = null;
      samples = null;
      return null;
    }
  }

  function stop() {
    generation++;
    awaitingPlayback = false;
    clearTimeout(startupTimer);
    request?.abort();
    request = null;
    source = null;
    line = null;
    level = 0;
    audio.onplaying = null;
    audio.onended = null;
    audio.onpause = null;
    audio.onerror = null;
    endDucking();
    if (!audio.paused) audio.pause();
    audio.removeAttribute('src');
    audio.load();
    clearObjectUrl();
    globalThis.speechSynthesis?.cancel();
  }

  /**
   * Releases the sustained follow-emitter when the venue closes. `stop()` is
   * also used between lines, so it must keep the analyser graph connected;
   * only disposal tears the panner out of the spatial runtime.
   */
  function dispose() {
    stop();
    prepared?.controller.abort();
    prepared = null;
    speechVoice?.release?.();
    speechVoice = null;
    try { elementSource?.disconnect(); } catch { /* already gone */ }
    elementSource = null;
    analyser?.disconnect();
    analyser = null;
    context = null;
    samples = null;
  }

  function browserSpeech(text, rate) {
    if (!globalThis.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    const portuguese = globalThis.speechSynthesis.getVoices().find(voice =>
      voice.lang?.toLowerCase() === 'pt-br');
    if (portuguese) utterance.voice = portuguese;
    utterance.rate = rate;
    utterance.pitch = { caio: .94, rafa: .96, bia: 1.07, luiza: 1.02 }[persona] ?? 1;
    line = { text, persona, alignment: null, source: 'browser', startedAt: now(),
      duration: estimateSpeechDuration(text, rate) };
    utterance.onboundary = event => {
      // Boundary events refine the clock when the browser reports words.
      if (line?.source === 'browser' && Number.isFinite(event?.charIndex)) {
        line.boundaryChar = event.charIndex;
        line.boundaryAt = now();
      }
    };
    const speakingLine = line;
    context ??= contextFactory?.() ?? null;
    utterance.onstart = () => { if (line === speakingLine) beginDucking(); };
    const finishSpeech = () => {
      if (line !== speakingLine) return;
      endDucking();
      level = 0;
    };
    utterance.onend = finishSpeech;
    utterance.onerror = finishSpeech;
    globalThis.speechSynthesis.speak(utterance);
  }

  function now() {
    return globalThis.performance?.now?.() ?? Date.now();
  }

  function rateFor() {
    return { caio: .92, rafa: 1.04, bia: 1.02, luiza: .98 }[persona] ?? .96;
  }

  function isAudioPlaying() {
    return Boolean(source && !audio.paused && !audio.ended);
  }

  function elapsed() {
    if (!line) return 0;
    if (line.source === 'browser') return Math.max(0, (now() - line.startedAt) / 1000);
    return Number.isFinite(audio.currentTime) ? Math.max(0, audio.currentTime) : 0;
  }

  function total() {
    if (!line) return null;
    if (line.source === 'browser') return line.duration ?? null;
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    return alignmentDuration(line.alignment);
  }

  async function loadClipAlignment(ref, token) {
    try {
      const response = await fetchImpl(new URL(ref + '/alignment', base));
      if (!response.ok || !line || generation !== token) return;
      const payload = await response.json();
      if (generation === token && line) {
        line.alignment = normalizeAlignment(payload.alignment);
        if (payload.provider === 'local' || payload.provider === 'elevenlabs') line.source = payload.provider;
      }
    } catch { /* alignment is optional; the line still plays */ }
  }

  async function fetchSpeech(text, emotion, controller) {
    const response = await fetchImpl(new URL('v1/date/speech/say?format=json', base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ persona, text, emotion }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18000)])
    });
    if (response.status === 404) serverVoice = false;
    if (!response.ok) throw new Error('speech ' + response.status);
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('application/json')) {
      return { blob: await response.blob(), alignment: null, provider: type.includes('wav') ? 'local' : 'elevenlabs' };
    }
    const payload = await response.json();
    return { blob: new Blob([decodeBase64(payload.audio)], { type: payload.type || 'audio/mpeg' }),
      alignment: normalizeAlignment(payload.alignment), provider: payload.type === 'audio/wav' ? 'local' : 'elevenlabs' };
  }

  function prepare(text, emotion) {
    if (!serverVoice || !fetchImpl || clips[persona]?.[text] || prepared?.text === text && prepared.emotion === emotion) return;
    prepared?.controller.abort();
    const controller = new AbortController();
    prepared = { text, emotion, controller, audio: fetchSpeech(text, emotion, controller).catch(() => null) };
  }

  async function synthesize(token, text, emotion) {
    const ready = prepared?.text === text && prepared.emotion === emotion ? prepared : null;
    if (ready) prepared = null;
    if (!ready && (!serverVoice || !fetchImpl)) { browserSpeech(text, rateFor()); return; }
    const controller = ready?.controller ?? new AbortController();
    request = controller;
    try {
      const speech = await (ready?.audio ?? fetchSpeech(text, emotion, controller));
      if (generation !== token) return;
      if (!speech) { browserSpeech(text, rateFor()); return; }
      const { blob, alignment, provider } = speech;
      clearObjectUrl();
      objectUrl = URL.createObjectURL(blob);
      audio.src = objectUrl;
      line = { text, persona, alignment, source: provider, startedAt: now(), duration: null };
      level = 0;
      ensureAnalyser();
      if (generation !== token) return;
      audio.onplaying = () => { if (generation === token) { ensureAnalyser(); beginDucking(); } };
      audio.onended = () => endDucking();
      audio.onpause = audio.onerror = () => endDucking();
      await audio.play();
    } catch (error) {
      if (error?.name === 'AbortError' || generation !== token) return;
      browserSpeech(text, rateFor());
    } finally {
      if (request === controller) request = null;
    }
  }

  function canSay(view) {
    return typeof view?.caption === 'string' && view.caption.trim().length > 0;
  }

  function say(view, repeat = false) {
    if (!view?.caption) return;
    const ref = /^\/v1\/date\/speech\/clip\/[a-z0-9-]+$/.test(view.speechRef ?? '') ? view.speechRef : null;
    const file = clips[persona]?.[view.caption];
    if (!repeat && !ref && (view.gesture === 'none' || view.caption === view.beat?.presentation?.line)) return;
    if (!ref && !file) {
      const key = 'line:' + persona + ':' + view.caption;
      if (!repeat && source === key) return;
      stop();
      source = key;
      void synthesize(generation, view.caption, view.emotion);
      return;
    }
    const assetBase = new URL('assets/date/speech/', globalThis.document?.baseURI || location.href);
    const url = ref ? new URL(ref, base).href : new URL(file, assetBase).href;
    if (!repeat && source === url) return;
    stop();
    source = url;
    line = { text: view.caption, persona, alignment: null, source: 'elevenlabs', startedAt: now(), duration: null };
    audio.src = url;
    const token = generation;
    awaitingPlayback = true;
    let failed = false;
    const fallback = () => {
      if (generation !== token || failed) return;
      failed = true;
      awaitingPlayback = false;
      clearTimeout(startupTimer);
      audio.onplaying = null;
      audio.onerror = null;
      endDucking();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      if (ref && file) say({ ...view, speechRef: null }, true);
      else if (file) void synthesize(token, view.caption, view.emotion);
      else browserSpeech(view.caption, rateFor());
    };
    startupTimer = setTimeout(fallback, 18000);
    audio.onplaying = () => {
      if (generation !== token || failed) return;
      awaitingPlayback = false;
      clearTimeout(startupTimer);
      // The clip request populated the cache, so alignment never synthesizes twice.
      if (ref && line && !line.alignment) void loadClipAlignment(url, token);
      if (generation === token) { ensureAnalyser(); beginDucking(); }
    };
    audio.onended = () => endDucking();
    audio.onpause = () => endDucking();
    audio.onerror = fallback;
    void audio.play().then(() => {
      if (generation !== token || failed) return;
      awaitingPlayback = false;
      clearTimeout(startupTimer);
      ensureAnalyser();
    }).catch(fallback);
  }

  /**
   * Null while silent, otherwise the text, alignment, exact media time and
   * source for this line. `time` follows audio.currentTime, so it stays in
   * sync with what the speaker hears.
   */
  function current() {
    if (!line || !playing()) return null;
    return { text: line.text, persona, alignment: line.alignment ?? null,
      duration: total(), time: elapsed(), source: line.source };
  }

  /** Smoothed 0..1 loudness of the playing line; 0 when silent. */
  function levelOf() {
    if (!line || !playing()) { level = 0; return 0; }
    const time = elapsed();
    let raw = null;
    if (line.source !== 'browser' && analyser && isAudioPlaying() && context?.state === 'running') {
      try {
        analyser.getFloatTimeDomainData(samples);
        let power = 0;
        for (let i = 0; i < samples.length; i++) power += samples[i] * samples[i];
        raw = Math.min(1, Math.sqrt(power / samples.length) * 3.4);
      } catch { raw = null; }
    }
    if (raw === null) raw = envelopeLevel(time, total());
    level = smoothLevel(level, raw);
    return level;
  }

  function playing() {
    const browserVoice = globalThis.speechSynthesis;
    return Boolean(source && (awaitingPlayback || request ||
      (line?.source === 'browser' && (browserVoice?.pending || browserVoice?.speaking)) ||
      isAudioPlaying()));
  }

  return { say, canSay, prepare, stop, dispose, playing, current, level: levelOf, setDistortion };
}
