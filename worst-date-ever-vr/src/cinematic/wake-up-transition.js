// Eyelid wake-up transition. A head-locked quad (child of the camera object)
// with a shader that draws two curved lids, a soft vignette and a slight
// defocus tint — works the same in the browser and in an immersive session,
// because it never moves the camera: it only covers the view.
//
// `createWakeUp(...).run()` plays: close (over the phone shot) → hold black →
// place the player (callback) → blink open in stages → stabilise → done.

const vertexShader = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float closure;   // 0 open .. 1 shut
uniform float haze;      // 0 clear .. 1 sleepy veil
uniform float aspect;
uniform float spread;    // >1 in XR: the lids span the headset FOV, not the whole quad
varying vec2 vUv;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * spread;
  p.x *= aspect;
  // Lid edge: a soft arc, lower in the middle like a real eyelid.
  float open = 1.0 - clamp(closure, 0.0, 1.0);
  float arc = (1.0 - p.x * p.x * .16) * open * 1.08;
  float upper = smoothstep(arc - .08, arc + .02, p.y);
  float lower = smoothstep(arc * .86 - .08, arc * .86 + .02, -p.y);
  float lid = max(upper, lower);
  float vignette = smoothstep(.55, 1.65, length(p * vec2(.75, 1.0))) * (.35 + .65 * haze);
  vec3 lidColor = vec3(.035, .018, .03);
  vec3 veil = vec3(.16, .09, .12);
  float alpha = max(lid, max(vignette, haze * .42));
  vec3 color = mix(veil, lidColor, max(lid, vignette * .8));
  gl_FragColor = vec4(color, alpha);
}`;

export function createEyelids(THREE, cameraObject) {
  const material = new THREE.ShaderMaterial({
    uniforms: { closure: { value: 0 }, haze: { value: 0 }, aspect: { value: 1 }, spread: { value: 1 } },
    vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, toneMapped: false
  });
  // Big enough to cover a wide FOV (also each eye in XR) at 12 cm.
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(.62, .62), material);
  quad.name = 'Abertura · pálpebras';
  quad.position.set(0, 0, -.12);
  quad.renderOrder = 10000;
  quad.frustumCulled = false;
  quad.visible = false;
  cameraObject.add(quad);
  return {
    quad,
    /** In XR the 0.62 m quad at 12 cm overshoots the eye FOV: map the lids to ~±45°. */
    setImmersive(value) { material.uniforms.spread.value = value ? 2.4 : 1; },
    set(closure, haze = 0) {
      material.uniforms.closure.value = closure;
      material.uniforms.haze.value = haze;
      quad.visible = closure > .001 || haze > .001;
    },
    dispose() { quad.removeFromParent(); quad.geometry.dispose(); material.dispose(); }
  };
}

/** Wake-up choreography: piecewise keys of [time, closure, haze]. */
export const WAKE_KEYS = Object.freeze([
  [0, 0, 0], [.75, 1, .2],      // eyes close over the ringing phone
  [1.25, 1, 1],                 // black: perspective switch happens here
  [1.75, .55, .95], [2.0, .9, .9],  // first effort to open
  [2.6, .3, .7], [2.8, .62, .6],    // second blink
  [3.6, .06, .35], [4.6, 0, .08], [5.5, 0, 0]
]);
export const WAKE_SWITCH_AT = 1.1;

export function wakeSample(t, keys = WAKE_KEYS) {
  if (t <= keys[0][0]) return { closure: keys[0][1], haze: keys[0][2] };
  for (let i = 1; i < keys.length; i++) {
    const [t1, c1, h1] = keys[i];
    if (t <= t1) {
      const [t0, c0, h0] = keys[i - 1];
      const f = (t - t0) / Math.max(1e-6, t1 - t0);
      const s = .5 - .5 * Math.cos(Math.PI * f);
      return { closure: c0 + (c1 - c0) * s, haze: h0 + (h1 - h0) * s };
    }
  }
  const last = keys.at(-1);
  return { closure: last[1], haze: last[2] };
}
