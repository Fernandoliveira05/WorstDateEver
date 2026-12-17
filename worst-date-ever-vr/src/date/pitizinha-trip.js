/**
 * Pitizinha trip — the only drug in the game, and an easter egg that ALWAYS
 * happens once it is taken.
 *
 * The date starts sober. After the conversation has been going for a while the
 * venue starts to breathe and drift in colour, grass and glowing mushrooms grow
 * over the tablecloth, the restaurant burns away from the edges (a world-space
 * dissolve injected into the venue's own materials, so it works on every venue
 * no matter how the meshes were batched), and the player is left at the same
 * table on top of a giant mushroom mountain. The date keeps talking (the LLM
 * gets `world.trip.phase`), but now she is a mushroom.
 *
 * On the mountain: a winged cat crosses the sky, uncanny things appear out of
 * nowhere (an eye in the sky, faceless diners standing at the edge, the table
 * mushrooms opening their eyes, the dog grinning with human teeth), objects the
 * date mentions pop into the sky, and the mushroom turns into a nightmare for a
 * few seconds before snapping back as if nothing happened.
 *
 * The wine glass is the anchor: it is the only thing identical in both worlds.
 * When it glows, each sip brings part of the restaurant back.
 *
 * Assets: public/assets/trip/pitizinha-trip.glb (Blender source in
 * assets/source/pitizinha-trip) and public/assets/audio/trip/*.ogg.
 *
 * The player never moves; the world assembles and disassembles around them.
 * Pure helpers are exported for tests; everything that needs THREE or the DOM
 * lives inside createPitizinhaTrip.
 */
import { outputContext } from '../game-audio.js';
import { layerBus, loadAudioBuffer } from '../audio-design.mjs';

export const TRIP_DRUG = 'pitizinha';

// Seconds of seated conversation per stage: 30 s of a normal date, a 10 s
// intro (onset + table + melt), 30 s in the mushroom world, then a slow return.
export const TRIP_TIMELINE = Object.freeze({
  sober: 30,      // a normal date
  onset: 3,       // venue breathes and drifts in colour, the voice starts to warp
  table: 3,       // tablecloth turns to grass, mushrooms sprout on the table
  melt: 4,        // the restaurant burns away, the mountain rises, the date turns
  mountain: 30,   // the mushroom world
  returning: 10,  // the world fades back to the venue, step by step
  scareAfter: 15, // seconds on the mountain before the nightmare
  scareLength: 5  // blackout: only the red eyes and mouth, lunging at the player
});
export const REDUCED_TIMELINE = TRIP_TIMELINE;

export const TRIP_PHASES = Object.freeze(['sober', 'onset', 'table', 'melting', 'mountain', 'scare', 'returning', 'back']);

export const TRIP_ASSETS = Object.freeze({
  model: 'assets/trip/pitizinha-trip.glb',
  pad: 'file:assets/audio/trip/trip-pad.ogg',
  drone: 'file:assets/audio/trip/trip-scare-drone.ogg',
  sting: 'file:assets/audio/trip/trip-scare-sting.ogg',
  eerie: 'file:assets/audio/trip/trip-eerie.ogg',
  meow: 'file:assets/audio/trip/trip-meow.ogg',
  thud: 'file:assets/audio/trip/trip-thud.ogg',
  sip: 'file:assets/audio/trip/trip-sip.ogg'
});

// Per-date tint for the mushroom version of each persona (cap, dress, hair).
export const MUSHROOM_LOOKS = Object.freeze({
  bia: { cap: 0xff6f59, dress: 0xe9c46a, hair: 0xe0a93a },
  caio: { cap: 0xffb03b, dress: 0x3d5a80, hair: 0x2e1a12 },
  rafa: { cap: 0xb48cff, dress: 0x264653, hair: 0x1a1a1a },
  luiza: { cap: 0xff8ad8, dress: 0x2a9d8f, hair: 0x8a3b12 }
});

// Words in the date's lines that make things appear in the sky.
export const MENTIONED_OBJECTS = Object.freeze([
  { id: 'dog', pattern: /\b(cachorr\w*|c[aã]ozinho|cão|doguinho|pet)\b/i },
  { id: 'pizza', pattern: /\bpizz\w*/i },
  { id: 'cat', pattern: /\b(gat[oa]s?|gatinh\w*)\b/i }
]);

export const clamp01 = value => Math.max(0, Math.min(1, value));
export const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const backOut = t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

/** Which objects a line of dialogue conjures (ids from MENTIONED_OBJECTS). */
export function mentionedObjects(line) {
  if (!line) return [];
  return MENTIONED_OBJECTS.filter(item => item.pattern.test(line)).map(item => item.id);
}

/**
 * Pure stage evaluation from the trip clock. `clock` counts seated
 * conversation seconds. `returning` goes 0..1 while the world fades back.
 */
export function tripStage(clock, { reduced = false } = {}) {
  const T = reduced ? REDUCED_TIMELINE : TRIP_TIMELINE;
  const onsetAt = T.sober, tableAt = onsetAt + T.onset, meltAt = tableAt + T.table, mountainAt = meltAt + T.melt;
  const returnAt = mountainAt + T.mountain, backAt = returnAt + T.returning;
  const none = { onset: 0, table: 0, melt: 0, mountain: 0, returning: 0 };
  if (clock < onsetAt) return { phase: 'sober', ...none };
  if (clock >= backAt) return { phase: 'back', ...none, returning: 1 };
  const onset = clamp01((clock - onsetAt) / T.onset);
  const table = clamp01((clock - tableAt) / T.table);
  const melt = clamp01((clock - meltAt) / T.melt);
  if (clock < tableAt) return { phase: 'onset', ...none, onset };
  if (clock < meltAt) return { phase: 'table', ...none, onset: 1, table };
  if (clock < mountainAt) return { phase: 'melting', ...none, onset: 1, table: 1, melt };
  if (clock < returnAt) return { phase: 'mountain', ...none, onset: 1, table: 1, melt: 1, mountain: clock - mountainAt };
  return { phase: 'returning', onset: 1, table: 1, melt: 1, mountain: T.mountain, returning: (clock - returnAt) / T.returning };
}

/** How far each layer has come back (0 tripping .. 1 normal): the date and the
 * table first, then the floor, then the room around them. */
export function returnSteps(returning) {
  return [
    ease(clamp01(returning / .45)),
    ease(clamp01((returning - .2) / .5)),
    ease(clamp01((returning - .4) / .6))
  ];
}

/** The nightmare on the mountain: the screen snaps to black in 0.35 s, holds,
 * then snaps back to normal at the end. */
export function scareAmount(mountainSeconds, { reduced = false, allowed = true } = {}) {
  if (!allowed || mountainSeconds <= 0) return 0;
  const T = reduced ? REDUCED_TIMELINE : TRIP_TIMELINE;
  const t = mountainSeconds - T.scareAfter;
  if (t < 0 || t > T.scareLength) return 0;
  if (t > T.scareLength - .15) return clamp01((T.scareLength - t) / .15);
  return clamp01(t / .35);
}

/** How far the face has lunged at the player (0 at the date's seat .. 1 in
 * the player's face): a slow creep, then a fast lunge in the last second and a half. */
export function scareLunge(mountainSeconds, { reduced = false } = {}) {
  const T = reduced ? REDUCED_TIMELINE : TRIP_TIMELINE;
  const t = mountainSeconds - T.scareAfter;
  if (t < 0 || t > T.scareLength) return 0;
  const rush = T.scareLength - 1.5;
  return .35 * ease(clamp01(t / rush)) + .65 * ease(clamp01((t - rush) / 1.3));
}

/** Kept for the venue hooks: the return is automatic now, there is no glass. */
export function glassReady() { return false; }

// --- shaders ----------------------------------------------------------------

const DISSOLVE_PARS_VERTEX = /* glsl */`
varying vec3 vTripWorld;
uniform float uTripWobble;
uniform float uTripTime;
`;
const DISSOLVE_VERTEX = /* glsl */`
{
  vec4 tripP = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    tripP = batchingMatrix * tripP;
  #endif
  #ifdef USE_INSTANCING
    tripP = instanceMatrix * tripP;
  #endif
  vTripWorld = ( modelMatrix * tripP ).xyz;
}
`;
const DISSOLVE_BREATHE = /* glsl */`
#include <begin_vertex>
if ( uTripWobble > 0.0 ) {
  vec4 tripW0 = modelMatrix * vec4( position, 1.0 );
  float tripB = sin( uTripTime * 1.3 + tripW0.x * 1.7 + tripW0.z * 1.3 ) * 0.5 + 0.5;
  transformed += normal * tripB * uTripWobble * 0.035;
}
`;
const DISSOLVE_PARS_FRAGMENT = /* glsl */`
varying vec3 vTripWorld;
uniform float uTripOn;
uniform vec3 uTripCenter;
uniform vec2 uTripAxis;
uniform vec2 uTripHalf;
uniform float uTripRadius;
uniform float uTripHeight;
uniform float uTripFloor;
uniform float uTripTime;
uniform float uTripHue;
float tripHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float tripNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( tripHash( i ), tripHash( i + vec2( 1, 0 ) ), f.x ), mix( tripHash( i + vec2( 0, 1 ) ), tripHash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
vec3 tripRainbow( float h ) { return clamp( abs( mod( h * 6.0 + vec3( 0.0, 4.0, 2.0 ), 6.0 ) - 3.0 ) - 1.0, 0.0, 1.0 ); }
vec3 tripHueShift( vec3 c, float a ) {
  const vec3 k = vec3( 0.57735 );
  float ca = cos( a );
  return c * ca + cross( k, c ) * sin( a ) + k * dot( k, c ) * ( 1.0 - ca );
}
float tripGlow = 0.0;
`;
const DISSOLVE_FRAGMENT = /* glsl */`
if ( uTripOn > 0.5 ) {
  // Elliptic keep-zone along the table axis: the table and the two chairs survive.
  vec2 tripRel = vTripWorld.xz - uTripCenter.xz;
  float tripAlong = dot( tripRel, uTripAxis );
  float tripSide = dot( tripRel, vec2( -uTripAxis.y, uTripAxis.x ) );
  float tripD = length( vec2( tripSide / uTripHalf.x, tripAlong / uTripHalf.y ) );
  float tripN = tripNoise( vTripWorld.xz * 1.7 + vTripWorld.y * 2.3 + uTripTime * 0.35 ) - 0.5;
  float tripCut = min( ( uTripRadius - tripD ) * uTripHalf.x + tripN * 0.6, uTripHeight + tripN * 0.35 - vTripWorld.y );
  if ( vTripWorld.y < uTripFloor ) tripCut = -1.0;
  if ( tripCut < 0.0 ) discard;
  tripGlow = 1.0 - smoothstep( 0.0, 0.32, tripCut );
}
`;
const DISSOLVE_OUTPUT = /* glsl */`
if ( uTripOn > 0.5 ) {
  if ( uTripHue > 0.0 ) gl_FragColor.rgb = max( tripHueShift( gl_FragColor.rgb, uTripHue ), 0.0 );
  vec3 tripEdge = tripRainbow( fract( atan( vTripWorld.z - uTripCenter.z, vTripWorld.x - uTripCenter.x ) * 0.3183 + uTripTime * 0.15 + vTripWorld.y * 0.2 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, tripEdge * 2.2, tripGlow * 0.85 );
}
#include <dithering_fragment>
`;

const TOON_VERTEX = /* glsl */`
#include <common>
#include <morphtarget_pars_vertex>
varying vec3 vNormalW;
varying vec3 vWorld;
#ifdef USE_TRIP_COLOR
attribute vec3 color;
varying vec3 vColor;
#endif
void main() {
  vec3 transformed = position;
  vec4 local = vec4( transformed, 1.0 );
  vec3 n = normal;
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    n = mat3( instanceMatrix ) * n;
  #endif
  vec4 world = modelMatrix * local;
  vWorld = world.xyz;
  vNormalW = normalize( mat3( modelMatrix ) * n );
  #ifdef USE_TRIP_COLOR
    vColor = color;
  #endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const TOON_FRAGMENT = /* glsl */`
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uOpacity;
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uCreep;
uniform float uFade;
varying vec3 vNormalW;
varying vec3 vWorld;
#ifdef USE_TRIP_COLOR
varying vec3 vColor;
#endif
void main() {
  vec3 base = uColor;
  #ifdef USE_TRIP_COLOR
    base *= vColor;
  #endif
  vec3 n = normalize( vNormalW );
  if ( !gl_FrontFacing ) n = -n;
  float sun = max( dot( n, normalize( uSun ) ), 0.0 );
  vec3 light = mix( uGround, uSky, n.y * 0.5 + 0.5 ) + vec3( 0.55 ) * sun;
  vec3 color = base * light;
  // The nightmare drains the colour and soaks it in red.
  float lum = dot( color, vec3( 0.299, 0.587, 0.114 ) );
  color = mix( color, vec3( lum * 0.55, lum * 0.08, lum * 0.1 ), uCreep * 0.75 );
  color += uEmissive;
  float fog = smoothstep( uFogNear, uFogFar, length( vWorld - cameraPosition ) );
  color = mix( color, uFogColor, fog );
  gl_FragColor = vec4( color, uOpacity * uFade );
  #include <colorspace_fragment>
}
`;

const SKY_VERTEX = 'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const SKY_FRAGMENT = /* glsl */`
varying vec3 vD;
uniform float uTime, uAmt, uCreep;
vec3 hsv( vec3 c ) { vec4 K = vec4( 1., 2. / 3., 1. / 3., 3. ); vec3 p = abs( fract( c.xxx + K.xyz ) * 6. - K.www ); return c.z * mix( K.xxx, clamp( p - K.xxx, 0., 1. ), c.y ); }
void main() {
  vec3 d = normalize( vD ); float a = atan( d.z, d.x ); float h = d.y;
  float sw = sin( a * 4. + h * 7. - uTime * .5 ) * .5 + .5;
  float rg = sin( h * 16. + sw * 4. + uTime * .7 ) * .5 + .5;
  vec3 c = hsv( vec3( fract( .82 + h * .25 + sw * .12 + uTime * .02 ), .32 + .32 * rg, .93 ) );
  c = mix( c, vec3( 1., .9, .96 ), smoothstep( .3, 0., abs( h + .05 ) ) * .55 );
  vec3 blood = vec3( .16, .01, .025 ) + vec3( .35, 0., .02 ) * rg * smoothstep( -.2, .4, h ) + vec3( .25, .02, .03 ) * smoothstep( .25, 0., abs( h + .05 ) );
  c = mix( c, blood, uCreep );
  gl_FragColor = vec4( c, uAmt );
}
`;

const VIGNETTE_FRAGMENT = /* glsl */`
uniform float uOpacity; uniform float uBlack; uniform float uTime; varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d = length( p * vec2( 1.08, 1.0 ) );
  float v = smoothstep( 0.25, 0.95, d ) * ( 0.85 + 0.15 * sin( uTime * 13.0 ) * sin( uTime * 5.1 ) );
  // The blackout: pitch black everywhere, a red bruise at the rim.
  vec3 c = mix( vec3( 0.28, 0.0, 0.03 ), vec3( 0.03 * v, 0.0, 0.0 ), uBlack );
  gl_FragColor = vec4( c, max( v * uOpacity, uBlack ) );
}`;

// --- the trip ----------------------------------------------------------------

export function createPitizinhaTrip(THREE, {
  group, scene = null, camera, perspectiveCamera = null, date, persona = null,
  tableCenter, playerSeat, dateSeat, surfaceHeight = .78, picnic = false,
  keep = [], reduced = () => false, audioContext = null, music = null,
  onPhase = () => {}, loadModel = null
}) {
  const T0 = reduced() ? REDUCED_TIMELINE : TRIP_TIMELINE;
  const up = new THREE.Vector3(0, 1, 0);
  const center = new THREE.Vector3(tableCenter.x, 0, tableCenter.z);
  const forward = new THREE.Vector3().subVectors(dateSeat, playerSeat).setY(0);
  if (forward.lengthSq() < 1e-4) forward.set(0, 0, -1);
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(forward, up).normalize();
  const seatGap = playerSeat.distanceTo(dateSeat);
  const tableRadius = THREE.MathUtils.clamp(seatGap * .27, .32, .6);
  const look = MUSHROOM_LOOKS[persona?.id] ?? MUSHROOM_LOOKS.bia;

  const root = new THREE.Group();
  root.name = 'Pitizinha trip';
  root.userData.candyExempt = true;
  group.add(root);

  const state = {
    clock: 0, sips: 0, phase: 'sober', lastPhase: null, creep: 0, glass: 0, ready: false,
    loaded: false, failed: false, prepared: false, finished: false, mountainSeconds: 0,
    stage: tripStage(0), returnStep: 0, returnT: 0, back: 0, melt: 0, table: 0, onset: 0,
    lastCaption: '', debug: { patched: 0, hidden: 0, events: 0, cats: 0, scares: 0, spawned: [] }
  };

  // Shared uniforms: the venue dissolve and the trip's own toon materials.
  const dissolve = {
    uTripOn: { value: 0 }, uTripCenter: { value: new THREE.Vector3() }, uTripRadius: { value: 80 },
    uTripAxis: { value: new THREE.Vector2(0, -1) }, uTripHalf: { value: new THREE.Vector2(1, 1) },
    uTripHeight: { value: 30 }, uTripFloor: { value: -10 }, uTripTime: { value: 0 },
    uTripHue: { value: 0 }, uTripWobble: { value: 0 }
  };
  const toon = {
    uSun: { value: new THREE.Vector3(-.5, .85, .3) }, uSky: { value: new THREE.Color(0xfff1fb) },
    uGround: { value: new THREE.Color(0x8a6aa8) }, uFogColor: { value: new THREE.Color(0xffd6f0) },
    uFogNear: { value: 60 }, uFogFar: { value: 230 }, uCreep: { value: 0 }
  };

  const disposables = [];
  const track = item => { disposables.push(item); return item; };

  // --- venue dissolve patching -------------------------------------------
  const patched = new Map(); // material -> previous hooks
  const hiddenUnpatchable = new Map(); // object -> previous visible
  const exempt = new Set([root, ...keep].filter(Boolean));
  const isExempt = object => {
    for (let node = object; node; node = node.parent) {
      if (exempt.has(node) || node.userData?.tripExempt) return true;
    }
    return false;
  };
  const chunksPatchable = material => material && !material.isShaderMaterial && !material.isRawShaderMaterial &&
    !material.isSpriteMaterial && !material.isPointsMaterial && !material.isLineBasicMaterial;

  function patchMaterial(material) {
    if (!chunksPatchable(material) || patched.has(material)) return Boolean(patched.get(material));
    const previous = {
      own: Object.hasOwn(material, 'onBeforeCompile'), onBeforeCompile: material.onBeforeCompile,
      ownKey: Object.hasOwn(material, 'customProgramCacheKey'), customProgramCacheKey: material.customProgramCacheKey
    };
    material.onBeforeCompile = function tripCompile(shader, renderer) {
      previous.onBeforeCompile?.call(this, shader, renderer);
      Object.assign(shader.uniforms, dissolve);
      if (!shader.vertexShader.includes('vTripWorld')) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\n' + DISSOLVE_PARS_VERTEX)
          .replace('#include <begin_vertex>', DISSOLVE_BREATHE)
          .replace('#include <project_vertex>', '#include <project_vertex>\n' + DISSOLVE_VERTEX);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\n' + DISSOLVE_PARS_FRAGMENT)
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + DISSOLVE_FRAGMENT)
          .replace('#include <dithering_fragment>', DISSOLVE_OUTPUT);
      }
    };
    material.customProgramCacheKey = function tripKey() {
      return (previous.customProgramCacheKey?.call(this) ?? '') + '|pitizinha-trip';
    };
    material.needsUpdate = true;
    patched.set(material, previous);
    return true;
  }

  function scanVenue() {
    group.traverse(object => {
      if (isExempt(object) || !(object.isMesh || object.isPoints || object.isLine || object.isSprite)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      let ok = object.isMesh;
      for (const material of materials) ok = patchMaterial(material) && ok;
      if (!ok && !hiddenUnpatchable.has(object)) hiddenUnpatchable.set(object, null);
    });
    state.debug.patched = patched.size;
  }

  function unpatchAll() {
    for (const [material, previous] of patched) {
      if (previous.own) material.onBeforeCompile = previous.onBeforeCompile;
      else delete material.onBeforeCompile;
      if (previous.ownKey) material.customProgramCacheKey = previous.customProgramCacheKey;
      else delete material.customProgramCacheKey;
      material.needsUpdate = true;
    }
    patched.clear();
  }

  // Unpatchable venue objects (custom-shader skies, neon sprites, particles)
  // far from the table are simply hidden while the restaurant is gone.
  // Keep-zone half sizes (metres): across the table and along the seats.
  const keepHalf = new THREE.Vector2(tableRadius + .55, seatGap / 2 + .6);
  const keepRadius = Math.max(keepHalf.x, keepHalf.y);
  const tmp = new THREE.Vector3();
  const faceNow = new THREE.Vector3(), faceGoal = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const centerWorld = new THREE.Vector3();
  const updateCenterWorld = () => {
    group.updateWorldMatrix(true, false);
    axisWorld.copy(forward).transformDirection(group.matrixWorld).setY(0).normalize();
    return group.localToWorld(centerWorld.copy(center));
  };
  const axisWorld = new THREE.Vector3();
  function keepDistance(point) {
    const dx = point.x - centerWorld.x, dz = point.z - centerWorld.z;
    const along = dx * axisWorld.x + dz * axisWorld.z, side = -dx * axisWorld.z + dz * axisWorld.x;
    return Math.hypot(side / keepHalf.x, along / keepHalf.y);
  }
  function hideUnpatchable(hide) {
    for (const [object, previous] of hiddenUnpatchable) {
      if (hide) {
        if (previous !== null) continue;
        object.getWorldPosition(tmp);
        const sphere = object.geometry?.boundingSphere;
        const near = !sphere || sphere.radius < 4 ? keepDistance(tmp) < 1 : false;
        if (near) continue;
        hiddenUnpatchable.set(object, object.visible);
        object.visible = false;
      } else if (previous !== null) {
        object.visible = previous;
        hiddenUnpatchable.set(object, null);
      }
    }
    state.debug.hidden = [...hiddenUnpatchable.values()].filter(value => value !== null).length;
  }

  // --- assets ---------------------------------------------------------------
  const assets = {};
  const base = (() => {
    try { return (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/'); } catch { return '/'; }
  })();

  function toonMaterial(source, { vertexColors = false, color = null, emissive = null, opacity = null, side = null } = {}) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...toon,
        uColor: { value: new THREE.Color(color ?? source?.color ?? 0xffffff) },
        uEmissive: { value: new THREE.Color(emissive ?? 0x000000) },
        uOpacity: { value: opacity ?? source?.opacity ?? 1 },
        uFade: { value: 1 }
      },
      vertexShader: TOON_VERTEX, fragmentShader: TOON_FRAGMENT,
      transparent: (opacity ?? source?.opacity ?? 1) < 1 || Boolean(source?.transparent),
      depthWrite: !((opacity ?? source?.opacity ?? 1) < 1),
      side: side ?? (source?.side ?? THREE.FrontSide), fog: false
    });
    if (vertexColors) material.defines = { USE_TRIP_COLOR: '' };
    if (source?.emissive && source.emissiveIntensity) {
      material.uniforms.uEmissive.value.copy(source.emissive).multiplyScalar(source.emissiveIntensity);
    }
    track(material);
    return material;
  }

  function convert(object) {
    const cache = new Map();
    object.traverse(node => {
      if (!node.isMesh) return;
      const source = node.material;
      if (!cache.has(source)) cache.set(source, toonMaterial(source, {
        vertexColors: Boolean(node.geometry.attributes.color),
        side: /Grass|Skirt|Wing|Lid|Gill/i.test(node.name + source?.name) ? THREE.DoubleSide : null
      }));
      node.material = cache.get(source);
      node.frustumCulled = !/Mountain|Clouds/.test(node.name);
      track(node.geometry);
    });
    return object;
  }

  const uniqueMaterials = object => {
    object.traverse(node => {
      if (!node.isMesh) return;
      node.material = node.material.clone();
      node.material.uniforms = THREE.UniformsUtils.clone(node.material.uniforms);
      for (const key of Object.keys(toon)) node.material.uniforms[key] = toon[key];
      track(node.material);
    });
    return object;
  };

  function named(object, name) { return object.getObjectByName(name); }
  function setColor(object, prefix, hex) {
    object.traverse(node => {
      if (node.isMesh && node.name.startsWith(prefix)) node.material.uniforms.uColor.value.setHex(hex);
    });
  }

  async function load() {
    const url = base + TRIP_ASSETS.model;
    let gltf;
    if (loadModel) gltf = await loadModel(url);
    else {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/libs/meshopt_decoder.module.js')
      ]);
      gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    }
    const scene = gltf.scene;
    const take = name => {
      const node = scene.getObjectByName(name);
      if (!node) throw new Error('pitizinha-trip.glb sem ' + name);
      node.removeFromParent();
      node.position.set(0, 0, 0);
      return convert(node);
    };
    assets.mountain = take('TripMountain');
    assets.clouds = take('TripClouds');
    assets.mushroom = uniqueMaterials(take('MushroomDate'));
    assets.tableMushroom = take('TableMushroom');
    assets.grass = take('GrassTuft');
    assets.cat = take('FlyingCat');
    assets.eye = take('SkyEye');
    assets.faceless = take('FacelessDiner');
    assets.dog = take('Dog');
    assets.pizza = take('Pizza');
    assets.glass = uniqueMaterials(take('WineGlass'));
    build();
    state.loaded = true;
  }

  // --- world construction (after load) -------------------------------------
  const world = new THREE.Group();
  world.name = 'Montanha de cogumelos';
  world.visible = false;
  root.add(world);
  const frame = new THREE.Group(); // table-centred frame, -Z towards the date
  frame.position.copy(center);
  frame.lookAt(center.clone().sub(forward));
  world.add(frame);

  let sky = null, spores = null, vignette = null, mushroom = null, grass = null, glass = null,
    glassHalo = null, glassHit = null, glassLabel = null, cat = null, catTrail = null, eye = null,
    dog = null, pizza = null;
  const tableMushrooms = [];
  const standers = [];
  const eyeGlows = [];
  const extraEyes = [];
  const nightmareFace = [];
  const grassSpots = [];
  let haloTexture = null;

  function canvasTexture(width, height, draw) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    draw(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return track(texture);
  }

  function halo(color, size, opacity = 0) {
    const material = track(new THREE.SpriteMaterial({ map: haloTexture, color, transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
    const sprite = new THREE.Sprite(material);
    sprite.scale.setScalar(size);
    return sprite;
  }

  function build() {
    haloTexture = canvasTexture(128, 128, (g) => {
      const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(.3, 'rgba(255,240,200,.5)');
      gradient.addColorStop(1, 'rgba(255,220,150,0)');
      g.fillStyle = gradient; g.fillRect(0, 0, 128, 128);
    });

    // Sky dome follows the camera; it fades in with the melt.
    sky = new THREE.Mesh(track(new THREE.SphereGeometry(400, 40, 20)), track(new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, transparent: true, fog: false,
      uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uCreep: toon.uCreep },
      vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT
    })));
    sky.renderOrder = -10; sky.frustumCulled = false; sky.visible = false;
    root.add(sky);

    // Mountain and clouds.
    frame.add(assets.mountain, assets.clouds);

    // Spores drift up around the table.
    const count = reduced() ? 120 : 420;
    const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3), speeds = new Float32Array(count);
    const palette = [0xff5d73, 0xffb03b, 0x7cf0c8, 0xb48cff, 0xff8ad8, 0x5fd1ff, 0xffe066].map(hex => new THREE.Color(hex));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, r = 1.6 + Math.random() * 12;
      positions.set([Math.cos(a) * r, -3 + Math.random() * 10, Math.sin(a) * r], i * 3);
      const c = palette[i % palette.length];
      colors.set([c.r, c.g, c.b], i * 3);
      speeds[i] = .15 + Math.random() * .35;
    }
    const sporeGeometry = track(new THREE.BufferGeometry());
    sporeGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    sporeGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    spores = new THREE.Points(sporeGeometry, track(new THREE.PointsMaterial({ size: .09, map: haloTexture,
      vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    spores.userData.speeds = speeds;
    spores.frustumCulled = false;
    frame.add(spores);

    // Table grass (instanced) and the table mushrooms. Positions are probed
    // against the real tabletop while the player is still sober.
    grass = new THREE.InstancedMesh(assets.grass.geometry, assets.grass.material, 320);
    grass.material.side = THREE.DoubleSide;
    grass.count = 0; grass.visible = false; grass.frustumCulled = false;
    root.add(grass);
    const capColors = [0x7cf0c8, 0xff8ad8, 0xffe066, 0x5fd1ff, 0xb48cff, 0xff5d73, 0xffb03b, 0x9fe8d0];
    for (let i = 0; i < 8; i++) {
      const item = uniqueMaterials(assets.tableMushroom.clone(true));
      const capColor = new THREE.Color(capColors[i]);
      item.traverse(node => {
        if (node.isMesh && node.name.startsWith('TM_Cap')) {
          node.material.uniforms.uColor.value.copy(capColor);
          node.material.uniforms.uEmissive.value.copy(capColor).multiplyScalar(.35);
        }
      });
      item.visible = false;
      root.add(item);
      tableMushrooms.push({ item, eyes: named(item, 'TM_Eyes'), hue: Math.random(), size: .08 + (i % 4) * .03,
        home: new THREE.Vector3(), color: capColor });
    }

    // The mushroom date.
    mushroom = assets.mushroom;
    mushroom.visible = false;
    setColor(mushroom, 'MD_Cap', look.cap);
    setColor(mushroom, 'MD_Skirt', look.dress);
    setColor(mushroom, 'MD_Tuft', look.hair);
    root.add(mushroom);
    mushroom.userData.parts = {
      eyes: ['MD_EyeL', 'MD_EyeR'].map(name => named(mushroom, name)),
      mouth: named(mushroom, 'MD_Mouth'),
      cheeks: ['MD_CheekL', 'MD_CheekR'].map(name => named(mushroom, name)).filter(Boolean),
      teeth: named(mushroom, 'MD_Teeth'),
      cap: [], stem: []
    };
    mushroom.traverse(node => {
      if (!node.isMesh) return;
      if (/^MD_Cap$|^MD_Cap\b/.test(node.name)) mushroom.userData.parts.cap.push(node);
      if (/^MD_Stem/.test(node.name)) mushroom.userData.parts.stem.push(node);
    });
    for (let i = 0; i < 12; i++) {
      const pivot = named(mushroom, 'MD_ExtraEye' + i);
      if (!pivot) break;
      pivot.scale.setScalar(.001);
      // Eyes right above the face would overlap the real eyes and the grin.
      const p = pivot.position;
      if (p.y > 1.1 && p.z > .15 && Math.abs(p.x) < .3) continue;
      extraEyes.push({ pivot, delay: Math.random() * .6 });
    }
    for (const pivot of mushroom.userData.parts.eyes) {
      const glow = halo(0xff1a1a, .32);
      glow.material.depthTest = false;
      glow.renderOrder = 20003;
      pivot.add(glow);
      eyeGlows.push(glow);
    }
    // The nightmare face: flat red copies of the eyes and mouth that draw on
    // top of the blackout (renderOrder above it, no depth test). The blackout
    // itself draws over the HUD (renderOrder ~10000) while it lasts.
    const redFace = (object, color, order) => object?.traverse(node => {
      if (!node.isMesh || node.userData.nightmare) return;
      const ghost = new THREE.Mesh(node.geometry, track(new THREE.MeshBasicMaterial({ color, transparent: true,
        depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide })));
      ghost.userData.nightmare = true;
      ghost.renderOrder = order; ghost.frustumCulled = false; ghost.visible = false;
      node.add(ghost);
      nightmareFace.push(ghost);
    });
    for (const pivot of mushroom.userData.parts.eyes) redFace(pivot, 0xff1208, 20002);
    redFace(mushroom.userData.parts.mouth, 0xc4000c, 20001);
    redFace(mushroom.userData.parts.teeth, 0x000000, 20002);
    mushroom.userData.parts.teeth.visible = false;

    // The anchor glass on the player's side of the table.
    glass = assets.glass;
    glass.position.copy(center).addScaledVector(forward, -tableRadius * .55).addScaledVector(right, .2);
    glass.position.y = surfaceHeight + .002;
    glass.visible = false; // the way back is automatic now
    root.add(glass);
    glassHalo = halo(0xffe9a0, .34);
    glassHalo.position.set(0, .12, 0);
    glass.add(glassHalo);
    glassHit = new THREE.Mesh(track(new THREE.SphereGeometry(.13, 10, 8)),
      track(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })));
    glassHit.position.set(0, .1, 0);
    glass.add(glassHit);
    const labelTexture = canvasTexture(512, 112, (g, w, h) => {
      g.fillStyle = 'rgba(32,18,40,.9)';
      g.beginPath(); g.roundRect?.(4, 4, w - 8, h - 8, 40); g.fill();
      g.fillStyle = '#ffe9a0'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '800 46px system-ui, sans-serif';
      g.fillText('Beba da taça para voltar', w / 2, h / 2 + 2, w - 40);
    });
    if (labelTexture) {
      glassLabel = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: labelTexture, transparent: true, opacity: 0,
        depthTest: false, depthWrite: false, toneMapped: false })));
      glassLabel.scale.set(.42, .092, 1);
      glassLabel.position.set(0, .36, 0);
      glassLabel.renderOrder = 30;
      glass.add(glassLabel);
    }

    // Flying cat and its sparkle trail.
    cat = assets.cat; cat.visible = false; frame.add(cat);
    const trailCount = 70;
    const trailPositions = new Float32Array(trailCount * 3), trailColors = new Float32Array(trailCount * 3);
    const trailGeometry = track(new THREE.BufferGeometry());
    trailGeometry.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    trailGeometry.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
    catTrail = new THREE.Points(trailGeometry, track(new THREE.PointsMaterial({ size: .55, map: haloTexture,
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    catTrail.frustumCulled = false; catTrail.visible = false;
    catTrail.userData = { life: new Float32Array(trailCount), base: palette.map(c => c.clone().lerp(new THREE.Color(0xffffff), .35)), index: 0 };
    frame.add(catTrail);

    // Uncanny things.
    eye = assets.eye; eye.visible = false; frame.add(eye);
    const shirts = [0x3d5a80, 0xe9c46a, 0x9d4edd];
    const hair = [0x8a5a2b, 0x1a1a1a, 0xd9a441];
    for (let i = 0; i < 3; i++) {
      const figure = uniqueMaterials(assets.faceless.clone(true));
      figure.traverse(node => {
        if (!node.isMesh) return;
        if (/FD_(Torso|Arm)/.test(node.name)) node.material.uniforms.uColor.value.setHex(shirts[i]);
        if (/FD_Hair/.test(node.name)) node.material.uniforms.uColor.value.setHex(hair[i]);
      });
      figure.visible = false;
      frame.add(figure);
      standers.push({ figure, head: named(figure, 'FD_Head'), on: false });
    }
    dog = uniqueMaterials(assets.dog); dog.visible = false; frame.add(dog);
    named(dog, 'Dog_Grin').visible = false;
    pizza = assets.pizza; pizza.visible = false; frame.add(pizza);

    // Red vignette on the camera for the nightmare.
    if (camera) {
      vignette = new THREE.Mesh(track(new THREE.PlaneGeometry(4, 4)), track(new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0 }, uBlack: { value: 0 }, uTime: dissolve.uTripTime },
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: VIGNETTE_FRAGMENT, transparent: true, depthTest: false, depthWrite: false,
        fog: false, toneMapped: false
      })));
      vignette.position.set(0, 0, -1); vignette.renderOrder = 1000; vignette.frustumCulled = false; vignette.visible = false;
      camera.add(vignette);
    }
  }

  // --- tabletop probe (one ray per frame while sober) ----------------------
  // Only meshes whose bounds reach the tabletop column are tested, so the
  // probe never walks the whole merged venue.
  const probe = { raycaster: new THREE.Raycaster(), tries: 0, max: 900, targets: null };
  probe.raycaster.far = 3;
  function probeTargets() {
    updateCenterWorld();
    const column = new THREE.Box3(
      tmp.set(centerWorld.x - tableRadius - .3, centerWorld.y + surfaceHeight - .15, centerWorld.z - tableRadius - .3),
      tmp2.set(centerWorld.x + tableRadius + .3, centerWorld.y + surfaceHeight + .15, centerWorld.z + tableRadius + .3));
    const box = new THREE.Box3();
    const targets = [];
    group.traverse(node => {
      if (!node.isMesh || node.isSkinnedMesh || isExempt(node) || !node.geometry) return;
      node.geometry.boundingBox ?? node.geometry.computeBoundingBox();
      box.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
      if (box.intersectsBox(column)) targets.push(node);
    });
    return targets;
  }
  function probeTable() {
    if (grassSpots.length >= 320 || probe.tries >= probe.max) return;
    probe.targets ??= probeTargets();
    if (!probe.targets.length) { probe.tries = probe.max; return; }
    probe.tries++;
    const r = Math.sqrt(Math.random()) * (tableRadius + .25), a = Math.random() * Math.PI * 2;
    tmp.set(center.x + Math.cos(a) * r, surfaceHeight + 1.2, center.z + Math.sin(a) * r);
    group.localToWorld(tmp);
    probe.raycaster.set(tmp, tmp2.set(0, -1, 0));
    const hit = probe.raycaster.intersectObjects(probe.targets, false)[0];
    if (!hit) return;
    const local = group.worldToLocal(hit.point.clone());
    if (Math.abs(local.y - surfaceHeight) < .05) grassSpots.push(local);
  }
  function fallbackSpots() {
    while (grassSpots.length < 120) {
      const r = Math.sqrt(Math.random()) * tableRadius, a = Math.random() * Math.PI * 2;
      grassSpots.push(new THREE.Vector3(center.x + Math.cos(a) * r, surfaceHeight + .001, center.z + Math.sin(a) * r));
    }
  }

  // --- the date: person <-> mushroom ----------------------------------------
  const dateMeshes = [];
  date?.actor?.traverse(node => { if (node.isMesh || node.isSkinnedMesh) dateMeshes.push({ node, visible: node.visible }); });
  let dateHidden = false;
  function setDateHidden(hidden) {
    if (hidden === dateHidden) return;
    dateHidden = hidden;
    for (const item of dateMeshes) {
      if (hidden) { item.visible = item.node.visible; item.node.visible = false; }
      else item.node.visible = item.visible;
    }
  }

  // --- audio ----------------------------------------------------------------
  const audio = { context: null, buffers: {}, pad: null, drone: null, padGain: null, droneGain: null, requested: false };
  function audioReady() {
    if (audio.context) return audio.context;
    try {
      const ctx = typeof audioContext === 'function' ? audioContext() : audioContext ?? outputContext();
      if (!ctx) return null;
      audio.context = ctx;
      const bus = layerBus(ctx, 'nondiegetic') ?? ctx.destination;
      audio.padGain = ctx.createGain(); audio.padGain.gain.value = 0; audio.padGain.connect(bus);
      audio.droneGain = ctx.createGain(); audio.droneGain.gain.value = 0; audio.droneGain.connect(bus);
      audio.sfx = ctx.createGain(); audio.sfx.gain.value = reduced() ? .5 : .9; audio.sfx.connect(layerBus(ctx, 'diegetic') ?? ctx.destination);
    } catch { audio.context = null; }
    return audio.context;
  }
  function requestAudio() {
    if (audio.requested || !audioReady()) return;
    audio.requested = true;
    for (const [key, source] of Object.entries(TRIP_ASSETS)) {
      if (key === 'model') continue;
      loadAudioBuffer(audio.context, source).then(buffer => { audio.buffers[key] = buffer; }).catch(() => {});
    }
  }
  function loop(key, gain) {
    const ctx = audio.context, buffer = audio.buffers[key];
    if (!ctx || !buffer) return null;
    const source = ctx.createBufferSource();
    source.buffer = buffer; source.loop = true; source.connect(gain); source.start();
    return source;
  }
  function play(key, volume = 1) {
    const ctx = audio.context, buffer = audio.buffers[key];
    if (!ctx || !buffer || ctx.state !== 'running') return;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    gain.gain.value = volume;
    source.buffer = buffer; source.connect(gain).connect(audio.sfx); source.start();
  }
  function setLevel(gain, value, time = .4) {
    if (!gain || !audio.context) return;
    gain.gain.setTargetAtTime(value, audio.context.currentTime, time);
  }
  let venueMusicStopped = false;

  // --- events on the mountain -----------------------------------------------
  const rand = (a, b) => a + Math.random() * (b - a);
  const flight = { t: -1, clock: 0, next: 4, dir: 1, start: 0, spawn: 0 };
  const uncanny = { active: null, clock: 0, next: 9, bag: [] };
  const mentioned = { dog: 0, pizza: 0 };
  const camLocal = new THREE.Vector3();
  const camForward = new THREE.Vector3();

  // Positions in the table frame: angle 0 is straight at the date (-Z), positive to the right.
  function skyPoint(angle, distance, lift, out) {
    const depth = Math.max(3, distance * Math.cos(angle));
    return out.set(Math.sin(angle) * distance, lift + .12 * depth, -Math.cos(angle) * distance);
  }

  function tickCat(dt, allowed, extra = false) {
    if (extra && flight.t < 0) { flight.next = flight.clock; }
    if (allowed) flight.clock += dt;
    if (flight.t < 0 && allowed && flight.clock > flight.next) {
      flight.t = 0; flight.dir = Math.random() < .5 ? 1 : -1; flight.start = -flight.dir * 1.3;
      state.debug.cats++;
      play('meow', .8);
    }
    const trail = catTrail.userData;
    if (flight.t >= 0) {
      flight.t += dt;
      const u = flight.t / 10;
      if (u >= 1 || !allowed) {
        flight.t = -1; cat.visible = false; flight.next = flight.clock + rand(16, 28);
      } else {
        const a = flight.start + flight.dir * 2.6 * u;
        skyPoint(a, 11, 1.4 + .4 * Math.sin(T * 2.6), cat.position);
        cat.position.y = 1.4 + .1 * Math.max(3, 11 * Math.cos(a)) + Math.sin(T * 2.6) * .2;
        // Face the direction of travel (model front is +Z).
        const ahead = skyPoint(a + flight.dir * .05, 11, 1.4, tmp2);
        ahead.y = cat.position.y;
        cat.lookAt(frame.localToWorld(ahead.clone()));
        cat.rotation.z += Math.sin(T * 2.6 + 1) * .12;
        const pop = flight.t < .5 ? backOut(flight.t / .5) : u > .94 ? backOut(clamp01((1 - u) / .06)) : 1;
        cat.scale.setScalar(Math.max(.001, 1.6 * pop));
        cat.visible = true;
        const wingL = named(cat, 'Cat_WingL'), wingR = named(cat, 'Cat_WingR');
        if (wingL) wingL.rotation.z = .25 + .6 * Math.sin(T * 16);
        if (wingR) wingR.rotation.z = -(.25 + .6 * Math.sin(T * 16));
        for (let k = 0; k < 4; k++) { const paw = named(cat, 'Cat_Paw' + k); if (paw) paw.rotation.x = Math.sin(T * 9 + k * 1.6) * .6; }
        const tail = named(cat, 'Cat_Tail'); if (tail) { tail.rotation.z = Math.sin(T * 4) * .35; tail.rotation.x = Math.sin(T * 3) * .3; }
        flight.spawn += dt;
        if (flight.spawn > .045) {
          flight.spawn = 0;
          const j = trail.index++ % trail.life.length;
          tmp.set(0, .1, -.9); cat.updateMatrixWorld(); cat.localToWorld(tmp); frame.worldToLocal(tmp);
          catTrail.geometry.attributes.position.array.set([tmp.x, tmp.y, tmp.z], j * 3);
          trail.life[j] = 1;
        }
      }
    }
    let any = false;
    const position = catTrail.geometry.attributes.position.array, color = catTrail.geometry.attributes.color.array;
    for (let i = 0; i < trail.life.length; i++) {
      if (trail.life[i] > 0) { trail.life[i] = Math.max(0, trail.life[i] - dt * .55); position[i * 3 + 1] -= dt * .35; any = true; }
      const k = trail.life[i] * trail.life[i], base = trail.base[i % trail.base.length];
      color[i * 3] = base.r * k; color[i * 3 + 1] = base.g * k; color[i * 3 + 2] = base.b * k;
    }
    catTrail.visible = any;
    if (any) { catTrail.geometry.attributes.position.needsUpdate = true; catTrail.geometry.attributes.color.needsUpdate = true; }
  }

  function endUncanny() {
    eye.visible = false;
    for (const s of standers) { s.on = false; s.figure.visible = false; }
    for (const m of tableMushrooms) if (m.eyes) m.eyes.scale.set(1, .001, 1);
    named(dog, 'Dog_Grin').visible = false; named(dog, 'Dog_Tongue').visible = true;
    dog.userData.freeze = 0;
    uncanny.active = null;
    uncanny.next = uncanny.clock + rand(7, 13);
  }

  function startUncanny() {
    if (!uncanny.bag.length) uncanny.bag = ['eye', 'diners', 'table', 'dog'].sort(() => Math.random() - .5);
    let kind = uncanny.bag.pop();
    if (kind === 'dog' && !dog.visible) kind = uncanny.bag.pop() ?? 'eye';
    uncanny.active = { kind, t: 0 };
    state.debug.events++;
    play('eerie', .9);
    if (kind === 'eye') {
      const side = Math.random() < .5 ? 1 : -1, a = side * rand(.72, .86);
      skyPoint(a, 14, 1.3, eye.position);
      eye.scale.setScalar(2);
    }
    frame.updateMatrixWorld(true);
    if (kind === 'diners') {
      const angles = [-rand(.66, .78), rand(.68, .8), Math.PI + rand(-.25, .25)];
      standers.forEach((s, i) => {
        const r = 2.3;
        s.figure.position.set(Math.sin(angles[i]) * r, -.685 + .25 * Math.sqrt(2.7 * 2.7 - r * r), -Math.cos(angles[i]) * r);
        s.figure.lookAt(frame.localToWorld(new THREE.Vector3(0, s.figure.position.y, 0)));
        s.head.rotation.set(.12, 0, (Math.random() < .5 ? -1 : 1) * rand(.25, .45));
        s.on = true; s.figure.visible = true;
      });
    }
  }

  function tickUncanny(dt, allowed) {
    if (allowed) uncanny.clock += dt;
    if (!uncanny.active && allowed && uncanny.clock > uncanny.next) startUncanny();
    const event = uncanny.active;
    if (!event) return;
    event.t += dt;
    const t = event.t;
    let done = !allowed;
    if (event.kind === 'eye') {
      const dur = 8;
      const open = t < 1.2 ? ease(t / 1.2) : t > dur - 1 ? ease(clamp01(dur - t)) : Math.abs(t - 4.2) < .12 ? .08 : 1;
      eye.visible = true;
      eye.lookAt(camLocal.copy(cameraWorld));
      named(eye, 'Eye_LidUpper').rotation.x = -open * 1.15;
      named(eye, 'Eye_LidLower').rotation.x = Math.PI + open * 1.15;
      const iris = named(eye, 'Eye_Iris');
      if (Math.floor(T * 1.3) !== event.saccade) { event.saccade = Math.floor(T * 1.3); event.ix = rand(-.15, .15); event.iy = rand(-.1, .1); }
      iris.position.x += ((event.ix ?? 0) - iris.position.x) * Math.min(1, dt * 20);
      iris.position.y += ((event.iy ?? 0) - iris.position.y) * Math.min(1, dt * 20);
      named(eye, 'Eye_Pupil').scale.setScalar(1 + .7 * clamp01((t - 2) / 4));
      if (t > dur) done = true;
    } else if (event.kind === 'diners') {
      let any = false;
      for (const s of standers) {
        if (!s.on) continue;
        s.head.getWorldPosition(tmp).sub(cameraWorld).normalize();
        // They vanish the moment you look straight at them.
        if (tmp.dot(cameraDirection) > .975 || t > 14) { s.on = false; s.figure.visible = false; play('thud', .9); }
        else any = true;
      }
      if (!any) done = true;
    } else if (event.kind === 'table') {
      const dur = 7, open = t < .25 ? t / .25 : t > dur - .3 ? clamp01((dur - t) / .3) : Math.abs(t - 3.6) < .1 ? .1 : 1;
      for (const m of tableMushrooms) {
        if (!m.eyes) continue;
        m.eyes.scale.set(1, Math.max(.001, open), 1);
      }
      if (t > dur) done = true;
    } else if (event.kind === 'dog') {
      const dur = 7.5;
      dog.userData.freeze = t > dur - .4 ? 0 : 1;
      const width = t < 2.4 ? ease(clamp01((t - .4) / 2)) : t > dur - .6 ? clamp01((dur - t) / .4) : 1;
      const grin = named(dog, 'Dog_Grin');
      grin.visible = width > .01;
      grin.scale.set(Math.max(.01, width), .5 + .5 * width, 1);
      named(dog, 'Dog_Tongue').visible = width < .2;
      if (t > dur) done = true;
    }
    if (done) endUncanny();
  }

  function spawnMentioned(caption) {
    frame.updateMatrixWorld(true);
    for (const id of mentionedObjects(caption)) {
      if (id === 'cat') { tickCat(0, true, true); continue; }
      if (mentioned[id] > 0) continue;
      mentioned[id] = .0001;
      state.debug.spawned.push(id);
      play('sip', .6);
      const object = id === 'dog' ? dog : pizza;
      const angle = id === 'dog' ? -.6 : .58;
      skyPoint(angle, id === 'dog' ? 12 : 15, id === 'dog' ? 1.2 : 2.6, object.position);
      object.userData.home = object.position.clone();
      object.lookAt(frame.localToWorld(new THREE.Vector3(0, object.position.y, 0)));
      object.visible = true;
    }
  }

  function tickMentioned(dt) {
    for (const id of ['dog', 'pizza']) {
      if (mentioned[id] <= 0) continue;
      mentioned[id] = Math.min(1, mentioned[id] + dt / 1.4);
      const object = id === 'dog' ? dog : pizza, home = object.userData.home;
      const pop = mentioned[id] >= 1 ? 1 : backOut(mentioned[id]);
      object.scale.setScalar(Math.max(.001, (id === 'dog' ? 3 : 3.2) * pop));
      const freeze = object.userData.freeze ?? 0;
      if (id === 'dog') {
        if (!freeze) object.position.y = home.y + Math.sin(T * 1.6) * .35;
        const tail = named(object, 'Dog_Tail'); if (tail && !freeze) tail.rotation.z = Math.sin(T * 14) * .7;
        const head = named(object, 'Dog_Head');
        if (head) { head.rotation.z = freeze ? 0 : Math.sin(T * 1.1) * .15; head.rotation.x = .3 * freeze; }
      } else {
        object.rotation.y += dt * .6;
        object.position.y = home.y + Math.sin(T * 1.2 + 1) * .4;
      }
    }
  }

  function hideMentioned() {
    for (const id of ['dog', 'pizza']) {
      mentioned[id] = 0;
      (id === 'dog' ? dog : pizza).visible = false;
    }
  }

  // --- interaction ------------------------------------------------------------
  function sip() {
    if (!state.ready || state.returnT > 0) return false;
    state.sips++;
    state.returnT = .0001;
    play('sip', 1);
    endUncanny();
    return true;
  }
  const rayHits = [];
  function press(ray, directPoint) {
    if (!state.ready || !glassHit) return false;
    glassHit.getWorldPosition(tmp);
    if (directPoint && directPoint.distanceTo(tmp) < .16) return sip();
    rayHits.length = 0;
    if (ray && ray.intersectObject(glassHit, false, rayHits).length && rayHits[0].distance < 4) return sip();
    return false;
  }
  function touch(point) {
    if (!state.ready || !glassHit || !point) return false;
    glassHit.getWorldPosition(tmp);
    return point.distanceTo(tmp) < .13 ? sip() : false;
  }

  // --- per-frame ----------------------------------------------------------------
  let T = 0;
  const cameraWorld = new THREE.Vector3();
  const cameraDirection = new THREE.Vector3();
  const lean = new THREE.Vector3();
  let farRestore = null;
  let unpatchedScan = 0;

  function setFar(far) {
    if (!perspectiveCamera) return;
    if (far) {
      if (farRestore === null) farRestore = perspectiveCamera.far;
      if (perspectiveCamera.far < far) { perspectiveCamera.far = far; perspectiveCamera.updateProjectionMatrix(); }
    } else if (farRestore !== null) {
      perspectiveCamera.far = farRestore; perspectiveCamera.updateProjectionMatrix(); farRestore = null;
    }
  }

  function tick(dt, { view = null, talking = false, caption = '', allowScare = true } = {}) {
    if (state.finished) return;
    T += dt;
    dissolve.uTripTime.value = T;
    camera?.getWorldPosition(cameraWorld);
    camera?.getWorldDirection(cameraDirection);
    if (!state.prepared) { state.prepared = true; scanVenue(); load().catch(error => { state.failed = true; console.warn('Pitizinha: falha ao carregar a viagem', error); }); }
    requestAudio();
    const seated = view ? view.session?.phase !== 'waiting' && (view.time ?? 0) > 8 : true;
    const r = reduced();
    // The clock waits for the assets at the onset so the effect never starts half-built.
    if (seated && (state.loaded || state.clock < T0.sober - .5)) state.clock += dt;
    else if (state.failed) return;
    if (!state.loaded) { probeTable(); return; }
    if (state.clock < T0.sober) probeTable();
    else if (grassSpots.length < 60) fallbackSpots();

    // Periodically pick up venue meshes created after the first scan (event props, visitors).
    if ((unpatchedScan += dt) > 2 && state.phase !== 'sober' && state.phase !== 'back') { unpatchedScan = 0; scanVenue(); }

    const stage = tripStage(state.clock, { reduced: r });
    if (stage.phase === 'mountain') state.mountainSeconds = stage.mountain;
    const scare = stage.phase === 'mountain' ? scareAmount(state.mountainSeconds, { reduced: r, allowed: allowScare }) : 0;
    if (scare > 0 && state.creep === 0) { state.debug.scares++; play('sting', r ? .45 : 1); }
    state.creep = scare;
    state.lunge = scare > 0 && !r ? scareLunge(state.mountainSeconds) : 0;
    state.ready = false;

    // Returning: the date and the table first, then the floor, then the room.
    const [back1, back2, back3] = stage.phase === 'returning' ? returnSteps(stage.returning) : [0, 0, 0];
    const phase = scare > 0 ? 'scare' : stage.phase;
    state.phase = phase;
    if (phase !== state.lastPhase) { state.lastPhase = phase; onPhase(phase); }

    // Stage amounts, folded with the way back.
    const onset = stage.onset * (1 - back3);
    const table = stage.table * (1 - back1);
    const melt = stage.melt * (1 - back3);
    const floorGone = stage.melt >= 1 ? 1 - back2 : clamp01((stage.melt - .8) / .2);
    const worldUp = ease(clamp01((stage.melt - .25) / .75)) * (1 - back3) * (1 - .65 * back2);
    const dateTurn = clamp01((stage.melt - .7) / .3) * (1 - back1);
    state.onset = onset; state.table = table; state.melt = melt;
    state.warp = phase === 'back' ? 0 : Math.min(1, .45 * onset + .3 * table + .4 * melt) * (r ? .6 : 1) + .5 * state.creep;

    // Venue dissolve.
    const anything = onset > 0 || melt > 0 || table > 0;
    dissolve.uTripOn.value = anything ? 1 : 0;
    dissolve.uTripCenter.value.copy(updateCenterWorld());
    const meltEase = ease(melt);
    dissolve.uTripAxis.value.set(axisWorld.x, axisWorld.z);
    dissolve.uTripHalf.value.copy(keepHalf);
    // The burning edge sweeps in from beyond the walls and reaches the table at the end.
    const sweep = Math.pow(1 - melt, 2.2);
    dissolve.uTripRadius.value = 1 + 26 * sweep;
    dissolve.uTripHeight.value = centerWorld.y + surfaceHeight + .6 + 9 * sweep;
    dissolve.uTripFloor.value = floorGone > .5 ? centerWorld.y + .055 : -1e4;
    dissolve.uTripHue.value = (r ? .5 : 1) * (.35 * onset + .25 * Math.sin(T * .2) * onset) * (1 - meltEase * .5);
    dissolve.uTripWobble.value = (r ? .3 : 1) * onset * (1 - meltEase);
    hideUnpatchable(melt > .35);

    // Sky, world, fog, far plane, music.
    const worldOn = worldUp > .001 || melt > .2;
    world.visible = worldOn;
    frame.position.set(center.x, -45 * (1 - worldUp), center.z);
    sky.visible = melt > .02;
    sky.position.copy(cameraWorld);
    root.worldToLocal(sky.position);
    sky.material.uniforms.uAmt.value = clamp01(melt * 1.25);
    sky.material.uniforms.uTime.value = T;
    setFar(worldOn ? 700 : 0);
    if (scene && worldOn) scene.background = null;
    toon.uCreep.value = state.creep;
    toon.uFogColor.value.setHSL((.86 + .06 * Math.sin(T * .25)) % 1, .55, .82).lerp(new THREE.Color(0x2a0408), state.creep);
    toon.uFogNear.value = 60 - 40 * state.creep;
    toon.uFogFar.value = 230 - 140 * state.creep;
    toon.uSky.value.setHex(0xfff1fb).lerp(new THREE.Color(0xff4040), state.creep * .6);

    if (audio.context) {
      const tripMusic = onset > .02 && phase !== 'back';
      if (tripMusic && !audio.pad && audio.buffers.pad) audio.pad = loop('pad', audio.padGain);
      if (!audio.drone && audio.buffers.drone && state.creep > 0) audio.drone = loop('drone', audio.droneGain);
      const swell = .45 + .55 * Math.max(table, melt);
      setLevel(audio.padGain, tripMusic ? (r ? .9 : 1.8) * swell * (1 - .8 * state.creep) * (1 - back2) : 0, tripMusic ? 1 : .6);
      setLevel(audio.droneGain, state.creep * (r ? .7 : 1.5), state.creep > .9 || state.creep === 0 ? .03 : .4);
      if (tripMusic && table > .2 && !venueMusicStopped) { venueMusicStopped = true; music?.stop?.(); }
      if (!tripMusic && venueMusicStopped && phase === 'back') { venueMusicStopped = false; music?.start?.(); }
    }

    // Spores.
    spores.visible = worldOn;
    spores.material.opacity = .9 * worldUp;
    if (spores.visible) {
      const array = spores.geometry.attributes.position.array, speeds = spores.userData.speeds;
      for (let i = 0; i < speeds.length; i++) { let y = array[i * 3 + 1] + dt * speeds[i]; if (y > 7) y = -3; array[i * 3 + 1] = y; }
      spores.geometry.attributes.position.needsUpdate = true;
      spores.rotation.y += dt * .03;
    }
    assets.clouds.rotation.y += dt * .01;

    // Table: grass and glowing mushrooms.
    grass.visible = table > .01;
    if (grass.visible) {
      grass.count = Math.min(320, grassSpots.length);
      for (let i = 0; i < grass.count; i++) {
        const p = grassSpots[i];
        dummy.position.copy(p);
        dummy.rotation.set(Math.sin(T * 2 + i) * .25, i * 2.4, Math.cos(T * 1.7 + i) * .25);
        dummy.scale.set(1, Math.max(.001, table * (.6 + (i % 7) / 7)), 1);
        dummy.updateMatrix(); grass.setMatrixAt(i, dummy.matrix);
      }
      grass.instanceMatrix.needsUpdate = true;
    }
    tableMushrooms.forEach((m, i) => {
      const grow = clamp01(table * 1.4 - i * .05);
      m.item.visible = grow > .005;
      if (!m.item.visible) return;
      if (m.home.lengthSq() === 0) {
        const spot = grassSpots[(i * 37) % Math.max(1, grassSpots.length)] ?? center;
        m.home.copy(spot);
      }
      m.item.position.copy(m.home);
      m.item.getWorldPosition(tmp);
      m.item.rotation.y = Math.atan2(cameraWorld.x - tmp.x, cameraWorld.z - tmp.z);
      m.item.scale.setScalar(m.size * grow * (1 + .06 * Math.sin(T * 2.4 + m.hue * 9)));
      const hue = (m.hue + T * .04) % 1;
      m.item.traverse(node => {
        if (node.isMesh && node.name.startsWith('TM_Cap')) {
          node.material.uniforms.uColor.value.setHSL(hue, .9, .62);
          node.material.uniforms.uEmissive.value.setHSL(hue, .9, .28 + .1 * Math.sin(T * 3 + i));
        }
      });
      if (m.eyes && uncanny.active?.kind !== 'table') m.eyes.scale.set(1, .001, 1);
    });

    // The date turns into a mushroom.
    setDateHidden(dateTurn > .35);
    mushroom.visible = dateTurn > .001;
    if (mushroom.visible) {
      const parts = mushroom.userData.parts;
      const pop = dateTurn >= 1 ? 1 : backOut(dateTurn);
      const lunge = state.lunge;
      const scale = (picnic ? .6 : .84) * pop * (1 + .35 * lunge);
      const cr = state.creep;
      mushroom.position.copy(dateSeat).setY(0).addScaledVector(forward, .16 - .25 * cr);
      lean.copy(playerSeat).setY(0);
      mushroom.lookAt(lean);
      mushroom.rotateX(cr * .12);
      mushroom.rotateZ(cr * (.04 * Math.sin(T * 1.7) + (Math.sin(T * 7.3) > .93 ? .05 : 0)));
      mushroom.position.x += cr * .012 * Math.sin(T * 47);
      mushroom.scale.set(scale, Math.max(.001, scale * (1 + .12 * cr) * (1 + .02 * Math.sin(T * 2))), scale);
      // The nightmare lunges across the table, eyes first, and stops right in the player's face.
      if (lunge > 0) {
        mushroom.updateMatrixWorld(true);
        parts.eyes[0].getWorldPosition(faceNow);
        faceNow.add(parts.eyes[1].getWorldPosition(faceGoal)).multiplyScalar(.5);
        faceGoal.copy(faceNow).sub(cameraWorld).setY(0).setLength(.24).add(cameraWorld);
        faceGoal.y = cameraWorld.y + .03;
        faceGoal.lerp(faceNow, 1 - lunge);
        root.worldToLocal(faceGoal); root.worldToLocal(faceNow);
        mushroom.position.add(faceGoal.sub(faceNow));
      }
      const blink = cr > .3 ? 1 : (T % 4.3) < .12 ? .15 : 1;
      for (const pivot of parts.eyes) pivot.scale.set(1 + .25 * cr, (1 + .25 * cr) * blink, 1 + .25 * cr);
      for (const cheek of parts.cheeks) cheek.scale.setScalar(Math.max(.001, 1 - cr));
      for (const glow of eyeGlows) glow.material.opacity = cr * (.75 + .25 * Math.sin(T * 9));
      const speak = talking ? .5 + 1.3 * Math.abs(Math.sin(T * (cr > .5 ? 9 : 15))) : 1;
      // The grin stays inside the face: wide enough for the teeth, never past the stem.
      const mouthX = 1 + .9 * cr;
      parts.mouth.scale.set(mouthX, (talking ? speak * 2.2 : 1) * (1 + 1.6 * cr), 1);
      parts.teeth.visible = cr > .02;
      parts.teeth.scale.set(mouthX / 2.1, Math.max(.001, cr * .95) * (talking ? .85 + .3 * speak : 1), 1);
      for (const node of parts.cap) {
        node.material.uniforms.uColor.value.setHex(look.cap).lerp(tmpColor.setHex(0x4a0d18), cr);
        node.material.uniforms.uEmissive.value.setRGB(.35 * cr * (.6 + .4 * Math.sin(T * 3)), 0, .02 * cr);
      }
      for (const e of extraEyes) {
        const open = clamp01((cr - e.delay * .5) * 3);
        e.pivot.scale.set(Math.max(.001, open), Math.max(.001, open * (Math.sin(T * 5 + e.delay * 9) > .96 ? .1 : 1)), Math.max(.001, open));
      }
    }

    // The nightmare blacks the screen out: only the red eyes and mouth remain.
    // (A faint red vignette while melting.)
    const black = state.creep * (r ? .85 : 1);
    for (const ghost of nightmareFace) ghost.visible = black > .02;
    if (vignette) {
      const v = Math.max(state.creep * (r ? .5 : .95), melt > 0 && melt < 1 ? .25 * Math.sin(melt * Math.PI) : 0);
      vignette.visible = v > .005 || black > .005;
      vignette.material.uniforms.uOpacity.value = v;
      vignette.material.uniforms.uBlack.value = black;
      vignette.renderOrder = black > 0 ? 20000 : 1000;
    }

    // Mountain-only events.
    const onMountain = (phase === 'mountain') && state.creep === 0;
    tickCat(dt, onMountain);
    if (!onMountain && cat.visible && state.creep > 0) { cat.visible = false; flight.t = -1; }
    tickUncanny(dt, onMountain && !r);
    if (worldOn && caption && caption !== state.lastCaption) { state.lastCaption = caption; if (stage.melt > .5) spawnMentioned(caption); }
    if (worldUp < .05) hideMentioned();
    tickMentioned(dt);
    if (state.creep > 0) { dog.visible = false; pizza.visible = false; }
    else if (mentioned.dog > 0) dog.visible = worldOn;
    if (state.creep === 0 && mentioned.pizza > 0) pizza.visible = worldOn;

    // Anchor glass.
    const pulse = .75 + .25 * Math.sin(T * 4);
    state.glass += ((state.ready ? 1 : 0) - state.glass) * Math.min(1, dt * 3);
    glassHalo.material.opacity = state.glass * pulse;
    glassHalo.scale.setScalar(.32 + .08 * Math.sin(T * 4));
    glass.traverse(node => {
      if (node.isMesh && node.material.uniforms?.uEmissive && /WG_Glass/.test(node.name))
        node.material.uniforms.uEmissive.value.setRGB(1, .91, .63).multiplyScalar(.55 * state.glass * pulse);
      if (node.isMesh && /WG_Wine/.test(node.name)) node.scale.y = Math.max(.15, 1 - state.sips * .28);
    });
    if (glassLabel) glassLabel.material.opacity = state.glass * (.85 + .15 * Math.sin(T * 2.5));
  }

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  function dispose() {
    if (state.finished) return;
    state.finished = true;
    dissolve.uTripOn.value = 0;
    unpatchAll();
    hideUnpatchable(false);
    setDateHidden(false);
    setFar(0);
    try { audio.pad?.stop(); audio.drone?.stop(); } catch { /* already stopped */ }
    audio.padGain?.disconnect(); audio.droneGain?.disconnect(); audio.sfx?.disconnect();
    if (venueMusicStopped) music?.start?.();
    vignette?.removeFromParent();
    root.removeFromParent();
    for (const item of disposables) item.dispose?.();
    disposables.length = 0;
  }

  return {
    drug: TRIP_DRUG,
    root,
    tick, press, touch, dispose, sip,
    get phase() { return state.phase; },
    get sips() { return state.sips; },
    get ready() { return state.ready; },
    /** How warped the date's voice should sound (0 clean .. 1.5 nightmare). */
    get voiceWarp() { return state.finished ? 0 : state.warp ?? 0; },
    get state() { return state.finished ? 'inactive' : state.phase; },
    observe() { return { phase: state.phase, sips: state.sips }; },
    // QA: jump the clock (seconds of seated conversation).
    skipTo(seconds) { state.clock = Math.max(0, seconds); },
    get debug() {
      return { ...state.debug, clock: state.clock, loaded: state.loaded, failed: state.failed, creep: state.creep,
        mountainSeconds: state.mountainSeconds, grassSpots: grassSpots.length, glassReady: state.ready,
        mushroom: Boolean(mushroom?.visible), dateHidden, world: world.visible };
    }
  };
}
