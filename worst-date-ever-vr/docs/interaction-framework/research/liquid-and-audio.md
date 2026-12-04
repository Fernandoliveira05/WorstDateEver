# Liquid shader, sloshing, spatial audio and adaptive audio: extracted rules

Sources: `REF/UnityShaders/Liquid.shader` (read), Steam Audio Unity guide (read, concepts only).
Not available: Minions Art Patreon post (403), FMOD pages (empty) — sections marked "design" are derived, not sourced.

## 1. Liquid shader (from Liquid.shader)

Properties: `_FillAmount`, `_WobbleX`, `_WobbleZ` (set by script), `_TopColor`, `_FoamColor`, `_Rim` (foam width),
`_RimColor`, `_RimPower`. Render: ZWrite On, **Cull Off** (both faces), AlphaToMask.

The cut is a tilted world-space plane:
```
fillEdge = worldPos.y + _WobbleX * worldPos.x + _WobbleZ * worldPos.z + _FillAmount
body  = step(fillEdge, .5) - foam
foam  = step(fillEdge, .5) - step(fillEdge, .5 - _Rim)
front faces: body*tex + foam*foamColor + fresnel rim
back faces : topColor*(foam+body)   // back faces of the far wall seen through the opening = surface cap
```
Fix when reimplementing: pivot is world origin (use container-relative coordinates), hard-coded 0.5 threshold
(use explicit fill height), volume not preserved under tilt (solve offset, §2.4), use world-space view dir.

### three.js (onBeforeCompile, side: DoubleSide)
Uniforms `uCenter` (vec3), `uFill` (float), `uSlope` (vec2), `uRim`, `uTop`, `uFoam`, `uRimColor`.
```glsl
// vertex, after worldpos_vertex
vec3 rel = worldPosition.xyz - uCenter;
vLevel = rel.y - (uSlope.x * rel.x + uSlope.y * rel.z) - uFill;   // liquid where vLevel <= 0
// fragment
float aa = fwidth(vLevel);
float inside = 1.0 - smoothstep(-aa, aa, vLevel);
float foam = inside * (1.0 - smoothstep(-uRim - aa, -uRim + aa, vLevel));
float body = inside - foam;
if (inside < .5) discard;
if (!gl_FrontFacing) color = uTop; else color = body*base + foam*uFoam + rim;
```
Liquid should be a separate inner mesh (slightly smaller than the glass) so the glass stays transparent.

## 2. Sloshing and fill height (design, physically derived)

Surface perpendicular to effective gravity `g_eff = g - a_container`:
```
slopeX = -aX / (g + aY);  slopeZ = -aZ / (g + aY);   clamp to ±0.6
```
Plus the container's own tilt: the plane stays world-horizontal, so when the cup rotates nothing special is needed —
the shader is in world space.

Damped spring per axis (fixed substep, e.g. 1/120 s):
```
k = (2πf)^2 (f ≈ 1–2 Hz);  c = 2ζ·2πf (ζ ≈ 0.1–0.25)
omega += (k*(target - theta) - c*omega) * dt;  theta += omega * dt
```
Acceleration estimate: v = Δpos/dt, aRaw = Δv/dt, aSmooth = lerp(aSmooth, aRaw, 1 - exp(-dt/0.08)), clamp.

Volume-preserving offset (bisection, ~30 iterations, N×N grid N≈16–32 over the container footprint in container-local
horizontal plane, accounting for container rotation):
```
V(d) = Σ clamp(d + sx*p.x + sz*p.z + H/2, 0, H) * area/N²   → find d with V(d) = V0
```
Pouring: when the liquid plane height at the opening (rim point lowest in world) exceeds the rim, flow out at a rate
proportional to the overhang; reduce volume, emit stream particles at the opening. Drinking = pouring into the
mouth position (opening within ~8–10 cm of the head's mouth point while tilted enough).

## 3. Steam Audio concepts → Web Audio (mapping is design)

Concepts: HRTF spatialization, distance falloff, air absorption (distance-dependent high cut), directivity,
occlusion (raycast source→listener), transmission (through material, frequency-dependent), reflections, reverb per
zone, pathing around openings, ambisonics for ambience.

```js
panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse'; refDistance = 1; maxDistance = 60;
positions via setTargetAtTime(x, now, 0.02)
// occlusion o ∈ [0,1]; attack 0.1 s, release 0.3 s
lpf.frequency → 20000*(1-o) + 900*o ;  gain → 1 - 0.5*o      // source → lpf → occGain → panner
// air absorption
cutoff = max(800, 20000 * exp(-d / 40))
// reverb: ConvolverNode per zone with generated IR, RT60 decay (-60 dB at rt60), Sabine RT60 = 0.161 V / A,
// crossfade wet gains between zones
// early reflections: 3–6 DelayNode taps (10–80 ms) with per-tap lowpass
```
Rules: never assign `.value` for continuous changes (use setTargetAtTime / ramps, 20–100 ms); master limiter.
Closing a door = increase occlusion for sources in the other room (door state → occlusion parameter).

## 4. Parameters, variation, adaptive music (design)

- Parameter registry with ranges and smoothing (intensity, speed, tension…); parameters drive layer gains, cutoff,
  reverb send, playbackRate/detune.
- Per-trigger randomization: ±100 cents detune, ±2 dB gain.
- Scatterer: weighted pick with no immediate repeat; loudness-normalized pools.
- Multi-layer instrument: equal-power crossfade g1 = cos(t·π/2), g2 = sin(t·π/2) by a parameter (e.g. impact velocity
  → soft/medium/hard layers).
- Adaptive music: stems with shared tempo/key; transitions quantized to the next bar on the audio clock
  (`nextBar = ceil(now/barLen)*barLen`), crossfade over a bar.

## 5. Integration

Container acceleration feeds both liquid spring and audio (slosh speed → slosh loop gain/cutoff; fill fraction →
pour loop pitch/filter). Keep systems decoupled through the parameter registry.
