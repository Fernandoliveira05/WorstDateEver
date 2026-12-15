import { eventFeedback } from './event-feedback.mjs';
import events from '../../content/shared/events.json' with { type: 'json' };
import lines from '../../content/shared/physical-lines.json' with { type: 'json' };
import { candies, candyReply, candyMemories, localReplies } from '../candies.mjs';
import menu from '../../content/shared/menu-items.json' with { type: 'json' };

export const recoveryLines = {
  caio: 'Desculpa, eu estava montando uma resposta bonita e perdi a última parte. Repete pra mim? Quero entender, não improvisar uma tese.',
  rafa: 'Foi mal, viajei aqui tentando pensar numa resposta boa. Repete a última parte? Prometo não fingir que ouvi.',
  bia: 'Pera, me distraí por um segundo. Repete essa última parte? Não vou fingir que ouvi só pra parecer plena.',
  luiza: 'Desculpa, me distraí no meio. Repete pra mim? Quero ouvir direito, uai.'
};

export function orderRecoveryLine(name) { return `Fechado, ${name}. Já anotei seu pedido.`; }

export function authoredSpeech(person, dialogue, reactions) {
  const conversation = dialogue.conversations.find(item => item.id === person.id);
  const replies = conversation?.turns.flatMap(turn => turn.options.map(option => option.reply)) ?? [];
  const feedback = events.events.flatMap(event => event.choices.map(choice =>
    eventFeedback(event.id, choice.id, person.id)?.line));
  const physical = Object.entries(lines).filter(([id]) => id !== 'personaExtras').flatMap(([id, outcomes]) =>
    [...Object.values(outcomes).flat(), ...Object.values(lines.personaExtras[person.id]?.[id] ?? {}).flat()]);
  const candy = Object.keys(candies).flatMap(id => [20, 80].map(patience =>
    candyReply(id, person.id, { patience, awkwardness: 25 })?.line));
  const memories = [...Object.values(candyMemories), ...Object.values(candies).map(candy => 'um assunto que ' + candy.name + ' trouxe à mesa')];
  const endings = ['Vocês deram certo!', 'O encontro acabou.'].flatMap(line =>
    [line, ...memories.map(memory => line + ' Ainda vou lembrar ' + memory + '.')]);
  const orderLines = Object.values(menu.venues).flat().map(item => orderRecoveryLine(item.name));
  const sequenced = reactions.flatMap(item => item.sequences?.[person.id]?.steps.map(step => step.line) ?? []);
  return new Set([person.openingLine, ...feedback, ...reactions.map(item => item.line), ...sequenced, ...replies, ...candy,
    'Chega. Eu vou embora.', 'Eu perdi a vontade de continuar este encontro. Vou embora.',
    'Acho melhor encerrar por aqui. Este encontro chegou ao limite.', 'Eu já pedi respeito. Vou embora.',
    ...endings, recoveryLines[person.id], ...orderLines, ...Object.values(localReplies),
    ...dialogue.beats.map(beat => beat.cue), ...dialogue.outcomes.map(item => item.line), ...physical].filter(Boolean));
}
