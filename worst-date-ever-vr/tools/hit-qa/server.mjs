#!/usr/bin/env node
/**
 * QA date service for headless evidence capture. Boots the real first-date
 * server with a stub voice provider so the park entry endpoint returns a real
 * ticket (the venue renders; no dialogue is exercised by the reaction capture).
 *
 *   DATE_PORT=8791 node tools/hit-qa/server.mjs
 */
import { createFirstDateServer } from '../../server/src/first-date.mjs';

const providers = {
  transcribe: async () => '',
  reply: async () => ({
    text: 'Hm.', gesture: 'nod', intent: 'smalltalk', emotion: 'neutral',
    memory: { facts: [], contradictions: [], topics: [] },
    suggestedEventId: null, eventActionId: null, requestedMenuItemId: null, objectiveEvidence: null
  })
};

const origin = process.env.QA_ORIGIN ?? 'http://127.0.0.1:5177';
const server = createFirstDateServer({ providers, speech: null,
  allowedOrigins: [origin, 'http://localhost:5177', 'http://127.0.0.1:5173', 'http://localhost:5173'] });
const port = Number(process.env.DATE_PORT ?? 8791);
server.listen(port, '127.0.0.1', () => console.log('QA date service listening on', port, '(origin ' + origin + ')'));
