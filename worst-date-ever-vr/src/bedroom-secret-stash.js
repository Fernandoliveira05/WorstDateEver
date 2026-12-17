// Easter egg: a Pitizinha sachet hidden at the back of the nightstand drawer.
//
// Nothing points to it: no hint, no phone entry, no machine button. A player
// who opens the drawer, takes it and brings it to the mouth eats it like a
// candy (same `EAT_CANDY` path, id `pitizinha`), and the date that follows is
// the Pitizinha trip (src/date/pitizinha-trip.js).
//
// The prop is registered exactly like the corridor candies: an object in the
// scene graph plus a `data.props` entry with `candy`, so the bedroom physics,
// grabbing and the mouth check treat it as one more tiny consumable. It rests
// on the drawer tray, so it slides with the drawer.

export const SECRET_STASH = Object.freeze({
  id: 'candy-pitizinha',
  candy: 'pitizinha',
  drawer: 'wde_181',            // "Gaveta do criado-mudo"
  // Tray-local spot near the back wall, off to one side: hidden until the
  // drawer is pulled most of the way out.
  local: [.105, -.0565, .245],
  size: [.074, .018, .056]
});

export function hideSecretStash(THREE, root, data, node) {
  const drawer = node(SECRET_STASH.drawer);
  if (!drawer || data.props.some(prop => prop.id === SECRET_STASH.id)) return [];
  drawer.updateWorldMatrix(true, false);
  const position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
  drawer.matrixWorld.decompose(position, quaternion, scale);

  const prop = new THREE.Group();
  prop.name = SECRET_STASH.id;
  prop.position.copy(new THREE.Vector3(...SECRET_STASH.local).applyQuaternion(quaternion).add(position));
  prop.quaternion.copy(quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), .5));

  const material = (color, roughness = .5, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const pouch = material(0x8b5cc8, .35);
  const zip = material(0xd8c8ff, .45);
  const sticker = material(0xff6f59, .6);
  const dots = material(0xfff6ea, .7);
  const [w, h, d] = SECRET_STASH.size;
  const add = (geometry, mat, at = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.fromArray(at);
    mesh.castShadow = mesh.receiveShadow = true;
    prop.add(mesh);
    return mesh;
  };
  // Little zip bag: a squashed, slightly puffy pouch with a zip strip.
  add(new THREE.BoxGeometry(w, h * .7, d), pouch);
  add(new THREE.SphereGeometry(.5, 10, 6).scale(w * .92, h * .55, d * .86), pouch, [0, h * .12, 0]);
  add(new THREE.BoxGeometry(w * 1.02, h * .5, .006), zip, [0, 0, -d / 2 + .006]);
  // Sticker: a tiny red mushroom cap with white spots.
  const cap = add(new THREE.SphereGeometry(.013, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), sticker, [.006, h * .42, .006]);
  cap.scale.set(1, .45, 1);
  for (const [x, z] of [[.001, .003], [.011, .009], [.009, -.002]])
    add(new THREE.SphereGeometry(.0024, 6, 4), dots, [x, h * .47, z]);

  root.add(prop);
  data.props.push({
    id: SECRET_STASH.id, name: 'Pitizinha', candy: SECRET_STASH.candy,
    shapes: [{ size: [w, h, d], position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .7, bounce: .05 }]
  });
  return [[prop.name, prop]];
}
