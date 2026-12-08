/**
 * Pure mappings for the continuous interaction sounds and a small voice state
 * machine. The mappings answer "given physical state, what should the loop
 * sound like?" and the mixer answers "start, modulate or stop which voices?".
 * The Web Audio adapter (`audio-runtime.mjs`) only applies the returned
 * targets with `setTargetAtTime`, so this file stays testable in Node.
 *
 * Reference ideas adopted:
 * - FMOD runtime parameters: one parameter registry (speed, force, angle,
 *   fill) drives gain/filter/rate instead of switching samples.
 * - Steam Audio / research notes: never assign `.value` on a running graph;
 *   use a short attack and a longer release (click-free automation).
 * - Half-Life: Alyx commentary `a3_07_sounds` / `a4_01_anim_interactables`:
 *   analog mechanisms need audible feedback that follows the hand in both
 *   directions, including an end-stop impact.
 */
import audioCatalog from '../../content/shared/audio-design.json' with { type: 'json' };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const round = (value, digits = 4) => Number(value.toFixed(digits));

function settings(catalog) {
  return catalog?.physicsAudio?.continuous ?? audioCatalog?.physicsAudio?.continuous ?? {};
}

export const CONTINUOUS_KINDS = Object.freeze([
  'scrape', 'rolling', 'hinge', 'slider', 'knob', 'lid', 'cloth', 'liquid'
]);

const SURFACE_DAMP = { wood: .08, tile: .02, grass: .49, cloth: .49, metal: 0, carpet: .72, stone: .18 };

function dampFor(surface) {
  return SURFACE_DAMP[surface] ?? .12;
}

/** Sliding/scraping contact: tangential speed + pressure + material. */
export function mapScrape(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).scrape, ...(params.config ?? {}) };
  const speed = Math.abs(finite(params.tangentialSpeed ?? params.speed, 0));
  const force = Math.max(0, finite(params.contactForce ?? params.force, 0));
  const surface = params.surface ?? 'wood';
  const damp = dampFor(surface);
  const deadzone = finite(config.deadzoneMps, .035);
  const minForce = finite(config.minForceN, .18);
  const active = speed > deadzone && force >= minForce;
  const drive = clamp(Math.pow(speed / 1.55, .68), 0, 1.4) *
    clamp(.22 + force / 16, 0, 1.25);
  const material = params.material ?? 'wood';
  const grain = material === 'cloth' || material === 'paper' ? .55 : material === 'metal' ? 1.15 : 1;
  return {
    kind: 'scrape', active, material, surface,
    gain: active ? round(clamp(drive * grain * (1 - damp * .55) * finite(config.maxGain, .52), 0, .9)) : 0,
    lowpassHz: round(clamp(
      finite(config.lowpassBaseHz, 850) + speed * finite(config.lowpassRangeHz, 6100) * (1 - damp),
      320, 16000
    ), 1),
    bandpassHz: round(clamp(420 + speed * 2100, 300, 5200), 1),
    q: round(material === 'metal' ? 2.1 : material === 'cloth' ? .55 : 1.15, 2),
    detuneCents: round(clamp(120 * Math.log2(1 + speed), 0, 320), 1),
    rate: round(clamp(.55 + speed * .75, .45, 2.4), 3),
    texture: material,
    attackS: finite(config.attackS, .035),
    releaseS: finite(config.releaseS, .16)
  };
}

/** Rolling object: bump frequency follows angular speed and radius. */
export function mapRolling(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).rolling, ...(params.config ?? {}) };
  const angular = Math.abs(finite(params.angularSpeed ?? params.angularVelocity, 0));
  const radius = Math.max(.005, finite(params.radiusM, .045));
  const surface = params.surface ?? 'wood';
  const damp = dampFor(surface);
  const active = angular > finite(config.deadzoneRadPerSec, .25);
  const speed = angular * radius;
  return {
    kind: 'rolling', active, material: params.material ?? 'wood', surface,
    gain: active ? round(clamp((speed / 1.1) ** .7 * finite(config.maxGain, .38) * (1 - damp * .5), 0, .7)) : 0,
    bumpHz: round(clamp(angular * finite(config.bumpsPerRadianHz, 9.5), 3, 95), 2),
    lowpassHz: round(clamp(1500 + speed * 4200 * (1 - damp), 380, 14000), 1),
    detuneCents: 0,
    rate: round(clamp(.65 + speed * .9, .5, 2.8), 3),
    attackS: finite(config.attackS, .05),
    releaseS: finite(config.releaseS, .22)
  };
}

function toRadPerSecond(value) {
  const number = finite(value, 0);
  return Math.abs(number) > 20 ? number * Math.PI / 180 : number;
}

/** Hinge/wardrobe/door creak plus separate end-stop impact. */
export function mapHinge(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).hinge, ...(params.config ?? {}) };
  const angle = finite(params.angleDeg ?? params.value, 0);
  const velocity = toRadPerSecond(params.angularVelocity ?? params.velocity);
  const limits = Array.isArray(params.limitsDeg) ? params.limitsDeg : null;
  const span = limits ? Math.max(.01, limits[1] - limits[0]) : finite(params.spanDeg, 135);
  const along = limits ? clamp((angle - limits[0]) / span, 0, 1) : clamp(angle / span, 0, 1);
  const active = Math.abs(velocity) > finite(config.deadzoneRadPerSec, .045);
  const speed = Math.abs(velocity);
  const nearLimit = limits
    ? (angle <= limits[0] + finite(config.endStopBandDeg, 5) && velocity < 0) ||
      (angle >= limits[1] - finite(config.endStopBandDeg, 5) && velocity > 0)
    : false;
  const endStop = Boolean(params.limitHit) || nearLimit;
  return {
    kind: 'hinge', active, material: params.material ?? 'wood',
    gain: active ? round(clamp(speed * finite(config.gainPerRad, .22) *
      (finite(config.maxGain, .62)), 0, .8)) : 0,
    creakHz: round(clamp(finite(config.baseHz, 26) + along * finite(config.rangeHz, 64) +
      speed * 5, 18, 150), 2),
    lowpassHz: round(clamp(900 + along * 1800 + speed * 240, 500, 6000), 1),
    detuneCents: round(clamp(-speed * 30, -110, 40), 1),
    rate: round(clamp(.55 + along * .55 + speed * .18, .45, 1.9), 3),
    endStop: endStop ? {
      active: true,
      gain: round(clamp(.15 + speed * .22, .12, .75), 3),
      // A hinge reaching its stop is a real collision even when slow; keep it
      // above the impact resolver's resting-object gate.
      normalSpeed: round(clamp(.12 + speed * (Math.abs(angle) > 90 ? .3 : .22), .12, 2.4), 3),
      material: params.material ?? 'wood'
    } : { active: false, gain: 0 },
    attackS: finite(config.attackS, .04),
    releaseS: finite(config.releaseS, .18)
  };
}

/** Drawer/rail slide: velocity + travel, with a softer end-stop. */
export function mapSlider(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).slider, ...(params.config ?? {}) };
  const velocity = Math.abs(finite(params.velocity ?? params.speed, 0));
  const travel = Math.max(.01, finite(params.travelM, .3));
  const position = finite(params.positionM, 0);
  const active = velocity > finite(config.deadzoneMps, .025);
  const nearLimit = (position <= finite(config.endStopBandM, .012) && velocity > 0) ||
    (position >= travel - finite(config.endStopBandM, .012) && velocity > 0);
  const endStop = Boolean(params.limitHit) || nearLimit;
  return {
    kind: 'slider', active, material: params.material ?? 'wood',
    gain: active ? round(clamp((velocity / 1.2) ** .72 * finite(config.maxGain, .32), 0, .55)) : 0,
    railHz: round(clamp(finite(config.baseHz, 120) + velocity * finite(config.rangeHz, 720), 90, 1250), 1),
    lowpassHz: round(clamp(700 + velocity * 3200, 450, 8000), 1),
    detuneCents: round(clamp(-velocity * 22, -80, 20), 1),
    rate: round(clamp(.6 + velocity * .65, .5, 2.1), 3),
    endStop: endStop ? {
      active: true,
      gain: round(clamp(.08 + velocity * .12, .06, .35), 3),
      normalSpeed: round(clamp(.14 + velocity * .3, .14, 1.4), 3),
      material: params.material ?? 'wood'
    } : { active: false, gain: 0 },
    attackS: finite(config.attackS, .035),
    releaseS: finite(config.releaseS, .14)
  };
}

/** Knob rotation and detent/latch clicks. */
export function mapKnob(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).knob, ...(params.config ?? {}) };
  const angle = finite(params.angleDeg ?? params.value, 0);
  const previous = finite(params.previousAngleDeg, angle);
  const velocity = Math.abs(finite(params.angularVelocity ?? params.velocity, 0)) > 20
    ? finite(params.angularVelocity ?? params.velocity, 0) * Math.PI / 180
    : finite(params.angularVelocity ?? params.velocity, 0);
  const active = Math.abs(velocity) > finite(config.deadzoneRadPerSec, .04);
  const detent = Math.max(1, finite(config.detentDeg, 12));
  const crossed = Math.floor(angle / detent) !== Math.floor(previous / detent);
  const latchedNow = Boolean(params.latched);
  return {
    kind: 'knob', active, material: params.material ?? 'metal',
    gain: active ? round(clamp(Math.abs(velocity) * finite(config.gainPerRad, .19) *
      finite(config.maxGain, .34), 0, .4)) : 0,
    turnHz: round(clamp(finite(config.baseHz, 260) + Math.abs(velocity) * 90, 180, 900), 1),
    lowpassHz: round(clamp(1400 + Math.abs(velocity) * 1600, 900, 6000), 1),
    detent: {
      active: crossed,
      gain: crossed ? round(clamp(finite(config.detentGain, .13) *
        (.5 + Math.abs(velocity) * .6), .05, .3), 3) : 0
    },
    latch: {
      // `undefined` means "not observed yet"; treat the first latched event as
      // a fresh latch so a knob grabbed in the locked position still clicks.
      active: latchedNow && params.previousLatched !== true,
      gain: latchedNow ? finite(config.latchGain, .22) : 0
    },
    attackS: finite(config.attackS, .02),
    releaseS: finite(config.releaseS, .09)
  };
}

/** Laptop lid: hinge creak while moving, opening click or closing thunk at the end. */
export function mapLid(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).lid, ...(params.config ?? {}) };
  const angle = finite(params.angleDeg ?? params.value, 0);
  const velocity = toRadPerSecond(params.angularVelocity ?? params.velocity);
  const direction = params.direction === 'open' || params.direction === 'close'
    ? params.direction : null;
  const closing = direction ? direction === 'close' : velocity < 0;
  const opening = direction ? direction === 'open' : velocity > 0;
  const active = Math.abs(velocity) > finite(config.deadzoneRadPerSec, .06);
  const closed = closing && (params.limitHit ||
    angle <= finite(config.endStopBandDeg, 4));
  const opened = opening && Boolean(params.limitHit);
  const impulse = Math.abs(finite(params.closingImpulse, 0));
  const thud = closed || impulse > finite(config.impulseThreshold, .05);
  return {
    kind: 'lid', active, material: params.material ?? 'plastic',
    gain: active ? round(clamp(Math.abs(velocity) * finite(config.gainPerRad, .2), 0, .34)) : 0,
    creakHz: round(clamp(34 + angle * .35 + Math.abs(velocity) * 4, 26, 110), 2),
    lowpassHz: round(clamp(1200 + angle * 18, 700, 5200), 1),
    open: opened ? {
      active: true,
      gain: round(clamp(.12 + Math.abs(velocity) * .22, .12, .42), 3),
      normalSpeed: round(clamp(.10 + Math.abs(velocity) * .18, .10, .8), 3)
    } : { active: false, gain: 0 },
    close: thud ? {
      active: true,
      gain: round(clamp(.16 + impulse * .34, .14, .62), 3),
      normalSpeed: round(clamp(.12 + impulse * .4, .12, 1.6), 3)
    } : { active: false, gain: 0 },
    attackS: finite(config.attackS, .025),
    releaseS: finite(config.releaseS, .12)
  };
}

/** Cloth rustle from deformation and movement speed. */
export function mapCloth(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).cloth, ...(params.config ?? {}) };
  const speed = Math.abs(finite(params.speed ?? params.tangentialSpeed, 0));
  const deformation = clamp(finite(params.deformation, .35), 0, 1);
  const mass = Math.max(.01, finite(params.massKg, .2));
  const active = speed > finite(config.deadzoneMps, .04);
  return {
    kind: 'cloth', active, material: params.material ?? 'cloth',
    gain: active ? round(clamp((speed / 1.1) ** .75 * (.3 + deformation * .7) *
      clamp(1.3 - mass * .8, .4, 1.2) * finite(config.maxGain, .3), 0, .45)) : 0,
    rustleHz: round(clamp(900 + speed * 1800, 700, 4600), 1),
    q: round(.45 + deformation * .35, 2),
    lowpassHz: round(clamp(2200 + speed * 2200, 1500, 8000), 1),
    rate: round(clamp(.7 + speed * .5, .6, 2), 3),
    attackS: finite(config.attackS, .05),
    releaseS: finite(config.releaseS, .2)
  };
}

/**
 * Liquid: slosh, pour, drink and the empty-cup resonance. `fill` is 0..1.
 * Higher fill lowers resonance; an almost empty cup rings more when disturbed.
 */
export function mapLiquid(params = {}, catalog = audioCatalog) {
  const config = { ...settings(catalog).liquid, ...(params.config ?? {}) };
  const kind = ['slosh', 'pour', 'drink', 'empty'].includes(params.kind)
    ? params.kind : 'slosh';
  const fill = clamp(finite(params.fill, .5), 0, 1);
  const rate = Math.max(0, finite(params.rate, 0));
  const agitation = clamp(finite(params.agitation ?? params.speed, 0), 0, 1.4);
  const empty = fill < finite(config.emptyBelow, .08);
  let gain = 0;
  let frequency = 240;
  let lowpass = 5200;
  if (kind === 'slosh') {
    gain = clamp(agitation * (.22 + fill * .5) * finite(config.sloshGain, 1), 0, .6);
    frequency = clamp(180 + (1 - fill) * 220 + agitation * 80, 120, 620);
    lowpass = clamp(2600 + fill * 4200, 1800, 8000);
  } else if (kind === 'pour') {
    gain = clamp(rate * (.4 + fill * .35) * finite(config.pourGain, 1), 0, .62);
    frequency = clamp(700 + (1 - fill) * 500 + rate * 300, 500, 1800);
    lowpass = clamp(4200 + rate * 3600, 2400, 12000);
  } else if (kind === 'drink') {
    gain = clamp(rate * finite(config.drinkGain, .8), 0, .5);
    frequency = clamp(330 + fill * 180, 260, 520);
    lowpass = 2600;
  } else if (kind === 'empty') {
    gain = clamp(agitation * .18 + (empty ? finite(config.emptyGain, .24) : .05), 0, .4);
    frequency = clamp(finite(config.emptyHz, 860) * (1.18 - fill * .55), 360, 1200);
    lowpass = 7000;
  }
  const active = gain > finite(config.gainFloor, .008);
  return {
    kind: 'liquid', liquidKind: kind, active, material: params.material ?? 'glass',
    gain: round(active ? gain : 0),
    frequencyHz: round(frequency, 1),
    lowpassHz: round(lowpass, 1),
    q: round(kind === 'empty' ? 3.2 : 1.2, 2),
    rate: round(clamp(.7 + rate * .8, .6, 2.2), 3),
    fill: round(fill, 3),
    empty,
    attackS: finite(config.attackS, kind === 'pour' ? .03 : .06),
    releaseS: finite(config.releaseS, kind === 'pour' ? .12 : .26)
  };
}

export const CONTINUOUS_MAPPERS = Object.freeze({
  scrape: mapScrape, rolling: mapRolling, hinge: mapHinge, slider: mapSlider,
  knob: mapKnob, lid: mapLid, cloth: mapCloth, liquid: mapLiquid
});

/** Generic entry point used by the event subscriber. */
export function mapContinuous(kind, params = {}, catalog = audioCatalog) {
  const mapper = CONTINUOUS_MAPPERS[kind];
  return mapper ? mapper(params, catalog) : null;
}

/**
 * Time constant that reaches ~95% of the target after `seconds`. Web Audio's
 * `setTargetAtTime` is exponential; using tau = seconds / 3 keeps the intended
 * attack/release timing while avoiding clicks.
 */
export function automationTimeConstant(seconds) {
  return Math.max(.002, finite(seconds, .1) / 3);
}

export function automationFor(mapping) {
  const active = Boolean(mapping?.active);
  const seconds = active
    ? finite(mapping?.attackS, .05)
    : finite(mapping?.releaseS, .18);
  return {
    method: 'setTargetAtTime',
    timeConstantS: round(automationTimeConstant(seconds), 4),
    seconds: round(seconds, 3)
  };
}

/**
 * Voice state machine. Each call returns commands for the runtime:
 * `start`, `modulate`, `stop`. The runtime only owns the node graph; all
 * decisions about gain targets, limits and orphan cleanup live here.
 */
export function createContinuousMixer({
  maxVoices = 8, attackS = .06, releaseS = .2, now = 0,
  catalog = audioCatalog, mappers = CONTINUOUS_MAPPERS
} = {}) {
  const voices = new Map();
  let clock = finite(now, 0);
  let sequence = 0;

  function voiceKey(id, kind) { return `${kind}:${id}`; }

  function setNow(value) {
    if (Number.isFinite(Number(value))) clock = Number(value);
    return clock;
  }

  function stopCommand(voice, at, reason) {
    return {
      action: 'stop', id: voice.id, kind: voice.kind, key: voice.key,
      at, reason, fadeS: finite(releaseS, .2)
    };
  }

  function sortedVoices() {
    return [...voices.values()].sort((a, b) => a.startedAt - b.startedAt || a.sequence - b.sequence);
  }

  /**
   * Starts or modifies one continuous voice. `params` is the physical state.
   * Returns an array because a new voice may evict an old one (two commands).
   */
  function modulate(id, kind, params = {}, at = clock) {
    setNow(at);
    const mapper = mappers[kind];
    if (!mapper) return [];
    const mapping = { ...mapper(params, catalog), kind };
    const key = voiceKey(id, kind);
    const existing = voices.get(key);
    const commands = [];
    if (!mapping.active) {
      if (!existing) return [];
      // One release command is enough; a frame loop must not spam gain ramps
      // or keep postponing the cleanup in update().
      if (existing.target === 0 && existing.releasingSince != null) return [];
      existing.target = 0;
      existing.mapping = mapping;
      existing.releasingSince ??= clock;
      existing.lastActiveAt = existing.lastActiveAt ?? clock;
      commands.push({
        action: 'modulate', id, kind, key, mapping,
        targetGain: 0, automation: automationFor(mapping)
      });
      return commands;
    }
    let voice = existing;
    let started = false;
    if (!voice) {
      if (voices.size >= maxVoices) {
        const oldest = sortedVoices()[0];
        if (oldest) {
          voices.delete(oldest.key);
          commands.push(stopCommand(oldest, clock, 'voice-cap'));
        }
      }
      voice = {
        id, kind, key, startedAt: clock, lastActiveAt: clock, sequence: sequence++,
        target: 0, mapping, releasingSince: null
      };
      voices.set(key, voice);
      started = true;
    }
    voice.mapping = mapping;
    voice.lastActiveAt = clock;
    voice.releasingSince = null;
    voice.target = mapping.gain;
    commands.push({
      action: started ? 'start' : 'modulate', id, kind, key, mapping,
      targetGain: mapping.gain, automation: automationFor(mapping),
      startedAt: voice.startedAt
    });
    return commands;
  }

  /** Releases a voice explicitly (lost contact, object despawned). */
  function end(id, kind, at = clock) {
    const key = voiceKey(id, kind);
    const voice = voices.get(key);
    if (!voice || (voice.target === 0 && voice.releasingSince != null)) return [];
    setNow(at);
    voice.target = 0;
    voice.releasingSince ??= clock;
    return [{
      action: 'modulate', id, kind, key, mapping: voice.mapping,
      targetGain: 0, automation: automationFor({ ...voice.mapping, active: false, releaseS })
    }];
  }

  /** Stops voices whose release tail has elapsed. Never leaves orphan loops. */
  function update(at = clock) {
    setNow(at);
    const commands = [];
    for (const voice of [...voices.values()]) {
      if (voice.target > 0) {
        if (clock - voice.lastActiveAt >= .25) commands.push(...end(voice.id, voice.kind, clock));
        continue;
      }
      const since = voice.releasingSince ?? clock;
      if (clock - since < finite(releaseS, .2)) continue;
      voices.delete(voice.key);
      commands.push(stopCommand(voice, clock, 'released'));
    }
    return commands;
  }

  function stopAll(at = clock) {
    setNow(at);
    const commands = [...voices.values()].map(voice => stopCommand(voice, clock, 'stop-all'));
    voices.clear();
    return commands;
  }

  return {
    modulate, end, update, stopAll, setNow,
    get voices() {
      return [...voices.values()].map(voice => ({
        id: voice.id, kind: voice.kind, key: voice.key,
        gain: voice.target, startedAt: voice.startedAt,
        mapping: voice.mapping
      }));
    },
    get count() { return voices.size; },
    get limits() { return { maxVoices, attackS, releaseS }; }
  };
}
