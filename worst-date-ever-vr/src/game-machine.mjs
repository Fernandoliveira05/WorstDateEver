import { candyById } from './candies.mjs';
import { eligibleProfiles } from './profiles.mjs';

export const STORAGE_KEY = 'worst-date-ever-vr-bedroom-v1';
export const PHASES = Object.freeze({
  INTRO: 'intro', IDENTITY: 'identity', PREFERENCE: 'preference',
  BROWSE: 'browse', MATCH: 'match', WAIT: 'wait', PREP: 'prep',
  EXIT: 'exit', AFTERMATH: 'aftermath'
});
export const SUBSTANCES = Object.freeze(['none', 'weed', 'lsd', 'alcohol', 'dmt']);
const ALLOWED_SUBSTANCES = SUBSTANCES;
// The preparation hub. Old saves may still be in WAIT or EXIT; all three show
// the same hub screen, and WAIT is kept as a valid legacy phase.
export const HUB_PHASES = Object.freeze([PHASES.WAIT, PHASES.PREP, PHASES.EXIT]);
// Night is story-driven once the date is arranged. A saved windowTime may only
// tint the room before this point and can never block the night.
export const NIGHT_PHASES = Object.freeze([PHASES.WAIT, PHASES.PREP, PHASES.EXIT, PHASES.AFTERMATH]);

export function storyTime(phase, windowTime) {
  if (NIGHT_PHASES.includes(phase)) return 2;
  return Number.isInteger(windowTime) && windowTime >= 0 && windowTime <= 2 ? windowTime : 0;
}

export function initialState() {
  return {
    schemaVersion: 1, phase: PHASES.INTRO, avatarGender: null,
    preference: null, profileIndex: 0, matchId: null, substance: null, candy: null,
    prep: 0, appearance: 0, windowTime: 0
  };
}

export function transition(state, action, { playableOnly = true } = {}) {
  const next = { ...state };
  switch (action.type) {
    case 'ENTER_APP':
      if (state.phase !== PHASES.INTRO) return state;
      // Use the bedroom avatar default when the player has no saved avatar.
      next.avatarGender ??= 'male';
      next.phase = PHASES.PREFERENCE;
      break;
    case 'PHONE_BACK':
      if (state.phase === PHASES.MATCH) {
        next.matchId = null;
        next.phase = PHASES.BROWSE;
      } else if (state.phase === PHASES.BROWSE) {
        next.preference = null;
        next.profileIndex = 0;
        next.phase = PHASES.PREFERENCE;
      } else if (state.phase === PHASES.PREFERENCE) next.phase = PHASES.INTRO;
      else return state;
      break;
    case 'START':
      if (state.phase !== PHASES.INTRO) return state;
      next.phase = PHASES.IDENTITY;
      break;
    case 'CHOOSE_AVATAR':
      if (state.phase !== PHASES.IDENTITY || !['male', 'female'].includes(action.value)) return state;
      next.avatarGender = action.value;
      next.phase = PHASES.PREFERENCE;
      break;
    case 'CHOOSE_PREFERENCE':
      if (state.phase !== PHASES.PREFERENCE || !['men', 'women', 'all'].includes(action.value)) return state;
      next.preference = action.value;
      next.profileIndex = 0;
      next.phase = PHASES.BROWSE;
      break;
    case 'SKIP_PROFILE': {
      if (state.phase !== PHASES.BROWSE) return state;
      const count = eligibleProfiles(state.preference, { playableOnly }).length;
      if (count) next.profileIndex = (state.profileIndex + 1) % count;
      break;
    }
    case 'LIKE_PROFILE': {
      if (state.phase !== PHASES.BROWSE) return state;
      const candidates = eligibleProfiles(state.preference, { playableOnly });
      const selected = candidates[state.profileIndex];
      if (!selected) return state;
      next.matchId = selected.id;
      next.phase = PHASES.MATCH;
      break;
    }
    case 'ADVANCE_TIME':
      // The match screen arranges the date and goes straight to the night hub;
      // there is no separate WAIT screen for new games anymore.
      if (state.phase !== PHASES.MATCH) return state;
      next.phase = PHASES.PREP;
      break;
    case 'FEEL_ANXIOUS':
      // Legacy WAIT saves walk into the same hub.
      if (state.phase !== PHASES.WAIT) return state;
      next.phase = PHASES.PREP;
      break;
    case 'SET_SUBSTANCE': {
      // The in-world tray sends PreparationItem 1-4, which are exactly the
      // SUBSTANCES indexes for weed/lsd/alcohol/dmt. The hub does not show
      // these; the desk keeps working silently for players who find it.
      if (!HUB_PHASES.includes(state.phase)) return state;
      const index = typeof action.value === 'string' ? SUBSTANCES.indexOf(action.value) : action.value;
      if (!Number.isInteger(index) || index < 0 || index >= SUBSTANCES.length) return state;
      next.prep = index;
      break;
    }
    case 'CHOOSE_SUBSTANCE':
      if (!HUB_PHASES.includes(state.phase) || !ALLOWED_SUBSTANCES.includes(action.value)) return state;
      next.substance = action.value;
      next.prep = SUBSTANCES.indexOf(action.value);
      next.phase = action.value === 'dmt' ? PHASES.AFTERMATH : PHASES.EXIT;
      break;
    case 'EAT_CANDY':
      if (state.candy || state.phase === PHASES.AFTERMATH || !candyById(action.value)) return state;
      next.candy = action.value;
      break;
    case 'RESET':
      return initialState();
    default:
      return state;
  }
  return next;
}

export function validateSave(value) {
  if (!value || typeof value !== 'object' || value.schemaVersion !== 1) return false;
  if (!Object.values(PHASES).includes(value.phase)) return false;
  if (![null, 'male', 'female'].includes(value.avatarGender)) return false;
  if (![null, 'men', 'women', 'all'].includes(value.preference)) return false;
  if (!Number.isInteger(value.profileIndex) || value.profileIndex < 0) return false;
  if (value.candy != null && !candyById(value.candy)) return false;
  // These fields were added after the first saves shipped. Missing values are
  // filled from initialState() when the save loads, so only reject bad ones.
  if (value.prep != null && (!Number.isInteger(value.prep) || value.prep < 0 || value.prep >= SUBSTANCES.length)) return false;
  if (value.appearance != null && ![0, 1, 2].includes(value.appearance)) return false;
  if (value.windowTime != null && ![0, 1, 2].includes(value.windowTime)) return false;
  if (![null, ...ALLOWED_SUBSTANCES].includes(value.substance)) return false;
  // Saves written before the park-only slice may still point at any authored
  // date, so compatibility checks use the full deck rather than PLAYABLE.
  if (value.matchId !== null && !eligibleProfiles('all', { playableOnly: false }).some(p => p.id === value.matchId)) return false;
  if (value.phase === PHASES.BROWSE && value.profileIndex >= eligibleProfiles(value.preference, { playableOnly: false }).length) return false;
  if (![PHASES.INTRO, PHASES.IDENTITY, PHASES.PREFERENCE, PHASES.BROWSE].includes(value.phase) && !value.matchId) return false;
  return true;
}
