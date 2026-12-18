// Shared reference behavior for feature 002 (does NOT render the VR scene).
// Unity implements the same transitions using the JSON contracts and test fixtures.
import { candyById } from '../candies.mjs';
import { eligibleProfiles } from '../profiles.mjs';
import { createObjectiveState } from './objectives.mjs';

const VENUES = Object.freeze({caio:'cafe', rafa:'sushi', bia:'bistro', luiza:'bar'});
const SUPPORTED_SUBSTANCES = new Set(['none', 'weed', 'lsd', 'alcohol']);
export const REQUIRED_INTEREST = 70;
export const MIN_PATIENCE = 25;
export const MIN_COMFORT = 40;
export const INITIAL_RELATIONSHIP = Object.freeze({ interest: 42, awkwardness: 24, patience: 58, safety: 65 });
const NO_SPEECH_IMPACT = Object.freeze({ interest: 0, awkwardness: 0, patience: 0, safety: 0 });
export const PLAYER_ASSESSMENT_MINIMUMS = Object.freeze({
  respect: -2, politeness: -2, empathy: -2, compatibility: -2, hostility: 0, awkwardness: 0, repetition: 0
});

export function validateSceneHandoff(state) {
  return Boolean(state && state.schemaVersion === 1 && state.phase === 'exit' &&
    ['male','female'].includes(state.avatarGender) &&
    ['men','women','all'].includes(state.preference) &&
    Object.hasOwn(VENUES, state.matchId) && SUPPORTED_SUBSTANCES.has(state.substance) &&
    (state.profileIndex === undefined || (Number.isInteger(state.profileIndex) && state.profileIndex >= 0)) &&
    (state.candy == null || candyById(state.candy)) &&
    eligibleProfiles(state.preference).some(p => p.id === state.matchId));
}

export function createDateSession(handoff, sessionId, eventSeed = 1) {
  if (!validateSceneHandoff(handoff)) throw new Error('Invalid bedroom-to-date handoff');
  if (typeof sessionId !== 'string' || !sessionId) throw new Error('sessionId required');
  if (!Number.isInteger(eventSeed)) throw new Error('eventSeed must be integer');
  return {
    schemaVersion: 1, sessionId, matchId: handoff.matchId, venueId: VENUES[handoff.matchId],
    ...(handoff.candy ? { candy: handoff.candy } : {}),
    phase: 'waiting', arrivalState: 'not_started', eventSeed,
    turnSequence: 0, activeEventId: null, completedEventIds: [],
    relationship: { ...INITIAL_RELATIONSHIP }, objectives: createObjectiveState(eventSeed, handoff.matchId)
  };
}

const TRANSITIONS = Object.freeze({
  waiting:{DATE_ENTERS:['arriving','approaching']},
  arriving:{DATE_REACHES_TABLE:['greeting','greeting']},
  greeting:{DATE_STARTS_SITTING:['seating','sitting']},
  seating:{DATE_SEATED:['dialogue','seated']},
  dialogue:{DATE_FINISHES:['ending','seated']},
  ending:{END_COMPLETE:['completed','seated']}
});

export function advanceDatePhase(session, action) {
  const step = TRANSITIONS[session.phase]?.[action];
  if (!step) return session;
  return {...session, phase:step[0], arrivalState:step[1]};
}

export function applyApprovedDelta(session, delta = {}) {
  const result = {...session.relationship};
  for (const key of Object.keys(result)) {
    const raw = delta[key] ?? 0;
    if (!Number.isInteger(raw) || raw < -10 || raw > 10) throw new Error(`Invalid relationship delta: ${key}`);
    result[key] = Math.max(0, Math.min(100, result[key] + raw));
  }
  return {...session,relationship:result};
}

export function normalizePlayerSpeech(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Compare normalized word counts so punctuation, accents, small additions and
// word order do not turn the same line into a fresh source of rapport.
export function repeatsPlayerSpeech(line, previousLines) {
  const words = line.split(' ');
  const wordCounts = new Map();
  for (const word of words) wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1);
  for (const previous of previousLines) {
    if (previous === line) return true;
    const other = previous.split(' ');
    if (Math.min(words.length, other.length) < 3 ||
        Math.min(words.length, other.length) / Math.max(words.length, other.length) < .75) continue;
    const available = new Map(wordCounts);
    let overlap = 0;
    for (const word of other) {
      const left = available.get(word) ?? 0;
      if (!left) continue;
      available.set(word, left - 1);
      overlap++;
    }
    if (overlap / Math.max(words.length, other.length) >= .75) return true;
  }
  return false;
}

export function authoredConversationDelta(choices, choice, history, turnCount) {
  const priorTurns = history.filter(({ eventId, choiceId }) =>
    !eventId && choices.some(option => option.id === choiceId)).length;
  const [interest, awkwardness, patience, safety] = choice.delta;
  if (priorTurns >= turnCount && interest > 0) return NO_SPEECH_IMPACT;
  return { interest, awkwardness, patience, safety };
}

export function speechRelationshipDelta(assessment, { playerSaid, initiative = false,
  repeated = false, resolvedEvent = false } = {}) {
  if (initiative || !normalizePlayerSpeech(playerSaid) ||
      !Object.entries(PLAYER_ASSESSMENT_MINIMUMS).every(([key, min]) =>
        Number.isInteger(assessment?.[key]) && assessment[key] >= min && assessment[key] <= 2))
    return NO_SPEECH_IMPACT;

  const { respect, politeness, empathy, compatibility, hostility, awkwardness, repetition } = assessment;
  // Positive signals cannot cancel out a threat or an insult in the same line.
  if (hostility > 0) {
    return { interest: -8 - hostility, awkwardness: 2 + 3 * hostility,
      patience: -6 - 2 * hostility, safety: -4 - 3 * hostility };
  }
  if (respect < 0 || politeness < 0 || empathy < 0) {
    const severity = Math.max(-respect, -politeness, -empathy);
    const harm = severity === 2 ? 8 : 4;
    return { interest: -harm, awkwardness: severity === 2 ? 6 : 2,
      patience: -harm, safety: -3 * Math.max(0, -respect, -empathy) };
  }
  if (awkwardness > 0) {
    return { interest: awkwardness === 2 ? -4 : -1, awkwardness: awkwardness === 2 ? 5 : 2,
      patience: 0, safety: 0 };
  }

  // The authored choice already scores the event action. Familiar courtesies
  // and basic civility also need no stat change.
  if (resolvedEvent) return NO_SPEECH_IMPACT;
  const connection = 2 * compatibility + empathy;
  if (connection < 0) return { ...NO_SPEECH_IMPACT,
    interest: connection <= -4 ? -5 : -Math.ceil(-connection / 2) };
  if (connection === 0 || repeated || repetition === 2) return NO_SPEECH_IMPACT;
  const scale = repetition === 1 ? .5 : 1;
  const strong = connection >= 4;
  return { interest: Math.floor((strong ? 2 * connection - 2 : connection) * scale),
    awkwardness: 0 - Math.floor((strong ? connection - 1 : Math.min(2, connection)) * scale),
    patience: Math.floor(Math.max(respect, politeness) * (strong ? 2 : 1) * scale),
    safety: Math.floor(empathy * (strong ? 2 : 1) * scale) };
}

export const venueForMatch = matchId => VENUES[matchId] ?? null;
