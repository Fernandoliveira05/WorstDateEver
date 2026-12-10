// Airflow on the real bedroom curtains. Uses the curtain cloth's own `touch`
// (see bedroom-curtain.js) through main.js `disturb(point, force)`.
//
//   const air = createCurtainAirflow(THREE, { disturb, curtains: meshes, inward })
//   air.gust(strength)          // one push, e.g. when the bird lands
//   air.follow(cameraPosition)  // per frame: pushes as a camera crosses the window
//   air.tick(delta)             // ambient breeze while enabled

export function createCurtainAirflow(THREE, { disturb, curtains = [], inward = [0, 0, -1], breeze = .012 }) {
  const direction = new THREE.Vector3().fromArray(inward).normalize();
  const sign = Math.sign(direction.z || direction.x) || -1;
  const centers = curtains.map(mesh => new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()));
  const point = new THREE.Vector3();
  const last = new THREE.Vector3();
  let hasLast = false, clock = 0, enabled = false, nextPuff = 0;

  function pushAll(strength, height = 0) {
    for (const center of centers) {
      point.copy(center);
      point.y += height + (Math.random() - .5) * .3;
      disturb(point, sign * strength);
    }
  }

  return {
    enable(on = true) { enabled = on; hasLast = false; },
    gust(strength = .12) { pushAll(strength); },
    /** Pushes the curtains when a moving camera passes near them. */
    follow(position) {
      if (!hasLast) { last.copy(position); hasLast = true; return; }
      const speed = last.distanceTo(position);
      for (const center of centers) {
        const near = Math.hypot(center.x - position.x, center.z - position.z);
        if (near < 1.1 && speed > .002) {
          point.set(center.x, Math.min(center.y + .4, position.y), center.z);
          disturb(point, sign * Math.min(.09, speed * 2.5) * (1.1 - near));
        }
      }
      last.copy(position);
    },
    tick(delta) {
      if (!enabled) return;
      clock += delta;
      if (clock < nextPuff) return;
      nextPuff = clock + .45 + Math.random() * .9;
      pushAll(breeze * (.6 + Math.random() * .8), -.2);
    }
  };
}
