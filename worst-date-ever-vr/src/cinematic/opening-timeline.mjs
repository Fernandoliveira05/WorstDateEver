// Central opening timeline (pure data + helpers). Every timed state has a
// configurable duration; cues are fired by the controller when the local clock
// of their state crosses `at` (seconds from the state's start).
//
// Cue kinds:
//   narration  { id, scene, text }       — slot only, audio/subtitles not wired yet
//   phone      { action }                — screen / ring / vibration changes
//   sound      { id }                    — one-shot or bed start/stop
//   camera     { id }                    — named camera beats for shot handlers
//
// Times follow the approved script ("Roteiro de abertura — Um dia ensolarado").

import { OPENING_STATES, S, TIMED_STATES } from './opening-states.mjs';

export const OPENING_TIMELINE = Object.freeze({
  version: 1,
  durations: Object.freeze({
    CITY_ESTABLISHING: 2.0,   // 00:00–00:02 black fades in, city bed rises
    BIRD_FOLLOW: 4.0,         // 00:02–00:06 Cena 01 behind the bird
    BIRD_POV_TRANSITION: 8.0, // 00:06–00:14 Cena 02 move to the bird's head
    CITY_DESCENT: 9.0,        // 00:14–00:23 Cena 03 low flight, cars below
    HOUSE_APPROACH: 4.0,      // 00:23–00:27 Cena 04 three-quarter reveal
    BRAKING: 2.0,             // 00:27–00:29 wings spread, legs out
    WINDOW_LANDING: 6.0,      // 00:29–00:35 Cena 05 contact + grip + settle
    LOOKING_INSIDE: 5.0,      // 00:35–00:40 Cena 06
    WINDOW_ENTRY: 7.0,        // 00:40–00:47 Cena 07 through the window
    BED_REVEAL: 8.0,          // 00:47–00:55 Cena 08 the sleeper
    PHONE_FOCUS: 13.0,        // 00:55–01:08 Cena 09 toward the bedside table
    FIRST_PHONE_RING: 5.2,    // 01:08–01:13 Cena 10 ring, stop, menu appears
    START_PRESSED: .55,       // button feedback before the second ring
    WAKE_UP: 5.5              // Cena 13 eyelids + stabilise
  }),
  /** Minimum time the second ring keeps the phone in the foreground. */
  secondRingHold: 2.6,
  cues: Object.freeze([
    // --- narration slots (Portuguese, by scene). Not voiced yet. -------------
    { state: S.CITY_ESTABLISHING, at: 1.0, kind: 'narration', id: 'n01', scene: 1, text: 'Mais um dia ensolarado na cidade.' },
    { state: S.BIRD_POV_TRANSITION, at: .4, kind: 'narration', id: 'n02a', scene: 2, text: 'Um pássaro cruza os telhados. Sem pressa, sem compromissos...' },
    { state: S.BIRD_POV_TRANSITION, at: 5.0, kind: 'narration', id: 'n02b', scene: 2, text: 'Aparentemente, uma vida bastante invejável.' },
    { state: S.CITY_DESCENT, at: .3, kind: 'narration', id: 'n03a', scene: 3, text: 'Ele conhece bem o caminho. Ou pelo menos parece conhecer.' },
    { state: S.CITY_DESCENT, at: 3.6, kind: 'narration', id: 'n03b', scene: 3, text: 'Desce um pouco... mais um pouco...' },
    { state: S.CITY_DESCENT, at: 6.0, kind: 'narration', id: 'n03c', scene: 3, text: 'Enquanto lá embaixo a cidade continua sua rotina.' },
    { state: S.HOUSE_APPROACH, at: .2, kind: 'narration', id: 'n04a', scene: 4, text: 'Mas eis que nosso pequeno viajante encontra algo interessante.' },
    { state: S.HOUSE_APPROACH, at: 2.8, kind: 'narration', id: 'n04b', scene: 4, text: 'Uma janela aberta.' },
    { state: S.BRAKING, at: .2, kind: 'narration', id: 'n04c', scene: 4, text: 'Curioso. Tantas possibilidades lá fora, e ainda assim ele escolheu olhar para dentro.' },
    { state: S.WINDOW_LANDING, at: .5, kind: 'narration', id: 'n05a', scene: 5, text: 'Uma pequena manobra de frenagem. As asas se abrem, as patas se esticam...' },
    { state: S.WINDOW_LANDING, at: 4.0, kind: 'narration', id: 'n05b', scene: 5, text: 'E pronto. Um pouso bastante aceitável.' },
    { state: S.LOOKING_INSIDE, at: .3, kind: 'narration', id: 'n06a', scene: 6, text: 'Agora, uma olhada para dentro.' },
    { state: S.LOOKING_INSIDE, at: 1.9, kind: 'narration', id: 'n06b', scene: 6, text: 'E o que temos aqui?' },
    { state: S.LOOKING_INSIDE, at: 3.2, kind: 'narration', id: 'n06c', scene: 6, text: 'Parece que alguém ainda não começou o próprio dia.' },
    { state: S.WINDOW_ENTRY, at: .3, kind: 'narration', id: 'n07a', scene: 7, text: 'E assim, nosso visitante decide entrar.' },
    { state: S.WINDOW_ENTRY, at: 2.6, kind: 'narration', id: 'n07b', scene: 7, text: 'Sem ser convidado, naturalmente.' },
    { state: S.WINDOW_ENTRY, at: 4.4, kind: 'narration', id: 'n07c', scene: 7, text: 'Mas não parece que alguém aqui esteja em condições de reclamar.' },
    { state: S.BED_REVEAL, at: .6, kind: 'narration', id: 'n08a', scene: 8, text: 'Os raios de sol entram pela janela.' },
    { state: S.BED_REVEAL, at: 3.0, kind: 'narration', id: 'n08b', scene: 8, text: 'E você ainda está na cama.' },
    { state: S.BED_REVEAL, at: 5.2, kind: 'narration', id: 'n08c', scene: 8, text: 'Não se cansa de ficar deitado?' },
    { state: S.PHONE_FOCUS, at: .3, kind: 'narration', id: 'n09a', scene: 9, text: 'Fala a verdade... faz tempo que falta alguém para dividir as pequenas coisas.' },
    { state: S.PHONE_FOCUS, at: 3.2, kind: 'narration', id: 'n09b', scene: 9, text: 'Uma conversa, uma risada, alguém para reclamar do calor.' },
    { state: S.PHONE_FOCUS, at: 5.6, kind: 'narration', id: 'n09c', scene: 9, text: 'Por isso fica aí nessa cama o dia inteiro, né?' },
    { state: S.PHONE_FOCUS, at: 7.4, kind: 'narration', id: 'n09d', scene: 9, text: 'Esperando que alguma coisa aconteça.' },
    { state: S.PHONE_FOCUS, at: 9.0, kind: 'narration', id: 'n09e', scene: 9, text: 'Uma estratégia interessante. Não exatamente eficiente, mas interessante.' },
    { state: S.PHONE_FOCUS, at: 11.4, kind: 'narration', id: 'n09f', scene: 9, text: 'Vamos lá. Pegue o celular. Crie coragem.' },
    { state: S.FIRST_PHONE_RING, at: 0, kind: 'narration', id: 'n10', scene: 10, text: 'O celular tocou.' },
    { state: S.MAIN_MENU_IDLE, at: 1.2, kind: 'narration', id: 'n11a', scene: 11, text: 'Bem... a oportunidade está aí.' },
    { state: S.MAIN_MENU_IDLE, at: 3.4, kind: 'narration', id: 'n11b', scene: 11, text: 'Resta saber se você vai fazer alguma coisa a respeito.' },
    { state: S.SECOND_PHONE_RING, at: .5, kind: 'narration', id: 'n12a', scene: 12, text: 'Ah. Muito bem. Parece que alguém finalmente tomou uma decisão.' },
    { state: S.SECOND_PHONE_RING, at: 2.4, kind: 'narration', id: 'n12b', scene: 12, text: 'Agora, se não se importar... talvez seja uma boa ideia acordar.' },
    { state: S.FIRST_PERSON_GAMEPLAY, at: .6, kind: 'narration', id: 'n13', scene: 13, text: 'Bom dia. Agora podemos começar.' },

    // --- sound beds ----------------------------------------------------------
    { state: S.CITY_ESTABLISHING, at: 0, kind: 'sound', id: 'city-bed-in' },
    { state: S.WINDOW_ENTRY, at: 2.0, kind: 'sound', id: 'room-bed-in' },
    { state: S.WINDOW_ENTRY, at: 3.5, kind: 'sound', id: 'city-bed-out' },

    // --- phone ---------------------------------------------------------------
    // First ring: lights up, soft buzz + short tone, stops, dark beat, menu.
    { state: S.FIRST_PHONE_RING, at: .55, kind: 'phone', action: 'screen:activation' },
    { state: S.FIRST_PHONE_RING, at: .55, kind: 'phone', action: 'ring:first' },
    { state: S.FIRST_PHONE_RING, at: 3.35, kind: 'phone', action: 'ring:stop' },
    { state: S.FIRST_PHONE_RING, at: 3.9, kind: 'phone', action: 'screen:dark' },
    { state: S.FIRST_PHONE_RING, at: 4.55, kind: 'phone', action: 'screen:menu' },
    // Second ring starts the moment the press feedback ends.
    { state: S.START_PRESSED, at: 0, kind: 'phone', action: 'screen:pressed' },
    { state: S.SECOND_PHONE_RING, at: 0, kind: 'phone', action: 'screen:incoming' },
    { state: S.SECOND_PHONE_RING, at: 0, kind: 'phone', action: 'ring:second' },

    // --- camera beats (shot handlers may listen) ------------------------------
    { state: S.WINDOW_ENTRY, at: 1.4, kind: 'camera', id: 'cross-window' },
    { state: S.WAKE_UP, at: 0, kind: 'camera', id: 'eyes-close' }
  ])
});

/** Merges a partial config over the defaults (durations are per-key). */
export function resolveTimeline(overrides = {}) {
  const base = OPENING_TIMELINE;
  const durations = { ...base.durations, ...(overrides.durations ?? {}) };
  for (const [state, value] of Object.entries(durations)) {
    if (!TIMED_STATES.includes(state)) throw new Error(`Timeline: ${state} is not a timed state`);
    if (!(Number.isFinite(value) && value >= 0)) throw new Error(`Timeline: invalid duration for ${state}`);
  }
  const cues = overrides.cues ?? base.cues;
  for (const cue of cues) {
    if (!OPENING_STATES.includes(cue.state)) throw new Error(`Timeline: unknown cue state ${cue.state}`);
    if (!(Number.isFinite(cue.at) && cue.at >= 0)) throw new Error(`Timeline: bad cue time ${cue.id ?? cue.action}`);
  }
  return Object.freeze({
    ...base, ...overrides,
    durations: Object.freeze(durations),
    cues: Object.freeze([...cues].sort((a, b) => a.at - b.at))
  });
}

export function durationOf(timeline, state) {
  return TIMED_STATES.includes(state) ? timeline.durations[state] ?? 0 : Infinity;
}

/** Cues of `state` whose time lies in (from, to]; `from < 0` includes at = 0. */
export function cuesBetween(timeline, state, from, to) {
  return timeline.cues.filter(cue => cue.state === state && cue.at > from && cue.at <= to);
}

/** Absolute start time of each timed pre-menu state, for docs and QA. */
export function scheduleOf(timeline) {
  let t = 0;
  const rows = [];
  for (const state of OPENING_STATES) {
    if (state === S.INITIALIZING) continue;
    if (state === S.MAIN_MENU_IDLE) { rows.push({ state, start: t, end: null }); break; }
    const duration = durationOf(timeline, state);
    rows.push({ state, start: t, end: t + duration });
    t += duration;
  }
  return rows;
}

/** Narration lines in order — the slot list the voice-over will fill. */
export function narrationSlots(timeline) {
  const order = state => OPENING_STATES.indexOf(state);
  return timeline.cues.filter(cue => cue.kind === 'narration')
    .sort((a, b) => order(a.state) - order(b.state) || a.at - b.at)
    .map(({ id, scene, state, at, text }) => ({ id, scene, state, at, text }));
}

/** Local progress 0..1 of a timed state. */
export function progress(timeline, state, clock) {
  const duration = durationOf(timeline, state);
  if (!Number.isFinite(duration) || duration <= 0) return 1;
  return Math.min(1, Math.max(0, clock / duration));
}
