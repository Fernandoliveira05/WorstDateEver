export const WEDDING_HORSE = '../date/wedding/jorge.glb?v=1';

export function rearWeddingHorse(THREE, model) {
  const body = model.getObjectByName('Jorge_body');
  const head = model.getObjectByName('Jorge_head');
  const tail = model.getObjectByName('Jorge_tail');
  const pivot = new THREE.Group();
  pivot.name = 'Hindquarters pivot';
  pivot.position.set(0, .712, .411);
  body.parent.add(pivot);
  pivot.attach(body);
  const legs = [
    ['front_left', 0], ['front_right', Math.PI],
    ['back_left', Math.PI * 1.52], ['back_right', Math.PI * .52]
  ].map(([name, offset], index) => {
    const leg = model.getObjectByName('Jorge_leg_' + name);
    let knee;
    if (index < 2) {
      pivot.attach(leg);
      const lower = leg.children.filter(part => /^(Soft_shin|Stocking|Round_hoof)/.test(part.name));
      knee = new THREE.Group();
      knee.position.set(0, -.29, -.012);
      leg.add(knee);
      for (const part of lower) knee.attach(part);
    }
    return { leg, knee, offset, height: leg.position.y };
  });

  const saddle = new THREE.Group();
  saddle.name = 'Luiza’s saddle';
  saddle.position.set(.026, .406, -.216);
  pivot.add(saddle);
  model.name = 'Jorge rearing with Luiza';
  const bodyHeight = body.position.y;
  const saddleHeight = saddle.position.y;

  function update(time, reduced = false) {
    const approach = reduced ? 1 : THREE.MathUtils.smoothstep(time, .22, 3.7);
    const rear = reduced ? 1 : THREE.MathUtils.smoothstep(time, 3.7, 5.5);
    const strideWeight = reduced ? 0 : Math.min(1, approach * 9, (1 - approach) * 7);
    const step = approach * 29;
    model.position.set(-.46 + .24 * approach, .012, 2.95 - 2.93 * approach);
    model.rotation.y = .28 * approach;
    pose(step, strideWeight, rear, time, reduced);
  }

  // Both endings use Jorge's articulated legs and the same saddle pivot.
  function pose(step, strideWeight, rear, time, reduced) {
    const bob = strideWeight * .026 * Math.sin(step * 2);
    const breath = reduced ? 0 : Math.sin(time * 2.1) * .012 * rear;
    pivot.rotation.x = .90 * rear + breath;
    body.position.y = bodyHeight + bob;
    saddle.position.y = saddleHeight + bob;
    saddle.rotation.x = -.78 * rear;
    head.rotation.x = strideWeight * .046 * Math.sin(step * 2 + .45) - .16 * rear;
    head.rotation.y = -.15 * rear;
    tail.rotation.x = .32 * rear;
    tail.rotation.y = reduced ? 0 : Math.sin(time * 3.1) * .15;
    for (const [index, { leg, knee, offset, height }] of legs.entries()) {
      const swing = Math.sin(step + offset);
      const lift = Math.max(0, Math.cos(step + offset)) * strideWeight;
      leg.rotation.x = swing * .32 * strideWeight;
      leg.position.y = height + lift * .062;
      if (knee) {
        leg.rotation.x += (.51 + index * .25) * rear;
        knee.rotation.x = -(1.37 + index * .17) * rear - lift * .12;
      }
    }
  }

  update(0);
  return { saddle, update, pose };
}
