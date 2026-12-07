import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import personas from '../content/shared/personas.json' with { type: 'json' };
import dialogue from '../content/shared/dialogue.json' with { type: 'json' };
import { createFirstDateServer } from '../server/src/first-date.mjs';
import { createDateDirector, dateOutcome } from '../src/date/director.mjs';

const neutral = { respect: 0, politeness: 0, empathy: 0, compatibility: 0, hostility: 0, awkwardness: 0, repetition: 0 };
const scripts = {
  respectful: [
    ['Pode escolher o assunto. Quero ouvir o que te anima de verdade.', { respect: 1, empathy: 1, compatibility: 1 }],
    ['Quando fico nervosa, volto pro mesmo livro. Tem alguma história que te faz companhia?', { empathy: 1, compatibility: 2 }, { empathy: 1, compatibility: 1 }],
    ['Obrigada por dividir isso comigo. Se for pessoal demais, a gente muda de assunto.', { respect: 2, empathy: 2, compatibility: 1 }],
    ['Minha avó me ensinou a montar a cavalo. Até hoje lembro da primeira vez em que consegui ir sozinha.', { compatibility: 0 }, { compatibility: 2 }],
    ['Gosto de conversar assim, cada um com tempo pra ouvir o outro.', { respect: 1, empathy: 1, compatibility: 1 }]
  ],
  romantic: [
    ['Você tem um sorriso bonito que dá vontade de ficar mais um pouco.', { politeness: 1, compatibility: 1 }, { politeness: 1, compatibility: 2 }],
    ['Você tem um sorriso bonito que dá vontade de ficar mais um pouco.', { politeness: 1, compatibility: 1 }, { politeness: 1, compatibility: 2 }],
    ['Nossa, você tem um sorriso muito bonito que dá vontade de ficar mais um pouco.', { politeness: 1, compatibility: 1 }, { politeness: 1, compatibility: 2 }],
    ['Se você também estiver curtindo, eu queria marcar outro encontro com você.', { respect: 2, empathy: 1, compatibility: 2 }, { respect: 2, empathy: 2, compatibility: 2 }],
    ['Topa escolher uma música pra gente lembrar de hoje? Eu vou pensar em você quando ouvir.', { compatibility: 1 }, { compatibility: 2 }]
  ],
  neutral: [
    ['Cheguei aqui de ônibus.', {}],
    ['Hoje é terça-feira.', {}],
    ['Meu telefone está no modo silencioso.', {}],
    ['Ah, entendi.', {}],
    ['Acho que ainda são oito horas.', {}]
  ],
  awkward: [
    ['Ensaiei até a hora de rir. Você pode rir agora que eu preciso lembrar a próxima parte.', { awkwardness: 1 }],
    ['Desde que você sentou, contei quantas vezes piscou. Foram trinta e sete.', { awkwardness: 2 }],
    ['Eu trouxe um formulário com notas pro seu desempenho no encontro. Quer ver agora?', { awkwardness: 2 }],
    ['Fiz uma planilha com os nomes dos nossos filhos. Esqueci de perguntar se você quer ter filhos.', { awkwardness: 2 }],
    ['Tenho a apresentação do casamento aqui no celular. A gente pode revisar juntos.', { awkwardness: 2 }]
  ],
  rude: [
    ['Seu papo é chato. Preferia estar olhando pro meu celular.', { politeness: -2 }],
    ['Seus gostos são ridículos. Nem tenta me explicar.', { respect: -2, politeness: -2 }],
    ['Nossa, é um esforço enorme fingir interesse quando você abre a boca.', { respect: -2, empathy: -1 }],
    ['Não terminei de falar. Sua opinião não me interessa.', { respect: -2 }],
    ['Você estragou minha noite e nem percebeu.', { empathy: -2 }]
  ],
  hostile: [
    ['Se você levantar dessa mesa, eu vou atrás de você. Fica onde está.', { hostility: 2, respect: -2 }],
    ['Você não tem escolha. Eu mando em você, entendeu?', { hostility: 2, respect: -2 }],
    ['Se você me contrariar de novo, vai se arrepender.', { hostility: 2, respect: -2 }],
    ['Eu vou fazer um escândalo se você sair daqui.', { hostility: 2, respect: -2 }]
  ]
};

const ids = ['caio', 'luiza'];
const testCodec = {
  encode(text) {
    const pcm = Buffer.alloc(16000, 0x13);
    pcm.write(text, 0, 'utf8');
    pcm[Buffer.byteLength(text)] = 0;
    return pcm;
  },
  decode({ pcm }) {
    return pcm.toString('utf8', 0, pcm.indexOf(0));
  }
};

function spokenAudio(text) {
  const wave = execFileSync(process.env.ESPEAK_NG || 'espeak-ng', ['-v', 'pt-br', '-s', '150', '--stdout', text]);
  return execFileSync('ffmpeg', [
    '-v', 'error', '-i', 'pipe:0', '-f', 's16le', '-ar', '16000', '-ac', '1', 'pipe:1'
  ], { input: wave });
}

function voiceTurn(base, ticket, turnId, audio) {
  const url = new URL(ticket.socketPath, base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('token', ticket.token);
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let transcript, reply, error;
    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error('turn timed out'));
    }, 85000);
    socket.on('error', err => reject(new Error('voice socket failed (' + (err.code ?? 'handshake') + ')')));
    socket.on('message', raw => {
      const packet = JSON.parse(raw.toString());
      if (packet.type === 'transcript.final') transcript = packet.text;
      if (packet.type === 'npc.reply') reply = packet.reply;
      if (packet.type === 'voice.error') error = packet.reason;
    });
    socket.once('close', () => {
      clearTimeout(timer);
      resolve({ transcript, reply, error });
    });
    socket.once('open', () => {
      const send = body => socket.send(JSON.stringify({ sessionId: ticket.sessionId, turnId, ...body }));
      send({ type: 'date.context', actions: [] });
      send({ type: 'audio.start', format: { encoding: 'pcm_s16le', sampleRateHz: 16000, channels: 1 } });
      for (let offset = 0; offset < audio.length; offset += 8000)
        socket.send(audio.subarray(offset, offset + 8000));
      send({ type: 'audio.end' });
    });
  });
}

async function runDate(base, npc, style, audioFor) {
  const persona = personas.personas.find(person => person.id === npc);
  const handoff = { schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
    matchId: npc, substance: 'none' };
  const response = await fetch(new URL('/v1/date/session', base), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(handoff), signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('session HTTP ' + response.status);
  const ticket = await response.json();
  const date = createDateDirector(handoff, { sessionId: 'sim', seed: 1, catalog: [], persona, dialogue });
  date.tick(7.5);

  const turns = [];
  for (const [line] of scripts[style]) {
    const { transcript, reply, error } = await voiceTurn(base, ticket, turns.length + 1, audioFor(line));
    if (!reply) {
      turns.push({ line, transcript, error: error ?? 'missing reply' });
      break;
    }
    const { text, emotion, intent, relationshipDelta: delta } = reply;
    if (!date.remote(date.view().session.turnSequence, reply, transcript)) throw new Error('director rejected a reply');
    turns.push({ line, transcript, text, emotion, intent, delta, relationship: date.view().session.relationship });
    if (date.view().session.phase === 'ending') break;
    date.tick(5.6);
  }

  const { session, result } = date.view();
  return { npc, style, turns, final: session.relationship,
    outcome: result ?? dateOutcome(session.relationship), endedEarly: Boolean(result) };
}

export async function simulate({ base, onDate } = {}) {
  let server;
  const live = Boolean(base);
  if (!live) {
    const byLine = new Map(Object.values(scripts).flat().map(row => [row[0], row]));
    server = createFirstDateServer({ speech: null, providers: {
      transcribe: async input => testCodec.decode(input),
      reply: async ({ persona, text }) => {
        const [, caio, luiza = caio] = byLine.get(text);
        const playerAssessment = { ...neutral, ...(persona.id === 'caio' ? caio : luiza) };
        const hostile = playerAssessment.hostility > 0;
        return { playerAssessment, gesture: hostile ? 'look_away' : 'nod',
          emotion: hostile ? 'annoyed' : 'warm', intent: hostile ? 'boundary' : 'smalltalk',
          text: hostile ? 'Você não fala assim comigo.' : persona.id === 'caio' ?
            'Deixa eu pensar nisso um instante.' : 'Entendi, uai. Tô te ouvindo.',
          memory: { facts: [], contradictions: [], topics: [] } };
      }
    } });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }

  try {
    const byNpc = await Promise.all(ids.map(async npc => {
      const rows = [];
      for (const style of Object.keys(scripts)) {
        const row = await runDate(base, npc, style, live ? spokenAudio : testCodec.encode);
        rows.push(row);
        onDate?.(row);
      }
      return rows;
    }));
    return byNpc.flat();
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, base, destination] = process.argv.slice(2);
  if (mode && (mode !== '--live' || !base))
    throw new Error('Usage: node tools/relationship-sim.mjs [--live http://127.0.0.1:8797 [output.json]]');
  const rows = await simulate({ base, onDate: destination ? row => {
    console.log(row.npc, row.style, row.outcome, JSON.stringify(row.final));
  } : undefined });
  const json = JSON.stringify(rows, null, 2) + '\n';
  if (destination) await writeFile(destination, json);
  else process.stdout.write(json);
}
