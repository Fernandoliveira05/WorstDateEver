// Node loader hooks for tests/park-second-date.test.mjs: load the real date
// coordinator with its browser-only collaborators (venue, voice, park ticket,
// director, conversation) replaced by stubs that delegate to
// `globalThis.__coordinatorStubs`, and its bare JSON imports as modules.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const STUBS = {
  'venue.js': ['createVenue'],
  'wedding.js': ['createWedding'],
  'rejection.js': ['createRejection', 'loadRejectionAssets'],
  'wedding-head.mjs': ['loadWeddingHead'],
  'voice.js': ['createDateVoice'],
  'director.mjs': ['createDateDirector'],
  'conversation-machine.mjs': ['createConversationMachine'],
  'park-entry.mjs': ['isParkDate', 'loadDraftCheckpoint', 'openParkDateTicket', 'parkTicketFailureIsFatal']
};

export async function resolve(specifier, context, next) {
  const name = specifier.split('/').pop();
  if (context.parentURL?.endsWith('/src/date/coordinator.js') && STUBS[name]) {
    return { url: 'coordinator-stub:' + name, shortCircuit: true };
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith('coordinator-stub:')) {
    const name = url.slice('coordinator-stub:'.length);
    const source = STUBS[name].map(fn =>
      `export const ${fn} = (...args) => globalThis.__coordinatorStubs.${fn}(...args);`).join('\n') +
      (name === 'park-entry.mjs' ? "\nexport const DATE_DRAFT_KEY = 'worst-date-ever-first-date-progress-v1';" : '') +
      (name === 'wedding.js' ? "\nexport const WEDDING_ENVIRONMENT = 'wedding.glb';" : '');
    return { format: 'module', source, shortCircuit: true };
  }
  if (url.endsWith('.json') && !context.importAttributes?.type) {
    return { format: 'module', source: 'export default ' + await readFile(fileURLToPath(url), 'utf8'), shortCircuit: true };
  }
  return next(url, context);
}
