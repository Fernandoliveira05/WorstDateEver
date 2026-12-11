/**
 * Hit reaction state machine for the park date (T5).
 *
 * A deterministic machine (injected clock, no randomness, no timers) that
 * turns an ImpactEvent into a reaction. It sits above the physics ragdoll: the
 * rig still owns momentum, this module only decides *what the date does about
 * a hit* and drives the visible feedback (flinch, pain, dizziness, ragdoll,
 * the get-up) through injected callbacks so the core stays pure and testable
 * in Node.
 *
 * States:
 *
 *   animated ──head low/med──► dizzy ──► animated
 *   animated ──torso/limb────► flinch ─► animated
 *   animated ──head high─────► ragdoll ─► downed (deadline set once) ─► getUp ─► animated
 *                                        └─(re-hits: feedback only, never extend the deadline)
 *
 * The one hard rule this module exists to enforce: once the date is down, the
 * get-up deadline is fixed. Later hits still apply impulse/haptics/redness but
 * MUST NOT extend or reset `getUpAt`.
 *
 * The machine owns the knockdown, the physics rig only carries it out:
 * `onRagdoll` must hold the body down (npc-physical `knockDown`) until
 * `onRelease`, which the machine calls exactly once, as the get-up starts. A
 * rig that goes ragdoll on its own (a strong torso hit) is adopted as a
 * knockdown the same frame, so the body and the machine always agree on who is
 * down and the date always gets up through the authored clip.
 */

/** Coarse region → the bones an additive flinch bends (Quaternius names). */
export const REGION_BONES = Object.freeze({
  head: Object.freeze(['Head', 'Neck']),
  torso: Object.freeze(['Chest', 'Spine', 'Abdomen']),
  armL: Object.freeze(['UpperArmL', 'LowerArmL']),
  armR: Object.freeze(['UpperArmR', 'LowerArmR']),
  legL: Object.freeze(['UpperLegL', 'LowerLegL']),
  legR: Object.freeze(['UpperLegR', 'LowerLegR'])
});

/** Thresholds, in the impact contract's normalised 0..1 severity. */
export const REACTION_THRESHOLDS = Object.freeze({
  // A head hit at or above this severity is a full ragdoll (below it the
  // date stays upright: pain face + dizziness + balance sway, never a ragdoll).
  headRagdoll: .45,
  // A head hit at or above this is "medium": pain + dizziness + sway. Below it
  // is a light sting (pain only).
  headDizzy: .18,
  // A thrown prop lighter than this can sting but must never ragdoll the date,
  // however fast it arrives (the strawberry/biscuit/napkin rule).
  lightPropMass: .06
});

/** Durations, seconds (all clock-driven). */
export const REACTION_TIMING = Object.freeze({
  flinchHold: .55,      // additive flinch lingers this long
  dizzyHold: 2.8,       // a head-hit dizziness lingers this long
  getUpDelay: 4.0,      // time on the floor before the get-up starts (set once)
  getUpDuration: 2.4    // how long the get-up clip plays before re-settling
});

export const REACTION_STATES = Object.freeze(['animated', 'flinch', 'dizzy', 'ragdoll', 'downed', 'getUp']);

const clamp01 = value => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

function isLightProp(event) {
  return event.source === 'thrown' && Number.isFinite(event.mass) &&
    event.mass < REACTION_THRESHOLDS.lightPropMass;
}

/**
 * Pure threshold table: region + severity (and whether the striker is a light
 * prop) → the reaction kind. This is the single source of truth the tests
 * exercise for the per-region / per-severity table.
 *
 * @returns {{ kind: 'pain'|'dizzy'|'flinch'|'ragdoll', region, severity, amount }}
 */
export function classifyImpact(event) {
  const region = event.region;
  const severity = clamp01(event.severity);
  const light = isLightProp(event);
  if (region === 'head') {
    // Light props sting (pain/dizzy at most) but never ragdoll.
    if (!light && severity >= REACTION_THRESHOLDS.headRagdoll)
      return { kind: 'ragdoll', region, severity, amount: 1 };
    if (severity >= REACTION_THRESHOLDS.headDizzy)
      return { kind: 'dizzy', region, severity, amount: severity };
    return { kind: 'pain', region, severity, amount: severity };
  }
  // Torso and limbs flinch additively, scaled by severity.
  return { kind: 'flinch', region, severity, amount: severity };
}

/**
 * Pure get-up clip selection by torso orientation. `frontUp` is the dot of the
 * torso's forward (+Z) with world up (+Y): positive → lying on the back,
 * negative → lying on the front.
 */
export function getUpClipFor(frontUp) {
  return frontUp >= 0 ? 'GetUp_From_Back' : 'GetUp_From_Front';
}

/** The woozy clip after a get-up: the floor-seated date sways where it sits. */
export function dizzyClipFor(posture = 'standing') {
  return posture === 'seated' ? 'Seated_Dizzy' : 'Stand_Dizzy';
}

/** The full authored get-up sequence: the orientation clip, then the dizzy clip if woozy. */
export function getUpSequence(frontUp, woozy = false, posture = 'standing') {
  const sequence = [getUpClipFor(frontUp)];
  if (woozy) sequence.push(dizzyClipFor(posture));
  return sequence;
}

const MAX_FLINCH_RAD = .30;

/** States that can still fall into a knockdown (before the get-up has begun). */
const PRE_DOWN = new Set(['animated', 'flinch', 'dizzy', 'ragdoll']);
/** Rig states that mean "the body is on its way down or already down". */
const RIG_DOWN = new Set(['ragdoll', 'downed']);

export function createHitReactions({
  now = () => 0,
  // Reads the physics rig's current state. Expected values mirror the
  // ActionController ragdollState adapter: 'downed' when the body is on the
  // floor, else the rig state string, or null when no rig owns the body.
  ragdollState = () => null,
  // Dot of the torso forward (+Z) with world up (+Y): >0 lying on the back.
  torsoFrontUp = () => 1,
  // 'seated' | 'standing': picks Seated_Dizzy vs Stand_Dizzy after a get-up.
  posture = () => 'standing',
  onRagdoll = () => {},
  onPain = () => {},
  onDizzy = () => {},
  onStandDizzy = () => {},
  onX = () => {},
  onRedness = () => {},
  onPuff = () => {},
  onGetUp = () => {},
  // Hand the held body back to animation (npc-physical releaseKnockdown).
  onRelease = () => {},
  onDowned = () => {},
  onAnimated = () => {}
} = {}) {
  let state = 'animated';
  let getUpAt = null;       // downed → get-up deadline, set exactly once
  let woozy = false;        // a head hit this fall → Stand_Dizzy after get-up
  let flinchRegion = null;
  let flinchAmount = 0;
  let flinchVector = [0, 0, -1];
  let flinchStartedAt = 0;
  let flinchUntil = 0;
  let dizzyUntil = 0;

  function enterState(next) {
    if (state === next) return;
    state = next;
    // Returning to animation releases every transient effect (X eyes, dizziness).
    if (next === 'animated') onAnimated();
  }

  function applyFeedback(decision, event) {
    switch (decision.kind) {
      case 'ragdoll':
        onX(true);
        onDizzy(1);
        onRedness('head', 1);
        onPuff(event.point);
        break;
      case 'dizzy':
        onDizzy(decision.severity);
        onRedness('head', decision.severity);
        break;
      case 'pain':
        onPain(decision.severity);
        onRedness(decision.region, decision.severity);
        break;
      case 'flinch':
        onRedness(decision.region, decision.amount);
        break;
    }
  }

  function impact(event) {
    if (!event) return snapshot();
    const decision = classifyImpact(event);
    const t = now();
    // While the body is down, a hit only feeds back (impulse/haptics are the
    // physics layer's job): it must never change the reaction state nor touch
    // the get-up deadline.
    if (state === 'downed' || state === 'ragdoll') {
      applyFeedback(decision, event);
      return snapshot();
    }
    if (decision.kind === 'ragdoll') {
      enterState('ragdoll');
      onRagdoll(event);
      woozy = true;
    } else if (decision.kind === 'dizzy') {
      enterState('dizzy');
      dizzyUntil = t + REACTION_TIMING.dizzyHold;
      woozy = true;
    } else {
      enterState('flinch');
      flinchRegion = decision.region;
      flinchAmount = decision.amount;
      flinchVector = event.localVector ?? [0, 0, -1];
      flinchStartedAt = t;
      flinchUntil = t + REACTION_TIMING.flinchHold;
    }
    applyFeedback(decision, event);
    return snapshot();
  }

  function update() {
    const t = now();
    if (state === 'flinch' && t >= flinchUntil) enterState('animated');
    else if (state === 'dizzy' && t >= dizzyUntil) enterState('animated');

    const rig = ragdollState();
    if (RIG_DOWN.has(rig) && state !== 'ragdoll' && state !== 'downed') {
      // The physics rig fell on its own (a hit the table does not call a
      // ragdoll, e.g. a hard shove to the torso). Adopt it as a knockdown so
      // the body is held down and gets up through the clip, instead of
      // self-recovering under a machine that thinks the date is fine.
      enterState('ragdoll');
      onRagdoll(null);
    }
    if (rig === 'downed' && PRE_DOWN.has(state)) {
      // The single get-up deadline. Set here, on entering downed, nowhere else.
      // `getUp` and the post-get-up `dizzy` are never pulled back down, so a
      // rig that is slow to release cannot reset the deadline either.
      enterState('downed');
      getUpAt = t + REACTION_TIMING.getUpDelay;
      onDowned();
    } else if (state === 'ragdoll' && (rig === null || rig === 'active' || rig === 'seated')) {
      // No rig holds the body any more (it was torn down: the date left or
      // was hidden). There is nothing to get up from.
      enterState('animated');
    }

    if (state === 'downed' && t >= getUpAt) {
      enterState('getUp');
      // Read the orientation before the body is released to animation.
      const clip = getUpClipFor(torsoFrontUp());
      onRelease();
      onGetUp(clip);
    }
    if (state === 'getUp' && t >= getUpAt + REACTION_TIMING.getUpDuration) {
      if (woozy) {
        enterState('dizzy');
        dizzyUntil = t + REACTION_TIMING.dizzyHold;
        onStandDizzy(.55, dizzyClipFor(posture()));
        woozy = false;
      } else {
        enterState('animated');
      }
    }
    return snapshot();
  }

  /** The additive flinch, applied each frame by the ActionController hit layer. */
  function hitLayer({ t, bones } = {}) {
    if (state !== 'flinch' || !flinchRegion || !bones) return;
    const age = t - flinchStartedAt;
    const remain = flinchUntil - t;
    if (age < 0 || remain <= 0) return;
    // Fast in, fast out, scaled by the hit severity.
    const fade = Math.min(1, age * 9, remain * 5);
    const amount = (flinchAmount || 0) * fade * MAX_FLINCH_RAD;
    if (amount <= 0) return;
    const [x, , z] = flinchVector;
    // Recoil leans the struck region along the striker's travel direction
    // (flinchVector = localVector). rotateX(+θ) pitches toward +Z/front, so a
    // front hit (z < 0) pitches back; rotateZ(+θ) rolls the top toward −X, so a
    // leftward hit (x > 0) rolls right.
    const pitch = z;
    const roll = -x;
    for (const name of REGION_BONES[flinchRegion] ?? []) {
      const bone = bones[name];
      if (!bone) continue;
      bone.rotateX(pitch * amount);
      bone.rotateZ(roll * amount);
    }
  }

  /** Release the machine back to animation (date stopped / venue teardown). */
  function stop() {
    enterState('animated');
    getUpAt = null;
    woozy = false;
    flinchRegion = null;
    flinchAmount = 0;
    flinchUntil = 0;
    dizzyUntil = 0;
    return snapshot();
  }

  function snapshot() {
    return {
      state,
      flinchRegion,
      flinchAmount,
      woozy,
      getUpAt,
      deadlineLocked: getUpAt != null
    };
  }

  return { impact, update, hitLayer, stop, snapshot,
    get state() { return state; } };
}
