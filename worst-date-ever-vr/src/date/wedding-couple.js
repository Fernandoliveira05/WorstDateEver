const IVORY = 0xfff5eb;
const GOLD = 0xdca348;
const INK = 0x38232d;

const outfits = {
  caio: { skin: 0xde8bd3, suit: 0x4e385e, accent: 0xd89d43, headHeight: 1.44, headScale: 1.06 },
  rafa: { skin: 0xe9cf68, suit: 0x343140, accent: 0xae3e61, headHeight: 1.44, headScale: 1.06 },
  bia: { skin: 0xf79baa, dress: 0xffe8f1, accent: 0xc4537a, headHeight: 1.44, headScale: 1.23 },
  luiza: { skin: 0x6dd1a4, dress: 0xffefd5, accent: 0x41776c, headHeight: 1.44, headScale: 1.12 }
};

const poses = {
  caio: { elbow: [-.82, 1.14, .60], wrist: [-.74, 1.37, .86], tilt: [-.07, .83, -.12] },
  rafa: { elbow: [-.80, 1.24, .68], wrist: [-.65, 1.53, .94], tilt: [-.02, .61, -.07] },
  bia: { elbow: [-.79, 1.28, .66], wrist: [-.68, 1.57, .95], tilt: [-.06, .62, -.18] },
  luiza: { tilt: [.02, .67, -.16] }
};

const breathe = () => new Promise(resolve => setTimeout(resolve, 0));

export async function addWeddingCouple(THREE, group, { matchId, avatarGender, head, ball, block, shape, limb, mounted = false }) {
  const look = outfits[matchId];
  const pose = poses[matchId];
  if (!look || !head) throw new Error('Wedding requires the original date partner');

  const match = new THREE.Group();
  match.name = 'Match in wedding attire';
  match.userData.matchId = matchId;
  if (mounted) {
    match.position.set(0, -.98, 0);
    match.rotation.set(-.075, Math.PI - .28, .04, 'YXZ');
  } else {
    match.position.set(-.44, 0, .22);
    match.rotation.set(0, .48, -.055, 'YXZ');
  }
  group.add(match);

  function stroke(parent, color, points, width, taper = .72) {
    const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
    const rings = Math.max(12, points.length * 4);
    const sides = 8;
    const geometry = new THREE.TubeGeometry(curve, rings, width, sides);
    const positions = geometry.attributes.position;
    const vertex = new THREE.Vector3();
    for (let ring = 0; ring <= rings; ring++) {
      const t = ring / rings;
      const center = curve.getPointAt(t);
      const scale = 1 - taper + taper * Math.sin(Math.PI * t) ** .36;
      for (let side = 0; side <= sides; side++) {
        const index = ring * (sides + 1) + side;
        vertex.fromBufferAttribute(positions, index).lerp(center, 1 - scale);
        positions.setXYZ(index, vertex.x, vertex.y, vertex.z);
      }
    }
    geometry.computeVertexNormals();
    return shape(geometry, parent, color, 0, 0, 0, 1, 1, 1);
  }

  function gems(parent, color, points, radius) {
    for (const [x, y, z] of points) ball(parent, color, x, y, z, radius, radius, radius);
  }

  function flower(parent, x, y, z, radius, color) {
    for (let index = 0; index < 5; index++) {
      const angle = index * Math.PI * .4;
      const petal = ball(parent, color, x + Math.cos(angle) * radius, y + Math.sin(angle) * radius,
        z, radius, radius * .60, radius * .47);
      petal.rotation.z = angle;
    }
    ball(parent, GOLD, x, y, z + radius * .32, radius * .56, radius * .56, radius * .42);
  }

  function dress() {
    const hem = mounted ? [[.30, .83], [.32, .87], [.24, .946]] :
      [[.36, .055], [.455, .065], [.455, .17], [.405, .34], [.299, .58], [.226, .85]];
    const outline = new THREE.SplineCurve([
      ...hem, [.202, .99], [.235, 1.13], [.261, 1.22], [.228, 1.30], [.13, 1.335]
    ].map(point => new THREE.Vector2(...point)));
    const geometry = new THREE.LatheGeometry(outline.getPoints(42), 64);
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const angle = Math.atan2(positions.getX(i), positions.getZ(i));
      const fold = 1 + Math.cos(angle * (matchId === 'bia' ? 10 : 8)) * .09 *
        Math.max(0, 1 - positions.getY(i) / .98) ** 1.5;
      positions.setX(i, positions.getX(i) * fold);
      positions.setZ(i, positions.getZ(i) * fold);
    }
    geometry.computeVertexNormals();
    shape(geometry, match, look.dress, 0, 0, 0, 1, 1, .82);

    for (const side of [-1, 1]) {
      stroke(match, IVORY, [[side * .051, 1.29, .158], [side * .12, 1.303, .14],
        [side * .199, 1.275, .115], [side * .233, 1.222, .08]], .014);
      stroke(match, IVORY, [[side * .048, 1.238, .211], [side * .095, 1.16, .184],
        [side * .083, 1.05, .168], [side * .06, .994, .167]], .007);
    }
    stroke(match, matchId === 'bia' ? 0xe7b8ce : 0xdab688,
      [[-.197, 1.003, .052], [-.145, 1.003, .127], [0, 1.003, .173],
        [.145, 1.003, .127], [.197, 1.003, .052]], .019, .18);
    if (matchId === 'bia') {
      flower(match, -.122, 1.01, .141, .022, IVORY);
      flower(match, -.158, .989, .119, .015, 0xf7c5d8);
      flower(match, -.086, .995, .158, .014, 0xf7c5d8);
    } else {
      const buckle = ball(match, GOLD, -.018, 1.004, .184, .041, .027, .013);
      buckle.rotation.z = -.08;
      ball(match, look.accent, -.018, 1.005, .197, .026, .013, .006);
    }
  }

  function tuxedo() {
    ball(match, look.suit, 0, 1.051, -.012, .292, .397, .210);
    for (const side of [-1, 1]) {
      ball(match, look.suit, side * .118, .491, -.004, .125, .463, .139);
      ball(match, INK, side * .118, .102, .054, .126, .104, .213);
      stroke(match, 0xc09488, [[side * .051, .145, .177], [side * .118, .151, .207],
        [side * .179, .135, .165]], .005);
    }
    ball(match, IVORY, 0, 1.239, .153, .145, .210, .056);
    const lapel = new THREE.Color(look.suit).lerp(new THREE.Color(0xe6b9c9), .22).getHex();
    const panel = [[.112, 1.426, .141], [.225, 1.328, .144], [.159, 1.295, .184],
      [.178, 1.254, .193], [.027, 1.071, .215], [.094, 1.281, .209]];
    for (const side of [-1, 1]) {
      const points = panel.map(([x, y, z]) => new THREE.Vector3(x * side, y, z));
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      geometry.setIndex(side > 0 ? [0, 2, 1, 0, 5, 2, 5, 3, 2, 5, 4, 3] : [0, 1, 2, 0, 2, 5, 5, 2, 3, 5, 3, 4]);
      geometry.computeVertexNormals();
      shape(geometry, match, lapel, 0, 0, 0, 1, 1, 1);
      stroke(match, lapel, [[side * .107, 1.416, .151], [side * .139, 1.32, .205],
        [side * .028, 1.081, .218]], .011);
      const wing = ball(match, look.accent, side * .046, 1.338, .230, .054, .029, .027);
      wing.rotation.z = side * .36;
    }
    ball(match, look.accent, 0, 1.336, .243, .027, .023, .025);
    gems(match, INK, [[0, 1.23, .212], [0, 1.18, .213], [0, 1.064, .214], [0, .994, .199]], .011);
    stroke(match, lapel, [[-.219, 1.108, .134], [-.18, 1.103, .164], [-.145, 1.103, .177]], .008);
    stroke(match, 0x658b6e, [[.18, 1.234, .183], [.187, 1.263, .190], [.20, 1.285, .173]], .009);
    flower(match, .18, 1.276, .190, .022, matchId === 'caio' ? 0xe9bc6b : 0xcd6b88);
  }

  if (look.dress) dress();
  else tuxedo();
  await breathe();
  ball(match, look.skin, 0, 1.361, .024, .094, .136, .102);
  head.position.set(0, look.headHeight, .025);
  head.scale.set(1.032, 1.008, 1.055).multiplyScalar(look.headScale);
  head.rotation.set(...(mounted ? [-.06, -.22, -.08] : pose.tilt), 'YXZ');
  match.add(head);

  if (mounted) {
    const saddleLeather = 0x9c613a;
    ball(match, saddleLeather, 0, .925, -.025, .335, .077, .254);
    ball(match, GOLD, 0, .885, -.025, .342, .026, .259);
    for (const side of [-1, 1]) {
      const knee = [side * .315, .697, .189];
      const ankle = [side * .347, .436, .069];
      limb(match, look.dress, [side * .147, .941, -.019], knee, .126);
      limb(match, look.dress, knee, ankle, .101);
      ball(match, IVORY, side * .348, .393, .125, .090, .077, .152);
      stroke(match, saddleLeather, [[side * .29, .90, -.045], [side * .362, .67, -.035],
        [side * .369, .41, .061]], .022, .18);
      const stirrup = new THREE.TorusGeometry(.077, .010, 8, 24);
      shape(stirrup, match, GOLD, side * .35, .419, .113, .89, 1, .89).rotation.y = Math.PI * .5;
    }

    const salute = [-.51, 1.924, .08];
    limb(match, look.dress, [-.226, 1.26, .012], [-.432, 1.46, .019], .091);
    limb(match, look.skin, [-.432, 1.46, .019], salute, .062);
    ball(match, GOLD, -.500, 1.874, .072, .067, .023, .064);
    const palm = new THREE.Group();
    palm.name = 'Luiza’s raised hand';
    palm.position.fromArray(salute);
    palm.rotation.set(-.04, -.21, .29, 'YXZ');
    match.add(palm);
    ball(palm, look.skin, 0, .046, 0, .057, .074, .033);
    for (const [i, x] of [-.045, -.014, .015, .041].entries())
      limb(palm, look.skin, [x * .78, .084, .008],
        [x, .152 - Math.abs(1 - i) * .012, .019], .014);
    limb(palm, look.skin, [.037, .025, .010], [.079, .075, .022], .017);
    ball(match, GOLD, .196, 1.114, .453, .039, .012, .036);

    const reins = [.207, 1.115, .502];
    limb(match, look.dress, [.238, 1.251, .048], [.365, 1.045, .247], .089);
    limb(match, look.skin, [.365, 1.045, .247], reins, .059);
    ball(match, look.skin, ...reins, .068, .044, .060);
    for (const side of [-1, 1])
      stroke(match, 0x955d36, [reins, [side * .207, 1.063, .71], [side * .143, 1.32, .94]], .009, .08);
    return;
  }

  await breathe();
  const arms = new THREE.Group();
  arms.name = 'Joined hands and wedding rings';
  group.add(arms);
  match.updateMatrix();
  const freeShoulder = new THREE.Vector3(-.242, 1.263, .012).applyMatrix4(match.matrix).toArray();
  const heldShoulder = new THREE.Vector3(.238, 1.264, .044).applyMatrix4(match.matrix).toArray();
  const raisedElbow = [-.79, 1.24, .64];
  const raisedWrist = [-.67, 1.55, .947];
  const inward = [-.158, 1.01, .365];
  const partnerWrist = [-.055, 1.215, .432];
  const playerElbow = [.426, 1.081, .059];
  const playerWrist = [.146, 1.232, .329];
  const playerSkin = 0xcb9470;
  const playerSleeve = avatarGender === 'male' ? 0x494351 : IVORY;
  const outfit = look.suit ?? look.dress;
  limb(arms, outfit, freeShoulder, raisedElbow, .091);
  limb(arms, look.dress ? look.skin : outfit, raisedElbow, raisedWrist, .073);
  limb(arms, outfit, heldShoulder, inward, .093);
  limb(arms, look.dress ? look.skin : outfit, inward, partnerWrist, .074);
  limb(arms, playerSleeve, [.610, 1.106, -.168], playerElbow, .106);
  limb(arms, avatarGender === 'male' ? playerSleeve : playerSkin, playerElbow, playerWrist, .074);

  const cuff = (color, wrist, direction) => {
    const mesh = ball(arms, color, ...wrist, .068, .017, .065);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...direction).normalize());
  };
  const forearm = raisedWrist.map((value, axis) => value - raisedElbow[axis]);
  cuff(look.dress ? GOLD : IVORY, raisedWrist.map((value, axis) => value - forearm[axis] * .08), forearm);
  cuff(look.dress ? GOLD : IVORY, [-.066, 1.196, .423], [.102, .204, .067]);
  if (avatarGender === 'male') cuff(IVORY, [.162, 1.223, .313], [-.28, .151, .27]);

  const gesturingHand = new THREE.Group();
  gesturingHand.position.fromArray(raisedWrist).y += .047;
  gesturingHand.rotation.set(.10, 1.97, .24, 'YXZ');
  arms.add(gesturingHand);
  ball(gesturingHand, look.skin, 0, 0, 0, .059, .064, .049);

  function foldedFingers() {
    for (const [index, x] of [-.037, -.009, .019].entries())
      ball(gesturingHand, look.skin, x, .014 - index * .012, .038, .023, .027, .023);
  }

  if (matchId === 'caio') {
    gesturingHand.name = 'Kombucha toast';
    const bottle = new THREE.Group();
    bottle.position.set(-.024, .118, .035);
    bottle.rotation.z = .17;
    gesturingHand.add(bottle);
    shape(new THREE.CylinderGeometry(.052, .062, .197, 20), bottle, 0x9d6237, 0, .02, 0, 1, 1, 1);
    shape(new THREE.CylinderGeometry(.026, .052, .042, 20), bottle, 0x9d6237, 0, .135, 0, 1, 1, 1);
    shape(new THREE.CylinderGeometry(.024, .025, .052, 16), bottle, 0x9d6237, 0, .176, 0, 1, 1, 1);
    shape(new THREE.CylinderGeometry(.028, .028, .026, 16), bottle, GOLD, 0, .206, 0, 1, 1, 1);
    shape(new THREE.CylinderGeometry(.055, .058, .056, 20, 1, true), bottle, 0xffedb9, 0, .036, 0, 1, 1, 1);
    ball(bottle, 0x708b53, 0, .034, .057, .018, .017, .007);
    foldedFingers();
  } else if (matchId === 'rafa') {
    gesturingHand.name = 'Thumbs up';
    gesturingHand.rotation.z = -.22;
    foldedFingers();
    limb(gesturingHand, look.skin, [.034, .005, .009], [.059, .073, .012], .027);
    limb(gesturingHand, look.skin, [.059, .069, .012], [.053, .136, .013], .023);
  } else if (matchId === 'bia') {
    gesturingHand.name = 'Selfie';
    const phone = new THREE.Group();
    phone.position.set(-.007, .094, .055);
    phone.rotation.set(-.14, Math.PI * .87, -.36);
    gesturingHand.add(phone);
    block(phone, 0xe392ab, 0, 0, 0, .145, .240, .032);
    block(phone, 0xffc2d4, 0, 0, -.018, .134, .226, .008);
    block(phone, INK, 0, 0, .018, .132, .224, .006);
    block(phone, 0xfc9bc6, 0, -.006, .022, .114, .178, .003);
    block(phone, 0x7f496a, -.041, .070, -.026, .054, .062, .012);
    for (const [x, y] of [[-.05, .086], [-.032, .061], [-.053, .052]]) {
      ball(phone, INK, x, y, -.034, .012, .012, .007);
      ball(phone, 0x976ebd, x, y, -.040, .006, .006, .005);
    }
    foldedFingers();
  } else {
    gesturingHand.name = 'Cowgirl hat tip';
    gesturingHand.rotation.set(-.10, 1.84, -.42, 'YXZ');
    for (const x of [-.032, -.008, .016, .038])
      limb(gesturingHand, look.skin, [x, .025, .007], [x + .014, .093 - Math.abs(x) * .4, .022], .016);
    limb(gesturingHand, look.skin, [-.042, -.021, .014], [-.062, .033, .043], .021);
  }

  const clasp = new THREE.Group();
  clasp.position.set(.022, .060, .05);
  arms.add(clasp);
  ball(clasp, look.skin, -.032, 1.166, .376, .083, .055, .067).rotation.y = .54;
  ball(clasp, playerSkin, .065, 1.163, .316, .080, .054, .073).rotation.y = .45;
  for (let index = 0; index < 4; index++) {
    const x = -.016 + index * .027;
    const z = .395 - index * .014;
    stroke(clasp, look.skin, [[x, 1.197, z], [x + .019, 1.204, z - .022],
      [x + .029, 1.184, z - .042], [x + .030, 1.158, z - .046]], .017 - index * .0008, .38);
    if (index === 2) {
      const ring = new THREE.TorusGeometry(.016, .0042, 8, 20);
      shape(ring, clasp, GOLD, x + .019, 1.204, z - .018, 1, 1, 1).rotation.y = .43;
    }
  }
  stroke(clasp, playerSkin, [[.096, 1.169, .345], [.064, 1.205, .366], [.023, 1.212, .382],
    [-.018, 1.204, .386]], .023, .55);
  stroke(clasp, GOLD, [[.097, 1.192, .287], [.075, 1.205, .308], [.060, 1.199, .322]], .005, .38);
}
