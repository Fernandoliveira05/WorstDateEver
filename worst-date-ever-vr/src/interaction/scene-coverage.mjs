/**
 * Scene-to-profile coverage for the date venues (venue, cantina, park) and the
 * corridor additions.
 *
 * The bedroom/corridor bodies already resolve their profile id directly. Date
 * scenes build some props with generated ids (`side-plate <x>/<z>/<side>`), and
 * a few use an authored id that differs from the profile family. This module is
 * the single pure place that maps an object's runtime id to a catalog id, so a
 * test can prove that every authored scene object resolves before the game
 * boots.
 *
 * Nothing here imports three.js, cannon-es or A-Frame.
 */
import { hasInteractable, interactableProfile, profileProblems } from './profiles.mjs';

/** Authored ids that share one profile family. */
export const SCENE_FAMILY_ALIASES = Object.freeze({
  'side-plate': 'venue-side-plate',
  'side-mug': 'venue-side-mug',
  'side-mug-l': 'venue-side-mug'
});

const PREFIX_ALIASES = Object.freeze([
  ['side-plate ', 'venue-side-plate'],
  ['side-mug ', 'venue-side-mug'],
  ['venue-candle-', 'venue-candle']
]);

/** Runtime id -> catalog id, or null when the object has no profile. */
export function profileIdForSceneObject(id) {
  if (typeof id !== 'string' || !id) return null;
  if (hasInteractable(id)) return id;
  const trimmed = id.trim();
  if (hasInteractable(trimmed)) return trimmed;
  for (const [prefix, profileId] of PREFIX_ALIASES)
    if (id.startsWith(prefix)) return profileId;
  return Object.hasOwn(SCENE_FAMILY_ALIASES, id) ? SCENE_FAMILY_ALIASES[id] : null;
}

/** Resolved profile for a scene object, or null when the id is not covered. */
export function sceneProfile(id, options) {
  const profileId = profileIdForSceneObject(id);
  return profileId && hasInteractable(profileId) ? interactableProfile(profileId, options) : null;
}

/** Every authored object id the runtime knows about per scene. Tests walk it. */
export const SCENE_OBJECT_IDS = Object.freeze({
  venue: Object.freeze([
    'cup', 'plate', 'menu', 'venue-side-plate', 'venue-side-mug',
    'venue-table', 'venue-chair', 'venue-chair-dynamic', 'venue-furniture-wood', 'venue-structure',
    'venue-door', 'venue-door-handle', 'venue-candle', 'picnic-produce',
    'sushi-platter', 'sake-flask', 'shoyu-dish', 'sushi-nigiri', 'sushi-onigiri',
    'sushi-ramen', 'sake-cup', 'chopsticks', 'cake-slice', 'coffee-cup',
    'bistro-towel', 'bistro-sauce', 'wine-glass', 'water-glass', 'bar-bottle',
    'beer-mug', 'petiscos-bowl', 'hot-sauce', 'bistro-mustard', 'beer-bucket',
    'flower-vase'
  ]),
  sushi: Object.freeze([
    'sushi-tea-cup', 'sushi-teapot', 'sushi-board', 'sushi-water-glass'
  ]),
  cantina: Object.freeze([
    'cantina-bread-basket', 'cantina-lemonade-jug', 'cantina-lemonade-glass-1',
    'cantina-lemonade-glass-2', 'cantina-salt', 'cantina-pepper',
    'cantina-cheese-shaker', 'cantina-flower-vase', 'cantina-spaghetti',
    'cantina-lasagna', 'cantina-napkin-1', 'cantina-napkin-2', 'cantina-fork-1',
    'cantina-fork-2', 'cantina-knife-1', 'cantina-knife-2', 'cantina-spoon-1',
    'cantina-spoon-2', 'cantina-caprese', 'cantina-gnocchi',
    'cantina-neighbour-wine-bottle', 'cantina-neighbour-wine-glass-1',
    'cantina-neighbour-wine-glass-2', 'cantina-tiramisu', 'cantina-bar-glass',
    'cantina-bruschetta', 'cantina-parmegiana', 'cantina-wine-bottle',
    'cantina-wine-glass', 'cantina-pizza-slice', 'cantina-bread-slice',
    'cantina-olive-oil', 'cantina-vinegar'
  ]),
  park: Object.freeze([
    'picnic_basket', 'picnic_blanket', 'picnic_kombucha', 'park-cup-0',
    'park-cup-1', 'park-cheese-plate', 'park-cheese-bread', 'park-board',
    'picnic_sandwich', 'park-crate', 'park-napkins', 'park-bowl',
    'park-banana-0', 'park-banana-1', 'park-banana-2', 'park-banana-3',
    'park-grapes', 'park-orange', 'park-mango', 'park-papaya',
    ...Array.from({ length: 23 }, (_, i) => 'park-strawberry-' + String(i).padStart(2, '0')),
    'park-book-open', 'park-book-manual', 'park-book-poems', 'poop'
  ]),
  corridor: Object.freeze([
    'corridor-machine', 'corridor-structure', 'corridor-door',
    'corridor-door-handle', 'corridor-lamp',
    'candy-pacoca', 'candy-tamarindo', 'candy-morango', 'candy-hortela'
  ])
});

/** Human-readable coverage failures; an empty array means every id resolves. */
export function sceneCoverageProblems(objects = SCENE_OBJECT_IDS, options) {
  const problems = [];
  for (const [scene, ids] of Object.entries(objects)) {
    for (const id of ids) {
      const profileId = profileIdForSceneObject(id);
      if (!profileId) { problems.push(`${scene}.${id}: no profile id`); continue; }
      if (!hasInteractable(profileId)) { problems.push(`${scene}.${id}: profile ${profileId} missing`); continue; }
      const profile = interactableProfile(profileId, options);
      for (const problem of profileProblems(profile)) problems.push(`${scene}.${id}: ${problem}`);
    }
  }
  return problems;
}
