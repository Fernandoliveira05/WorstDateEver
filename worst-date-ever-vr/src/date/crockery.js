const bedroomDishes = { cup: 'wde_78', plate: 'wde_106' };

function meshCopy(THREE, object) {
  const copy = object.isMesh ? new THREE.Mesh(object.geometry, object.material) : new THREE.Group();
  copy.position.copy(object.position);
  copy.quaternion.copy(object.quaternion);
  copy.scale.copy(object.scale);
  copy.castShadow = copy.receiveShadow = true;
  return copy;
}

// Capture the room's original pieces before gameplay can detach or move them.
export function snapshotCrockery(THREE, definitions, node) {
  return Object.fromEntries(Object.entries(bedroomDishes).map(([key, id]) => {
    const source = node(id);
    const def = definitions.find(prop => prop.id === id);
    if (!source || !def?.fractures) throw new Error('Missing breakable crockery ' + id);
    source.updateWorldMatrix(true, true);
    const inverse = source.matrixWorld.clone().invert();
    const relativeCopy = object => {
      object.updateWorldMatrix(true, false);
      const copy = meshCopy(THREE, object);
      inverse.clone().multiply(object.matrixWorld).decompose(copy.position, copy.quaternion, copy.scale);
      return copy;
    };
    const intact = new THREE.Group();
    source.traverse(object => {
      if (object.isMesh && /cerâmica[ _]inteira|alça[ _]curva/i.test(object.name)) intact.add(relativeCopy(object));
    });
    const bounds = new THREE.Box3().setFromObject(intact, true);
    if (bounds.isEmpty()) throw new Error('Missing intact crockery mesh ' + id);
    const fractures = def.fractures.map(pattern => pattern.map(({ id }) => {
      const pieces = [];
      node(id)?.traverse(object => {
        if (object.isMesh) pieces.push(relativeCopy(object));
      });
      return pieces;
    }).filter(pieces => pieces.length));
    return [key, { intact, fractures, bounds, breakSpeed: def.breakSpeed }];
  }));
}

export function fitCrockery(THREE, template, size, borrow) {
  const extent = template.bounds.getSize(new THREE.Vector3());
  const scale = new THREE.Vector3(...size).divide(extent);
  const center = template.bounds.getCenter(new THREE.Vector3());
  function fitted(parts) {
    const group = new THREE.Group();
    group.scale.copy(scale);
    group.position.copy(center).multiply(scale).negate();
    for (const part of parts) {
      const copy = meshCopy(THREE, part);
      borrow(copy);
      group.add(copy);
    }
    return group;
  }
  return {
    intact: fitted(template.intact.children),
    shards: pattern => template.fractures[pattern % template.fractures.length].map(fitted),
    breakSpeed: template.breakSpeed
  };
}
