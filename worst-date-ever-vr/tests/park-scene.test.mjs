import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { parkWalkerRoutes, venueNpcRoutes } from '../src/date/npc-traffic.mjs';

const root = new URL('../', import.meta.url);

/** Minimal GLB 2.0 JSON-chunk reader (the exporter is Blender's, no extra deps). */
function glbJson(path) {
  const data = readFileSync(new URL(path, root));
  assert.equal(data.toString('ascii', 0, 4), 'glTF');
  const version = data.readUInt32LE(4);
  assert.equal(version, 2);
  let offset = 12;
  while (offset < data.length) {
    const length = data.readUInt32LE(offset);
    const type = data.readUInt32LE(offset + 4);
    if (type === 0x4e4f534a) {
      return JSON.parse(data.toString('utf8', offset + 8, offset + 8 + length).replace(/\0+$/, ' '));
    }
    offset += 8 + length;
  }
  throw new Error('GLB has no JSON chunk: ' + path);
}

test('park GLBs exist, stayed inside the load budget and keep their node names', () => {
  const layout = JSON.parse(readFileSync(new URL('content/shared/park-layout.json', root)));
  const scenery = glbJson('public/' + layout.scenery.file);
  const props = glbJson('public/' + layout.propsFile.file);

  const scenerySize = statSync(new URL('public/' + layout.scenery.file, root)).size;
  const propsSize = statSync(new URL('public/' + layout.propsFile.file, root)).size;
  // Lossless (float32 + meshopt, no decimation): a download budget, not a quality cap.
  assert.ok(scenerySize < 8e6, `scenery GLB ${(scenerySize / 1e6).toFixed(2)} MB`);
  assert.ok(propsSize < 2.5e6, `props GLB ${(propsSize / 1e6).toFixed(2)} MB`);

  const sceneryNodes = new Set((scenery.nodes ?? []).map(node => node.name));
  assert.ok(sceneryNodes.has('ParkStatic'), 'static scenery node');
  assert.ok(sceneryNodes.has('ParkFoliage'), 'foliage scenery node');
  assert.equal((scenery.materials ?? []).length, 1, 'one palette material for all scenery');

  const propNodes = new Set((props.nodes ?? []).map(node => node.name));
  for (const prop of layout.props) {
    assert.ok(propNodes.has(prop.node), `missing prop node ${prop.node}`);
    assert.equal(propNodes.has(prop.node), true, `prop node ${prop.node}`);
  }
  // The books keep their authored covers/pages, so the props GLB must carry
  // the resized textures rather than a fully flat palette.
  assert.ok((props.images ?? []).length >= 3, 'book textures survive export');
  const uniqueNodes = new Set(layout.props.map(prop => prop.node));
  assert.equal(uniqueNodes.size, layout.props.length, 'one node per prop');
});

test('interactive props are exported at their base centre and placed without parent offsets', () => {
  const layout = JSON.parse(readFileSync(new URL('content/shared/park-layout.json', root)));
  for (const prop of layout.props) {
    const [x, y, z] = prop.position;
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    assert.ok(y - prop.size[1] / 2 >= (prop.cloth ? -.01 : .010),
      `${prop.id} base sits on its surface`);
    assert.ok(prop.size.every(value => value > 0), `${prop.id} size`);
  }
});

test('Park walkers and the restroom approach clear the fitted scenery colliders', () => {
  const layout = JSON.parse(readFileSync(new URL('content/shared/park-layout.json', root)));
  assert.deepEqual(parkWalkerRoutes, [layout.routes.walkerLanes, layout.routes.walkerReturn]);
  for (const route of [...parkWalkerRoutes, venueNpcRoutes(true).restroom]) {
    for (const [index, [x0, , z0]] of route.slice(0, -1).entries()) {
      const [x1, , z1] = route[index + 1];
      const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .025);
      for (let step = 0; step <= steps; step++) {
        const x = x0 + (x1 - x0) * step / steps;
        const z = z0 + (z1 - z0) * step / steps;
        const blocked = layout.colliders.find(({ shape, position: [cx, , cz], size, radius }) => {
          const [halfX, halfZ] = shape === 'cylinder' ? [radius, radius] : [size[0] / 2, size[2] / 2];
          return Math.hypot(Math.max(0, Math.abs(x - cx) - halfX),
            Math.max(0, Math.abs(z - cz) - halfZ)) < .235 - .0001;
        });
        assert.equal(blocked, undefined, `Park route at ${x}, ${z} is blocked by ${blocked?.id}`);
      }
    }
  }
});
