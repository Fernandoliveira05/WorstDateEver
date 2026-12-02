// Shared reference behavior for feature 002 (does NOT render the VR scene).
// Unity implements the same transitions using the JSON contracts and test fixtures.
import { candyById } from '../candies.mjs';
import { eligibleProfiles } from '../profiles.mjs';

const VENUES = Object.freeze({caio:'cafe', rafa:'sushi', bia:'bistro', luiza:'bar'});
const SUPPORTED_SUBSTANCES = new Set(['none', 'weed', 'lsd', 'alcohol']);
export const INITIAL_RELATIONSHIP = Object.freeze({ interest: 42, awkwardness: 24, patience: 58, safety: 65 });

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
    relationship: { ...INITIAL_RELATIONSHIP }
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

export function choiceRelationshipDelta(choice, priorActions) {
  const repeats = priorActions.filter(action => !action.eventId && action.choiceId === choice.id).length;
  return Object.fromEntries(Object.keys(INITIAL_RELATIONSHIP).map((key, i) => {
    const amount = choice.delta[i];
    const favorable = key === 'awkwardness' ? amount < 0 : amount > 0;
    return [key, favorable ? (repeats >= 4 ? 0 : Math.sign(amount) * Math.ceil(Math.abs(amount) / 2)) : amount];
  }));
}

export function evaluateReplyTone({ text = '', intent = 'smalltalk', emotion = 'neutral' } = {}) {
  const line = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (intent === 'end_date' || intent === 'boundary' ||
    /\b(?:nao gostei|pare com isso|chega|vou embora|nao quero continuar|me incomoda|me desrespeitou|foi rude|nao foi legal)\b/.test(line))
    return 'negative';
  if (/\b(?:gostei|adorei|que bom|me conta mais|quero saber mais|isso e legal|engracad[oa]|divertid[oa])\b/.test(line))
    return 'positive';
  if (/\b(?:constrangid[oa]|sem graca|estranh[oa]|desconfortavel)\b/.test(line)) return 'uneasy';
  if (emotion === 'annoyed') return 'negative';
  if (emotion === 'warm' || emotion === 'curious') return 'positive';
  if (emotion === 'awkward' || emotion === 'embarrassed') return 'uneasy';
  return 'neutral';
}

// Catch standalone compliments even if a provider interprets a polite reply as chemistry.
export function exchangeKind(text, assessment) {
  const line = String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
  const praise = /^(?:(?:nossa|uau|que|como|voce|vc|ce|tu|e|eh|ta|esta|tao|super|muito|bem|uma?|pessoa|eu|te|acho|seu|seus|sua|sorriso|olhos)\s+)*(?:gat[ao]|lind[ao]s?|bonit[ao]s?|maravilhos[ao]|perfeit[ao]|incrivel|especial|charmos[ao]|fof[ao]|legal|atraente|inteligente|interessante|simpatic[ao])(?:\s+(?:demais|mesmo))?$/;
  if (praise.test(line.replace(/[,.!?]+/g, ' ').replace(/\s+/g, ' ').trim()) ||
    /^(?:gostei de voce|amei seu sorriso)[.! ]*$/.test(line)) return 'compliment';
  return ['compliment', 'personal'].includes(assessment) ? assessment : 'routine';
}

export function speechRelationshipDelta(relationship, proposed = {}, context = {}) {
  const delta = { interest: 0, awkwardness: 0, patience: 0, safety: 0 };
  if (context.initiative) return delta;
  for (const key of Object.keys(delta)) {
    if (Number.isInteger(proposed?.[key])) delta[key] = Math.max(-3, Math.min(3, proposed[key]));
  }
  const tone = evaluateReplyTone(context);
  if (context.intent === 'end_date' || context.intent === 'boundary') {
    delta.interest = Math.min(0, delta.interest);
    delta.patience = Math.min(-2, delta.patience);
    delta.safety = Math.min(-2, delta.safety);
  } else if (tone === 'negative') {
    delta.interest = Math.min(0, delta.interest);
    delta.patience = Math.min(-1, delta.patience);
  }
  if (context.exchange === 'compliment') {
    // One small opening, even across paraphrases or a reconnected voice session.
    const room = Math.max(0, INITIAL_RELATIONSHIP.interest + 2 - relationship.interest);
    delta.interest = Math.min(delta.interest, context.repeated ? 0 : Math.min(1, room));
    delta.patience = Math.min(0, delta.patience);
    delta.safety = Math.min(0, delta.safety);
    delta.awkwardness = Math.max(0, delta.awkwardness);
  } else if (context.exchange !== 'personal') {
    delta.interest = Math.min(0, delta.interest);
  }
  return delta;
}

export const venueForMatch = matchId => VENUES[matchId] ?? null;
