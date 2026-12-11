// Date-scoped conversation memory. Everything lives in this process only:
// one DateMemory per sessionId, never shared between dates and never written
// to disk. The LLM receives a compact rendering; the authoritative transcript
// and weighted event log stay here.
const TURN_RING_LIMIT = 96;
const PROMPT_TURN_LIMIT = 8;
const EVENT_LIMIT = 64;
const NOTABLE_LIMIT = 12;
const FACT_LIMIT = 10;
const CONTRADICTION_LIMIT = 6;
const TOPIC_LIMIT = 8;

// The park date lasts 420 s; keep the memory for a five-minute grace period
// after that so a reconnect or a slow ending does not lose the context.
export const DATE_MEMORY_TTL_MS = (420 + 5 * 60) * 1000;

export const EVENT_SOURCE_WEIGHTS = Object.freeze({
  player: 6,
  environment: 1,
  interruption: 5,
  embarrassing: 4,
  uncomfortable: 4
});

const IMPACT = /\b(?:impact|bater|pancada|jog(?:ou|ar)|arremess|empurr|hit|throw)\b/i;

export function eventWeight(source = 'environment', detail = '') {
  if (source === 'player') return IMPACT.test(detail) ? 10 : EVENT_SOURCE_WEIGHTS.player;
  return EVENT_SOURCE_WEIGHTS[source] ?? EVENT_SOURCE_WEIGHTS.environment;
}

function text(value, max = 160) {
  return String(value ?? '').trim().slice(0, max);
}

function unique(current, incoming, max) {
  return [...new Set([...current, ...(Array.isArray(incoming) ? incoming : [])]
    .map(value => text(value)).filter(Boolean))].slice(-max);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createDateMemory(sessionId, {
  openingLine = '', now = Date.now, ttlMs = DATE_MEMORY_TTL_MS, summarizeOlder = null
} = {}) {
  if (typeof sessionId !== 'string' || !sessionId) throw new Error('sessionId required');
  const startedAt = now();
  const state = {
    sessionId,
    turns: [],
    facts: [],
    contradictions: [],
    topics: [],
    events: [],
    notableMoments: [],
    summary: '',
    remembered: null,
    summaryOfOlder: '',
    startedAt,
    expiresAt: startedAt + ttlMs,
    ended: false
  };
  if (openingLine) state.turns.push({ player: '', npc: text(openingLine, 500), at: startedAt });

  // Expiry is anchored to creation: 420 s of date plus the five-minute grace,
  // not a sliding window that a chatty date could extend forever.
  function touch() { return state.expiresAt; }

  function addTurn({ id, player = '', npc = '', at = now() } = {}) {
    if (state.ended) return false;
    const turn = { player: text(player, 1000), npc: text(npc, 1000), at };
    if (Number.isInteger(id) && id >= 1) turn.id = id;
    state.turns.push(turn);
    if (state.turns.length > TURN_RING_LIMIT) state.turns.splice(0, state.turns.length - TURN_RING_LIMIT);
    touch(at);
    return true;
  }

  // The judge needs turn ids so evidence can be cited and then validated back
  // against the transcript. Render() keeps its {player,npc} shape for the
  // dialogue prompt; this is the judge-specific view.
  function transcript({ turns = TURN_RING_LIMIT } = {}) {
    return state.turns.slice(-turns).map(({ id, player, npc }) => ({ id, player, npc }));
  }

  function merge({ facts = [], contradictions = [], topics = [] } = {}) {
    state.facts = unique(state.facts, facts, FACT_LIMIT);
    state.contradictions = unique(state.contradictions, contradictions, CONTRADICTION_LIMIT);
    state.topics = unique(state.topics, topics, TOPIC_LIMIT);
    touch();
  }

  function setFacts(values) { state.facts = unique([], values, FACT_LIMIT); }
  function setSummary(value) { state.summary = text(value, 500); touch(); }
  function remember(value) {
    const moment = text(value);
    if (moment) state.remembered = moment;
    return state.remembered;
  }

  function recordEvent({ key, label, source = 'environment', weight, detail = '', at = now() } = {}) {
    if (state.ended) return null;
    const id = text(key || label, 120).toLowerCase();
    if (!id) return null;
    const points = Number.isFinite(weight) ? Math.max(0, weight) : eventWeight(source, detail || label || '');
    let entry = state.events.find(item => item.key === id);
    if (entry) {
      entry.count += 1;
      entry.weight += points;
      entry.lastAt = at;
    } else {
      entry = { key: id, label: text(label || key, 120), source, count: 1, weight: points, lastAt: at };
      state.events.push(entry);
      if (state.events.length > EVENT_LIMIT)
        state.events.splice(0, state.events.length - EVENT_LIMIT);
    }
    touch(at);
    return { ...entry };
  }

  function recordMoment({ type = 'notable', text: value, at = now() } = {}) {
    if (state.ended) return null;
    const entry = { type: text(type, 40), text: text(value), at };
    if (!entry.text) return null;
    state.notableMoments.push(entry);
    if (state.notableMoments.length > NOTABLE_LIMIT)
      state.notableMoments.splice(0, state.notableMoments.length - NOTABLE_LIMIT);
    touch(at);
    return { ...entry };
  }

  function topEvents(limit = 5) {
    return state.events.slice()
      .sort((left, right) => right.weight - left.weight || right.lastAt - left.lastAt)
      .slice(0, Math.max(0, limit))
      .map(item => ({
        ...item,
        text: item.count > 1 ? `${item.label} ×${item.count}` : item.label
      }));
  }

  function render({ turns = PROMPT_TURN_LIMIT, events = 5 } = {}) {
    const history = state.turns.slice(-turns).map(({ player, npc }) => ({ player, npc }));
    let older = state.summaryOfOlder;
    const hidden = state.turns.length - history.length;
    if (hidden > 0 && !older && typeof summarizeOlder === 'function') {
      // Placeholder hook: a later task can replace this with an LLM judge.
      // Until then the hook is a no-op unless the caller supplies one.
      const generated = summarizeOlder(state.turns.slice(0, -turns), { sessionId });
      if (generated) {
        older = text(generated, 500);
        state.summaryOfOlder = older;
      }
    }
    const weighted = topEvents(events);
    const eventSummary = [state.summary, ...weighted.map(item => item.text)]
      .filter(Boolean).join(' · ');
    return {
      sessionId: state.sessionId,
      history,
      memory: {
        facts: [...state.facts],
        contradictions: [...state.contradictions],
        topics: [...state.topics]
      },
      eventSummary,
      events: weighted,
      notableMoments: state.notableMoments.map(item => ({ ...item })),
      summary: state.summary,
      summaryOfOlder: older
    };
  }

  function snapshot() { return clone(state); }

  function restore(saved) {
    if (!saved || saved.sessionId !== state.sessionId) return false;
    Object.assign(state, clone(saved));
    return true;
  }

  function expire() {
    if (state.ended) return false;
    state.ended = true;
    state.turns.length = 0;
    state.facts.length = 0;
    state.contradictions.length = 0;
    state.topics.length = 0;
    state.events.length = 0;
    state.notableMoments.length = 0;
    state.summary = '';
    state.remembered = null;
    state.summaryOfOlder = '';
    return true;
  }

  return {
    get sessionId() { return state.sessionId; },
    get facts() { return [...state.facts]; },
    get contradictions() { return [...state.contradictions]; },
    get topics() { return [...state.topics]; },
    get summary() { return state.summary; },
    get remembered() { return state.remembered; },
    get notableMoments() { return state.notableMoments.map(item => ({ ...item })); },
    get events() { return state.events.map(item => ({ ...item })); },
    get expiresAt() { return state.expiresAt; },
    get ended() { return state.ended; },
    get turnCount() { return state.turns.length; },
    addTurn, merge, setFacts, setSummary, remember, recordEvent, recordMoment,
    transcript, topEvents, render, snapshot, restore, expire, touch,
    isExpired(at = now()) { return state.ended || at >= state.expiresAt; }
  };
}

export function createDateMemoryStore({ ttlMs = DATE_MEMORY_TTL_MS, now = Date.now, scheduleTimers = true } = {}) {
  const memories = new Map();
  const timers = new Map();

  function clearTimer(sessionId) {
    const timer = timers.get(sessionId);
    if (timer) clearTimeout(timer);
    timers.delete(sessionId);
  }

  function arm(memory) {
    clearTimer(memory.sessionId);
    if (!scheduleTimers) return;
    const delay = Math.max(0, memory.expiresAt - now());
    const timer = setTimeout(() => {
      const current = memories.get(memory.sessionId);
      if (current !== memory) return;
      if (memory.isExpired(now())) release(memory.sessionId);
      else arm(memory);
    }, delay);
    timer.unref?.();
    timers.set(memory.sessionId, timer);
  }

  function open(sessionId, options = {}) {
    release(sessionId);
    const memory = createDateMemory(sessionId, { ...options, now, ttlMs: options.ttlMs ?? ttlMs });
    memories.set(sessionId, memory);
    arm(memory);
    return memory;
  }

  function get(sessionId) {
    const memory = memories.get(sessionId);
    if (!memory) return null;
    if (memory.isExpired(now())) { release(sessionId); return null; }
    return memory;
  }

  function release(sessionId) {
    const memory = memories.get(sessionId);
    clearTimer(sessionId);
    memories.delete(sessionId);
    memory?.expire();
    return Boolean(memory);
  }

  function sweep() {
    for (const [sessionId, memory] of memories)
      if (memory.isExpired(now())) release(sessionId);
    return memories.size;
  }

  function close() {
    for (const sessionId of [...memories.keys()]) release(sessionId);
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  }

  return { open, get, release, sweep, close, size: () => memories.size };
}
