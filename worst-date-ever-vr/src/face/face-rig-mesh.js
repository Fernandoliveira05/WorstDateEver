/**
 * Geometry for the low-poly face rig.
 *
 * Everything the face needs (lips, mouth interior, teeth, tongue, eyelids,
 * sclerae, pupils, lashes, brows and cheeks) lives in ONE indexed
 * BufferGeometry with vertex colours, so a whole face is a single draw call.
 * The face itself is a ~150 vertex / ~150 triangle mesh; update() only rewrites
 * the position buffer, never allocates, and is driven by the shared 18-param
 * contract.
 *
 * Coordinates are metres in "face space": origin at the front of the eye line,
 * +X to the character's right, +Y up, +Z out of the face. The geometry is
 * attached under a group whose world scale is 1, so these are real metres.
 */

const LIP_COLS = 12;
const INNER_COLS = 6;
const TEETH_COLS = 4;
const TONGUE_COLS = 3;
const BROW_COLS = 3;

const PALETTE = {
  mouth: 0x2a1114,
  teeth: 0xf2ecdd,
  tongue: 0xb05f63,
  sclera: 0xf3ead9,
  pupil: 0x281b13
};

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function createFaceMesh(THREE, anchors) {
  const positions = [];
  const colors = [];
  const indices = [];
  const tint = new THREE.Color();
  const skin = new THREE.Color(anchors.skinColor);
  const brow = new THREE.Color(anchors.browColor);
  const lip = skin.clone().lerp(new THREE.Color(0x6f3436), 0.58);
  const lash = brow.clone().multiplyScalar(0.65);

  const pushColor = hexOrColor => {
    if (hexOrColor.isColor) tint.copy(hexOrColor);
    else tint.setHex(hexOrColor);
    colors.push(tint.r, tint.g, tint.b);
  };

  function grid(cols, rows, colour) {
    const start = positions.length / 3;
    for (let row = 0; row <= rows; row++)
      for (let col = 0; col <= cols; col++) {
        positions.push(0, 0, 0);
        pushColor(colour);
      }
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const a = start + row * (cols + 1) + col;
        const d = a + cols + 1;
        indices.push(a, d, a + 1, a + 1, d, d + 1);
      }
    return { start, cols, rows };
  }

  function disc(sides, colour) {
    const start = positions.length / 3;
    positions.push(0, 0, 0);
    pushColor(colour);
    for (let i = 0; i <= sides; i++) {
      positions.push(0, 0, 0);
      pushColor(colour);
    }
    for (let i = 0; i < sides; i++) indices.push(start, start + 1 + i, start + 2 + i);
    return { start, sides };
  }

  const parts = {
    lipsUpper: grid(LIP_COLS, 1, lip),
    lipsLower: grid(LIP_COLS, 1, lip),
    seam: grid(INNER_COLS, 1, PALETTE.mouth),
    inner: grid(INNER_COLS, 1, PALETTE.mouth),
    teeth: grid(TEETH_COLS, 1, PALETTE.teeth),
    tongue: grid(TONGUE_COLS, 1, PALETTE.tongue),
    eyeOutlineL: disc(8, lash),
    eyeOutlineR: disc(8, lash),
    scleraL: disc(8, PALETTE.sclera),
    scleraR: disc(8, PALETTE.sclera),
    pupilL: disc(6, PALETTE.pupil),
    pupilR: disc(6, PALETTE.pupil),
    lidL: grid(1, 1, skin),
    lidR: grid(1, 1, skin),
    lashL: grid(1, 1, lash),
    lashR: grid(1, 1, lash),
    browL: grid(BROW_COLS, 1, brow),
    browR: grid(BROW_COLS, 1, brow),
    cheekL: disc(6, skin),
    cheekR: disc(6, skin)
  };

  const geometry = new THREE.BufferGeometry();
  const position = new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3);
  position.array.set(positions);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(colors), 3));
  // Face parts are flat panels looking out of the face. A constant normal keeps
  // MeshLambert lighting stable without recomputing normals every frame.
  const normal = new Float32Array(positions.length);
  for (let i = 2; i < normal.length; i += 3) normal[i] = 1;
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, anchors.mouthY / 2, 0), 0.30);

  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Face rig mesh';
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const state = {
    mouthGap: 0,
    lowerLipY: 0,
    upperLipY: 0,
    lidCoverageL: 0,
    lidCoverageR: 0,
    pupilX: 0,
    pupilY: 0,
    browY: 0,
    open: 0,
    triangles: indices.length / 3,
    vertices: positions.length / 3,
    drawCalls: 1
  };

  const eyeSpan = anchors.eyeSpan;
  const eyeH = anchors.eyeHeight;
  const eyeW = anchors.eyeWidth;
  const mouthY0 = anchors.mouthY;
  const mouthZ = anchors.mouthZ;
  const browY0 = anchors.browY;
  const browZ = anchors.browZ;

  function setGrid(part, row, col, x, y, z) {
    const i = (part.start + row * (part.cols + 1) + col) * 3;
    position.array[i] = x;
    position.array[i + 1] = y;
    position.array[i + 2] = z;
  }

  function setDisc(part, index, x, y, z) {
    const i = (part.start + index) * 3;
    position.array[i] = x;
    position.array[i + 1] = y;
    position.array[i + 2] = z;
  }

  function writeLid(part, side, top, bottom, z, halfWidth) {
    const x0 = side * eyeSpan - halfWidth;
    const x1 = side * eyeSpan + halfWidth;
    setGrid(part, 0, 0, x0, top, z);
    setGrid(part, 0, 1, x1, top, z);
    setGrid(part, 1, 0, x0, bottom, z);
    setGrid(part, 1, 1, x1, bottom, z);
  }

  function writeDisc(part, cx, cy, cz, rx, ry, rotation = 0) {
    setDisc(part, 0, cx, cy, cz);
    const sides = part.sides;
    for (let i = 0; i <= sides; i++) {
      const angle = rotation + i * Math.PI * 2 / sides;
      setDisc(part, 1 + i, cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry, cz);
    }
  }

  /**
   * values is a Float32Array laid out like face-rig.js's FACE_PARAMS:
   * jaw, lipOpen, lipWidth, lipRound, lipPress, lowerLipTuck, upperLipRaise,
   * tongueUp, smile, frown, sneer, blinkL, blinkR, browRaise, browFurrow,
   * browSad, cheekPuff.
   */
  function write(values, gazeX, gazeY, idleBlinkL, idleBlinkR) {
    const jaw = values[0], lipOpen = values[1], lipWidth = values[2], lipRound = values[3];
    const lipPress = values[4], lowerLipTuck = values[5], upperLipRaise = values[6];
    const tongueUp = values[7], smile = values[8], frown = values[9], sneer = values[10];
    const blinkL = Math.max(values[11], idleBlinkL);
    const blinkR = Math.max(values[12], idleBlinkR);
    const browRaise = values[13], browFurrow = values[14], browSad = values[15];
    const cheekPuff = values[16];

    // Mouth aperture. lipPress squeezes the lips shut even when the jaw opens.
    let open = jaw * 0.022 + lipOpen * 0.011;
    open *= 1 - 0.97 * lipPress;
    const pressFlatten = 1 - 0.45 * lipPress;
    const mouthW = anchors.mouthWidth * (1 + 0.16 * lipWidth - 0.28 * lipRound + 0.03 * smile);
    const halfW = mouthW * 0.5;
    const tuck = lowerLipTuck;
    const upperLift = upperLipRaise * 0.004;

    let upperCenter = 0, lowerCenter = 0;
    for (let col = 0; col <= LIP_COLS; col++) {
      const u = col / LIP_COLS;
      const s = u * 2 - 1;
      const edge = 1 - Math.abs(s);
      const x = s * halfW;

      const corner = smile * 0.0125 - frown * 0.0105 +
        (s < 0 ? sneer * 0.0055 : -sneer * 0.0012);
      const bow = 0.0018 * edge * edge; // cupid's bow
      const baseY = mouthY0 + corner + bow + lipPress * 0.0006;
      const taper = 0.28 + 0.72 * edge;
      const gap = open * (0.10 + 0.90 * edge);
      const upperInner = baseY + gap * 0.30 + upperLift;
      const lowerInner = baseY - 0.0006 - gap * 0.70;
      const upperThick = 0.0052 * taper * (1 + upperLipRaise * 0.85 - lipPress * 0.30 + lipRound * 0.16) * pressFlatten;
      const lowerThick = 0.0064 * taper * (1 - tuck * 0.75 - lipPress * 0.35 + smile * 0.20) * pressFlatten;
      const upperOuter = upperInner + upperThick;
      const lowerOuter = lowerInner - lowerThick;

      const bulge = (lipRound * 0.006 + upperLipRaise * 0.0008) * edge;
      const cornerBack = s * s * -0.0018;
      const zOuter = mouthZ + 0.0006 + bulge + cornerBack;
      const zInner = mouthZ - 0.0004 + bulge * 0.7 + cornerBack;
      const zLowerInner = zInner - tuck * 0.0035;
      const zLowerOuter = zOuter - tuck * 0.0042;

      setGrid(parts.lipsUpper, 0, col, x, upperOuter, zOuter);
      setGrid(parts.lipsUpper, 1, col, x, upperInner, zInner);
      setGrid(parts.lipsLower, 0, col, x, lowerInner, zLowerInner);
      setGrid(parts.lipsLower, 1, col, x, lowerOuter, zLowerOuter);
      if (col === LIP_COLS / 2) {
        upperCenter = upperInner;
        lowerCenter = lowerInner;
      }

      // Inner mouth: a dark panel just behind the lips.
      if (col <= INNER_COLS) {
        const cu = col / INNER_COLS;
        const cs = cu * 2 - 1;
        const cEdge = 1 - Math.abs(cs);
        const cx = cs * halfW * 0.94;
        const cCorner = smile * 0.0125 - frown * 0.0105 +
          (cs < 0 ? sneer * 0.0055 : -sneer * 0.0012);
        const cBase = mouthY0 + cCorner + 0.0018 * cEdge * cEdge + lipPress * 0.0006;
        const cGap = open * (0.10 + 0.90 * cEdge);
        const cUpper = cBase + cGap * 0.30 + upperLift - 0.0006;
        const cLower = cBase - 0.0008 - cGap * 0.70 + 0.0006;
        const cz = mouthZ - 0.0003 + cEdge * (lipRound * 0.003 - tuck * 0.001) - Math.abs(cs) * 0.0014;
        setGrid(parts.inner, 0, col, cx, cUpper, cz);
        setGrid(parts.inner, 1, col, cx, cLower, cz);

        // Upper teeth row, only as tall as the aperture (or an upper-lip sneer).
        if (col <= TEETH_COLS) {
          const tu = col / TEETH_COLS;
          const ts = tu * 2 - 1;
          const tx = ts * halfW * 0.66;
          const tBase = mouthY0 + cCorner * 0.55 + 0.0012 * (1 - Math.abs(ts));
          const toothH = Math.min(0.0062, cGap * 0.72 + upperLipRaise * 0.0045);
          const tTop = tBase + cGap * 0.30 + upperLift - 0.0005;
          const tz = mouthZ + 0.0004 + Math.abs(ts) * -0.0010;
          setGrid(parts.teeth, 0, col, tx, tTop, tz);
          setGrid(parts.teeth, 1, col, tx, tTop - toothH, tz);
        }

        // Tongue: rises from the floor of the mouth; tongueUp lifts the tip.
        if (col <= TONGUE_COLS) {
          const gu = col / TONGUE_COLS;
          const gs = gu * 2 - 1;
          const gx = gs * halfW * 0.48;
          const gBottom = cLower + 0.0003;
          const tongueH = Math.min(cGap * 0.55 + tongueUp * 0.0085, cGap * 0.92 + 0.0002);
          const gz = mouthZ + 0.0001 + Math.abs(gs) * -0.0010 - tongueUp * 0.0008;
          setGrid(parts.tongue, 0, col, gx, gBottom + tongueH, gz - tongueUp * 0.0008);
          setGrid(parts.tongue, 1, col, gx, gBottom, gz);
        }
      }
    }

    // A dark seam makes a closed mouth read as a mouth instead of a lip patch.
    const seamH = Math.max(0.00012, 0.0011 - open * 0.85);
    for (let col = 0; col <= INNER_COLS; col++) {
      const cu = col / INNER_COLS;
      const cs = cu * 2 - 1;
      const cEdge = 1 - Math.abs(cs);
      const sx = cs * halfW * 0.93;
      const corner = smile * 0.0125 - frown * 0.0105 +
        (cs < 0 ? sneer * 0.0055 : -sneer * 0.0012);
      const baseY = mouthY0 + corner + 0.0018 * cEdge * cEdge + lipPress * 0.0006;
      const sz = mouthZ + 0.0011 + cEdge * lipRound * 0.0025 - Math.abs(cs) * 0.0016 -
        (open > 0.004 ? 0.006 : 0);
      setGrid(parts.seam, 0, col, sx, baseY + seamH * 0.5, sz);
      setGrid(parts.seam, 1, col, sx, baseY - seamH * 0.5, sz);
    }

    // Eyes: a dark outline, a warm white sclera and a movable pupil. The whole
    // stack sits 2-4 mm in front of the sampled skin surface.
    const halfEyeW = eyeW * 0.5;
    const outlineZ = 0.0018;
    const scleraZ = 0.0024;
    const pupilZ = 0.0032;
    const outlineRX = eyeW * 0.56;
    const outlineRY = eyeH * 0.345;
    const scleraRX = eyeW * 0.485;
    const scleraRY = eyeH * 0.285;
    const pupilRX = eyeW * 0.20;
    const pupilRY = eyeH * 0.185;
    for (const side of [-1, 1]) {
      const cx = side * eyeSpan;
      writeDisc(side < 0 ? parts.eyeOutlineL : parts.eyeOutlineR, cx, 0, outlineZ, outlineRX, outlineRY);
      writeDisc(side < 0 ? parts.scleraL : parts.scleraR, cx, 0, scleraZ, scleraRX, scleraRY);
      writeDisc(side < 0 ? parts.pupilL : parts.pupilR,
        cx + gazeX, gazeY, pupilZ, pupilRX, pupilRY);
    }

    const lidTop = eyeH * 0.5 + 0.0018;
    const lidWidth = halfEyeW + 0.0030;
    const lidTravel = eyeH + 0.0035;
    const lidBottomL = lidTop - lidTravel * clamp01(blinkL);
    const lidBottomR = lidTop - lidTravel * clamp01(blinkR);
    writeLid(parts.lidL, -1, lidTop, lidBottomL, 0.0042, lidWidth);
    writeLid(parts.lidR, 1, lidTop, lidBottomR, 0.0042, lidWidth);
    // Eyelash line rides with the lid bottom.
    // Only drawn while the lid is moving: at rest it would float as a dark
    // stroke above the open eye.
    const lashL = 0.0016 * Math.min(1, clamp01(blinkL) * 4);
    const lashR = 0.0016 * Math.min(1, clamp01(blinkR) * 4);
    writeLid(parts.lashL, -1, lidBottomL + lashL * 0.5, lidBottomL - lashL * 0.5, 0.0046, lidWidth);
    writeLid(parts.lashR, 1, lidBottomR + lashR * 0.5, lidBottomR - lashR * 0.5, 0.0046, lidWidth);

    // Brows. browRaise lifts, browFurrow pinches the inner ends down,
    // browSad lifts the inner ends and drops the outer ends.
    const browThick = 0.0062 * (1 + browRaise * 0.10);
    for (const side of [-1, 1]) {
      const part = side < 0 ? parts.browL : parts.browR;
      const centerX = side * eyeSpan;
      const halfBrow = anchors.browWidth;
      for (let col = 0; col <= BROW_COLS; col++) {
        const u = col / BROW_COLS;
        const x = centerX + (u - 0.5) * 2 * halfBrow;
        // 0 at the inner end, 1 at the outer end.
        const outer = side > 0 ? u : 1 - u;
        const inner = 1 - outer;
        const pinch = browFurrow * (-0.0042 * inner + 0.0012 * outer);
        const sad = browSad * (0.0065 * inner - 0.0048 * outer);
        const lift = browRaise * 0.0068;
        const angle = (outer - 0.5) * 0.0034;
        const xPinch = -side * browFurrow * 0.0035 * inner;
        const thick = browThick * (0.65 + 0.35 * Math.sin(Math.PI * u));
        const y = browY0 + lift + pinch + sad + angle + thick * 0.5;
        const z = browZ + 0.0012 * (1 - Math.abs(outer * 2 - 1));
        setGrid(part, 0, col, x + xPinch, y, z);
        setGrid(part, 1, col, x + xPinch, y - thick, z);
      }
    }

    // Cheeks swell outwards with cheekPuff; at rest the discs collapse to a
    // point so they cost nothing visually.
    const cheekR = cheekPuff * 0.020;
    const cheekX = anchors.mouthWidth * 0.5 + 0.016;
    writeDisc(parts.cheekL, -cheekX, mouthY0 + 0.020, mouthZ - 0.0018, cheekR, cheekR * 0.78);
    writeDisc(parts.cheekR, cheekX, mouthY0 + 0.020, mouthZ - 0.0018, cheekR, cheekR * 0.78);

    position.needsUpdate = true;

    state.mouthGap = upperCenter - lowerCenter;
    state.lowerLipY = mouthY0 - 0.0008 - open * 0.70 -
      0.0064 * (1 - tuck * 0.75 - lipPress * 0.35 + smile * 0.20) * pressFlatten;
    state.upperLipY = upperCenter;
    state.lidCoverageL = clamp01((lidTop - lidBottomL) / eyeH);
    state.lidCoverageR = clamp01((lidTop - lidBottomR) / eyeH);
    state.pupilX = gazeX;
    state.pupilY = gazeY;
    state.browY = browY0 + browRaise * 0.0068;
    state.open = open;
    return state;
  }

  return { mesh, geometry, material, write, state, parts };
}
