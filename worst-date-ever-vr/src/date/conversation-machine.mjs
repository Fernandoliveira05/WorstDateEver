/**
 * Explicit conversation state machine for the park date.
 *
 * Owns a single source of truth for who has the conversational floor, replacing
 * the scattered flags (`director canSpeak/reflecting/wantsInitiative`,
 * `voice busy/awaitingPlayerReply`, npc speech playback) that used to be
 * re-derived every frame in venue.js. The states:
 *
 *   idle            nobody is talking; the date waits. Spontaneous topics and
 *                   idle gestures may only fire from here.
 *   playerSpeaking  the player is talking into the microphone (VAD + recording).
 *   npcThinking     the player's turn is submitted and the reply is pending
 *                   (transcription, order, initiative or the LLM).
 *   npcSpeaking     the date's reply audio is playing.
 *   reflecting      the reply just finished and the director holds the floor
 *                   (`time < conversationReadyAt`); the player must wait.
 *   spontaneous     a spontaneous idle gesture/topic beat is running.
 *
 * It is fed by discrete events from voice.js (VAD start, turn submission, reply,
 * turn end) and by per-frame guard syncs from venue.js (speech start/end, the
 * director's reflecting flag, dialogue/seat state, and minigame/menu "blocked").
 *
 * Deterministic and testable: the clock is injected (`now`), the machine itself
 * never calls Math.random, and the caller supplies the spontaneous schedule
 * (`spontaneousGap`) and the actual topic/gesture pick (venue.js asks the
 * ActionController after `requestSpontaneous` returns true).
 *
 * The machine never models barge-in: an NPC reply or `speechStart` is refused
 * while the player is speaking, and a turn can never be submitted over the
 * date's own speech.
 */

export const CONVERSATION_STATES = Object.freeze([
  'idle', 'playerSpeaking', 'npcThinking', 'npcSpeaking', 'reflecting', 'spontaneous'
]);

const defaultNow = () => {
  const t = globalThis.performance?.now?.();
  return Number.isFinite(t) ? t / 1000 : Date.now() / 1000;
};

export function createConversationMachine({
  now = defaultNow,
  // How long a submitted turn may stay in npcThinking before the machine
  // recovers on its own (s). Matches voice.js's 70 s reply timer; the voice
  // `turnEnd` event normally leaves the state long before this fires.
  thinkingTimeout = 70,
  // Seconds until the next spontaneous beat, supplied by the caller so the
  // machine carries no randomness: `nowSeconds => seconds`.
  spontaneousGap = () => 7,
  // A spontaneous beat occupies the state this long at most (s); the action
  // controller still draws the real gesture for its own duration.
  spontaneousDuration = 6
} = {}) {
  let state = 'idle';
  let inDialogue = false;   // seated and in the dialogue phase
  let blocked = false;      // a minigame / menu / other modal is open
  let reflecting = false;   // the director is holding the floor
  let thinkingAt = null;    // clock time npcThinking began
  let spontaneousUntil = 0;
  let nextSpontaneousAt = 0;

  const enter = next => { state = next; };

  const cancelSpontaneous = () => { if (state === 'spontaneous') enter('idle'); };

  const leaveThinking = () => {
    thinkingAt = null;
    if (state === 'npcThinking' || state === 'playerSpeaking')
      enter(reflecting ? 'reflecting' : 'idle');
  };

  /** The player began talking (VAD opened the mic). */
  function vadStart() {
    cancelSpontaneous();
    thinkingAt = null;
    enter('playerSpeaking');
  }

  /** A turn was submitted (audio sent, initiative fired, or browser recognition started). */
  function turnSubmit() {
    if (state === 'npcSpeaking' || state === 'npcThinking') return;
    cancelSpontaneous();
    thinkingAt = now();
    enter('npcThinking');
  }

  /** The date's reply arrived and was applied; its speech is about to play. */
  function reply() {
    if (state !== 'npcThinking') return;
    cancelSpontaneous();
    thinkingAt = null;
    enter('npcSpeaking');
  }

  /** The date's reply audio actually started. */
  function speechStart() {
    if (state === 'playerSpeaking') return; // never speak over the player
    enter('npcSpeaking');
  }

  /** The date's reply audio finished. */
  function speechEnd() {
    if (state !== 'npcSpeaking') return;
    enter(reflecting ? 'reflecting' : 'idle');
  }

  /** A turn finished without a date reply (order, error, cancel, silence, timeout). */
  function turnEnd() {
    leaveThinking();
  }

  /** Sync the director's reflecting flag; also gates and cancels spontaneous. */
  function reflect(value) {
    reflecting = Boolean(value);
    if (reflecting) cancelSpontaneous();
    else if (state === 'reflecting') enter('idle');
  }

  /** Sync whether a minigame / menu / other modal is open; cancels spontaneous. */
  function block(value) {
    blocked = Boolean(value);
    if (blocked) cancelSpontaneous();
  }

  /** Sync whether the date is seated in the dialogue phase. Leaving it resets. */
  function dialogue(value) {
    const next = Boolean(value);
    if (next === inDialogue) return;
    inDialogue = next;
    if (!inDialogue) {
      reflecting = false;
      blocked = false;
      thinkingAt = null;
      spontaneousUntil = 0;
      nextSpontaneousAt = 0;
      enter('idle');
    }
  }

  /** Advance the injected clock: recovers a stuck npcThinking, ends a spontaneous beat. */
  function tick() {
    const t = now();
    if (state === 'npcThinking' && thinkingAt !== null && t - thinkingAt >= thinkingTimeout)
      leaveThinking();
    if (state === 'spontaneous' && t >= spontaneousUntil) enter('idle');
  }

  /**
   * Ask whether a spontaneous topic/gesture may fire now. Only from idle, only
   * while seated in dialogue, only with no minigame/menu open and no reflecting hold,
   * and only once the injected schedule is due. Returns true when it fires (the
   * caller then picks the actual action); otherwise false.
   */
  function requestSpontaneous() {
    tick();
    if (state !== 'idle' || !inDialogue || blocked || reflecting) return false;
    const t = now();
    if (t < nextSpontaneousAt) return false;
    nextSpontaneousAt = t + Math.max(0, spontaneousGap(t));
    spontaneousUntil = t + Math.max(0, spontaneousDuration);
    enter('spontaneous');
    return true;
  }

  /** End a spontaneous beat early (its gesture finished or was cleared). */
  function finishSpontaneous() {
    if (state === 'spontaneous') enter('idle');
  }

  /** Hard reset to idle and clear every guard. */
  function reset() {
    state = 'idle';
    inDialogue = false;
    blocked = false;
    reflecting = false;
    thinkingAt = null;
    spontaneousUntil = 0;
    nextSpontaneousAt = 0;
  }

  return {
    get state() { return state; },
    vadStart, turnSubmit, reply, speechStart, speechEnd, turnEnd,
    reflect, block, dialogue, tick, requestSpontaneous, finishSpontaneous, reset
  };
}
