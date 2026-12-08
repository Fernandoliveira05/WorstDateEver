/**
 * Wall/glass occlusion for the positioned ambience emitters of a date venue.
 *
 * The bedroom uses a room graph (bedroom/corridor + door). Venues have no
 * rooms, so before this module every venue emitter reached the player with a
 * clear path: the bistro kitchen behind its wall, the street behind the window
 * glass and the wall clock all sounded as if nothing was in between.
 *
 * Here a ray from the head to each emitter is tested against the venue's
 * architecture (walls, windows, facades). Every wall or pane it crosses is one
 * layer; layers multiply their gain and take the lowest low-pass. Floors and
 * ceilings are ignored (their normals point up/down), so a ray grazing the
 * floor does not muffle a street emitter. Values live in
 * `audio-design.json > physicsAudio.occlusion.venue`.
 */
import audioCatalog from '../../content/shared/audio-design.json' with { type: 'json' };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;

export function venueOcclusionSettings(catalog = audioCatalog) {
  const data = catalog?.physicsAudio?.occlusion?.venue ?? {};
  return {
    wallGainDb: finite(data.wallGainDb, -12),
    wallLowpassHz: finite(data.wallLowpassHz, 800),
    glassGainDb: finite(data.glassGainDb, -7),
    glassLowpassHz: finite(data.glassLowpassHz, 2600),
    minGainDb: finite(data.minGainDb, -26),
    layerGapM: finite(data.layerGapM, .45),
    endClearanceM: finite(data.endClearanceM, .3),
    intervalS: finite(data.intervalS, .25),
    moveM: finite(data.moveM, .15),
    // Decor that lives under "Venue architecture" but does not block sound.
    ignore: new RegExp(data.ignoreMeshes ?? 'Lantern|Foliage|sky|Glow|Tablecloth|Cruet|Curtain|Neon|Lampada|rotulo|Amber', 'i')
  };
}

/**
 * Groups ray hits ({ distance, glass }) into layers: hits closer than
 * `layerGapM` are one layer (the two faces of a wall; a window's frame and its
 * pane). A layer that contains glass is a window: the ray went through a pane.
 */
export function occlusionLayers(hits, settings = venueOcclusionSettings()) {
  const layers = [];
  for (const hit of [...hits].sort((a, b) => a.distance - b.distance)) {
    const last = layers.at(-1);
    if (last && hit.distance - last.end <= settings.layerGapM) { last.end = hit.distance; last.glass ||= Boolean(hit.glass); }
    else layers.push({ start: hit.distance, end: hit.distance, glass: Boolean(hit.glass) });
  }
  return layers;
}

/** Gain (linear) and low-pass for a list of layers. No layers = transparent. */
export function venueOcclusion(layers, settings = venueOcclusionSettings()) {
  if (!layers.length) return { gain: 1, lowpassHz: 20000, layers: 0 };
  let db = 0, lowpassHz = 20000;
  for (const layer of layers) {
    db += layer.glass ? settings.glassGainDb : settings.wallGainDb;
    lowpassHz = Math.min(lowpassHz, layer.glass ? settings.glassLowpassHz : settings.wallLowpassHz);
  }
  // A second wall muffles a little more, never below the floor.
  lowpassHz *= .8 ** (layers.length - 1);
  return {
    gain: +(10 ** (Math.max(db, settings.minGainDb) / 20)).toFixed(4),
    lowpassHz: Math.round(clamp(lowpassHz, 120, 20000)),
    layers: layers.length
  };
}

const isGlass = material => [].concat(material).some(m =>
  /glass|vidro|janela|window/i.test(m?.name ?? '') || (m?.transparent && finite(m.opacity, 1) < .85));

/**
 * Wall-only triangle index on an XZ grid. Venue architecture is 100-230 k
 * triangles; a brute-force ray costs milliseconds on Quest. Floors, ceilings
 * and specks are dropped once, the rest is bucketed per `cell` metres, and a
 * ray only tests the triangles of the cells it walks through.
 *
 * The build is incremental (`step(budget)`) so mounting a venue never pays it
 * in one frame.
 */
export function createWallIndex(meshes, { cell = 1, minArea = .004, maxNormalY = .6 } = {}) {
  const tris = [];        // 9 floats per kept triangle (world space)
  const glass = [];       // per kept triangle
  const names = [];
  const cells = new Map();
  const jobs = meshes.map(mesh => ({ mesh, at: 0 }));
  let job = 0, done = !jobs.length;
  const key = (x, z) => x * 73856093 ^ z * 19349663;

  function add(ax, ay, az, bx, by, bz, cx, cy, cz, isGlassTri, name) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len / 2 < minArea || Math.abs(ny) / len > maxNormalY) return;
    const id = glass.length;
    tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    glass.push(isGlassTri); names.push(name);
    const x0 = Math.floor(Math.min(ax, bx, cx) / cell), x1 = Math.floor(Math.max(ax, bx, cx) / cell);
    const z0 = Math.floor(Math.min(az, bz, cz) / cell), z1 = Math.floor(Math.max(az, bz, cz) / cell);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const k = key(x, z);
      let list = cells.get(k);
      if (!list) cells.set(k, list = []);
      list.push(id);
    }
  }

  /** Processes up to `budget` source triangles; returns true when finished. */
  function step(budget = 25000) {
    while (!done && budget > 0) {
      const current = jobs[job];
      const { mesh } = current;
      const position = mesh.geometry?.attributes?.position;
      const index = mesh.geometry?.index;
      const count = position ? (index ? index.count : position.count) / 3 : 0;
      if (!position || !mesh.visible) { current.at = count; }
      mesh.updateWorldMatrix?.(true, false);
      const e = mesh.matrixWorld.elements;
      const materials = [].concat(mesh.material);
      const groups = mesh.geometry?.groups ?? [];
      const meshGlass = materials.map(isGlass);
      const w = new Float64Array(9);
      while (current.at < count && budget-- > 0) {
        const t = current.at++;
        for (let k = 0; k < 3; k++) {
          const v = index ? index.getX(t * 3 + k) : t * 3 + k;
          const x = position.getX(v), y = position.getY(v), z = position.getZ(v);
          w[k * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
          w[k * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
          w[k * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        }
        let g = 0;
        if (groups.length > 1) {
          const group = groups.find(item => t * 3 >= item.start && t * 3 < item.start + item.count);
          g = group?.materialIndex ?? 0;
        }
        add(w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7], w[8], meshGlass[g] ?? meshGlass[0], mesh.name);
      }
      if (current.at >= count && ++job >= jobs.length) done = true;
    }
    return done;
  }

  const stamp = [];
  let pass = 0;
  /** Hits ({ distance, glass, name }) along the segment, skipping its last `clearance` metres. */
  function hits(from, to, clearance = .3) {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const length = Math.hypot(dx, dy, dz);
    const far = length - clearance;
    if (far <= .05) return [];
    const rx = dx / length, ry = dy / length, rz = dz / length;
    const out = [];
    pass++;
    // DDA over the XZ grid.
    let cx = Math.floor(from[0] / cell), cz = Math.floor(from[2] / cell);
    const endX = Math.floor((from[0] + rx * far) / cell), endZ = Math.floor((from[2] + rz * far) / cell);
    const sx = Math.sign(rx), sz = Math.sign(rz);
    const horizontal = Math.hypot(rx, rz);
    const tdx = rx ? Math.abs(cell / rx) : Infinity, tdz = rz ? Math.abs(cell / rz) : Infinity;
    let tmx = rx ? ((sx > 0 ? (cx + 1) * cell : cx * cell) - from[0]) / rx : Infinity;
    let tmz = rz ? ((sz > 0 ? (cz + 1) * cell : cz * cell) - from[2]) / rz : Infinity;
    for (let guard = 0; guard < 4096; guard++) {
      for (const id of cells.get(key(cx, cz)) ?? []) {
        if (stamp[id] === pass) continue;
        stamp[id] = pass;
        const o = id * 9;
        // Möller-Trumbore, both faces.
        const e1x = tris[o + 3] - tris[o], e1y = tris[o + 4] - tris[o + 1], e1z = tris[o + 5] - tris[o + 2];
        const e2x = tris[o + 6] - tris[o], e2y = tris[o + 7] - tris[o + 1], e2z = tris[o + 8] - tris[o + 2];
        const px = ry * e2z - rz * e2y, py = rz * e2x - rx * e2z, pz = rx * e2y - ry * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const inv = 1 / det;
        const tx = from[0] - tris[o], ty = from[1] - tris[o + 1], tz = from[2] - tris[o + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (rx * qx + ry * qy + rz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const distance = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (distance > .05 && distance < far) out.push({ distance, glass: glass[id], name: names[id] });
      }
      if ((cx === endX && cz === endZ) || !horizontal) break;
      if (tmx < tmz) { if (tmx > far) break; cx += sx; tmx += tdx; }
      else { if (tmz > far) break; cz += sz; tmz += tdz; }
    }
    return out;
  }

  return { step, hits, get ready() { return done; }, get triangles() { return glass.length; }, get cells() { return cells.size; } };
}

/**
 * Drives `ambience.setOcclusion` for the venue emitters. `update(head, dt)`
 * first finishes building the wall index (a slice per frame), then re-casts
 * every `intervalS` once the head moved `moveM` or an emitter moved.
 */
export function createVenueOcclusion({ architecture, ambience, catalog = audioCatalog, buildBudget = 25000 } = {}) {
  const settings = venueOcclusionSettings(catalog);
  const meshes = [];
  architecture?.traverse?.(object => {
    if (object.isMesh && !object.isSkinnedMesh && !settings.ignore.test(object.name)) meshes.push(object);
  });
  if (!ambience?.occludable || !meshes.length) {
    return { update: () => false, results: () => [], index: null };
  }
  const index = createWallIndex(meshes);
  let since = Infinity, last = null, lastEmitters = '';
  let results = [];

  function update(head, dt = 1 / 72) {
    if (!index.ready) { index.step(buildBudget); return false; }
    since += dt;
    if (!head || since < settings.intervalS) return false;
    const emitters = ambience.occludable();
    const key = emitters.map(e => e.position.map(v => v.toFixed(2)).join(',')).join(';');
    const moved = !last || Math.hypot(head[0] - last[0], head[1] - last[1], head[2] - last[2]) > settings.moveM;
    if (!moved && key === lastEmitters) return false;
    since = 0; last = [...head]; lastEmitters = key;
    results = emitters.map(({ index: slot, position }) => {
      const hits = index.hits(head, position, settings.endClearanceM);
      const result = venueOcclusion(occlusionLayers(hits, settings), settings);
      ambience.setOcclusion(slot, result);
      return { index: slot, position, ...result, blockers: [...new Set(hits.map(hit => hit.name))] };
    });
    return true;
  }

  return { update, results: () => results, index };
}
