const feedback = {
  wrong_order: {
    clarify: ['Obrigada por falar com calma. Era mesmo outro pedido.', 'nod'],
    accept: ['Você aceitou? Então agora quero saber se é bom.', 'laugh']
  },
  loud_guest: {
    joke: ['Tá, essa piada ganhou da gargalhada dele.', 'laugh'],
    ignore: ['Vamos continuar. Não vou disputar volume com aquela mesa.', 'shrug']
  }
};

export function eventFeedback(eventId, choiceId, personaId) {
  const entry = feedback[eventId]?.[choiceId];
  const response = Array.isArray(entry) ? entry : entry?.[personaId];
  return response ? { line: response[0], gesture: response[1] } : null;
}
