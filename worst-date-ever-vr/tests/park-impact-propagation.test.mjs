import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { createDateDirector } from '../src/date/director.mjs';
import { createFirstDateServer } from '../server/src/first-date.mjs';
import { buildImpactEvent, compactImpact } from '../src/date/impact-event.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const { personas } = content('personas');
const { events: catalog } = content('events');
const dialogue = content('dialogue');
const reactions = content('date-reactions');
const entry = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
  matchId: 'caio', substance: 'none', profileIndex: 0 };

test('the director records region, object and actor-local side for an impact', () => {
  const persona = personas.find(person => person.id === 'caio');
  const director = createDateDirector(entry, { sessionId: 'park', seed: 1, catalog, persona, dialogue, reactions });
  director.tick(8);
  const impact = buildImpactEvent({
    t: 9, prop: { id: 'strawberry-1', kind: 'strawberry', material: 'fruit', body: { mass: .008 } },
    speed: 3, impulse: .024, worldDir: [0, 0, -1], actorQuaternion: { x: 0, y: 0, z: 0, w: 1 },
    part: 'head', source: 'thrown', actorState: 'partial'
  });
  assert.equal(director.react('impact_light', 3, impact.localDir, impact), true);
  const view = director.view();
  // The reaction carries the actor-local side and what was hit.
  assert.equal(view.reaction.region, 'head');
  assert.equal(view.reaction.object, 'strawberry');
  assert.equal(view.reaction.direction, 'front');
  // The impact is compacted for the wire and the summary names the object.
  assert.deepEqual(view.impacts.at(-1), compactImpact(impact));
  assert.match(view.summary, /strawberry/);
});

test('the server records schema-validated impacts in its event log', async t => {
  const seen = [];
  const server = createFirstDateServer({ speech: null, providers: {
    transcribe: async () => '',
    reply: async context => {
      seen.push(context);
      return { text: 'Ok.', gesture: 'nod', intent: 'smalltalk', emotion: 'neutral',
        memory: { facts: [], contradictions: [], topics: [] } };
    }
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const response = await fetch(base + '/v1/date/session', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) });
  const ticket = await response.json();
  const ws = new WebSocket(base.replace(/^http/, 'ws') + ticket.socketPath + '?token=' + ticket.token);
  const closed = once(ws, 'close');
  const packets = [];
  ws.on('message', data => packets.push(JSON.parse(data.toString())));
  await once(ws, 'open');
  const send = data => ws.send(JSON.stringify({ sessionId: ticket.sessionId, turnId: 1, ...data }));
  const impact = { id: 'imp-1', t: 2, objectKind: 'strawberry', material: 'fruit',
    region: 'head', localDir: 'front', source: 'thrown', severity: .4, actorState: 'partial' };
  send({ type: 'date.context', actions: [],
    world: { event: null, actors: [], held: [], impacts: [impact] } });
  send({ type: 'npc.initiate' });
  await closed;
  assert.deepEqual(packets.map(packet => packet.type), ['npc.reply']);
  assert.equal(seen.length, 1);
  assert.ok(seen[0].eventDecisions.some(decision =>
    /strawberry/.test(decision.event) && /cabeça/.test(decision.event)),
    JSON.stringify(seen[0].eventDecisions));
});
