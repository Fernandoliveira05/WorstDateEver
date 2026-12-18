import { localSpokenReply } from '../candies.mjs';
import menuCatalog from '../../content/shared/menu-items.json' with { type: 'json' };
import { orderFromSpeech } from './menu-order.mjs';
import { VOICE_ACTIVITY_DEFAULTS, createVoiceActivity } from './voice-activity.mjs';
// WebSocket readyState values (spec constants; also safe where no global WebSocket exists, e.g. Node 20 tests).
const WS_OPEN = 1;
const WS_CLOSING = 2;

const workletURL = new URL('./pcm-worklet.js?no-inline', import.meta.url);

const messages = {
  silence: 'A gravação chegou sem fala clara. Fale mais perto do microfone.',
  provider: 'O serviço de voz falhou. Tente outra vez ou escolha uma frase.',
  timeout: 'A resposta demorou mais que o esperado. Tente outra vez.',
  permission: 'Permita o microfone neste site. No Quest, use “Permitir microfone” antes de entrar em VR.',
  device: 'Não foi possível abrir o microfone. Confira a entrada de áudio e tente outra vez.',
  capture: 'O microfone foi autorizado, mas a captura de voz falhou. Tente reativá-lo.',
  network: 'A conexão com o serviço de voz caiu. Tente outra vez.',
  transcription: 'O serviço não conseguiu transcrever a fala.',
  dialogue: 'A resposta da personagem falhou. Sua fala foi captada; tente falar novamente.',
  context: 'A sessão de conversa ficou dessincronizada. Tente falar novamente.',
  sequence: 'A sessão de voz expirou. A próxima tentativa abrirá uma sessão nova.',
  limit: 'O serviço de voz está ocupado. Aguarde um instante e tente novamente.',
  reply: 'A personagem não conseguiu formar uma resposta válida. Tente novamente.',
  order: 'Não entendi o pedido. Diga o nome de um item do cardápio.'
};

/**
 * Always-on date microphone.
 *
 * One MediaStream/AudioWorklet stays open for the whole date. The energy VAD
 * in voice-activity.mjs opens a turn after the player starts speaking and
 * sends it when they stop or reach the recording cap. A pending NPC
 * initiative yields to the player; replies to the player keep their turn.
 * The same stream feeds menu ordering when the menu is
 * held, and is released when the date ends or VR exits.
 */
export function createDateVoice({ handoff, director, observe, conversation = null, ticket: issuedTicket, ordering = true }) {
  // The park entry point issues its ticket with the start request. Reuse it so
  // opening the date never creates a second server session; other dates keep
  // the lazy /v1/date/session path below.
  let active, consented = false, message = '', recording = false;
  let ticket = issuedTicket ? { ...issuedTicket, next: Number.isInteger(issuedTicket.next) ? issuedTicket.next : 1 } : null;
  let transcript = '';
  let lastError = '';
  let level = 0, muted = false, blocked = false, stopped = false;
  let paused = false;
  let menuHeld = false;
  let wasNpcSpeaking = false;
  let capture = null, captureStarting = false, captureFailed = false;
  let inputSuspended = false;
  let captureAttempt = -Infinity, captureToken = 0;
  let resumingContext;
  let ring = [], ringMs = 0;
  const vad = createVoiceActivity();
  let activity = { speaking: false, end: null, start: false };
  const base = new URL(import.meta.env?.VITE_DATE_VOICE_URL || '/', location.href);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const remoteReady = window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode);
  const ready = remoteReady || Boolean(Recognition && window.isSecureContext);
  let browserVoice = !remoteReady && Boolean(Recognition);
  let browserTurn = 0;

  function canListen(view, world) {
    return view?.session.phase === 'dialogue' && view.timeRemaining !== 0 &&
      !['announce', 'animate'].includes(view.beat?.phase) &&
      (view.canSpeak || menuHeld || world?.menu?.waiterNearby);
  }

  function turnIsCurrent(turn, view) {
    return view?.session.phase === 'dialogue' && view.session.turnSequence === turn.sequence &&
      view.actions.length === turn.actions.length && view.reaction === turn.reaction;
  }

  function endTurn(status = '', keepTicket = false, failed = Boolean(status)) {
    const turn = active;
    active = null;
    recording = false;
    if (turn) {
      // A turn ended without a date reply (order, error, cancel, silence,
      // timeout). The conversation machine leaves npcThinking/playerSpeaking.
      conversation?.turnEnd();
      if (!keepTicket) ticket = null;
      clearTimeout(turn.timeout);
      clearTimeout(turn.replyTimer);
      clearTimeout(turn.recordTimer);
      turn.recognition?.abort();
      turn.abort.abort();
      if (turn.ws?.readyState === WS_OPEN && turn.started && !turn.sentEnd)
        turn.ws.send(JSON.stringify({ type: 'audio.cancel', sessionId: turn.sessionId, turnId: turn.wire }));
      if (turn.ws && turn.ws.readyState < WS_CLOSING) turn.ws.close();
    }
    if (turn?.mode !== 'initiative') vad.reset();
    message = status;
    lastError = failed ? status : '';
  }

  function cancel() {
    consented = false;
    endTurn();
  }

  function packet(turn, type, fields = {}) {
    turn.ws.send(JSON.stringify({ type, sessionId: turn.sessionId, turnId: turn.wire, ...fields }));
  }

  function flush(turn) {
    if (!turn.started || active !== turn || !turn.ws) return;
    if (turn.ws.readyState !== WS_OPEN || turn.ws.bufferedAmount > 384 * 1024) {
      endTurn(messages.network);
      return;
    }
    for (const frame of turn.frames) turn.ws.send(frame);
    turn.frames.length = 0;
    if (turn.ended && !turn.sentEnd) {
      turn.sentEnd = true;
      packet(turn, 'audio.end', { ambientMoment: observe?.()?.ambientMoment ?? null });
      turn.replyTimer = setTimeout(() => endTurn(messages.timeout), 70000);
    }
  }

  function stop(sendPartial = false) {
    const turn = active;
    if (!turn || turn.ended) return;
    if (turn.recognition) { turn.ended = true; turn.recognition.stop(); return; }
    if (turn.mode !== 'audio') return;
    turn.ended = true;
    recording = false;
    if (turn.samples < (sendPartial ? 1 : 3200)) {
      endTurn('Fale por um instante antes de enviar.');
      return;
    }
    message = turn.menu ? 'Anotando o pedido…' : 'Transcrevendo…';
    conversation?.turnSubmit();
    if (turn.started) flush(turn);
    else {
      void connect(turn).catch(error => { if (active === turn) endTurn(error.message || messages.network); });
    }
  }

  async function connect(turn) {
    if (turn.connecting) return;
    turn.connecting = true;
    try {
      if (!ticket) {
        const response = await fetch(new URL('v1/date/session', base), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(handoff), signal: turn.abort.signal
        });
        if (active !== turn) return;
        if (!response.ok) {
          if (Recognition && (response.status === 404 || response.status >= 500)) {
            browserVoice = true;
            void closeCapture();
            if (active === turn) endTurn('O serviço de voz não está disponível neste endereço.');
            return;
          }
          throw new Error(response.status === 429 ? messages.limit :
          response.status === 403 ? 'Este endereço não está autorizado no backend de voz.' :
            response.status === 503 ? 'Backend de voz indisponível ou sem provedor configurado.' : messages.network);
        }
        const credentials = await response.json();
        if (active !== turn) return;
        ticket = { ...credentials, next: 1 };
      }
      turn.sessionId = ticket.sessionId;
      turn.wire = ticket.next;
      const wsUrl = new URL(ticket.socketPath, base);
      wsUrl.protocol = wsUrl.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl.searchParams.set('token', ticket.token);
      const ws = new WebSocket(wsUrl);
      turn.ws = ws;
      ws.onclose = () => { if (active === turn && !turn.deferredReply) endTurn(messages.network); };
      ws.onmessage = event => {
        if (active !== turn) return;
        try {
          const reply = JSON.parse(event.data);
          if (reply.sessionId !== turn.sessionId || reply.turnId !== turn.wire) return;
          // Orders are checked before the turn-currency guard: a bump or a
          // new action during transcription must not lose an order the
          // server already confirmed. acceptOrder rejects stale or repeated turns.
          if (reply.type === 'order.accepted') {
            const accepted = director.acceptOrder(turn.sequence, reply.itemId, `${turn.sessionId}:${turn.wire}`);
            if (accepted) message = 'Pedido anotado · ' + reply.name;
            if (reply.complete) {
              ticket.next++;
              endTurn(accepted ? message : messages.reply, true, !accepted);
            }
            return;
          }
          if (reply.type === 'order.unrecognized') {
            ticket.next++;
            endTurn(messages.order, true);
            return;
          }
          const view = director.view();
          if (!turnIsCurrent(turn, view)) { endTurn(); return; }
          if (reply.type === 'voice.error') {
            const canRetry = ['silence', 'transcription', 'timeout', 'reply'].includes(reply.reason) &&
              reply.nextTurnId === turn.wire + 1;
            if (canRetry) ticket.next = reply.nextTurnId;
            if (Recognition && reply.reason === 'transcription') {
              browserVoice = true;
              void closeCapture();
            }
            endTurn(messages[reply.reason] ?? messages.provider, canRetry);
            return;
          }
          if (reply.type === 'transcript.final') {
            transcript = turn.transcript = reply.text;
            message = '';
            return;
          }
          if (reply.type === 'npc.reply' && reply.reply?.sessionId === turn.sessionId &&
            reply.reply?.personaId === handoff.matchId && reply.reply.turnId === turn.wire) {
            const applyReply = () => {
              if (active !== turn) return;
              try {
                const latest = director.view();
                if (!turnIsCurrent(turn, latest)) { endTurn(); return; }
                const acceptsReply = latest.canSpeak || (latest.timeRemaining === 0 && turn.mode === 'audio' && turn.ended);
                const accepted = acceptsReply && director.remote(turn.sequence, reply.reply, turn.transcript);
                if (accepted) conversation?.reply();
                if (accepted || !acceptsReply) {
                  ticket.next++;
                  endTurn(message, true, false);
                } else endTurn(messages.reply);
              } catch { endTurn(messages.reply); }
            };
            // Wait for the VAD attack so a syllable wins and a brief noise does not.
            if (turn.mode === 'initiative' && activity.loud && !muted)
              turn.deferredReply = applyReply;
            else applyReply();
          } else endTurn(messages.reply);
        } catch { endTurn(messages.reply); }
      };
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true });
        ws.addEventListener('close', () => reject(new Error(messages.network)), { once: true });
        ws.addEventListener('error', () => reject(new Error(messages.network)), { once: true });
      });
      if (active !== turn) return;
      packet(turn, 'date.context', { actions: turn.actions, ...(turn.world ? { world: turn.world } : {}) });
      if (turn.mode === 'initiative') {
        packet(turn, 'npc.initiate');
        turn.started = true;
        turn.sentEnd = true;
        clearTimeout(turn.timeout);
        turn.replyTimer = setTimeout(() => endTurn(messages.timeout), 45000);
        return;
      }
      packet(turn, 'audio.start', { format: { encoding: 'pcm_s16le', sampleRateHz: 16000, channels: 1 } });
      turn.started = true;
      clearTimeout(turn.timeout);
      flush(turn);
    } finally {
      turn.connecting = false;
    }
  }

  function keepRing(data, samples, dt) {
    ring.push({ data, samples });
    ringMs += dt * 1000;
    while (ringMs > VOICE_ACTIVITY_DEFAULTS.preRollMs + 60 && ring.length > 1) {
      const dropped = ring.shift();
      ringMs -= dropped.samples / 16;
    }
  }

  function canAutoStart() {
    if (!ready || muted || blocked || active || stopped || paused) return false;
    return !browserVoice && canListen(director.view(), observe?.());
  }

  function beginAuto() {
    const view = director.view();
    const observed = observe?.();
    const menu = Boolean(menuHeld || observed?.menu?.waiterNearby);
    // While the date is still answering, the mic only opens for the waiter.
    // The server must then score nothing unless it finds an order, or its
    // relationship state drifts from the reply this client discards.
    const orderOnly = menu && !view.canSpeak;
    const world = orderOnly && observed?.menu ? { ...observed, menu: { ...observed.menu, orderOnly: true } } : observed;
    const turn = { mode: 'audio', menu, orderOnly,
      sequence: view.session.turnSequence, actions: view.actions, reaction: view.reaction,
      world, abort: new AbortController(), frames: [], samples: 0,
      connecting: false, started: false, ended: false, sentEnd: false };
    active = turn;
    recording = !turn.ended;
    message = turn.menu ? 'Ouvindo o pedido…' : 'Ouvindo você…';
    conversation?.vadStart();
    turn.timeout = setTimeout(() => {
      if (active === turn && !turn.started) endTurn(messages.network);
    }, 20000);
    void connect(turn).catch(error => { if (active === turn) endTurn(error.message || messages.network); });
    return turn;
  }

  function onFrame(data) {
    if (!data || stopped || paused || muted || browserVoice) return;
    const samples = data.byteLength / 2;
    if (!samples) return;
    const frame = new Int16Array(data);
    let power = 0;
    for (const sample of frame) power += (sample / 32768) ** 2;
    const rms = Math.sqrt(power / frame.length);
    const dt = samples / 16000;
    const shown = Math.max(0, Math.min(1, (Math.log10(rms + .00001) + 3.2) / 2.2));
    level = Math.max(shown, level * Math.exp(-dt / .22));

    const initiative = active?.mode === 'initiative';
    const turnBusy = Boolean(active && !initiative && !(active.mode === 'audio' && !active.ended));
    const vadBlocked = blocked || turnBusy;
    if (muted || blocked || turnBusy) {
      ring = [];
      ringMs = 0;
    } else if (!active || initiative) keepRing(data, samples, dt);
    activity = vad.push(rms, dt, { muted, blocked: vadBlocked });

    if (activity.end === 'silence' || activity.end === 'max') {
      if (active?.mode === 'audio' && !active.ended) stop();
      return;
    }
    if (activity.start && initiative) endTurn();
    if (activity.start && canAutoStart()) {
      const turn = beginAuto();
      for (const entry of ring) {
        turn.frames.push(entry.data);
        turn.samples += entry.samples;
      }
      ring = [];
      ringMs = 0;
      flush(turn);
      return;
    }
    if (initiative && !activity.loud) active?.deferredReply?.();
    if (active?.mode === 'audio' && !active.ended) {
      active.frames.push(data);
      active.samples += samples;
      flush(active);
    }
  }

  async function closeCapture() {
    const old = capture;
    capture = null;
    recording = false;
    level = 0;
    activity = { speaking: false, end: null, start: false };
    vad.reset();
    ring = [];
    ringMs = 0;
    if (!old) return;
    old.stream.getTracks().forEach(track => track.stop());
    try {
      old.processor.port.onmessage = null;
      old.processor.disconnect();
      old.source?.disconnect();
      await old.context.close();
    } catch { /* already closed */ }
  }

  function resumeContext(context) {
    if (!context || context.state !== 'suspended' || resumingContext === context) return;
    resumingContext = context;
    void context.resume().catch(() => {}).finally(() => {
      if (resumingContext === context) resumingContext = null;
    });
  }

  function ensureCapture() {
    if (stopped || paused || inputSuspended || browserVoice || capture || captureStarting || captureFailed || !remoteReady) return;
    if (Date.now() - captureAttempt < 8000) return;
    captureAttempt = Date.now();
    captureStarting = true;
    const token = ++captureToken;
    void (async () => {
      let context, stream;
      try {
        context = new AudioContext();
        // A suspended context can wait for a browser gesture. Keep the
        // microphone permission and worklet setup independent of that promise.
        resumeContext(context);
        const request = navigator.mediaDevices.getUserMedia({ audio: {
          channelCount: 1, echoCancellation: true, noiseSuppression: true,
          autoGainControl: true
        } });
        // A permission prompt nobody answers (invisible inside an immersive
        // session) must not leave capture "starting" forever and the game
        // looking frozen. Give up after 20 s and release a late stream.
        let guard, timedOut = false;
        const timeout = new Promise((_, reject) => {
          guard = setTimeout(() => { timedOut = true; reject(new Error('microphone_timeout')); }, 20000);
        });
        request.then(late => {
          if (timedOut) late.getTracks().forEach(track => track.stop());
        }).catch(() => {});
        try {
          stream = await Promise.race([request, timeout]);
        } finally { clearTimeout(guard); }
        if (token !== captureToken) {
          stream.getTracks().forEach(track => track.stop());
          if (context.state !== 'closed') void context.close().catch(() => {});
          return;
        }
        await context.audioWorklet.addModule(workletURL);
        if (token !== captureToken) {
          stream.getTracks().forEach(track => track.stop());
          if (context.state !== 'closed') void context.close().catch(() => {});
          return;
        }
        const processor = new AudioWorkletNode(context, 'date-pcm', { channelCount: 1 });
        processor.port.onmessage = ({ data }) => onFrame(data);
        const mute = context.createGain();
        mute.gain.value = 0;
        const source = context.createMediaStreamSource(stream);
        source.connect(processor).connect(mute).connect(context.destination);
        capture = { context, stream, processor, source, mute };
        for (const track of stream.getTracks()) track.enabled = !muted && !paused;
        captureFailed = false;
        consented = true;
        lastError = '';
        message = muted ? 'Microfone mudo · faça o sinal de silêncio ou aperte o botão para ativar' :
          'Microfone ativo · fale quando quiser';
        stream.getTracks().forEach(track => track.addEventListener('ended', () => {
          if (capture?.stream === stream) {
            lastError = message = messages.device;
            void closeCapture();
          }
        }));
      } catch (error) {
        stream?.getTracks().forEach(track => track.stop());
        if (context && context.state !== 'closed') void context.close().catch(() => {});
        if (token !== captureToken) return;
        captureFailed = true;
        lastError = message = error?.name === 'NotAllowedError' || error?.name === 'SecurityError' ? messages.permission :
          stream ? messages.capture : messages.device;
      } finally {
        if (token === captureToken) captureStarting = false;
      }
    })();
  }

  function setMuted(value) {
    const next = Boolean(value);
    if (next === muted) return muted;
    muted = next;
    for (const track of capture?.stream.getTracks() ?? []) track.enabled = !muted && !paused;
    if (muted) {
      if (active && !active.ended && ['audio', 'browser'].includes(active.mode)) stop(true);
      activity = { speaking: false, end: null, start: false };
      level = 0;
      vad.reset();
      ring = [];
      ringMs = 0;
      active?.deferredReply?.();
      if (!active && !lastError) message = 'Microfone mudo';
    } else {
      vad.reset();
      ring = [];
      ringMs = 0;
      message = 'Microfone ativo · fale quando quiser';
    }
    return muted;
  }

  function toggleMute() { return setMuted(!muted); }

  function setPaused(value) {
    paused = value;
    for (const track of capture?.stream.getTracks() ?? []) track.enabled = !muted && !paused;
    if (!paused) return;
    if (active) endTurn('', !active.started);
    vad.reset();
    ring = [];
    ringMs = level = 0;
    activity = { speaking: false, end: null, start: false };
  }

  async function release() {
    stopped = true;
    captureToken++;
    endTurn('Microfone desligado.', false, false);
    await closeCapture();
  }

  function suspendInput() {
    if (stopped || inputSuspended) return;
    inputSuspended = true;
    captureToken++;
    captureStarting = false;
    if (active) endTurn('', !active.started);
    void closeCapture();
  }

  function resumeInput() {
    if (stopped || !inputSuspended && !captureFailed) return;
    inputSuspended = captureFailed = false;
    captureAttempt = -Infinity;
    ensureCapture();
  }

  function toggle() {
    if (inputSuspended) { resumeInput(); return; }
    if ((browserVoice || captureFailed) && Recognition) {
      if (muted) setMuted(false);
      else if (active) stop();
      else begin();
    } else if (captureFailed) resumeInput();
    else if (capture?.context.state === 'suspended' && !muted) resumeContext(capture.context);
    else if (capture || muted) toggleMute();
  }

  function begin() {
    const view = director.view();
    const world = observe?.();
    if (!ready || stopped || paused || inputSuspended || blocked || active || muted || !canListen(view, world)) return;
    if ((browserVoice || captureFailed) && Recognition) {
      const recognition = new Recognition();
      recognition.lang = 'pt-BR';
      recognition.continuous = false;
      const turn = { mode: 'browser', recognition, abort: new AbortController(),
        menu: menuHeld || world?.menu?.waiterNearby, sequence: view.session.turnSequence,
        actions: view.actions, reaction: view.reaction };
      active = turn;
      conversation?.turnSubmit();
      turn.timeout = setTimeout(() => { if (active === turn) endTurn(messages.timeout); }, 16000);
      recognition.onresult = event => {
        if (active !== turn) return;
        const said = event.results[0][0].transcript;
        transcript = said;
        const items = menuCatalog.venues[view.session.venueId] ?? [];
        const order = ordering && director.view().session.phase === 'dialogue' &&
          orderFromSpeech(said, items, { allowBareName: Boolean(turn.menu) });
        if (order && director.acceptOrder(turn.sequence, order.id, 'browser:' + ++browserTurn)) {
          endTurn('Pedido anotado · ' + order.name, true, false);
          return;
        }
        const latest = director.view();
        if (!turnIsCurrent(turn, latest)) { endTurn(); return; }
        const reply = latest.canSpeak && localSpokenReply(
          handoff.candy, handoff.matchId, latest.session.relationship, said, latest.memorable);
        if (reply) {
          director.remote(turn.sequence, reply, said);
          conversation?.reply();
        }
        endTurn('', true);
      };
      recognition.onerror = event => {
        if (active === turn) endTurn(event.error === 'not-allowed' ? messages.permission : messages.device);
      };
      recognition.onend = () => { if (active === turn) endTurn(messages.silence); };
      try {
        recognition.start();
        recording = true;
        message = 'Ouvindo…';
      } catch { endTurn(messages.device); }
      return;
    }
    if (!remoteReady) return;
    beginAuto();
  }

  function setMenuHeld(held, canOpen = true) {
    if (!ordering) return;
    menuHeld = Boolean(held);
    if (menuHeld) {
      if (active?.mode === 'initiative') endTurn();
      if (canOpen && (browserVoice || captureFailed)) begin();
      else if (canOpen) resumeMenu();
    }
  }

  function resumeMenu() {
    if (ordering && menuHeld && !active && !muted && ready && !captureFailed)
      message = 'Diga o nome do item para pedir.';
  }

  function initiate(force = false) {
    if (browserVoice || !ready || active || menuHeld || stopped || inputSuspended || blocked || paused ||
      (!muted && (activity.loud || activity.speaking)) ||
      (!force && observe?.()?.menu?.waiterNearby) ||
      !(force ? director.view().canSpeak : director.view().wantsInitiative)) return false;
    const view = director.view();
    const turn = { mode: 'initiative', sequence: view.session.turnSequence, actions: view.actions,
      reaction: view.reaction, world: observe?.(), abort: new AbortController(), frames: [], samples: 0,
      connecting: false, started: false, ended: false, sentEnd: false };
    active = turn;
    message = '';
    conversation?.turnSubmit();
    turn.timeout = setTimeout(() => { if (active === turn) endTurn(messages.network); }, 20000);
    void connect(turn).catch(() => { if (active === turn) endTurn(messages.network); });
    return true;
  }

  return {
    state: () => {
      const audioTurn = Boolean(active?.mode === 'audio' && !active.ended);
      return {
        ready, recording, consented, message, transcript, error: Boolean(message && message === lastError),
        level: muted ? 0 : Math.min(1, level),
        busy: Boolean(active), awaitingPlayerReply: Boolean(active?.mode === 'audio' && active.ended),
        speaking: Boolean(activity.speaking) || audioTurn,
        muted, listening: Boolean(capture), menuRecording: recording && Boolean(active?.menu),
        captureStarting, inputSuspended, needsActivation: capture?.context.state === 'suspended',
        manual: Boolean(Recognition && (browserVoice || captureFailed)),
        unavailable: !Recognition && (!remoteReady || captureFailed)
      };
    },
    tick(venueBlocked = false, npcSpeaking = false) {
      blocked = Boolean(venueBlocked);
      if (wasNpcSpeaking && !npcSpeaking) director.deferInitiative();
      wasNpcSpeaking = npcSpeaking;
      if (active && (!turnIsCurrent(active, director.view()) ||
        blocked && (recording || active.mode === 'initiative'))) endTurn();
      resumeContext(capture?.context);
      if (!stopped) ensureCapture();
    },
    setMenuHeld, resumeMenu, setPaused, setMuted, toggleMute, toggle, suspendInput, resumeInput,
    begin, stop, cancel, release, initiate,
    physical(actionId, mechanical) {
      if (active || paused) return null;
      return director.physical(actionId, mechanical);
    },
    choose(id) {
      if (!paused && director.choose(id)) {
        endTurn();
        return true;
      }
      return false;
    },
    openBeat(id) {
      return !paused && Boolean(director.openBeat?.(id));
    }
  };
}
