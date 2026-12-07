import { authorBodyMass } from '../physics-world.mjs';
import { createCannonMaterialSet, hasInteractable, interactableProfile } from './profiles.mjs';

export function sceneProfileIds(data) {
  return [...new Set([
    ...data.props.map(prop => prop.profileId ?? prop.id),
    ...data.drawers.map(drawer => drawer.id),
    data.door.id,
    ...data.colliders.map(collider => collider.profileId ?? 'room-structure')
  ])];
}

export function createRuntimeProfiles(CANNON, world, { strength, strict = false } = {}) {
  const { materials, contacts } = createCannonMaterialSet(CANNON);
  for (const contact of contacts) world.addContactMaterial(contact);

  function resolve(id) {
    if (hasInteractable(id)) return interactableProfile(id, { strength });
    if (strict) throw new Error(`Missing interaction profile: ${id}`);
    return null;
  }

  function apply(body, profile, mass, id = profile?.id) {
    const physics = profile?.modules.PhysicsBody;
    body.userData = { ...body.userData, profile, profileId: profile?.id ?? null, interactionId: id };
    authorBodyMass(body, physics?.mass ?? mass ?? body.mass, physics?.allowSleep ?? body.allowSleep);
    if (!physics) return;
    body.material = materials[physics.material];
    body.linearDamping = physics.linearDamping;
    body.angularDamping = physics.angularDamping;
    body.allowSleep = body.type === CANNON.Body.DYNAMIC && physics.allowSleep;
  }

  return { resolve, apply, materials };
}
