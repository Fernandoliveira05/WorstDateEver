const CREAM = 0xffe9c5;
const GOLD = 0xf6bc57;

export function decorateWedding(THREE, group, matchId, shape, ball, block, limb) {
  const decor = new THREE.Group();
  decor.name = 'Wedding decor · ' + matchId;
  group.add(decor);

  const rounded = (color, x, y, z, sx, sy, sz) => ball(decor, color, x, y, z, sx, sy, sz);
  const box = (color, x, y, z, sx, sy, sz) => block(decor, color, x, y, z, sx, sy, sz);

  function light(color, x, y, z, size) {
    const globe = rounded(color, x, y, z, size, size, size);
    globe.material = globe.material.clone();
    globe.material.emissive.setHex(color);
    globe.material.emissiveIntensity = .72;
  }

  function books() {
    for (const [x, z] of [[-1.57, .04], [1.87, -.64]]) {
      const top = new THREE.CylinderGeometry(.37, .37, .09, 32);
      shape(top, decor, 0xc28753, x, .70, z, 1, 1, 1);
      rounded(0xa36751, x, .35, z, .075, .33, .075);
      rounded(0xa36751, x, .07, z, .285, .052, .26);
      for (const [index, cover] of [0x86526d, 0x597c6b, 0xcb995d].entries()) {
        const book = new THREE.Group();
        book.position.set(x - .06 + index * .035, .775 + index * .074, z);
        book.rotation.y = (index - 1) * .29;
        decor.add(book);
        block(book, cover, 0, .031, 0, .43, .014, .31);
        block(book, cover, 0, -.031, 0, .43, .014, .31);
        block(book, CREAM, 0, 0, .013, .407, .057, .278);
        block(book, cover, -.205, 0, 0, .018, .07, .31);
        block(book, GOLD, -.22, .012, -.06, .008, .011, .11);
      }
      const bottle = new THREE.CylinderGeometry(.065, .079, .24, 18);
      shape(bottle, decor, 0x99714d, x + .23, .867, z + .11, 1, 1, 1);
      const neck = new THREE.CylinderGeometry(.034, .037, .08, 16);
      shape(neck, decor, 0x99714d, x + .23, 1.021, z + .11, 1, 1, 1);
      rounded(GOLD, x + .23, 1.072, z + .11, .039, .016, .039);
    }
  }

  function danceLights() {
    for (const x of [-1.69, 2.26]) {
      const z = x < 0 ? .09 : -.39;
      box(0x302840, x, .57, z, .57, 1.11, .38);
      box(0x564458, x, .57, z - .196, .47, 1.01, .026);
      for (const [height, radius] of [[.36, .194], [.79, .144]]) {
        rounded(0x252139, x, height, z - .218, radius, radius, .032);
        light(0xa984fa, x, height, z - .244, radius * .27);
      }
      const mast = x + Math.sign(x) * .45;
      box(0x514562, mast, .88, z, .18, 1.74, .19);
      for (let row = 0; row < 6; row++) {
        const color = [0x72d4ff, 0xa886fa, 0xf5c178][row % 3];
        const lamp = box(color, mast, .38 + row * .20, z - .118, .093, .128, .04);
        lamp.material = lamp.material.clone();
        lamp.material.emissive.setHex(color);
        lamp.material.emissiveIntensity = 1.2;
      }
    }
    for (const x of [-3.0, -1.50, 1.50, 3.0])
      light(0xb2a3ff, x, .16, -1.71, .094);
  }

  function pearls() {
    for (const side of [-1, 1]) {
      const x = side * 2.15, z = -.37;
      box(0xfab6cf, x, .24, z, .55, .48, .52);
      box(GOLD, x, .49, z, .58, .049, .56);
      const blooms = [[-.27, 1.29, 0], [.14, 1.18, -.06], [.23, 1.60, .14], [-.11, 1.74, .01],
        [.03, 1.42, .19], [-.14, 1.09, .20]];
      for (const [index, [dx, y, dz]] of blooms.entries()) {
        const color = [0xf68ab3, 0xffdae3, 0xd1a5f1][index % 3];
        rounded(color, x + side * dx, y, z + dz, .196, .25, .184);
        rounded(GOLD, x + side * dx, y - .235, z + dz, .028, .034, .029);
        limb(decor, GOLD, [x, .52, z], [x + side * dx, y - .24, z + dz], .008);
      }
    }
  }

  function bales() {
    for (const side of [-1, 1]) {
      const x = side * 2.09, z = -.48;
      box(0xd2a155, x, .22, z, .94, .42, .70);
      box(0xefc877, x, .415, z, .95, .046, .71);
      for (const dx of [-.28, .29]) {
        box(0xad7b55, x + dx, .219, z - .354, .043, .421, .014);
        box(0xad7b55, x + dx, .442, z, .043, .014, .714);
      }
      const stem = x - side * .18;
      for (let i = 0; i < 7; i++) {
        const angle = i * Math.PI * 2 / 7;
        const dx = Math.cos(angle) * .154, dy = Math.sin(angle) * .154;
        rounded(0xefb23c, stem + dx, .87 + dy, z - .16, .105, .085, .052);
      }
      rounded(0x814633, stem, .87, z - .204, .103, .099, .038);
      limb(decor, 0x739056, [stem, .435, z], [stem, .76, z - .16], .023);
      const lantern = x + side * .26;
      box(0x7f5650, lantern, .50, z, .25, .105, .26);
      light(0xffbc68, lantern, .645, z, .105);
      box(0x7f5650, lantern, .793, z, .255, .10, .255);
    }
  }

  const scenes = { caio: books, rafa: danceLights, bia: pearls, luiza: bales };
  scenes[matchId]();
}
