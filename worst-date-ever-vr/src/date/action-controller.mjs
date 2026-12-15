/**
 * ActionController: the date actor's animation arbiter.
 *
 * Layers, bottom to top (each frame, after the base layer has been sampled):
 *   1. base        route walk / Idle clip + seat IK (venue.js updateActor; not owned here)
 *   2. full-body   a catalog clip on the whole skeleton
 *   3. upper body  a catalog clip masked to Abdomen and its descendants, so it
 *                  rides on top of the floor-sit leg IK. `Talk` plays here,
 *                  subtly, while the date speaks and nothing else owns it.
 *   4. head        look-at toward the player while listening/speaking
 *   5. hit         additive hook for a later reaction controller (setHitLayer)
 *   6. ragdoll     override: while the physics rig is partial / staggering /
 *                  ragdoll / downed / recovery the controller yields entirely.
 * While a scripted base owns the whole body (setBodyScripted: the park date's
 * authored stand-up and leave turn, floor-departure.mjs) only reaction and
 * scripted/qte sources may draw on top; llm/director/event/spontaneous
 * gestures and the Talk overlay are held off, since their seated clips would
 * pull the rising body back into a sitting pose.
 * When a clip is missing for the current posture, the catalog's procedural
 * fallback (npc-animation.js gesture kinds) draws the action instead.
 *
 * Requests come from five sources; a higher source always wins:
 *   scripted/qte > reaction (physical) > director/event > llm > spontaneous.
 * Within a source, the catalog `priority` breaks ties. A non-interruptible
 * action only yields to a strictly higher source; an interruptible one also
 * yields to a newer request from its own source (a new line replaces the
 * previous line's gesture) or to anything ranked at least as high.
 * `cooldownS` throttles repeats from llm/spontaneous/director sources.
 *
 * Two request styles:
 *   play(id, {source, at})     one-shot, timed by the catalog/clip duration;
 *   hold(id, {source, age})    a per-frame claim for scripted timelines that
 *                              already know their own clock (QTE, events).
 *                              Holds last one update() and do not cancel the
 *                              one-shot underneath, which resumes if still due.
 */
import { DATE_ACTIONS, PROCEDURAL_GESTURES, actionById as catalogActionById } from './date-actions.mjs';

export const SOURCE_PRIORITY = Object.freeze({
  spontaneous: 1, llm: 2, director: 3, event: 3, reaction: 4, scripted: 5, qte: 5
});
export const RAGDOLL_YIELD_STATES = Object.freeze(['partial', 'staggering', 'ragdoll', 'downed', 'recovery']);
export const CONVERSATION_STATES = Object.freeze(['idle', 'playerSpeaking', 'npcThinking', 'npcSpeaking', 'reflecting', 'spontaneous']);
const LOOK_STATES = new Set(['playerSpeaking', 'npcThinking', 'npcSpeaking', 'reflecting']);
// A spontaneous idle action is allowed to survive in these states; any other
// (speaking / thinking / reflecting) cancels it on the next update.
const IDLE_LIKE = new Set(['idle', 'spontaneous']);
const FADE_SECONDS = .25;
const TALK_SHARE = .4;
const MAX_SHARE = .95;
// `armLead` actions (pain, disgust) blend the arm in three parts. A plain
// per-bone blend from the seated idle (arms down) to a hands-at-head pose
// swings the straight arm out sideways halfway through (VISUAL-QA §4, pain
// onset seq 02: "jazz hands"). Forearms/hands lead and the upper arm lags on
// the way in, and the reverse on the way out, so the elbow folds first.
const ARM_PARTS = Object.freeze({
  forearm: { match: /^(LowerArm|Wrist|Thumb|Index|Middle|Ring|Pinky)/, up: 3, down: .45 },
  upperarm: { match: /^(UpperArm|Shoulder)/, up: .5, down: 1.4 }
});
const AVERT_RATE = 2.5;

/**
 * Minimal conversation-state adapter over today's scattered flags (voice.js
 * state(), npc speech playback, director view). A later conversation state
 * machine can replace this getter without touching the controller.
 */
export function conversationState({ voice = null, npcSpeaking = false, view = null } = {}) {
  if (voice?.speaking) return 'playerSpeaking';
  if (npcSpeaking) return 'npcSpeaking';
  if (voice?.busy || voice?.awaitingPlayerReply) return 'npcThinking';
  if (view?.reflecting) return 'reflecting';
  return 'idle';
}

export function sourceLevel(source) {
  return SOURCE_PRIORITY[source] ?? SOURCE_PRIORITY.llm;
}

export function actionRank(entry, source) {
  return sourceLevel(source) * 10 + Math.max(0, Math.min(9, entry?.priority ?? 0));
}

/** Can `next` ({entry, source}) take over from `current`? */
export function canInterrupt(current, next) {
  if (!current) return true;
  const currentLevel = sourceLevel(current.source), nextLevel = sourceLevel(next.source);
  if (!current.entry.interruptible) return nextLevel > currentLevel;
  if (nextLevel === currentLevel && next.source === current.source) return true;
  return actionRank(next.entry, next.source) >= actionRank(current.entry, current.source);
}

/** Names of `rootName` and every node below it (the upper-body mask). */
export function upperBodyBones(root, rootName = 'Abdomen') {
  let start = null;
  root.traverse(node => { if (!start && node.name === rootName) start = node; });
  const names = new Set();
  start?.traverse(node => names.add(node.name));
  return names;
}

/** A copy of `clip` with only the tracks that animate nodes in `names`. */
export function maskClip(THREE, clip, names, suffix = '_upper') {
  const tracks = clip.tracks.filter(track => names.has(THREE.PropertyBinding.parseTrackName(track.name).nodeName));
  return new THREE.AnimationClip(clip.name + suffix, clip.duration, tracks.map(track => track.clone()));
}

const shortName = clip => clip.name.split('|').at(-1);

export function createActionController({
  THREE = null, catalog = DATE_ACTIONS, animation = null, bones = {}, actor = null,
  mixer = null, animations = [], clips = true, headLook = false,
  posture = () => 'seated', ragdollState = () => null, conversation = () => 'idle',
  random = Math.random
} = {}) {
  const entries = new Map(catalog.map(entry => [entry.id, entry]));
  const byId = id => entries.get(id) ?? (catalog === DATE_ACTIONS ? catalogActionById(id) : null);
  const library = new Map(animations.map(clip => [shortName(clip), clip]));
  const useClips = Boolean(clips && THREE && mixer && library.size);
  const mask = useClips ? upperBodyBones(mixer.getRoot()) : new Set();
  const layers = new Map(); // `${clip}|${layer}` -> { action, share, target, duration }
  const lastStart = new Map();
  let holds = [];
  let active = null;
  let winner = null;
  let faceRecord = null;
  let hitLayer = null;
  let now = 0;
  let yielded = false;
  let bodyScripted = false;
  let look = 0;
  let avert = 0;
  let avertSpec = null;
  let headForward = null;
  const scratch = THREE ? {
    a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(),
    q: new THREE.Quaternion(), r: new THREE.Quaternion(), s: new THREE.Quaternion(), id: new THREE.Quaternion()
  } : null;

  if (THREE && headLook && bones.Head && actor) {
    // Bind pose: the head faces the actor's +Z. Remember that axis in head space.
    actor.updateWorldMatrix(true, true);
    const actorRotation = actor.getWorldQuaternion(new THREE.Quaternion());
    const headRotation = bones.Head.getWorldQuaternion(new THREE.Quaternion());
    headForward = new THREE.Vector3(0, 0, 1).applyQuaternion(actorRotation)
      .applyQuaternion(headRotation.invert()).normalize();
  }

  function clipFor(entry, pose = posture()) {
    if (!useClips || !entry) return null;
    for (const name of entry.clips?.[pose] ?? []) if (library.has(name)) return library.get(name);
    return null;
  }

  let allBones = null;
  function partNames(part, layer) {
    if (!allBones) {
      allBones = new Set();
      mixer.getRoot().traverse(node => allBones.add(node.name));
    }
    const scope = layer === 'fullbody' ? allBones : mask;
    if (part === 'rest')
      return new Set([...scope].filter(name => !Object.values(ARM_PARTS).some(({ match }) => match.test(name))));
    return new Set([...scope].filter(name => ARM_PARTS[part].match.test(name)));
  }

  function layerFor(clip, layer, part = null) {
    const key = shortName(clip) + '|' + layer + (part ? '|' + part : '');
    let slot = layers.get(key);
    if (!slot) {
      const source = part ? maskClip(THREE, clip, partNames(part, layer), '_' + layer + '_' + part) :
        layer === 'fullbody' ? clip : maskClip(THREE, clip, mask);
      const action = mixer.clipAction(source);
      action.timeScale = 0;
      action.setEffectiveWeight(0);
      action.enabled = false;
      slot = { action, share: 0, target: 0, duration: clip.duration, key,
        up: ARM_PARTS[part]?.up ?? 1, down: ARM_PARTS[part]?.down ?? 1 };
      layers.set(key, slot);
    }
    return slot;
  }

  /** The slot(s) that draw `clip`: one, or three for an `armLead` action. */
  function slotsFor(clip, entry) {
    const layer = entry.layer === 'fullbody' ? 'fullbody' : 'upper';
    if (!entry.armLead) return [layerFor(clip, layer)];
    return ['rest', 'forearm', 'upperarm'].map(part => layerFor(clip, layer, part));
  }

  function durationOf(record) {
    const clip = clipFor(record.entry);
    return clip ? clip.duration : record.entry.durationS;
  }

  function running(record, t) {
    if (!record) return false;
    if (record.entry.loop) return true;
    return t - record.start < (record.duration ?? durationOf(record));
  }

  function inCooldown(entry, source, t) {
    if (sourceLevel(source) >= SOURCE_PRIORITY.reaction) return false;
    const last = lastStart.get(entry.id);
    return last != null && t - last < (entry.cooldownS ?? 0);
  }

  function play(id, { source = 'llm', at = now, amount = 1, direction = 0, clip = null } = {}) {
    const entry = byId(id);
    if (!entry) return { accepted: false, reason: 'unknown' };
    if (yielded && sourceLevel(source) < SOURCE_PRIORITY.reaction) return { accepted: false, reason: 'ragdoll' };
    if (bodyScripted && sourceLevel(source) < SOURCE_PRIORITY.reaction) return { accepted: false, reason: 'scripted_body' };
    if (source === 'spontaneous' && !IDLE_LIKE.has(conversation())) return { accepted: false, reason: 'conversation' };
    const next = { entry, source };
    const current = running(active, at) ? active : null;
    if (current && !canInterrupt(current, next)) return { accepted: false, reason: 'busy' };
    if (entry.id === 'none') {
      active = null;
      return { accepted: true, reason: 'cleared' };
    }
    if (inCooldown(entry, source, at)) return { accepted: false, reason: 'cooldown' };
    active = { entry, source, start: at, amount, direction, clipName: clip ?? null };
    // A caller may force a specific authored clip (the reaction machine picks
    // GetUp_From_Back vs GetUp_From_Front); a missing one falls back normally.
    active.duration = clip ? (library.get(clip)?.duration ?? durationOf(active)) : durationOf(active);
    lastStart.set(entry.id, at);
    return { accepted: true, reason: 'started' };
  }

  function hold(id, { source = 'scripted', age = 0, amount = 1, direction = 0 } = {}) {
    const entry = byId(id);
    if (!entry || entry.id === 'none') return false;
    if (bodyScripted && sourceLevel(source) < SOURCE_PRIORITY.reaction) return false;
    holds.push({ entry, source, age, amount, direction, hold: true });
    return true;
  }

  function stop(source = null) {
    if (!active || (source && active.source !== source)) return false;
    active = null;
    return true;
  }

  function pick(t) {
    let best = null;
    const candidates = running(active, t) ? [...holds, { ...active, age: t - active.start }] : holds;
    for (const candidate of candidates) {
      if (!best || actionRank(candidate.entry, candidate.source) > actionRank(best.entry, best.source)) best = candidate;
    }
    return best;
  }

  /** Hold the peak of a 1.5 s procedural gesture for longer catalog actions. */
  function proceduralAge(age, duration) {
    if (duration <= 1.5) return age;
    return age < duration - .75 ? Math.min(age, .75) : 1.5 - (duration - age);
  }

  function setShare(slot, share) {
    slot.share = share;
    const ratio = Math.min(MAX_SHARE, share);
    // The mixer averages by weight against the base (Idle/Walk, total ~1):
    // a weight of s/(1-s) gives this layer a share of s.
    const weight = ratio <= 0 ? 0 : ratio / (1 - ratio);
    slot.action.enabled = weight > 0;
    slot.action.setEffectiveWeight(weight);
    if (weight > 0 && !slot.action.isRunning()) slot.action.play();
  }

  function blendLayers(dt) {
    const step = dt / FADE_SECONDS;
    for (const slot of layers.values()) {
      const share = slot.share < slot.target ? Math.min(slot.target, slot.share + step * slot.up) :
        Math.max(slot.target, slot.share - step * slot.down);
      if (share !== slot.share || slot.target) setShare(slot, share);
    }
  }

  function lookAtTarget(target, weight) {
    const head = bones.Head;
    if (!head || !headForward || !target || weight <= .001) return;
    const { a, b, c, q, r, s, id } = scratch;
    animation?.capture?.();
    head.updateWorldMatrix(true, false);
    const headPosition = head.getWorldPosition(a);
    const actorRotation = actor.getWorldQuaternion(r);
    const local = b.copy(target).sub(headPosition).applyQuaternion(s.copy(actorRotation).invert());
    const yaw = Math.max(-.7, Math.min(.7, Math.atan2(local.x, local.z)));
    const pitch = Math.max(-.4, Math.min(.4, Math.atan2(local.y, Math.hypot(local.x, local.z))));
    const desired = b.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .applyQuaternion(actorRotation);
    const headRotation = head.getWorldQuaternion(s);
    const current = c.copy(headForward).applyQuaternion(headRotation).normalize();
    q.setFromUnitVectors(current, desired);
    id.identity().slerp(q, weight);
    const world = id.multiply(headRotation);
    head.quaternion.copy(head.parent.getWorldQuaternion(r).invert().multiply(world));
    head.updateWorldMatrix(false, true);
  }

  /**
   * Turn the head away from where it is now (after clip + look): yaw about the
   * actor's up axis, pitch (+ = chin up) about its right axis, roll about its
   * forward axis, all scaled by `weight`. Used by `headAvert` actions (disgust:
   * the head recoils and turns from the smell).
   */
  function avertHead({ yaw = 0, pitch = 0, roll = 0 }, weight) {
    const head = bones.Head;
    if (!head || !actor || weight <= .001) return;
    const { a, q, r, s } = scratch;
    animation?.capture?.();
    head.updateWorldMatrix(true, false);
    const actorRotation = actor.getWorldQuaternion(r);
    q.setFromAxisAngle(a.set(0, 1, 0).applyQuaternion(actorRotation), yaw * weight);
    q.multiply(s.setFromAxisAngle(a.set(1, 0, 0).applyQuaternion(actorRotation), -pitch * weight));
    q.multiply(s.setFromAxisAngle(a.set(0, 0, 1).applyQuaternion(actorRotation), roll * weight));
    const world = q.multiply(head.getWorldQuaternion(s));
    head.quaternion.copy(head.parent.getWorldQuaternion(r).invert().multiply(world));
    head.updateWorldMatrix(false, true);
  }

  /**
   * Resolve this frame's winner and draw it. Call after the base layer was
   * sampled (mixer + seat IK). Clip weights set here are sampled by the next
   * mixer.update; procedural overlays and the head look apply immediately.
   */
  function update(t, dt = 0, { lookTarget = null } = {}) {
    now = t;
    const ragdoll = ragdollState();
    yielded = RAGDOLL_YIELD_STATES.includes(ragdoll);
    const state = conversation();
    if (yielded) {
      holds = [];
      if (active && sourceLevel(active.source) < SOURCE_PRIORITY.reaction) active = null;
      winner = null;
      for (const slot of layers.values()) slot.target = 0;
      // The rig owns every bone; drop clip weight at once so nothing pops
      // back when the controller resumes.
      for (const slot of layers.values()) setShare(slot, 0);
      look = 0;
      avert = 0;
      return snapshot(state, ragdoll);
    }
    if (active?.source === 'spontaneous' && !IDLE_LIKE.has(state)) active = null;
    if (bodyScripted && active && sourceLevel(active.source) < SOURCE_PRIORITY.reaction) active = null;
    if (active && !running(active, t)) active = null;
    const best = pick(t);
    holds = [];
    winner = best;
    let clipSlots = [];
    if (best) {
      const age = best.hold ? best.age : t - best.start;
      const forced = best.clipName ? library.get(best.clipName) : null;
      const clip = forced ?? clipFor(best.entry);
      if (clip) {
        clipSlots = slotsFor(clip, best.entry);
        const duration = clip.duration;
        // A held action may freeze at its peak (`holdPeakS`) instead of
        // playing through its return to rest: the dog-event disgust hold.
        const peak = best.hold && best.entry.holdPeakS != null ? Math.min(best.entry.holdPeakS, duration) : Infinity;
        const time = best.entry.loop ? ((age % duration) + duration) % duration :
          Math.max(0, Math.min(duration - 1e-3, age, peak));
        for (const slot of clipSlots) {
          slot.action.time = time;
          slot.target = Math.max(0, Math.min(1, best.amount ?? 1));
        }
      } else {
        const kind = best.entry.proceduralFallback;
        if (animation && PROCEDURAL_GESTURES.includes(kind)) {
          const duration = best.hold ? 1.5 : best.duration ?? best.entry.durationS;
          animation.gesture(kind, proceduralAge(age, duration),
            (best.amount ?? 1) * (best.entry.fallbackAmount ?? 1), best.direction ?? 0);
        }
      }
      const start = t - age;
      if (best.entry.faceLayer && (!faceRecord || faceRecord.id !== best.entry.id ||
        Math.abs(faceRecord.start - start) > .05 && !best.hold))
        faceRecord = { id: best.entry.id, name: best.entry.faceLayer, start,
          duration: best.hold ? 1.5 : best.duration ?? best.entry.durationS };
      else if (best.hold && faceRecord?.id === best.entry.id) faceRecord.start = start;
      // A hold keeps its face at full weight for as long as it is held (the
      // dog-event disgust lasts ~10 s); it fades out .8 s after the last hold.
      if (faceRecord?.id === best.entry.id) faceRecord.heldAt = best.hold ? t : null;
      best.clip = clip ? shortName(clip) : null;
    }
    let talkSlot = null;
    if (useClips && !bodyScripted && state === 'npcSpeaking' && !clipSlots.length && library.has('Talk')) {
      talkSlot = layerFor(library.get('Talk'), 'upper');
      talkSlot.action.time = t % talkSlot.duration;
      talkSlot.target = TALK_SHARE;
    }
    for (const slot of layers.values()) if (!clipSlots.includes(slot) && slot !== talkSlot) slot.target = 0;
    if (useClips) blendLayers(dt);
    if (headLook) {
      const headBusy = best && (best.entry.layer === 'head' || best.entry.proceduralFallback === 'look_away');
      const target = !headBusy && LOOK_STATES.has(state) ? .65 : !headBusy ? .25 : 0;
      look += Math.max(-dt * 3, Math.min(dt * 3, target - look));
      lookAtTarget(lookTarget, look);
      // Head avert eases in and back out (never snaps when a hold ends).
      if (best?.entry.headAvert) avertSpec = best.entry.headAvert;
      const avertTarget = best?.entry.headAvert ? Math.max(0, Math.min(1, best.amount ?? 1)) : 0;
      avert += Math.max(-dt * AVERT_RATE, Math.min(dt * AVERT_RATE, avertTarget - avert));
      if (avertSpec) avertHead(avertSpec, avert);
    }
    hitLayer?.({ t, dt, bones, actor });
    return snapshot(state, ragdoll);
  }

  function snapshot(state, ragdoll) {
    return { yielded, conversation: state, ragdoll, look, avert,
      winner: winner ? { id: winner.entry.id, source: winner.source, clip: winner.clip ?? null,
        layer: winner.entry.layer } : null,
      layers: [...layers.values()].filter(slot => slot.share > 0 || slot.target > 0)
        .map(slot => ({ key: slot.key, share: slot.share, target: slot.target })) };
  }

  /**
   * Spontaneous idle: a low-priority catalog action weighted by `emotion`.
   * Never while anyone is speaking or the date is thinking/reflecting, never
   * over another action, never while the ragdoll owns the body.
   */
  function requestSpontaneous(t = now, { emotion = 'neutral' } = {}) {
    if (yielded || !IDLE_LIKE.has(conversation()) || running(active, t) || winner) return null;
    const pose = posture();
    const options = catalog.filter(entry => entry.contexts.includes('spontaneous_idle') && entry.weight > 0 &&
      !inCooldown(entry, 'spontaneous', t) &&
      (clipFor(entry, pose) || PROCEDURAL_GESTURES.includes(entry.proceduralFallback)))
      .map(entry => [entry, entry.weight * (entry.emotions.includes(emotion) ? 2 :
        entry.emotions.includes('any') ? 1 : .3)]);
    const total = options.reduce((sum, [, weight]) => sum + weight, 0);
    if (!total) return null;
    let roll = random() * total;
    for (const [entry, weight] of options) {
      roll -= weight;
      if (roll <= 0) return play(entry.id, { source: 'spontaneous', at: t }).accepted ? entry.id : null;
    }
    return null;
  }

  /**
   * Face layers for this moment: the action's `faceLayer` (fade in .25 s,
   * hold, fade out over .8 s, at least ~3 s like the old gesture faces), then
   * the director emotion as a soft base.
   */
  function face(t = now, emotion = null) {
    const out = [];
    let actionWeight = 0;
    if (faceRecord && !yielded) {
      const age = t - faceRecord.start;
      const holdEnd = faceRecord.heldAt != null ? faceRecord.heldAt - faceRecord.start :
        Math.max(2.2, faceRecord.duration - .8);
      actionWeight = age < 0 ? 0 : Math.min(1, age / .25) * Math.max(0, 1 - Math.max(0, age - holdEnd) / .8);
      if (actionWeight > 0) out.push({ name: faceRecord.name, weight: actionWeight });
      else if (age > holdEnd + .8) faceRecord = null;
    }
    if (emotion && emotion !== 'neutral') out.push({ name: emotion, weight: .35 * (1 - .5 * actionWeight) });
    return out;
  }

  function current(t = now) {
    if (!winner) return null;
    const age = winner.hold ? winner.age : t - winner.start;
    return { id: winner.entry.id, source: winner.source, age, layer: winner.entry.layer, clip: winner.clip ?? null,
      fallback: winner.clip ? null : winner.entry.proceduralFallback };
  }

  return {
    play, hold, stop, update, requestSpontaneous, face, current,
    setHitLayer(fn) { hitLayer = typeof fn === 'function' ? fn : null; },
    /** A scripted base clip owns the whole body (see the header). */
    setBodyScripted(on) { bodyScripted = Boolean(on); },
    get bodyScripted() { return bodyScripted; },
    get yielded() { return yielded; },
    get usesClips() { return useClips; },
    hasClip: (id, pose) => Boolean(clipFor(byId(id), pose))
  };
}
