/**
 * Shared face-parameter contract.
 *
 * Every value is a normalised 0..1 activation. The list is intentionally flat
 * so a rig can consume it directly (bone drivers, morph weights, shader
 * uniforms) without caring where it came from. Visemes, emotion layers and the
 * blinker all write into the same object.
 *
 * This module is DOM-free and three.js-free so it runs in the browser and in
 * `node --test`.
 */
export const FACE_PARAMS = [
  'jaw', 'lipOpen', 'lipWidth', 'lipRound', 'lipPress', 'lowerLipTuck',
  'upperLipRaise', 'tongueUp', 'smile', 'frown', 'sneer', 'blinkL', 'blinkR',
  'browRaise', 'browFurrow', 'browSad', 'cheekPuff'
];

export const FACE_PARAM_COUNT = FACE_PARAMS.length;

const clamp01 = value => value < 0 ? 0 : value > 1 ? 1 : value;

/** A fresh face pose with every parameter at rest. */
export function neutralFace() {
  const face = {};
  for (const param of FACE_PARAMS) face[param] = 0;
  return face;
}

/** Copy the shared parameters from `source` (missing params become 0). */
export function copyFace(out, source) {
  for (const param of FACE_PARAMS) out[param] = clamp01(source?.[param] ?? 0);
  return out;
}

/** Clamp every parameter into 0..1, in place by default. */
export function clampFace(face, out = face) {
  for (const param of FACE_PARAMS) out[param] = clamp01(face?.[param] ?? 0);
  return out;
}

/** Linearly blend `a` and `b` into `out`. `t` is clamped to 0..1. */
export function blendFace(out, a, b, t) {
  const u = clamp01(t);
  for (const param of FACE_PARAMS) {
    const from = a?.[param] ?? 0;
    const to = b?.[param] ?? 0;
    out[param] = clamp01(from + (to - from) * u);
  }
  return out;
}

/** Multiply a pose by a scalar and write it into `out`. */
export function scaleFace(out, face, scale) {
  // Also accept scaleFace(face, scale), operating in place.
  if (typeof face === 'number' && scale === undefined) {
    scale = face;
    face = out;
  }
  for (const param of FACE_PARAMS) {
    out[param] = clamp01((face?.[param] ?? 0) * (scale ?? 0));
  }
  return out;
}

/** Add `face * weight` into `out` and clamp. Used by the emotion layer. */
export function addFace(out, face, weight = 1) {
  for (const param of FACE_PARAMS) {
    out[param] = clamp01((out?.[param] ?? 0) + (face?.[param] ?? 0) * weight);
  }
  return out;
}

/** True when every parameter is zero (useful in tests and debug HUDs). */
export function isNeutralFace(face, epsilon = 1e-6) {
  for (const param of FACE_PARAMS) {
    if (Math.abs(face?.[param] ?? 0) > epsilon) return false;
  }
  return true;
}
