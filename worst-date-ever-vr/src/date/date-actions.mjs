/**
 * The date's action catalog (content/shared/date-actions.json): the single
 * source for the LLM `gesture` enum, persona gesture whitelists, director
 * validation and the runtime ActionController (action-controller.mjs).
 *
 * The LLM only ever sees intent ids and descriptions. Clip names stay in the
 * catalog's `clips` and never leave the client runtime.
 */
import catalog from '../../content/shared/date-actions.json' with { type: 'json' };

/** Procedural kinds npc-animation.js gesture() renders. */
export const PROCEDURAL_GESTURES = Object.freeze(['nod', 'laugh', 'startle', 'look_away', 'wave', 'sip',
  'eat', 'shrug', 'reach', 'clap', 'impact']);
/**
 * Fallback kinds beyond the gesture overlays: `base` = the base layer (route
 * walk + seat IK) already performs the action, `look_at` = the head layer,
 * `none` = nothing to draw.
 */
export const FALLBACK_KINDS = Object.freeze([...PROCEDURAL_GESTURES, 'base', 'look_at', 'none']);
export const ACTION_LAYERS = Object.freeze(['fullbody', 'upper', 'head', 'face']);
export const ACTION_CONTEXTS = Object.freeze(['spontaneous_idle', 'dialogue_gesture', 'reaction', 'locomotion']);
/** The seven gesture ids every persona has always accepted. */
export const LEGACY_GESTURES = Object.freeze(['none', 'nod', 'shrug', 'laugh', 'look_away', 'wave', 'sip']);

export const DATE_ACTIONS = Object.freeze(catalog.actions.map(action => Object.freeze({
  fallbackAmount: 1, weight: 0, ...action
})));
const byId = new Map(DATE_ACTIONS.map(action => [action.id, action]));

export function actionById(id) {
  return byId.get(id) ?? null;
}

/** Every id the LLM may choose, in catalog order. */
export const LLM_GESTURES = Object.freeze(DATE_ACTIONS.filter(action => action.llm).map(action => action.id));

/**
 * The gestures a persona may use: its authored `allowedGestures` restricted to
 * LLM-exposed catalog ids (unknown names are dropped), always with `none`.
 * `allowedGestures: "catalog"` grants the whole LLM subset.
 */
export function personaGestures(persona) {
  const authored = persona?.allowedGestures === 'catalog' ? LLM_GESTURES :
    Array.isArray(persona?.allowedGestures) ? persona.allowedGestures : LEGACY_GESTURES;
  const allowed = LLM_GESTURES.filter(id => authored.includes(id));
  return allowed.includes('none') ? allowed : ['none', ...allowed];
}

export function isPersonaGesture(persona, id) {
  return typeof id === 'string' && personaGestures(persona).includes(id);
}

/**
 * Prompt lines describing a persona's gestures (id: intent). Descriptions only;
 * no clip or bone names.
 */
export function gesturePromptLines(persona) {
  return personaGestures(persona).map(id => `- ${id}: ${actionById(id).description}`).join('\n');
}
