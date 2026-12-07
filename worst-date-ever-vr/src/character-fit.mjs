/**
 * Place a character GLB under its actor group.
 *
 * Every character ships at real-world scale with its soles at y = 0 and its
 * hips over the origin (tools/character-spec.json, normalised by
 * tools/normalize-characters.mjs and enforced by tests/character-spec.test.mjs),
 * so placement keeps the authored scale. The previous bounding-box fit scaled
 * every body to 1.68 m *including* hats, buns and hair, which made the body
 * size depend on the hairstyle (an 8 % spread on one shared skeleton).
 */
export function placeCharacter(parent, model) {
  parent.add(model);
  model.updateWorldMatrix(true, true);
  return model;
}
