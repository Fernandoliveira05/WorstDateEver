// Shared gameplay rules. Scene meshes and input live in venue.js; the server uses
// these same definitions to verify actions before sending them to the LLM.
import physicalLines from '../../content/shared/physical-lines.json' with { type: 'json' };

export const PHYSICAL_ACTIONS = Object.freeze([
  { id: 'toast', label: 'Fazer um brinde', category: 'À mesa', cooldown: 32, requires: ['cup'] },
  { id: 'offer_food', label: 'Oferecer comida', category: 'À mesa', duration: 3.7, cooldown: 35, requires: ['food'] },
  { id: 'eat', label: 'Comer', category: 'À mesa', duration: 3.2, cooldown: 10, requires: ['food'] },
]);
export const retiredPhysicalActions = new Set(['balance', 'juggle', 'dance']);
export const actionById = id => PHYSICAL_ACTIONS.find(action => action.id === id);
export const actionCategories = Object.freeze([...new Set(PHYSICAL_ACTIONS.map(action => action.category))]);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const personaIds = ['caio', 'rafa', 'bia', 'luiza'];
export const PHYSICAL_DELTAS = Object.freeze({
  toast: { success: { interest: 8, awkwardness: -5, patience: 3, safety: 4 },
    failure: { interest: -6, awkwardness: 7, patience: -6, safety: -5 } },
  offer_food: { success: { interest: 7, awkwardness: -4, patience: 3, safety: 5 },
    failure: { interest: -6, awkwardness: 6, patience: -5, safety: -5 } },
  eat: { success: { interest: 1, awkwardness: -1, patience: 1, safety: 1 },
    failure: { interest: -1, awkwardness: 1, patience: -2, safety: 0 } },
});

export function physicalOutcome(actionId, mechanical, response) {
  if (!actionById(actionId) || !['complete', 'success', 'partial', 'failure'].includes(mechanical))
    throw new Error('Invalid interaction result');
  if (mechanical === 'complete') return response === 'refuse' ? 'failure' : 'success';
  return mechanical;
}

export function physicalLine(personaId, actionId, outcome, repeats = 0) {
  if (!personaIds.includes(personaId) || !PHYSICAL_DELTAS[actionId]?.[outcome])
    throw new Error('Invalid interaction line');
  const shared = physicalLines[actionId][outcome] ?? [];
  const specific = physicalLines.personaExtras[personaId][actionId][outcome] ?? [];
  const pool = [...shared, ...specific];
  if (!pool.length) throw new Error('Missing interaction lines');
  const personaIndex = personaIds.indexOf(personaId);
  const actionIndex = PHYSICAL_ACTIONS.findIndex(action => action.id === actionId);
  const offset = specific.length ? shared.length + (personaIndex + actionIndex) % specific.length :
    personaIndex * 3 + actionIndex * 5;
  return pool[(offset + repeats * 5) % pool.length];
}

export function availablePhysicalActions({ phase, event, busy, time, lastUsed = {}, objects = [] }) {
  if (phase !== 'dialogue' || event || busy) return [];
  return PHYSICAL_ACTIONS.filter(action => action.requires.every(item => objects.includes(item)) &&
    time >= (lastUsed[action.id] ?? -Infinity) + action.cooldown);
}

export function physicalSocialResult(personaId, actionId, mechanical, relationship, repeats = 0) {
  const action = actionById(actionId);
  if (!action || !['complete', 'success', 'partial', 'failure'].includes(mechanical)) throw new Error('Invalid interaction result');
  const preferences = {
    caio: { toast: 1, offer_food: 1, eat: 1 },
    rafa: { toast: 1, offer_food: 1, eat: 1 },
    bia: { toast: 0, offer_food: -1, eat: 0 },
    luiza: { toast: 1, offer_food: 1, eat: 1 }
  };
  if (!preferences[personaId]) throw new Error('Invalid persona');
  const safe = relationship.safety >= 44 && relationship.patience >= 34;
  const mood = relationship.interest >= 62 ? 1 : relationship.interest <= 33 ? -1 : 0;
  const performance = mechanical === 'success' ? 1 : mechanical === 'failure' ? -1 : 0;
  const social = preferences[personaId][actionId] + mood +
    performance - Math.min(3, repeats);
  const refusal = !safe || social <= -2;
  const response = refusal ? 'refuse' : social >= 2 ? 'enthusiastic' : social >= 0 ? 'accept' : 'awkward';
  const outcome = physicalOutcome(actionId, mechanical, response);
  const delta = { ...PHYSICAL_DELTAS[actionId][outcome] };
  if (repeats >= 2 || refusal || response === 'awkward' && mechanical === 'success')
    delta.interest = Math.min(0, delta.interest);
  if (repeats >= 2) delta.patience -= Math.min(3, repeats);
  return { response, outcome,
    delta: Object.fromEntries(Object.entries(delta).map(([key, value]) => [key, clamp(value, -10, 10)])) };
}

export function amplifyPhysicalDelta({ delta, outcome, response }) {
  const scale = outcome === 'failure' || response === 'enthusiastic' ? 1.85 :
    outcome === 'partial' ? 1 : 1.4;
  return Object.fromEntries(Object.entries(delta).map(([key, value]) => [
    key, Math.sign(value) * Math.min(10, Math.round(Math.abs(value) * scale))
  ]));
}

export function physicalSummary(actionId, mechanical, social, repeats, personaId) {
  const action = actionById(actionId);
  const result = { complete: 'concluiu', success: 'executou bem', partial: 'quase perdeu o controle, mas terminou',
    failure: 'falhou' }[mechanical];
  const reaction = { enthusiastic: 'entusiasmado', accept: 'receptivo', awkward: 'constrangido', refuse: 'recusou' }[social];
  const said = personaId ? ` O date disse: "${physicalLine(personaId, actionId, physicalOutcome(actionId, mechanical, social), repeats)}".` : '';
  return `O jogador ${result} a ação física "${action.label}". O date reagiu de modo ${reaction}.${said} Tentativa número ${repeats + 1}. Use como contexto; só retome se couber.`;
}
