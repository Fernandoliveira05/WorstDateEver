// Deterministic, seekable bird choreography (pure math, no three.js).
//
// evaluate(t) returns where the bird object is, how it is oriented and which
// clips play with which local times/weights. The same t always gives the same
// frame, so a cinematic timeline can scrub, skip or rewind freely.
//
//   route  ──(brake)──> Landing (root motion lands the feet on the sill)
//          ──> perch (Perch_Idle) ──> Head_Turn / Hop_In / Takeoff events
//
// Clip metadata comes from public/assets/bird/bird.clips.json.

import {
  DEG, clamp, createFlightPath, createSpeedProfile, flightPose, hopArc, landingEntry, smoothstep, vec, yawOf, yawRotate
} from './bird-flight-path.mjs';

const FADE = .3;          // crossfade between perched clips (s)
const FLAP_RAMP = .12;    // in/out ramp of a flap burst (s)

function shortestAngle(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * @param {{fps:number, clips:Record<string, any>}} meta bird.clips.json
 */
export function createBirdSequence(meta) {
  const clip = name => meta.clips[name];
  const seconds = name => clip(name)?.seconds ?? 0;
  let route = null;       // { path, profile, options, raw }
  let landing = null;     // landingEntry() result
  let schedule = [];      // perched events, sorted by start

  function build() {
    if (!route) return;
    const { raw, options } = route;
    const points = raw.map(p => [...p]);
    if (landing) {
      // Straight final approach that matches the Landing clip's entry
      // direction, so the hand-off into root motion is seamless.
      const lead = options.approachLead;
      const before = vec.sub(landing.entry, vec.mul(landing.direction, lead));
      const last = points[points.length - 1];
      if (vec.len(vec.sub(last, before)) < lead * .5) points.pop();
      points.push(before, landing.entry);
    }
    const path = createFlightPath(points, { alpha: options.alpha });
    const brake = landing ? Math.min(options.brakeDistance, path.length * .4) : 0;
    const cruise = typeof options.speed === 'number' ? [[0, options.speed], [1, options.speed]] : options.speed;
    const pre = landing ? (path.length - brake) / path.length : 1;
    const keys = cruise.map(([f, v]) => [f * pre, v]);
    if (landing) keys.push([1, landing.speed]);
    route = { ...route, path, profile: createSpeedProfile(path.length, keys), brake };
  }

  const api = {
    meta,

    /**
     * @param {number[][]} points world-space control points (>= 2)
     * @param {object} [options]
     * @param {number|number[][]} [options.speed=7] m/s, or [[fraction, m/s], ...]
     * @param {{at:number, beats?:number}[]} [options.flaps] flap bursts (route seconds)
     * @param {number} [options.maxBank=38] degrees
     * @param {number} [options.bankScale=1]
     * @param {number} [options.brakeDistance=3.2] metres of flare before the Landing clip
     * @param {number} [options.approachLead=1.6] straight final approach length (m)
     */
    setRoute(points, options = {}) {
      route = {
        raw: points.map(p => [+p[0], +p[1], +p[2]]),
        options: {
          speed: 7, flaps: [], maxBank: 38, bankScale: 1, brakeDistance: 3.2, approachLead: 1.6, alpha: .5,
          ...options
        }
      };
      build();
      return api;
    },

    /**
     * Land on a sill: the route is extended so the Landing clip starts at the
     * exact point from which its root motion ends with the feet on `position`.
     * @param {{position:number[], normal:number[], edgeInset?:number}} sill
     *   position: contact point on the sill top (or its outer edge with edgeInset)
     *   normal:   outward wall normal (window -> street); the bird faces -normal
     */
    landAt(sill) {
      landing = landingEntry(sill, clip('Landing'));
      build();
      return { ...landing, contactTime: api.marks().contact };
    },

    /** Head_Turn while perched, `at` seconds on the sequence clock. */
    headTurn(at) { schedule.push({ kind: 'Head_Turn', start: at }); schedule.sort((a, b) => a.start - b.start); return api; },

    /** Hop from the current perch to `target` ({position, forward}) at `at`. */
    hopInto(target, at, { height = .12 } = {}) {
      schedule.push({ kind: 'Hop_In', start: at, target, height });
      schedule.sort((a, b) => a.start - b.start);
      return api;
    },

    /** Take off from the current perch at `at` and fly away (Fly_Flap). */
    takeoff(at, { speed = 3.2 } = {}) {
      schedule.push({ kind: 'Takeoff', start: at, speed });
      schedule.sort((a, b) => a.start - b.start);
      return api;
    },

    clearEvents() { schedule = []; return api; },

    get path() { return route?.path ?? null; },
    get routeDuration() { return route?.profile.duration ?? 0; },

    /** Key moments on the sequence clock (seconds). */
    marks() {
      const routeEnd = api.routeDuration;
      const m = { routeEnd };
      if (landing) {
        m.brakeStart = route.profile ? timeAtDistance(route.path.length - route.brake) : routeEnd;
        m.contact = routeEnd + clip('Landing').contact_seconds;
        m.landed = routeEnd + seconds('Landing');
      }
      for (const e of schedule) {
        const key = e.kind === 'Head_Turn' ? 'headTurn' : e.kind === 'Hop_In' ? 'hop' : 'takeoff';
        m[`${key}Start`] = e.start;
        m[`${key}End`] = e.start + seconds(e.kind);
        if (e.kind === 'Hop_In') {
          m.hopLift = e.start + clip('Hop_In').liftoff_seconds;
          m.hopTouch = e.start + clip('Hop_In').touchdown_seconds;
        }
      }
      return m;
    },

    evaluate
  };

  function timeAtDistance(s) {
    // Invert distanceAt by bisection (monotonic).
    let lo = 0, hi = route.profile.duration;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (route.profile.distanceAt(mid) < s) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  function routeFrame(t) {
    const { path, profile, options, brake } = route;
    const s = profile.distanceAt(t);
    const v = profile.speedAt(s);
    const wBrake = landing ? smoothstep(path.length - brake, path.length - brake * .55, s) : 0;
    const pose = flightPose(path, s, v, { maxBank: options.maxBank * DEG, bankScale: options.bankScale * (1 - wBrake), pitchScale: 1 - wBrake });
    let wFlap = 0, flapTime = 0;
    for (const { at, beats = 2 } of options.flaps) {
      const end = at + beats * seconds('Fly_Flap');
      if (t >= at - FLAP_RAMP && t <= end + FLAP_RAMP) {
        const w = Math.min(smoothstep(at - FLAP_RAMP, at, t), 1 - smoothstep(end, end + FLAP_RAMP, t));
        if (w > wFlap) { wFlap = w; flapTime = t - at; }
      }
    }
    wFlap *= 1 - wBrake;
    const wDesc = smoothstep(.05, .2, -pose.climb) * (1 - wBrake);
    const wBank = smoothstep(8 * DEG, 22 * DEG, Math.abs(pose.roll)) * (1 - wBrake);
    const bankClip = pose.roll < 0 ? 'Bank_Left' : 'Bank_Right';
    const glideFamily = 1 - wFlap;
    const clips = [
      { name: 'Brake_Flare', time: t - api.routeDuration, weight: wBrake },
      { name: 'Fly_Flap', time: flapTime, weight: (1 - wBrake) * wFlap },
      { name: 'Fly_Glide', time: t, weight: (1 - wBrake) * glideFamily * (1 - wDesc) * (1 - wBank) },
      { name: 'Descend', time: t, weight: (1 - wBrake) * glideFamily * wDesc * (1 - wBank) },
      { name: bankClip, time: t, weight: (1 - wBrake) * glideFamily * wBank }
    ];
    // Remove the orientation the clips already bake in, so the total matches the path.
    const clipRoll = -(clip(bankClip)?.left_wing_down_deg ?? 0) * DEG * clips[4].weight;
    const clipPitch = -(clip('Descend')?.nose_up_deg ?? 0) * DEG * clips[3].weight;   // + = nose down
    return {
      phase: wBrake > .5 ? 'braking' : 'flight',
      position: pose.position,
      rotation: { yaw: pose.yaw, pitch: pose.pitch - clipPitch, roll: pose.roll - clipRoll },
      speed: v, distance: s, clips
    };
  }

  function perched(position, yaw, t, since, extra = [], baseWeight = 1) {
    const base = { name: 'Perch_Idle', time: t - since, weight: baseWeight };
    return { phase: 'perched', position, rotation: { yaw, pitch: 0, roll: 0 }, speed: 0, clips: [base, ...extra] };
  }

  function evaluate(time) {
    if (!route) throw new Error('bird sequence has no route');
    const t = Math.max(0, time);
    const routeEnd = api.routeDuration;
    if (t <= routeEnd) return routeFrame(t);

    if (!landing) {
      // Keep gliding straight past the end of the route.
      const end = routeFrame(routeEnd);
      const dir = route.path.tangentAt(route.path.length);
      return { ...end, phase: 'flight', position: vec.add(end.position, vec.mul(dir, end.speed * (t - routeEnd))),
        clips: [{ name: 'Fly_Glide', time: t, weight: 1 }] };
    }

    const landEnd = routeEnd + seconds('Landing');
    if (t < landEnd) {
      const local = t - routeEnd;
      return {
        phase: local < clip('Landing').contact_seconds ? 'landing' : 'settling',
        position: landing.contact, rotation: { yaw: landing.yaw, pitch: 0, roll: 0 }, speed: 0,
        clips: [{ name: 'Landing', time: local, weight: 1 }]
      };
    }

    // Perched: walk the scheduled events in order, tracking the perch.
    let position = landing.contact, yaw = landing.yaw, since = landEnd;
    // The first FADE seconds after landing blend from the clamped Landing pose.
    const settle = t < landEnd + FADE ? [{ name: 'Landing', time: seconds('Landing'), weight: 1 - smoothstep(landEnd, landEnd + FADE, t) }] : [];
    for (const e of schedule) {
      if (e.start < landEnd) continue;
      const dur = seconds(e.kind);
      if (t < e.start) break;
      const local = t - e.start;
      if (e.kind === 'Head_Turn') {
        if (local < dur + FADE) {
          const w = Math.min(smoothstep(0, FADE, local), 1 - smoothstep(dur - FADE, dur, local));
          return perched(position, yaw, t, since, [{ name: 'Head_Turn', time: local, weight: w }], 1 - w);
        }
        continue;
      }
      if (e.kind === 'Hop_In') {
        const meta = clip('Hop_In');
        const to = e.target.position;
        const toYaw = e.target.forward ? yawOf(e.target.forward) : yaw;
        if (local < dur) {
          const u = clamp((local - meta.liftoff_seconds) / (meta.touchdown_seconds - meta.liftoff_seconds), 0, 1);
          const p = hopArc(position, to, u, e.height);
          const y = yaw + shortestAngle(yaw, toYaw) * smoothstep(0, 1, u);
          const wIn = smoothstep(0, .15, local);
          return { phase: u <= 0 ? 'hop-crouch' : u >= 1 ? 'hop-settle' : 'hopping', position: p,
            rotation: { yaw: y, pitch: 0, roll: 0 }, speed: 0,
            clips: [{ name: 'Perch_Idle', time: t - since, weight: 1 - wIn }, { name: 'Hop_In', time: local, weight: wIn }] };
        }
        position = to; yaw = toYaw; since = e.start + dur;
        continue;
      }
      if (e.kind === 'Takeoff') {
        const meta = clip('Takeoff');
        if (local < dur) {
          const wIn = smoothstep(0, .15, local);
          return { phase: 'takeoff', position, rotation: { yaw, pitch: 0, roll: 0 }, speed: 0,
            clips: [{ name: 'Perch_Idle', time: t - since, weight: 1 - wIn }, { name: 'Takeoff', time: local, weight: wIn }] };
        }
        const start = vec.add(position, yawRotate(meta.root_end_offset_gltf, yaw));
        const dir = yawRotate([0, .25, 1], yaw);
        return { phase: 'away', position: vec.add(start, vec.mul(vec.norm(dir), e.speed * (local - dur))),
          rotation: { yaw, pitch: -.1, roll: 0 }, speed: e.speed,
          clips: [{ name: 'Fly_Flap', time: local - dur, weight: 1 }] };
      }
    }
    const frame = perched(position, yaw, t, since);
    if (settle.length) frame.clips.push(...settle);
    return frame;
  }

  return api;
}

