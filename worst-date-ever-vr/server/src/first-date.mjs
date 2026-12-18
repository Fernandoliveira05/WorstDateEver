import { createStatusDecisions } from './date-status.mjs';
import { candyById, candyChoiceId, candyMoment, candyReply } from '../../src/candies.mjs';

// Pitizinha easter egg: what the date can actually notice at each stage of the
// player's trip. She never sees the hallucinations, only the player acting strangely.
const TRIP_HINTS = Object.freeze({
  sober: 'Ele ainda parece normal. Converse normalmente.',
  onset: 'A droga começou a bater: ele está com o olhar perdido, encarando a vela e a mesa, rindo do nada. Estranhe na hora e pergunte se ele usou alguma coisa.',
  table: 'Ele está alisando a toalha como se fosse grama e falando com a comida. Fique assustada, pergunte o que ele tomou e se está passando mal.',
  melting: 'Ele olha pro teto e pras paredes em pânico, diz que o lugar está derretendo. Fique alarmada: segure a conversa, ofereça água, pense em chamar o garçom.',
  mountain: 'Ele está completamente fora de si, fala de montanhas, cogumelos e bichos voando. Reaja com humor nervoso, vergonha alheia e preocupação; cobre explicações, ameace ir embora.',
  scare: 'Ele está te olhando apavorado, como se você fosse um monstro. Fique ofendida e assustada; pergunte por que ele está te olhando assim e diga que isso está te deixando com medo.',
  returning: 'Ele parece estar voltando a si aos poucos, piscando e olhando em volta. Chame-o de volta, firme: "ei, olha pra mim, você tá aqui".',
  back: 'Ele voltou ao normal. Cobre explicações sobre o que ele usou e decida se ainda quer continuar o encontro.'
});
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import { contract } from './contracts.mjs';
import { orderFromSpeech, spokenMenuItem } from '../../src/date/menu-order.mjs';
import { recoveryLines, orderRecoveryLine } from '../../src/date/authored-speech.mjs';
import { createDateSpeech } from './date-speech.mjs';
import { spokenText } from './elevenlabs.mjs';
import { isPersonaGesture } from '../../src/date/date-actions.mjs';
import { createDeepSeekProviders, createGeminiProviders, createGemmaProviders, createObjectiveJudgeProvider, createOpenAIProviders } from './providers.mjs';
import { resolveEvent } from '../../src/date/event-core.mjs';
import { applyApprovedDelta, authoredConversationDelta, createDateSession, normalizePlayerSpeech, repeatsPlayerSpeech, speechRelationshipDelta } from '../../src/date/session-core.mjs';
import { profiles } from '../../src/profiles.mjs';
import { actionById, amplifyPhysicalDelta, physicalSocialResult, physicalSummary } from '../../src/date/physical-interactions.mjs';
import { DATE_DURATION_SECONDS, objectiveBriefs, personalDiscovery, verifyObjectiveEvidence } from '../../src/date/objectives.mjs';
import { describeImpact } from '../../src/date/impact-event.mjs';
import { createDateMemoryStore } from './date-memory.mjs';
import { guardFarewell, isSpokenBoundary } from '../../src/date/conversation-replies.mjs';
import { createObjectiveJudge, mergeJudgeResults, objectiveRubrics, validateJudgeResults } from './objective-judge.mjs';

const read = name => JSON.parse(readFileSync(new URL('../../content/shared/' + name + '.json', import.meta.url)));
const { personas } = read('personas');
const { venues } = read('venues');
const { events } = read('events');
const dialogue = read('dialogue');
const { choices } = dialogue;
const physicalActions = read('date-reactions');
const menus = read('menu-items');
const ambientObservations = {
  bird_approaching_bottle: 'Um pássaro está se aproximando da garrafa no boteco.',
  bird_taking_bottle: 'O pássaro está tentando levar a garrafa.',
  bird_flying_with_bottle: 'O pássaro está voando com a garrafa.',
  bird_escaped: 'O pássaro conseguiu fugir com a garrafa.',
  bird_dropped_bottle: 'O jogador interceptou a garrafa e o pássaro a soltou.',
  bird_hit: 'O jogador atingiu o pássaro durante o roubo, e ele soltou a garrafa.',
  dog_approaching_picnic: 'O cachorro está se aproximando do piquenique.',
  dog_squatting: 'O cachorro se agachou perto do piquenique.',
  dog_left_poop: 'O cachorro acabou de fazer cocô perto do piquenique.'
};
const keys = ['interest','awkwardness','patience','safety'];
const idle = 20 * 60 * 1000;
const maxDuration = 16;
// A date routinely lasts longer than twelve utterances. Keep a generous cap
// for a single authenticated session while idle expiry and per-IP limits
// bound its lifetime.
const maxTurns = 96;
const maxConnections = 128;
const voicePacket = contract('voice-turn');
const contextPacket = contract('date-context');
const replyPacket = contract('npc-reply');

function voiceRecovery(persona, initiative, turnId) {
  const { music, family } = persona.personalAnswers ?? {};
  const details = [music, family].filter(Boolean);
  const opener = details[turnId % details.length] ?? persona.openingLine;
  return { text: initiative ? opener : recoveryLines[persona.id] ?? 'Desculpa, perdi a última parte. Repete pra mim?',
    emotion: 'neutral', gesture: 'shrug', intent: 'smalltalk',
    memory: { facts: [], contradictions: [], topics: [] },
    suggestedEventId: null, eventActionId: null };
}

function usableReply(fields, persona) {
  return Boolean(fields && typeof fields.text === 'string' && fields.text.trim() &&
    ['neutral','curious','warm','awkward','surprised','annoyed','embarrassed'].includes(fields.emotion) &&
    isPersonaGesture(persona, fields.gesture) &&
    ['smalltalk','ask_question','comment_event','order_food','boundary','end_date'].includes(fields.intent) &&
    fields.memory && Array.isArray(fields.memory.facts) && Array.isArray(fields.memory.contradictions) &&
    Array.isArray(fields.memory.topics));
}

async function replyWithRetry(providers, input, signal) {
  for (let attempt = 0; ; attempt++) {
    try { return await providers.reply(input); }
    catch (error) {
      if (signal.aborted || attempt >= 1 || error.status && error.status !== 429 && error.status < 500) throw error;
      await delay(220 * (attempt + 1), undefined, { signal });
    }
  }
}

export function createFirstDateServer({ providers = createGeminiProviders() ?? createDeepSeekProviders() ?? createGemmaProviders() ?? createOpenAIProviders(),
  judge = createObjectiveJudgeProvider(), decideStatus = createStatusDecisions(), allowedOrigins = [],
  speech = createDateSpeech({ base: process.env.DATE_TTS_URL, personas, dialogue, reactions: physicalActions }) } = {}) {
  const sessions = new Map();
  const rate = new Map();
  const memories = createDateMemoryStore();
  const objectiveJudge = judge ? createObjectiveJudge({ judge }) : null;
  const ws = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
  // Cloudflare quick tunnels get a new hostname every time the tunnel process
  // restarts, so an exact allowlist would reject the page after every reboot
  // (the voice server answers 403 origin and the date never opens). Any
  // trycloudflare.com origin is accepted; the explicit list still covers
  // localhost and the fixed ngrok domains.
  const TRUSTED_ORIGIN_SUFFIXES = ['.trycloudflare.com'];
  const validOrigin = origin => {
    if (!origin) return true;
    if (allowedOrigins.includes(origin)) return true;
    try {
      const url = new URL(origin);
      return url.protocol === 'https:' &&
        TRUSTED_ORIGIN_SUFFIXES.some(suffix => url.hostname.endsWith(suffix));
    } catch { return false; }
  };
  function respond(res, code, value) {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  }

  function sweep(now) {
    for (const [key, entry] of rate) if (now >= entry.until) rate.delete(key);
    for (const [key, session] of sessions) {
      if (!session.socket && now >= session.until) {
        sessions.delete(key);
        memories.release(key);
      }
    }
    memories.sweep();
  }

  function admit(req, res, now) {
    sweep(now);
    // Behind ngrok + the Vite proxy every player shares one socket address,
    // so the per-address budget must use the forwarded client address.
    const address = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? 'anon').split(',')[0].trim();
    const attempt = rate.get(address) ?? { count: 0, until: now + 60000 };
    rate.set(address, attempt);
    if (++attempt.count > 30 || sessions.size >= maxConnections) { respond(res, 429, { error: 'limit' }); return false; }
    return true;
  }

  async function readJson(req, res) {
    let body = '';
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) { respond(res, 413, { error: 'limit' }); return { ok: false }; }
      }
    } catch {
      respond(res, 400, { error: 'bad_request' });
      return { ok: false };
    }
    if (!body) return { ok: true, value: undefined };
    try { return { ok: true, value: JSON.parse(body) }; }
    catch { respond(res, 400, { error: 'bad_request' }); return { ok: false }; }
  }

  // Shared by the normal bedroom handoff and the fixed park entry point. It is
  // deliberately the only place that creates a session and registers it in the
  // in-memory map, so both routes have identical auth and expiry behavior.
  function openDateSession(handoff, now = Date.now()) {
    if (!contract('scene-handoff')(handoff)) return null;
    const id = randomUUID();
    const token = randomBytes(24).toString('base64url');
    const session = createDateSession(handoff, id);
    const openingLine = personas.find(person => person.id === session.matchId)?.openingLine;
    const memory = memories.open(id, { openingLine });
    const owner = { token, session: { ...session, phase: 'dialogue', arrivalState: 'seated' }, actions: [],
      spokenLines: new Set(), memory, eventDecisions: [], until: now + idle, next: 1,
      objectiveState: [], impacts: [], boundaryStreak: 0 };
    sessions.set(id, owner);
    return { sessionId: id, token, socketPath: '/v1/voice/session/' + id, session: owner.session };
  }

  async function startBedroomDate(req, res) {
    if (!providers) { respond(res, 503, { error: 'voice_disabled' }); return; }
    const now = Date.now();
    if (!admit(req, res, now)) return;
    const parsed = await readJson(req, res);
    if (!parsed.ok) return;
    let opened;
    try { opened = openDateSession(parsed.value, now); }
    catch { respond(res, 400, { error: 'bad_request' }); return; }
    if (!opened) { respond(res, 400, { error: 'handoff' }); return; }
    respond(res, 201, { sessionId: opened.sessionId, token: opened.token, socketPath: opened.socketPath });
  }

  async function startParkDate(req, res) {
    if (!providers) { respond(res, 503, { error: 'voice_disabled' }); return; }
    const now = Date.now();
    if (!admit(req, res, now)) return;
    const parsed = await readJson(req, res);
    if (!parsed.ok) return;
    const avatarGender = parsed.value?.avatarGender ?? 'female';
    if (!['male', 'female'].includes(avatarGender)) { respond(res, 400, { error: 'avatarGender' }); return; }
    // Fixed park slice handoff. The full schema still validates it through the
    // shared scene-handoff contract in openDateSession.
    const handoff = { schemaVersion: 1, phase: 'exit', avatarGender, preference: 'all',
      matchId: 'caio', substance: 'none' };
    let opened;
    try { opened = openDateSession(handoff, now); }
    catch { respond(res, 400, { error: 'bad_request' }); return; }
    if (!opened) { respond(res, 400, { error: 'handoff' }); return; }
    respond(res, 201, { sessionId: opened.sessionId, token: opened.token, socketPath: opened.socketPath,
      venueId: 'cafe', sceneVariant: 'picnic', personaId: 'caio',
      objectives: opened.session.objectives, durationSeconds: DATE_DURATION_SECONDS });
  }

  const server = createServer({ requestTimeout: 10000 }, async (req, res) => {
    const origin = req.headers.origin;
    if (!validOrigin(origin)) { respond(res, 403, { error: 'origin' }); return; }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (speech && req.method === 'POST' &&
      (req.url === '/v1/date/speech/say' || req.url.startsWith('/v1/date/speech/say?'))) {
      const client = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? 'anon').split(',')[0].trim();
      await speech.say(req, res, client);
      return;
    }
    if (speech && req.method === 'GET' && req.url.startsWith('/v1/date/speech/')) {
      await speech.serve(req, res, new URL(req.url, 'http://localhost'));
      return;
    }
    if (req.method === 'GET' && req.url === '/health') {
      respond(res, providers ? 200 : 503, { ok: Boolean(providers), voiceProvider: Boolean(providers), tts: Boolean(speech) });
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' }).end();
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/date/session') { await startBedroomDate(req, res); return; }
    if (req.method === 'POST' && req.url === '/api/dates/park/start') { await startParkDate(req, res); return; }
    respond(res, 404, { error: 'route' });

  });

  server.on('upgrade', (req, socket, head) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { socket.destroy(); return; }
    const id = /^\/v1\/voice\/session\/([a-f0-9-]+)$/.exec(url.pathname)?.[1];
    const owner = sessions.get(id);
    const token = Buffer.from(url.searchParams.get('token') ?? '');
    const reference = Buffer.from(owner?.token ?? '');
    if (!owner || owner.socket || owner.until <= Date.now() || owner.next > maxTurns || !validOrigin(req.headers.origin) ||
      reference.length !== token.length || !timingSafeEqual(token, reference)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    ws.handleUpgrade(req, socket, head, client => {
      owner.socket = client;
      client.on('error', () => client.terminate());
      bindTurn(client, owner, providers, speech, objectiveJudge, decideStatus);
    });
  });
  server.on('close', () => {
    for (const client of ws.clients) client.terminate();
    memories.close();
  });
  return server;
}


function seedObjectiveState(owner) {
  if (owner.objectiveState.length) return owner.objectiveState;
  const active = (owner.world?.objectives ?? [])
    .map(item => item?.id)
    .filter(id => objectiveRubrics.some(entry => entry.id === id));
  if (!active.length) return owner.objectiveState;
  owner.objectiveState = active.map(id => ({
    id, progress: 0, complete: false, evidenceTurnIds: [], confidence: 0, judgedAt: 0
  }));
  return owner.objectiveState;
}

async function judgeReply(owner, objectiveJudge, objectives, turn, signal) {
  const targets = objectives.filter(item => !item.complete);
  if (!targets.length) return objectives;

  const transcript = [...owner.memory.transcript({ turns: 95 }), turn];
  const timeout = new AbortController();
  const judgeSignal = AbortSignal.any([signal, timeout.signal]);
  try {
    const raw = await Promise.race([
      objectiveJudge.run({ transcript, objectives: targets.map(({ id }) => ({ id })), signal: judgeSignal }),
      delay(6000, null, { signal: judgeSignal, ref: false })
    ]);
    const { results } = validateJudgeResults(raw?.results, {
      activeIds: new Set(targets.map(item => item.id)),
      turnIds: new Set(transcript.map(item => item.id).filter(id => Number.isInteger(id) && id >= 1)),
      current: new Map(objectives.map(item => [item.id, item]))
    });
    return results.length ? mergeJudgeResults(objectives, results) : objectives;
  } catch (error) {
    if (!signal.aborted) console.warn('Objective judge failed:', error?.message ?? error);
    return objectives;
  } finally {
    timeout.abort();
  }
}

function syncContext(owner, actions) {
  if (!Array.isArray(actions) || actions.length > 64 || owner.actions.length > actions.length) return false;
  const memory = owner.memory;
  const checkpoint = memory.snapshot();
  const fail = () => { memory.restore(checkpoint); return false; };
  let snapshot = owner.session;
  let summary = memory.summary;
  let memorable = memory.remembered;
  let decisions = owner.eventDecisions ?? [];
  let facts = memory.facts;
  for (let i = 0; i < actions.length; i++) {
    const entry = actions[i];
    if (typeof entry?.choiceId !== 'string' || typeof entry.eventId !== 'string') return fail();
    if (i < owner.actions.length) {
      if (entry.choiceId !== owner.actions[i].choiceId || entry.eventId !== owner.actions[i].eventId) return fail();
      continue;
    }
    try {
      if (entry.eventId === 'physical') {
        const [actionId, mechanical, response, extra] = entry.choiceId.split(':');
        if (extra || !actionById(actionId) || !['enthusiastic', 'accept', 'awkward', 'refuse'].includes(response))
          return fail();
        const repeats = actions.slice(0, i).filter(item => item.eventId === 'physical' &&
          item.choiceId.startsWith(actionId + ':')).length;
        const social = physicalSocialResult(owner.session.matchId, actionId, mechanical, snapshot.relationship, repeats);
        // When the browser reconnects, the new voice session has no earlier
        // dialogue deltas. Historical reactions may differ from a fresh replay.
        if (owner.next !== 1 && response !== social.response) return fail();
        snapshot = applyApprovedDelta(snapshot, amplifyPhysicalDelta(social));
        summary = physicalSummary(actionId, mechanical, response, repeats, owner.session.matchId);
        decisions = [...decisions, { event: summary, playerChoice: actionById(actionId).label }].slice(-8);
        facts = [...new Set([...facts, summary])].slice(-10);
        memory.recordEvent({ key: 'physical:' + actionId, label: actionById(actionId).label,
          source: 'player', detail: summary });
        if (response === 'awkward' || response === 'refuse')
          memory.recordMoment({ type: 'uncomfortable', text: summary });
      } else if (entry.eventId) {
        const event = events.find(item => item.id === entry.eventId);
        if (!event) return fail();
        const resolved = resolveEvent(snapshot, event, entry.choiceId);
        snapshot = resolved.session;
        summary = resolved.contextSummary;
        const selected = event.choices.find(choice => choice.id === entry.choiceId);
        decisions = [...decisions, { event: resolved.contextSummary, playerChoice: selected.label }].slice(-8);
        memory.recordEvent({ key: 'event:' + event.id, label: 'Evento ' + event.id, source: 'environment',
          detail: resolved.contextSummary });
        if (/\b(?:vergonha|constrang|desconfort|interromp)/i.test(resolved.contextSummary))
          memory.recordMoment({ type: 'embarrassing', text: resolved.contextSummary });
      } else if (entry.choiceId === candyChoiceId) {
        const candy = candyById(snapshot.candy);
        if (!candy || actions.slice(0, i).some(action => action.choiceId === candyChoiceId)) return fail();
        const reaction = candyReply(snapshot.candy, snapshot.matchId, snapshot.relationship);
        snapshot = applyApprovedDelta(snapshot, reaction.delta);
        summary = 'O jogador disse: ' + candy.choice + ' Resposta: ' + reaction.line;
        memorable = candyMoment(snapshot.candy, candy.choice, reaction.line) ?? memorable;
        memory.recordEvent({ key: 'candy:' + snapshot.candy, label: 'Lembrete: ' + candy.name,
          source: 'player', detail: summary });
      } else {
        const choice = [...choices, ...physicalActions].find(item => item.id === entry.choiceId);
        if (!choice) return fail();
        const conversation = dialogue.conversations.find(item => item.id === snapshot.matchId);
        const delta = choices.includes(choice) ?
          authoredConversationDelta(choices, choice, actions.slice(0, i), conversation.turns.length) :
          Object.fromEntries(keys.map((key, i) => [key, choice.delta[i]]));
        snapshot = applyApprovedDelta(snapshot, delta);
        if (choice.context) summary = choice.context;
        // The dog-poop climax ends the date: keep it in the session memory as
        // a weighted player event and an uncomfortable moment.
        if (choice.id === 'impact_poop') {
          const detail = choice.sequences?.[snapshot.matchId]?.summary ?? choice.context;
          memory.recordEvent({ key: 'reaction:impact_poop', label: 'Cocô de cachorro jogado no date',
            source: 'player', weight: 10, detail });
          memory.recordMoment({ type: 'uncomfortable', text: detail });
          summary = detail;
        }
      }
    } catch { return fail(); }
  }
  owner.actions = actions.map(({ eventId, choiceId }) => ({ eventId, choiceId }));
  owner.session = snapshot;
  owner.eventDecisions = decisions;
  memory.setSummary(summary);
  memory.setFacts(facts);
  memory.remember(memorable);
  return true;
}

// Impacts arrive with the world context (schema-validated by date-context) and
// are folded into the session's weighted event log. The date receives a
// readable one-line description — never the raw forces — and the compact record
// is kept (deduped by id) for the session summary.
function recordImpacts(owner, incoming) {
  if (!Array.isArray(incoming) || !incoming.length) return;
  const seen = new Set(owner.impacts.map(impact => impact.id));
  const fresh = [];
  for (const impact of incoming) {
    if (!impact || typeof impact.id !== 'string' || seen.has(impact.id)) continue;
    seen.add(impact.id);
    owner.impacts.push(impact);
    fresh.push(impact);
  }
  if (owner.impacts.length > 24) owner.impacts = owner.impacts.slice(-24);
  if (fresh.length) {
    owner.eventDecisions = [...owner.eventDecisions,
      ...fresh.map(impact => ({ event: describeImpact(impact), playerChoice: null }))].slice(-8);
  }
}

function bindTurn(client, owner, providers, speech, objectiveJudge, decideStatus) {

  const id = owner.session.sessionId;
  const turnId = owner.next;
  const previousEventDecisions = owner.eventDecisions;
  let turn;
  let rejected = false;
  let contextReady = false;
  const deadline = setTimeout(() => client.close(1008, 'timeout'), 90000);
  const send = (type, payload = {}) => {
    if (client.readyState === 1) client.send(JSON.stringify({ type, sessionId: id, turnId, ...payload }));
  };
  const fail = reason => {
    if (rejected) return;
    rejected = true;
    turn?.abort.abort();
    send('voice.error', { reason, nextTurnId: owner.next });
    client.close(1008, reason);
  };
  const respond = async (text, signal, initiative = false) => {
    const persona = personas.find(person => person.id === owner.session.matchId);
    const venue = venues.find(item => item.id === owner.session.venueId);
    const activeEvent = events.find(item => item.id === owner.world?.event?.id);
    const validEventSuggestions = events.filter(item => item.venueIds.includes(venue.id) &&
      (!item.personaIds?.length || item.personaIds.includes(persona.id))).map(item => item.id);
    const profile = profiles.find(item => item.id === persona.id);
    const candy = candyById(owner.session.candy);
    const trip = owner.world?.trip ?? null;
    const candyContext = candy ? { name: candy.name, direction: candy.direction, rememberedMoment: owner.memory.remembered,
      ...(trip ? { trip, tripHint: TRIP_HINTS[trip.phase] } : {}) } : null;
    const menu = owner.world?.menu;
    // The park picnic has no table service and no menu: never accept or
    // confirm an order there.
    const orderingEnabled = venue.sceneVariant !== 'picnic' && venue.id !== 'cafe';
    const spread = menus.spreads[menu?.page];
    const heldMenu = orderingEnabled && spread && menu?.held && owner.world.held.includes('menu');
    const venueItems = orderingEnabled ? menus.venues[venue.id] ?? [] : [];
    const discovery = !initiative && !menu?.orderOnly && owner.world?.event?.phase !== 'choice_window' ?
      personalDiscovery(persona, text) : null;
    const hasCorrection = /\b(?:na verdade|quer dizer|mudei de ideia|em vez disso|melhor (?:um|uma|o|a))\b/i.test(text);
    let ordered = orderingEnabled && !initiative && !discovery && !hasCorrection ?
      orderFromSpeech(text, venueItems, { allowBareName: Boolean(heldMenu || menu?.waiterNearby) }) : null;
    const addressedWaiter = orderingEnabled && Boolean(heldMenu || menu?.waiterNearby || menu?.orderOnly);
    const confirmOrder = item => send('order.accepted', {
      itemId: item.id, name: item.name, complete: addressedWaiter
    });
    const finishWaiterTurn = () => {
      owner.until = Date.now() + idle;
      client.close(1000, 'complete');
    };
    if (ordered) {
      confirmOrder(ordered);
      if (addressedWaiter) { finishWaiterTurn(); return; }
    }
    const world = { ...owner.world, ambientMoment: ambientObservations[owner.world?.ambientMoment] ?? null, menu: initiative ? undefined : orderingEnabled ? { ...menu,
      items: venueItems.map(({ id, name, aliases }) => ({ id, name, aliases })),
      confirmedOrder: ordered?.name ?? null } : null };
    const objectives = initiative ? [] : objectiveBriefs(owner.world?.objectives);
    const providerSignal = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
    const promptMemory = owner.memory.render({ turns: 8, events: 5 });
    const normalizedLine = normalizePlayerSpeech(text);
    const repeated = repeatsPlayerSpeech(normalizedLine, owner.spokenLines);
    // Score in parallel. No decision output enters the dialogue prompt.
    const scoring = !initiative && normalizedLine && !menu?.orderOnly && decideStatus ?
      decideStatus({ persona, history: promptMemory.history, text, repeated,
        signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]) }).catch(error => {
        if (!signal.aborted) console.warn('Status decision failed:', error.message);
        return null;
      }) : null;
    const recentEvent = owner.eventDecisions !== previousEventDecisions ? owner.eventDecisions.at(-1) : null;
    const eventDecisions = initiative ? (recentEvent ? [recentEvent] : []) : owner.eventDecisions;
    const eventSummary = initiative && !owner.actions.some(action => action.choiceId === 'impact_poop') ?
      recentEvent?.event ?? '' : promptMemory.eventSummary;
    let fields = discovery ? { text: discovery.text, emotion: 'warm', gesture: 'nod', intent: 'smalltalk',
      memory: { facts: [], contradictions: [], topics: [] } } : null;
    let recovered = false;
    const dialogueStarted = performance.now();
    if (!fields) {
      try {
        fields = await replyWithRetry(providers, { persona: { ...persona, profileBio: profile?.bio }, venue, text, initiative, candyContext,
          history: promptMemory.history, eventDecisions,
          memory: promptMemory.memory, relationship: owner.session.relationship, eventSummary,
          event: activeEvent ? { id: activeEvent.id, choices: activeEvent.choices.map(({ id, label }) => ({ id, label })) } : null,
          validEventSuggestions, world: { ...world, objectives }, signal: providerSignal }, providerSignal);
      } catch (error) {
        if (signal.aborted) return;
        console.warn('Date dialogue provider failed; using persona recovery line:', error.message);
        fields = voiceRecovery(persona, initiative, turnId);
        recovered = true;
      } finally {
        console.info('Date voice dialogue ms', Math.round(performance.now() - dialogueStarted), 'turn', turnId);
      }
    }
    if (signal.aborted) return;
    if (typeof fields?.text === 'string') fields = { ...fields, text: spokenText(fields.text) };
    if (!usableReply(fields, persona)) {
      console.warn('Date dialogue provider returned an invalid reply; using persona recovery line.');
      fields = voiceRecovery(persona, initiative, turnId);
      recovered = true;
    }
    if (!ordered && !initiative && fields.intent === 'order_food' && orderingEnabled) {
      ordered = spokenMenuItem(text, venueItems, fields.requestedMenuItemId);
      if (ordered) {
        confirmOrder(ordered);
        if (addressedWaiter) { finishWaiterTurn(); return; }
      }
    }
    if (!orderingEnabled && fields.intent === 'order_food') fields = { ...fields, intent: 'smalltalk',
      requestedMenuItemId: null };
    if (!initiative && menu?.orderOnly && !ordered) {
      // The client discards any date reply on a waiter-only turn, so nothing
      // here may touch the relationship, history or repetition memory.
      owner.until = Date.now() + idle;
      send('order.unrecognized');
      client.close(1000, 'complete');
      return;
    }
    const orderItemId = ordered?.id ?? null;
    if (recovered && ordered) fields.text = orderRecoveryLine(ordered.name);
    const suggestedEventId = validEventSuggestions.includes(fields.suggestedEventId) ? fields.suggestedEventId : null;
    let eventActionId = !initiative && owner.world?.event?.phase === 'choice_window' && owner.actions.length < 64 &&
      activeEvent?.choices.some(choice => choice.id === fields.eventActionId) ? fields.eventActionId : null;
    let resolvedEvent;
    if (eventActionId) {
      try { resolvedEvent = resolveEvent(owner.session, activeEvent, eventActionId); }
      catch { eventActionId = null; }
    }
    const fallbackDelta = speechRelationshipDelta(fields.playerAssessment, {
      playerSaid: text, initiative: initiative || recovered,
      repeated, resolvedEvent: Boolean(resolvedEvent)
    });
    // Preserve authored event scoring and recovery behavior.
    const decision = recovered || resolvedEvent ? null : await scoring;
    if (signal.aborted) return;
    const relationshipDelta = decision ?? fallbackDelta;
    // Dialogue boundaries remain independent of the Decisions score.
    const spokenBoundary = isSpokenBoundary(text, fallbackDelta);
    const recentLines = promptMemory.history.map(turn => turn.npc);
    const replacement = !orderItemId && guardFarewell(fields, { playerSaid: text, delta: fallbackDelta,
      boundaryStreak: owner.boundaryStreak, personaId: persona.id, recentLines });
    if (replacement) fields = { ...fields, ...replacement, objectiveEvidence: [], audioTags: [],
      memory: { facts: [], contradictions: [], topics: [] } };
    const intent = orderItemId ? 'order_food' : fields.intent;
    const replyText = fields.text.trim().slice(0, 500);
    const discoveryEarned = discovery && objectives.some(item => item.id === discovery.id);
    const memoryTurn = { id: turnId, player: initiative ? '' : text, npc: replyText };
    let objectiveState = owner.objectiveState;
    if (objectiveJudge && discoveryEarned) objectiveState = mergeJudgeResults(objectiveState,
      [{ id: discovery.id, progress: 2, evidenceTurnIds: [turnId], confidence: 1 }]);
    if (objectiveJudge && !initiative) {
      objectiveState = await judgeReply(owner, objectiveJudge, objectiveState, memoryTurn, signal);
      if (signal.aborted) return;
    }
    const objectiveIds = objectiveJudge || initiative || eventActionId ||
      ['order_food', 'boundary', 'end_date'].includes(intent) ? [] :
      discoveryEarned ? [discovery.id] :
      verifyObjectiveEvidence(owner.world?.objectives, recovered ? null : fields.objectiveEvidence, {
        playerText: text, replyText, gesture: fields.gesture, repeated
      });
    const reply = { sessionId: id, turnId, personaId: persona.id,
      text: replyText, emotion: fields.emotion, gesture: fields.gesture, intent,
      relationshipDelta, suggestedEventId, eventActionId, orderItemId, objectiveIds,
      ...(decision ? { spokenBoundary } : {}),
      ...(objectiveJudge ? { objectiveState: objectiveState.map(item =>
        ({ id: item.id, progress: item.progress, complete: item.complete })) } : {}) };
    if (!replyPacket(reply) || !isPersonaGesture(persona, reply.gesture)) { fail('reply'); return; }
    owner.session = applyApprovedDelta(resolvedEvent?.session ?? owner.session, relationshipDelta);
    owner.objectiveState = objectiveState;
    if (normalizedLine) owner.boundaryStreak = intent === 'boundary' && spokenBoundary ?
      owner.boundaryStreak + 1 : 0;
    if (normalizedLine && !initiative && !recovered) owner.spokenLines.add(normalizedLine);
    if (resolvedEvent) {
      owner.actions.push({ eventId: activeEvent.id, choiceId: eventActionId });
      owner.memory.setSummary(resolvedEvent.contextSummary);
      owner.memory.recordEvent({ key: 'event:' + activeEvent.id, label: 'Evento ' + activeEvent.id,
        source: 'environment', detail: resolvedEvent.contextSummary });
      if (/\b(?:vergonha|constrang|desconfort|interromp)/i.test(resolvedEvent.contextSummary))
        owner.memory.recordMoment({ type: 'embarrassing', text: resolvedEvent.contextSummary });
      owner.eventDecisions = [...owner.eventDecisions, { event: resolvedEvent.contextSummary,
        playerChoice: activeEvent.choices.find(choice => choice.id === eventActionId).label }].slice(-8);
    }
    const incoming = fields.memory ?? {};
    if (!initiative && !recovered) owner.memory.merge({ facts: incoming.facts, contradictions: incoming.contradictions, topics: incoming.topics });
    if (!initiative) owner.memory.remember(candyMoment(owner.session.candy, text, reply.text));
    owner.memory.addTurn(memoryTurn);
    if (speech) {
      try {
        reply.ttsRef = speech.register(persona.id, reply.text, reply.emotion, {
          gesture: reply.gesture, audioTags: fields.audioTags
        });
      }
      catch { /* The browser can still read the validated caption. */ }
    }
    owner.until = Date.now() + idle;
    send('npc.reply', { reply });
    client.close(1000, 'complete');
  };

  client.on('close', () => {
    clearTimeout(deadline);
    turn?.abort.abort();
    if (turn) turn.frames.length = 0;
    owner.socket = null;
  });
  client.on('message', async (data, binary) => {
    if (rejected) return;
    if (binary) {
      if (!turn || turn.ended || data.length === 0 || data.length % 2) { fail('format'); return; }
      turn.bytes += data.length;
      if (turn.bytes > (maxDuration + .2) * turn.rate * 2) { fail('duration'); return; }
      turn.frames.push(data);
      return;
    }

    let packet;
    try { packet = JSON.parse(data.toString()); } catch { fail('format'); return; }
    if (packet?.type === 'date.context' && !turn && packet.sessionId === id && packet.turnId === turnId) {
      if (!contextPacket(packet)) {
        console.warn('Date voice context rejected:', contextPacket.errors?.map(({ instancePath, keyword }) => [instancePath, keyword]));
        fail('context'); return;
      }
      if (!syncContext(owner, packet.actions)) {
        console.warn('Date voice action history could not be reconciled.');
        fail('context'); return;
      }
      owner.world = packet.world ?? null;
      seedObjectiveState(owner);
      recordImpacts(owner, packet.world?.impacts);

      contextReady = true;
      return;
    }
    if (!voicePacket(packet) || packet.sessionId !== id || packet.turnId !== turnId) { fail('sequence'); return; }
    if (['npc.initiate', 'player.transcript'].includes(packet.type) && !turn && contextReady) {
      const initiative = packet.type === 'npc.initiate';
      const text = initiative ? '' : packet.text.trim();
      owner.next++;
      owner.session.turnSequence = turnId;
      if (!initiative && !text) { fail('silence'); return; }
      const controller = new AbortController();
      turn = { frames: [], abort: controller, ended: true };
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]);
      try { await respond(text, signal, initiative); }
      catch (error) {
        if (!controller.signal.aborted) {
          console.warn('Date voice text reply failed:', error.message);
          fail(signal.aborted ? 'timeout' : error.status === 429 ? 'limit' : 'dialogue');
        }
      }
      return;
    }
    if (packet.type === 'audio.start' && !turn && contextReady) {
      turn = { rate: packet.format.sampleRateHz, frames: [], bytes: 0, abort: new AbortController(), ended: false };
      return;
    }
    if (!turn) { fail('sequence'); return; }
    if (packet.type === 'audio.cancel') {
      owner.memory.recordMoment({ type: 'interruption', text: 'O jogador interrompeu a fala.' });
      rejected = true;
      turn.abort.abort();
      client.close(1000, 'cancelled');
      return;
    }
    if (packet.type !== 'audio.end' || turn.ended) { fail('sequence'); return; }
    if (owner.world && 'ambientMoment' in packet) owner.world.ambientMoment = packet.ambientMoment;
    turn.ended = true;
    owner.next++;
    owner.session.turnSequence = turnId;
    let phase = 'transcription';
    let phaseSignal;
    try {
      const pcm = Buffer.concat(turn.frames);
      turn.frames.length = 0;
      let power = 0;
      for (let i = 0; i < pcm.length; i += 2) power += (pcm.readInt16LE(i) / 32768) ** 2;
      if (pcm.length < turn.rate * .4 || power / (pcm.length / 2) < .000012) { fail('silence'); return; }
      phaseSignal = AbortSignal.any([turn.abort.signal, AbortSignal.timeout(25000)]);
      const transcriptionStarted = performance.now();
      const text = (await providers.transcribe({ pcm, sampleRate: turn.rate, signal: phaseSignal }))?.trim().slice(0, 1000);
      if (turn.abort.signal.aborted) return;
      console.info('Date voice transcription ms', Math.round(performance.now() - transcriptionStarted), 'turn', turnId);
      if (!text) { fail('silence'); return; }
      send('transcript.final', { text, language: 'pt-BR' });
      phase = 'reply';
      phaseSignal = AbortSignal.any([turn.abort.signal, AbortSignal.timeout(40000)]);
      await respond(text, phaseSignal);
    } catch (error) {
      if (!turn.abort.signal.aborted) {
        console.warn('Date voice ' + phase + ' failed:', error.message);
        fail(phaseSignal?.aborted ? 'timeout' : error.status === 429 ? 'limit' : phase);
      }
    }
  });
}
