export const REJECTION_VARIANTS = Object.freeze({
  caio: {
    ride: 'bike',
    room: '../park/park-scenery.glb?v=2', offset: [0, 0, 0], sky: 0xffdfc2, key: 0xffe1b4,
    tilt: -.12,
    phrases: [
      'Caio mandou um áudio de 12 minutos sobre responsabilidade afetiva. Você ainda tá no chão.',
      'Caio disse que vocês precisavam de espaço. Aí estendeu o braço pra mostrar quanto.'
    ]
  },
  rafa: {
    ride: 'porsche',
    room: '../sushi/room.glb?v=2', offset: [-1.35, 0, -.4], sky: 0x776e9e, key: 0xffd2bb,
    tilt: .10,
    phrases: [
      'Rafa jurou que tinha superado a ex. Foi ela que veio buscar ele.',
      'Rafa calculou o retorno do encontro. Deu prejuízo até com o cashback.'
    ]
  },
  bia: {
    ride: 'hb20',
    room: '../cantina/cantina-room.glb?v=2', offset: [-1.35, 0, -2.72], sky: 0xffc5d6, key: 0xffd5dc,
    tilt: .08,
    phrases: [
      'Bia apagou a foto de vocês. A do prato continua nos destaques.',
      'Bia postou “coisas que eu nunca mais faria”. Você abriu o carrossel.'
    ]
  },
  luiza: {
    ride: 'horse',
    room: '../boteco/room.glb?v=2', offset: [1.34, 0, 1], sky: 0xe6ae91, key: 0xffc58e,
    tilt: -.09,
    phrases: [
      'Luiza voltou pro Jorge. Perder pra um ex já é ruim. Pra um cavalo é de lascar.',
      'Luiza marcou seu tempo no rodeio. Cê caiu antes dos oito segundos.'
    ]
  }
});

export function rejectionPhrase(matchId, seed = Math.floor(Math.random() * 0x100000000)) {
  const { phrases } = REJECTION_VARIANTS[matchId];
  return phrases[(seed >>> 0) % phrases.length];
}
