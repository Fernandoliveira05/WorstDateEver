/**
 * Interaction-event subscriber.
 *
 * Agent A owns the shared physics bus; this module only consumes the
 * provisional contract:
 *
 *   grab    { hand, objectId, material, mass }
 *   release { hand, objectId, material } (also accepts throw/drop/slap)
 *   throw   { objectId, speed, material }
 *   impact  { objectIdA, objectIdB, materialA, materialB, normalSpeed,
 *             impulse, point, massA, massB }
 *   slap    { hand, objectId, speed, material }
 *   strain  { objectId, t, material, mass }
 *   drop    { objectId, material }
 *   joint   { objectId, kind: hinge|slider|knob, value, velocity, latched,
 *             limitHit, material }
 *   damage  { objectId, component, amount, material }
 *   break   { objectId, material, point, impact }
 *   liquid  { objectId, kind: slosh|pour|drink|empty, rate, fill }
 *
 * If `docs/interaction-framework/INTERACTION_EVENTS.md` appears with additions,
 * only this adapter needs to change. Everything is injected, so it can be
 * unit-tested with a fake bus and also driven directly today
 * (`subscriber.handle('impact', payload)`), before Agent A's bus exists.
 */
import audioCatalog from '../../content/shared/audio-design.json' with { type: 'json' };
import { createImpactResolver, objectCuePath } from './physics-audio.mjs';
import {
  createContinuousMixer, mapContinuous
} from './continuous-audio.mjs';

const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round = (value, digits = 4) => Number(value.toFixed(digits));

export const INTERACTION_EVENT_TYPES = Object.freeze([
  'grab', 'release', 'throw', 'impact', 'slap', 'strain', 'drop', 'touch',
  'catch', 'hand-impact', 'joint', 'damage', 'break', 'liquid', 'swallow',
  'rolling', 'cloth'
]);

function materialOf(payload, context) {
  return payload?.material ?? payload?.materialA ?? payload?.body?.material?.name ??
    payload?.profile?.modules?.MaterialProfile?.material ??
    context?.profile?.material ?? 'wood';
}

function bodyId(body) {
  return body?.userData?.interactionId ?? body?.userData?.profileId ??
    body?.userData?.objectId ?? body?.userData?.id ??
    body?.interactionId ?? body?.objectId ?? null;
}

function vectorSpeed(value) {
  if (!value) return 0;
  if (typeof value === 'object' && Number.isFinite(Number(value.length))) return Math.abs(Number(value.length));
  return Math.hypot(Number(value.x) || 0, Number(value.y) || 0, Number(value.z) || 0);
}

function pointArray(value) {
  if (!value) return null;
  if (Array.isArray(value)) return value.length >= 3 ? value.slice(0, 3).map(Number) : null;
  const x = Number(value.x), y = Number(value.y), z = Number(value.z);
  return [x, y, z].every(Number.isFinite) ? [x, y, z] : null;
}

/**
 * Normalises the provisional bus payload and Agent A's `observeImpacts()`
 * shape (`{ bodyA, bodyB, materials, normalSpeed, impulse, point }`) into the
 * flat contract the resolver understands. Never throws: unknown fields are
 * simply omitted, so a partial event can still make a correct sound.
 */
export function normalizeImpactPayload(payload = {}) {
  const bodyA = payload.bodyA ?? null;
  const bodyB = payload.bodyB ?? null;
  const materials = Array.isArray(payload.materials) ? payload.materials : [];
  const materialA = payload.materialA ?? payload.material ??
    bodyA?.material?.name ?? materials[0] ?? null;
  const materialB = payload.materialB ?? payload.surface ??
    bodyB?.material?.name ?? materials[1] ?? null;
  return {
    ...payload,
    objectIdA: payload.objectIdA ?? payload.objectId ?? bodyId(bodyA),
    objectIdB: payload.objectIdB ?? bodyId(bodyB),
    materialA,
    materialB,
    massA: payload.massA ?? bodyA?.mass,
    massB: payload.massB ?? bodyB?.mass,
    normalSpeed: payload.normalSpeed ?? payload.speed ?? payload.impact,
    point: pointArray(payload.point ?? payload.position)
  };
}

/**
 * Default mapping from a continuous physical event to the emitter kind and
 * parameters. Returning `null` means "no continuous sound".
 *
 * The mechanism framework publishes hinge/knob/lid `value` in **radians**
 * (see INTERACTION_EVENTS.md), while the continuous mappers consume angles in
 * **degrees** (`angleDeg`, `limitsDeg`, `endStopBandDeg`). Convert here so the
 * two contracts meet; slider `value` is a distance in metres and is left alone.
 */
export function continuousFromJoint(payload = {}) {
  const kind = payload.kind ?? 'hinge';
  const material = payload.material ?? 'wood';
  const deg = value => finite(value, 0) * (180 / Math.PI);
  if (kind === 'hinge')
    return {
      kind: 'hinge',
      params: {
        value: finite(payload.value), angleDeg: deg(payload.value),
        velocity: finite(payload.velocity), angularVelocity: finite(payload.velocity),
        limitsDeg: payload.limitsDeg, limitHit: payload.limitHit, material
      }
    };
  if (kind === 'slider')
    return {
      kind: 'slider',
      params: {
        velocity: Math.abs(finite(payload.velocity)),
        positionM: finite(payload.value), travelM: finite(payload.travel, .3),
        limitHit: payload.limitHit, material
      }
    };
  if (kind === 'knob')
    return {
      kind: 'knob',
      params: {
        value: finite(payload.value), angleDeg: deg(payload.value),
        previousAngleDeg: deg(payload.previousValue ?? payload.value),
        velocity: finite(payload.velocity), angularVelocity: finite(payload.velocity),
        latched: payload.latched, previousLatched: payload.previousLatched,
        material
      }
    };
  if (kind === 'lid')
    return {
      kind: 'lid',
      params: {
        value: finite(payload.value), angleDeg: deg(payload.value),
        velocity: finite(payload.velocity), angularVelocity: finite(payload.velocity),
        closingImpulse: finite(payload.impulse), limitHit: payload.limitHit, material,
        direction: payload.direction ?? null
      }
    };
  return null;
}

/**
 * Creates the subscriber. All side effects are callbacks so the pure binding
 * can be tested without Web Audio.
 */
export function createInteractionAudioSubscriber({
  bus = null, catalog = audioCatalog, impactResolver = null, mixer = null,
  onImpact = null, onGesture = null, onContinuous = null, onLiquid = null,
  onDirector = null, now = 0, profileFor, breakDedupeMs = 150
} = {}) {
  const readTime = typeof now === 'function' ? now : () => clock;
  let clock = finite(typeof now === 'function' ? now() : now, 0);
  const resolver = impactResolver ?? createImpactResolver({ catalog, now: clock, profileFor });
  const voices = mixer ?? createContinuousMixer({ catalog, now: clock });
  const subscriptions = new Map();
  const jointState = new Map();
  const lastBreakAt = new Map();

  function emit(callback, ...args) {
    if (typeof callback === 'function') return callback(...args);
    return undefined;
  }

  /**
   * One glass object can reach the graph twice: the physics impact auto-breaks
   * it, then the damage/break event fires from `breakables`. Keep only the
   * first cue per object inside the dedupe window.
   */
  function breakIsDuplicate(objectId, at) {
    if (!objectId) return false;
    const last = lastBreakAt.get(objectId);
    if (last != null && at - last < Math.max(0, breakDedupeMs) / 1000) return true;
    lastBreakAt.set(objectId, at);
    return false;
  }

  function handleImpact(payload = {}, at = clock) {
    const normalized = normalizeImpactPayload(payload);
    if (payload.finish === 'scrape') {
      const id = normalized.objectIdA ?? normalized.objectIdB;
      const params = {
        tangentialSpeed: normalized.normalSpeed,
        contactForce: finite(payload.force ?? payload.contactForce,
          (normalized.massA ?? 1) * 9.81),
        material: normalized.materialA, surface: normalized.materialB
      };
      emit(onContinuous, { id, kind: 'scrape',
        mapping: mapContinuous('scrape', params, catalog),
        commands: voices.modulate(id, 'scrape', params, at) }, payload);
      return null;
    }
    const resolved = resolver.resolve(normalized, at);
    if (resolved.play && resolved.break &&
        breakIsDuplicate(normalized.objectIdA, at))
      return Object.freeze({ ...resolved, play: false, reason: 'break-dedupe' });
    if (resolved.play) emit(onImpact, resolved, normalized);
    return resolved;
  }

  function handleBreak(payload = {}, at = clock) {
    const normalized = normalizeImpactPayload(payload);
    const resolved = resolver.resolveBreak(normalized, at);
    if (resolved.play && breakIsDuplicate(normalized.objectIdA, at))
      return Object.freeze({ ...resolved, play: false, reason: 'break-dedupe' });
    if (resolved.play) emit(onImpact, resolved, normalized);
    return resolved;
  }

  function handleGesture(type, payload = {}, at = clock) {
    const material = materialOf(payload);
    const mass = finite(payload.mass ?? payload.massA ?? payload.body?.mass, 0);
    const speed = Math.abs(finite(payload.speed ?? payload.throwSpeed,
      vectorSpeed(payload.velocity)));
    // A throw is a movement cue, not a material hit: the whoosh gets its own
    // catalogue cue and its playback rate follows the release speed. Every
    // other gesture still resolves the object's material hit.
    const movement = type === 'throw';
    const gesture = {
      type, at: round(at, 3), objectId: payload.objectId ?? payload.objectIdA ?? bodyId(payload.body) ?? null,
      material, mass, speed,
      gain: round(clamp(type === 'grab' ? .22 + mass * .02 :
        type === 'throw' ? .18 + speed * .045 :
        type === 'slap' ? .26 + speed * .05 :
        type === 'catch' ? .14 + speed * .02 : .16 + speed * .035, .08, .62), 3),
      rate: movement ? round(clamp(.78 + speed * .115, .8, 2.4), 3) : 1,
      position: pointArray(payload.point ?? payload.position),
      cue: movement ? 'events.throw' :
        type === 'grab' || type === 'touch' || type === 'catch'
          ? objectCuePath(payload.objectId ?? payload.objectIdA, 'hit', catalog) ??
            `materials.${material}.hit`
          : null
    };
    emit(onGesture, gesture, payload);
    return gesture;
  }

  /**
   * A swallowed sip reaches the bus after the liquid runtime has already
   * integrated the volume. It is a one-shot at the mouth point, not a
   * continuous liquid voice, so it reuses the gesture channel with the
   * recorded `liquid.swallow` bank.
   */
  function handleSwallow(payload = {}, at = clock) {
    const amount = Math.abs(finite(payload.amount, .02));
    const gesture = {
      type: 'swallow', at: round(at, 3),
      objectId: payload.objectId ?? bodyId(payload.body) ?? null,
      material: 'liquid',
      mass: 0,
      speed: 0,
      gain: round(clamp(.28 + amount * 8, .18, .65), 3),
      rate: 1,
      position: pointArray(payload.point ?? payload.position),
      cue: 'events.swallow'
    };
    emit(onGesture, gesture, payload);
    return gesture;
  }

  function handleStrain(payload = {}, at = clock) {
    const mass = finite(payload.mass ?? payload.body?.mass, .4);
    const amount = clamp(finite(payload.amount, .5), 0, 1);
    // `strain` has no tangential speed; map the 0..1 effort to a slow, heavy
    // scrape so the object sounds like it is being forced rather than dragged.
    // Lifted clear of every surface there is nothing to scrape against: the
    // effort stays in the haptics and the voice fades out.
    const airborne = payload.touching === false;
    const params = {
      tangentialSpeed: airborne ? 0 : Math.abs(finite(payload.t ?? payload.speed, amount * .55)),
      contactForce: airborne ? 0 : finite(payload.force, clamp(mass * 9.8 * (.5 + amount), 1, 120)),
      material: materialOf(payload),
      surface: payload.surface ?? 'wood'
    };
    const mapping = mapContinuous('scrape', params, catalog);
    const id = payload.objectId ?? bodyId(payload.body) ?? 'held';
    const commands = voices.modulate(id, 'scrape', params, at);
    emit(onContinuous, { id, kind: 'scrape', mapping, commands }, payload);
    return mapping;
  }

  function handleJoint(payload = {}, at = clock) {
    const id = payload.objectId ?? 'joint';
    const key = `${payload.kind ?? 'hinge'}:${id}`;
    const previous = jointState.get(key) ?? {};
    // Keep the last non-zero travel direction: an end-stop event often arrives
    // with the velocity already arrested, but the sound still needs to know if
    // the drawer/lid was opening or closing.
    const velocity = finite(payload.velocity);
    const direction = velocity > .02 ? 'open'
      : velocity < -.02 ? 'close'
        : previous.direction ?? null;
    const enriched = {
      ...payload,
      previousValue: previous.value, previousLatched: previous.latched,
      previousDirection: previous.direction ?? null, direction,
      material: materialOf(payload)
    };
    jointState.set(key, {
      value: finite(payload.value), latched: Boolean(payload.latched),
      direction, lastOneShotAt: previous.lastOneShotAt ?? -Infinity
    });
    const mapped = continuousFromJoint(enriched);
    if (!mapped) return null;
    const mapping = mapContinuous(mapped.kind, mapped.params, catalog);
    const commands = voices.modulate(id, mapped.kind, mapped.params, at);
    emit(onContinuous, {
      id, kind: mapped.kind, mapping, commands, joint: payload
    }, payload);
    // Latch click / end-stop impact are one-shots layered over the loop.
    // A joint held at its limit must not retrigger the end-stop every frame.
    const state = jointState.get(key);
    const oneShotAllowed = at - (state.lastOneShotAt ?? -Infinity) >= .12;
    let oneShot = false;
    const oneShotImpact = (extra) => {
      oneShot = true;
      handleImpact({
        objectId: payload.objectId,
        material: extra.material ?? payload.material ?? 'metal',
        point: payload.point,
        room: payload.room,
        ...extra
      }, at);
    };
    if (mapping?.latch?.active)
      oneShotImpact({ material: payload.material ?? 'metal', normalSpeed: .8, kind: 'latch' });
    if (mapping?.detent?.active)
      oneShotImpact({ material: payload.material ?? 'metal', normalSpeed: .45, kind: 'detent' });
    if (mapping?.endStop?.active && oneShotAllowed)
      oneShotImpact({
        material: mapping.endStop.material,
        normalSpeed: mapping.endStop.normalSpeed, kind: 'end-stop',
        direction, drawer: mapped.kind === 'slider'
      });
    if (mapping?.open?.active && oneShotAllowed)
      oneShotImpact({
        material: payload.material ?? 'plastic',
        normalSpeed: mapping.open.normalSpeed, kind: 'lid-open'
      });
    if (mapping?.close?.active && oneShotAllowed)
      oneShotImpact({
        material: payload.material ?? 'plastic',
        normalSpeed: mapping.close.normalSpeed, kind: 'lid-close'
      });
    if (oneShot) state.lastOneShotAt = at;
    return mapping;
  }

  function handleLiquid(payload = {}, at = clock) {
    if (payload.kind === 'spill') return null;
    const fill = clamp(finite(payload.fill, .5), 0, 1);
    const kind = payload.kind ?? 'slosh';
    const params = {
      kind, fill, rate: Math.abs(finite(payload.rate, 0)),
      agitation: clamp(finite(payload.agitation ?? payload.rate, 0), 0, 1.4)
    };
    const id = payload.objectId ?? 'liquid';
    const mapping = mapContinuous('liquid', params, catalog);
    const commands = kind === 'empty'
      ? [...voices.end(id, 'liquid', at), { action: 'one-shot', kind: 'liquid', mapping }]
      : voices.modulate(id, 'liquid', params, at);
    emit(onLiquid, { id, mapping, commands }, payload);
    return mapping;
  }

  function handleRolling(payload = {}, at = clock) {
    const id = payload.objectId ?? 'rolling';
    if (payload.active === false) {
      const commands = voices.end(id, 'rolling', at);
      if (commands.length) emit(onContinuous, { id, kind: 'rolling', commands }, payload);
      return null;
    }
    const params = {
      angularSpeed: Math.abs(finite(payload.angularSpeed ?? payload.angularVelocity, 0)),
      radiusM: finite(payload.radiusM ?? payload.radius, .045),
      material: materialOf(payload),
      surface: payload.surface ?? 'wood'
    };
    const mapping = mapContinuous('rolling', params, catalog);
    const commands = voices.modulate(id, 'rolling', params, at);
    emit(onContinuous, { id, kind: 'rolling', mapping, commands }, payload);
    return mapping;
  }

  function handleCloth(payload = {}, at = clock) {
    const id = payload.objectId ?? 'cloth';
    if (payload.active === false) {
      const commands = voices.end(id, 'cloth', at);
      if (commands.length) emit(onContinuous, { id, kind: 'cloth', commands }, payload);
      return null;
    }
    const params = {
      speed: Math.abs(finite(payload.speed ?? payload.tangentialSpeed, 0)),
      deformation: clamp(finite(payload.deformation, .35), 0, 1),
      massKg: finite(payload.massKg ?? payload.mass, .2),
      material: 'cloth'
    };
    const mapping = mapContinuous('cloth', params, catalog);
    const commands = voices.modulate(id, 'cloth', params, at);
    emit(onContinuous, { id, kind: 'cloth', mapping, commands }, payload);
    return mapping;
  }

  function handle(type, payload = {}, at = readTime()) {
    if (Number.isFinite(Number(at))) clock = Number(at);
    switch (type) {
      case 'impact': return handleImpact(payload, clock);
      case 'break': return handleBreak(payload, clock);
      case 'release':
      case 'drop': {
        const id = payload.objectId ?? bodyId(payload.body);
        if (type === 'drop' || !payload.hands) {
          for (const voice of voices.voices) {
            if (voice.id === id) emit(onContinuous, {
              commands: voices.end(id, voice.kind, clock)
            }, payload);
          }
        }
        return handleGesture(type, payload, clock);
      }
      case 'grab':
      case 'throw':
      case 'slap':
      case 'touch':
      case 'catch':
        return handleGesture(type, payload, clock);
      case 'hand-impact': return handleImpact(payload, clock);
      case 'strain': return handleStrain(payload, clock);
      case 'joint': return handleJoint(payload, clock);
      case 'damage': {
        emit(onGesture, {
          type: 'damage', at: round(clock, 3), objectId: payload.objectId,
          component: payload.component ?? 'body', amount: finite(payload.amount),
          material: materialOf(payload),
          gain: round(clamp(finite(payload.amount, .2), .05, .8), 3)
        }, payload);
        return null;
      }
      case 'liquid': return handleLiquid(payload, clock);
      case 'swallow': return handleSwallow(payload, clock);
      case 'rolling': return handleRolling(payload, clock);
      case 'cloth': return handleCloth(payload, clock);
      default: return null;
    }
  }

  /**
   * Works with both bus shapes: Agent A's `events.mjs` (`on()` returns an
   * unsubscribe function) and an emitter with `off(type, listener)`.
   */
  function attach(target = bus) {
    if (!target || typeof target.on !== 'function' || subscriptions.has(target)) return false;
    const listeners = [];
    for (const type of INTERACTION_EVENT_TYPES) {
      const listener = payload => {
        try { handle(type, payload); } catch { /* a bad event must not mute audio */ }
      };
      const unsubscribe = target.on(type, listener);
      listeners.push(typeof unsubscribe === 'function'
        ? unsubscribe : () => target.off?.(type, listener));
    }
    subscriptions.set(target, listeners);
    return true;
  }

  function detach(target) {
    const targets = target ? [target] : [...subscriptions.keys()];
    for (const source of targets) {
      for (const off of subscriptions.get(source) ?? []) off();
      subscriptions.delete(source);
    }
  }

  function resetContinuous(at = readTime()) {
    jointState.clear();
    emit(onContinuous, { commands: voices.stopAll(at) });
  }


  return {
    handle, attach, detach, resetContinuous,
    reset() {
      resetContinuous();
      resolver.reset();
      lastBreakAt.clear();
    },
    update(at = readTime()) {
      resolver.setNow(at);
      emit(onContinuous, { commands: voices.update(at) });
    },
    impact: payload => handle('impact', payload),
    break: payload => handle('break', payload),
    joint: payload => handle('joint', payload),
    liquid: payload => handle('liquid', payload),
    rolling: payload => handle('rolling', payload),
    cloth: payload => handle('cloth', payload),
    setNow(value) { clock = finite(value, clock); resolver.setNow?.(clock); voices.setNow?.(clock); },
    get resolver() { return resolver; },
    get mixer() { return voices; },
    get subscriptions() { return [...subscriptions].flatMap(() => INTERACTION_EVENT_TYPES); }
  };
}
