# HorrorAudioDirector e trilha adaptativa (Agente C)

O diretor de horror transforma **estado observável do jogo** em um plano de trilha. Ele não
mede a emoção do jogador: estima a tensão dramática a partir de ameaça, perigo ambiental,
isolamento, escuridão e agitação, como pede o `REFERENCE_GUIDE.md` §4.4. A parte pura está em
`src/interaction/horror-director.mjs`; o grafo Web Audio está em
`src/interaction/audio-runtime.mjs` (`createHorrorScore`); a instalação única está em
`src/interaction/audio-wiring.mjs`.

## 1. Entradas

```js
{
  tension,                 // 0..1, opcional; mistura 60% explícito + 40% estimado
  threatProximity,         // distância/ameaça do monstro
  environmentalDanger,     // porta aberta, vidro quebrado, corredor escuro
  playerIsolation,         // quão longe o jogador está de uma saída/companhia
  darkness,                // luz da sala
  unrest,                  // eventos recentes (impactos, quebras, gritos)
  priorAmbience,           // loudness da ambiência antes do susto (contraste)
  timeSinceLastScare,
  currentRoom,             // bedroom | corridor | bistro | ...
  narrativePhase,          // approach | isolation | revelation | ...
  allowScare,              // false desliga sustos (acessibilidade/debug)
  smoothing                // constante de tempo, padrão 0.8 s
}
```

`estimateTension` normaliza os pesos de `physicsAudio.director.weights`; `levelForTension`
usa os limiares `0.22 / 0.50 / 0.78`. A tensão sofre suavização exponencial e `dt` é limitado
a 0,5 s para não saltar em um frame perdido.

## 2. Estados e camadas verticais

| Estado | roomTone | drone | dissonance | stinger |
| --- | ---: | ---: | ---: | ---: |
| `calm` | 1,00 | 0,10 | 0,00 | 0,00 |
| `uneasy` | 0,85 | 0,28 | 0,06 | 0,00 |
| `tense` | 0,65 | 0,48 | 0,32 | 0,00 |
| `panic` | 0,45 | 0,58 | 0,68 | 0,12 |
| `recovery` | 0,80 | 0,22 | 0,03 | 0,00 |

O runtime sintetiza quatro camadas:

1. **room tone** — ruído filtrado, quase inaudível, mantém a sala “viva”;
2. **drone** — dois osciladores graves levemente desafinados;
3. **dissonance** — cluster de segunda menor (196/207,65/293,66 Hz), abre com a tensão;
4. **stinger** — barramento de acentos, separado da trilha contínua.

## 3. Transições no compasso

Toda mudança de estado devolve `transition = { from, to, at, durationS }`, com `at` no próximo
compasso (`nextBar`). O runtime agenda o crossfade nesse instante; o plano inclui também
`previousLayers` para A/B e debug. O compasso padrão é 2 s (`barSeconds`). Nada corta no meio
do compasso.

## 4. Silêncio

A cada 26–48 s, se a tensão estiver em `tense` ou acima, o diretor abre uma janela de silêncio
de 3–7 s. Durante a janela:

- drone e dissonância vão a zero;
- o room tone cai para 35% (nunca há sala morta);
- o plano devolve `silence = { at, until, seconds }` e `silenceUntil`;
- um susto cancela a janela (`silenceUntil = 0`), porque contraste é o objetivo.

O silêncio é decidido **antes** das camadas no mesmo update, então o próprio plano que inicia a
janela já é o plano silencioso.

## 5. Eventos ambientais aleatórios

`physicsAudio.director.events` define os eventos com `id`, `sound`, `cue`, `direction`,
`weight`, `cooldownS`, `gain` e filtros opcionais de `rooms`, `phases`, `minTension` e
`maxTension`. Eventos atuais:

| id | som | direção | uso |
| --- | --- | --- | --- |
| `creak-behind` | creak | atrás | madeira cedendo atrás do jogador |
| `wardrobe-knock` | knock | armário | batida presa dentro do armário |
| `under-bed` | scrape | sob a cama | algo arrastando no chão |
| `corridor-step` | step | porta | passo no corredor, fases de aproximação/isolamento |
| `ceiling-settle` | creak | acima | assentamento do teto em tensão baixa/média |

Cada evento tem cooldown próprio; o intervalo global é 10–22 s, encurtado em tensão alta. A
posição é relativa à cabeça (`behind`, `wardrobe`, `underBed`, `door`, `above`), calculada no
runtime a partir do listener. Assim “atrás” continua sendo atrás quando o jogador gira.

## 6. Jumpscare

Um susto exige simultaneamente:

- estado `panic` (tensão ≥ 0,78);
- fora da recuperação;
- cooldown de 26 s desde o último susto;
- um **audio tell** ouvido pelo menos `tellLeadSeconds` (1,4 s) antes;
- `allowScare !== false` e intensidade > 0.

O plano devolve `scare` com som localizado (`localized: 'behind'`, distância 1,6 m), ganho com
contraste (`priorAmbience`), `musicHitAt` no próximo compasso e `musicHit` (`events.scare_stinger`).
O runtime toca o som localizado na hora e agenda o hit musical no compasso. Nada de volume
excessivo: a intensidade e o modo acessível reduzem o ganho (~45% no modo reduzido).

## 7. Recuperação e cooldown

Depois de um susto, `level = 'recovery'` por 18 s. Stingers, tells e sustos ficam bloqueados;
a trilha volta a `calm`/`uneasy` sem corte. `canScare` fica falso até o cooldown de 26 s
terminar. `notifyScare(at)` permite que um susto disparado por outra camada (monstro, date)
avise o diretor para não duplicar.

## 8. Intensidade e acessibilidade

`setIntensity(0..1)` escala drone/dissonância/stinger (o room tone permanece), desliga sustos
com intensidade 0 e reduz o ganho dos eventos. `setReduced(true)` reduz o susto e os tells.
O instalador também aceita `reduced`. O objetivo é permitir um modo confortável sem remover a
informação de perigo.

## 9. Trilha por cena e sentimento

O diretor não substitui `src/date/venue-music.js`; ele informa sentimento. `createVenueMusic`
agora expõe:

```js
venueMusic.setFeeling({ cutoff: 6800, level: .78 }); // lowpass + duck, rampas lentas
```

O instalador mapeia o estado do diretor para cortes/volume:

| estado | corte | volume |
| --- | ---: | ---: |
| calm | 16 kHz | 0,95 |
| uneasy | 10,5 kHz | 0,88 |
| tense | 6,8 kHz | 0,78 |
| panic | 3,8 kHz | 0,66 |
| recovery | 12 kHz | 0,90 |

Na cena do quarto, `bedroomAudio.setTension?.(plan)` é chamado quando o objeto existir; a
ambiência do quarto/corredor continua sendo a implementação existente, agora com o diretor por
cima. O corredor/monstro só precisa publicar `threatProximity` e `currentRoom` no `update`.

## 10. Integração mínima no `main.js`

```js
import { installInteractionAudio } from './interaction/audio-wiring.mjs';

const horror = installInteractionAudio({
  events: interactionEvents,          // src/interaction/events.mjs
  context: sound.context,             // AudioContext já existente
  design: ensureBedroomAudio(),       // catálogo existente
  listener: () => cameraListenerPose(scene.camera),
  room: 'bedroom',
  doorOpen: () => doorState.open01,
  venueMusic: currentVenueMusic,
  bedroomAudio: sound
});

// uma vez por frame:
horror.update(dt, {
  threatProximity: monsterProximity01,
  environmentalDanger,
  playerIsolation,
  darkness,
  narrativePhase,
  timeSinceLastScare
});

// ao atravessar a porta:
horror.setRoom('corridor');
horror.setDoorOpen(0.3);
```

O instalador assina o barramento do Agente A (`on` que devolve função de cancelamento, como em
`src/interaction/events.mjs`, ou `off(type, listener)`), normaliza `observeImpacts()`
(`bodyA/bodyB`, `materials`, `normalSpeed`, `impulse`, `point`) e liga impactos, gestos,
joints, dano e líquidos aos grafos de impacto/contínuo/ocultação. Se o `AudioContext` ainda não
existir, tudo vira no-op silencioso; o jogo nunca quebra por áudio.

## 11. Referências adotadas

| Referência | Técnica adotada | Tradução |
| --- | --- | --- |
| `research/alyx-commentary.md` `a1_01_music` | música como sinal de estado, não trilha constante | `calm/uneasy/tense/panic/recovery`, ganhos verticais |
| `research/alyx-commentary.md` `a3_06_soundscapes` | volume depende da posição e do estado da porta; repetir cue fora da tela com volume variável | `currentRoom`, `doorOpen`, `occlusion`, eventos ambientais com cooldown |
| `research/alyx-commentary.md` `a4_04_strider_sounds` | tells de pré-ataque tornam o perigo justo | `tellLeadSeconds`, `scareWindow`, `tellHeard` |
| `research/alyx-commentary.md` `a3_03_reviver_foreshadowing` | VR já é intenso; usar silêncio e foreshadow em vez de só volume | silêncio 3–7 s, tells, contraste `priorAmbience` |
| `research/alyx-commentary.md` `a2_05_barnacle_sounds` | HRTF para ameaça acima/atrás | panner HRTF + direções relativas à cabeça |
| `research/liquid-and-audio.md` §4 | parâmetros com smoothing, crossfade equal-power, transições no próximo compasso (`ceil(now/bar)*bar`) | `nextBar`, `transition`, rampas de 0,3–2 s |
| `REFERENCE_GUIDE.md` §4.4 | estados, camadas verticais, eventos aleatórios, silêncio, jumpscare localizado + hit musical + contraste + cooldown + intensidade | implementação completa |

## 12. Verificação

```bash
node --test tests/horror-director.test.mjs
node --test tests/occlusion.test.mjs
node --test tests/interaction-audio-bus.test.mjs
```

Coberto por teste puro: quantização no compasso, progressão de tensão, transição, silêncio,
cooldown de evento, filtro por sala/fase, tell antes do susto, cooldown de 26 s, recuperação de
18 s, escala por intensidade e modo acessível.

Só headset confirma: conforto do jumpscare, nível de 6 dB da porta, densidade percebida dos
eventos ambientais e se a trilha “respira” sem loop audível (AT-19, AT-20, AT-21).

## 13. Amostras gravadas no horror

O diretor continua decidindo estados, tensão, silêncio, cooldown e direção. A
partir desta entrega, os acentos e as camadas de horror tentam primeiro os bancos
gravados:

| Uso | Banco | Fallback |
| --- | --- | --- |
| Stinger musical | `horror.stinger` (3–4 variações) | `synth:horror-stinger` |
| Jumpscare localizado | `horror.jumpscare` (3–4 variações) | stinger procedural + ruído |
| Tell antes do susto | `horror.tell` (drone curto) | sub-baixo + respiração procedural |
| Drone de tensão | `horror.drone` (loop) | osciladores 48/48,9 Hz |
| Creak atrás / teto | `horror.creak` | serra + ruído procedural |
| Batida no armário | `horror.knock` | três tons abafados |
| Passo no corredor | `horror.step` | baque + ruído |
| Arrasto sob a cama | `continuous.scrape.cloth` | ruído + sub |
| Sussurro do monstro | `horror.whisper` | `todo`/synth existente |

O drone gravado substitui os osciladores assim que o buffer decodifica; até lá o
score vertical usa os osciladores. Stingers/jumpscares usam o panner HRTF e o
ganho de contraste já calculados pelo diretor. Créditos e loudness:
[`SOUND_LIBRARY.md`](SOUND_LIBRARY.md).
