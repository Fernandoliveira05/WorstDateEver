# Biblioteca de sons gravados (Sound Library)

Este documento descreve a biblioteca de **efeitos gravados** que substitui os geradores
procedurais como fonte principal. O catálogo de cues continua em
`content/shared/audio-design.json`; a seção `samples` mapeia bancos → arquivos e
cada arquivo guarda fonte, autor e licença.

## Resumo

- **197 arquivos** OGG Vorbis mono 48 kHz, 64 kbps, **5.35 MB** no total.
- **78 bancos** cobrindo impactos (8 materiais × 3 intensidades), quebras,
  raspagem/rolagem, tecido, papel, mecanismos, líquidos, ambiência e horror.
- Variações: 3 por intensidade de impacto (2–4 permitido), 2–5 por mecanismo/evento.
- Seleção sem repetição imediata (janela 2) e jitter de ±100 cents / ±2 dB.
- Loops com crossfade no ponto de emenda; fallback procedural preservado.

## Como o runtime escolhe

1. **Impactos**: `impact.<material>.<soft|medium|hard>` pela matriz 8×8 e energia.
2. **Quebras**: `break.<material>`; notebook/eletrônicos usam `break.electronics`.
3. **Contínuos**: `continuous.scrape.<material>`, `continuous.rolling.<material>`,
   `continuous.hinge/wardrobe/slider/knob/lid/cloth/liquid.<tipo>`.
4. **Mecanismos e eventos**: campo `sample` na cue (ex.: `mechanism.door-latch`).
5. **Horror**: `horror.stinger/jumpscare/drone/whisper/knock/creak/step/tell`.
6. **Ambiência**: `ambience.bedroom/night/street/wind`.

O runtime tenta a amostra primeiro. Se o banco não existe ou o buffer ainda não
foi decodificado, ele toca o gerador procedural antigo (`synth:physics-impact`,
osciladores contínuos, `synth:horror-stinger`, etc.). O áudio nunca quebra por
falta de arquivo.

## Pré-carregamento por cena

- `installInteractionAudio()` chama `design.preloadSamples("bedroom")` no boot:
  impactos, quebras, contínuos, mecanismos, líquidos, horror, UI e as camas de
  quarto/noite/rua/vento.
- Ao trocar para um venue (`setRoom("bistro"|"sushi"|"bar"|"picnic")`) o mesmo
  instalador chama `preloadSamples("venue")`, sem bloquear o frame.
- `preloadAudioBuffers` limita a concorrência a 4 e usa `decodeAudioData` async.

## Tabela por classe / banco

| Classe / banco | Arquivos | Fonte | Licença | Loudness | Loop / emenda |
| --- | ---: | --- | --- | ---: | --- |
| `ambience.bedroom` | 3 — bedroom-room-tone-01.ogg, bedroom-room-tone-02.ogg, bedroom-room-tone-03.ogg | Freesound | Creative Commons 0 1.0 | -28.0…-26.7 LUFS | loop (xfade 2 s; emenda ≤1.0 dB) |
| `ambience.night` | 3 — night-crickets-01.ogg, night-crickets-02.ogg, night-crickets-03.ogg | Freesound | Creative Commons 0 1.0 | -28.5…-28.1 LUFS | loop (xfade 2 s; emenda ≤1.4 dB) |
| `ambience.street` | 3 — street-traffic-01.ogg, street-traffic-02.ogg, street-traffic-03.ogg | Freesound | Creative Commons 0 1.0 | -28.4…-27.8 LUFS | loop (xfade 2 s; emenda ≤4.2 dB) |
| `ambience.wind` | 3 — wind-leaves-01.ogg, wind-leaves-02.ogg, wind-leaves-03.ogg | Freesound | Creative Commons 0 1.0 | -28.9…-27.4 LUFS | loop (xfade 2 s; emenda ≤4.7 dB) |
| `break.ceramic` | 3 — ceramic-01.ogg, ceramic-02.ogg, ceramic-03.ogg | Freesound | Creative Commons 0 1.0 | -24.5…-17.6 LUFS | one-shot |
| `break.electronics` | 3 — electronics-01.ogg, electronics-02.ogg, electronics-03.ogg | Freesound | Creative Commons 0 1.0 | -18.0…-15.5 LUFS | one-shot |
| `break.glass` | 4 — glass-01.ogg … glass-04.ogg (4) | Freesound | Creative Commons 0 1.0 | -21.7…-12.3 LUFS | one-shot |
| `break.plastic` | 4 — plastic-01.ogg … plastic-04.ogg (4) | Freesound | Creative Commons 0 1.0 | -35.7…-21.8 LUFS | one-shot |
| `continuous.cloth` | 3 — cloth-rustle-01.ogg, cloth-rustle-02.ogg, cloth-rustle-03.ogg | Freesound | Creative Commons 0 1.0 | -31.5…-22.2 LUFS | loop (xfade 0.35 s; emenda ≤9.1 dB) |
| `continuous.hinge` | 3 — door-creak-01.ogg, door-creak-02.ogg, door-creak-03.ogg | Freesound | Creative Commons 0 1.0 | -32.0…-16.4 LUFS | one-shot |
| `continuous.knob` | 3 — door-knob-01.ogg, metal-02.ogg, metal-03.ogg | Freesound | Creative Commons 0 1.0 | -21.1…-21.0 LUFS | one-shot |
| `continuous.lid` | 3 — laptop-click-01.ogg, plastic-01.ogg, plastic-02.ogg | Freesound | Creative Commons 0 1.0 | -27.7…-25.2 LUFS | one-shot |
| `continuous.liquid.drink` | 3 — sip-01.ogg, sip-02.ogg, sip-03.ogg | Freesound | Creative Commons 0 1.0 | -21.8…-17.4 LUFS | one-shot |
| `continuous.liquid.empty` | 2 — sip-03.ogg, slosh-03.ogg | Freesound | Creative Commons 0 1.0 | -21.4…-20.8 LUFS | one-shot |
| `continuous.liquid.pour` | 3 — pour-01.ogg, pour-02.ogg, pour-03.ogg | Freesound | Creative Commons 0 1.0 | -23.8…-20.2 LUFS | one-shot |
| `continuous.liquid.slosh` | 3 — slosh-01.ogg, slosh-02.ogg, slosh-03.ogg | Freesound | Creative Commons 0 1.0 | -31.3…-20.8 LUFS | one-shot |
| `continuous.rolling.ceramic` | 2 — ceramic-01.ogg, ceramic-02.ogg | Freesound | Creative Commons 0 1.0 | -21.0…-20.9 LUFS | loop (xfade 0.35 s; emenda ≤6.1 dB) |
| `continuous.rolling.metal` | 3 — metal-01.ogg, metal-02.ogg, metal-03.ogg | Freesound | Creative Commons 0 1.0 | -25.1…-21.1 LUFS | loop (xfade 0.35 s; emenda ≤10.5 dB) |
| `continuous.rolling.plastic` | 2 — plastic-01.ogg, plastic-02.ogg | Freesound | Creative Commons 0 1.0 | -35.7…-28.5 LUFS | loop (xfade 0.35 s; emenda ≤15.0 dB) |
| `continuous.rolling.wood` | 3 — wood-01.ogg, wood-02.ogg, wood-03.ogg | Freesound | Creative Commons 0 1.0 | -31.3…-21.1 LUFS | loop (xfade 0.35 s; emenda ≤4.5 dB) |
| `continuous.scrape.ceramic` | 3 — ceramic-01.ogg, ceramic-02.ogg, ceramic-03.ogg | Freesound | Creative Commons 0 1.0 | -22.6…-21.1 LUFS | loop (xfade 0.35 s; emenda ≤8.8 dB) |
| `continuous.scrape.cloth` | 3 — cloth-rustle-01.ogg, cloth-rustle-02.ogg, cloth-rustle-03.ogg | Freesound | Creative Commons 0 1.0 | -31.5…-22.2 LUFS | loop (xfade 0.35 s; emenda ≤9.1 dB) |
| `continuous.scrape.metal` | 3 — metal-01.ogg, metal-02.ogg, metal-03.ogg | Freesound | Creative Commons 0 1.0 | -21.1…-21.0 LUFS | loop (xfade 0.35 s; emenda ≤9.0 dB) |
| `continuous.scrape.paper` | 3 — paper-rustle-01.ogg, paper-rustle-02.ogg, paper-rustle-03.ogg | Freesound | Creative Commons 0 1.0 | -32.6…-27.2 LUFS | loop (xfade 0.35 s; emenda ≤6.1 dB) |
| `continuous.scrape.plastic` | 3 — plastic-01.ogg, plastic-02.ogg, plastic-03.ogg | Freesound | Creative Commons 0 1.0 | -27.7…-21.0 LUFS | loop (xfade 0.35 s; emenda ≤3.3 dB) |
| `continuous.scrape.wood` | 3 — wood-01.ogg, wood-02.ogg, wood-03.ogg | Freesound | Creative Commons 0 1.0 | -21.3…-21.1 LUFS | loop (xfade 0.35 s; emenda ≤2.4 dB) |
| `continuous.slider` | 3 — plastic-02.ogg, plastic-03.ogg, wood-03.ogg | Freesound | Creative Commons 0 1.0 | -25.2…-21.0 LUFS | loop (xfade 0.35 s; emenda ≤1.1 dB) |
| `continuous.wardrobe` | 3 — wardrobe-hinge-01.ogg, wardrobe-hinge-02.ogg, wardrobe-hinge-03.ogg | Freesound | Creative Commons 0 1.0 | -20.3…-18.0 LUFS | one-shot |
| `horror.creak` | 3 — creak-01.ogg, creak-02.ogg, creak-03.ogg | Freesound | Creative Commons 0 1.0 | -23.4…-18.5 LUFS | one-shot |
| `horror.drone` | 3 — drone-01.ogg, drone-02.ogg, drone-03.ogg | Freesound | Creative Commons 0 1.0 | -24.9…-19.7 LUFS | loop (xfade 1 s; emenda ≤7.4 dB) |
| `horror.jumpscare` | 4 — jumpscare-01.ogg … jumpscare-04.ogg (4) | Freesound | Creative Commons 0 1.0 | -19.8…-10.3 LUFS | one-shot |
| `horror.knock` | 3 — knock-01.ogg, knock-02.ogg, knock-03.ogg | Freesound | Creative Commons 0 1.0 | -27.0…-24.7 LUFS | one-shot |
| `horror.step` | 5 — step-carpet-01.ogg … step-wood-03.ogg (5) | Kenney — Impact Sounds | CC0 1.0 | -19.4…-18.8 dBFS RMS | one-shot |
| `horror.stinger` | 4 — stinger-01.ogg … stinger-04.ogg (4) | Freesound | Creative Commons 0 1.0 | -21.7…-14.6 LUFS | one-shot |
| `horror.tell` | 2 — drone-02.ogg, drone-03.ogg | Freesound | Creative Commons 0 1.0 | -24.9…-24.8 LUFS | loop (xfade 0.4 s; emenda ≤7.4 dB) |
| `horror.whisper` | 3 — whisper-01.ogg, whisper-02.ogg, whisper-03.ogg | Freesound | Creative Commons 0 1.0 | -25.2…-16.5 LUFS | one-shot |
| `impact.ceramic.hard` | 3 — ceramic-hard-01.ogg, ceramic-hard-02.ogg, ceramic-hard-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -21.6…-20.6 LUFS | one-shot |
| `impact.ceramic.medium` | 3 — ceramic-medium-01.ogg, ceramic-medium-02.ogg, ceramic-medium-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -24.5…-22.4 LUFS | one-shot |
| `impact.ceramic.soft` | 3 — ceramic-soft-01.ogg, ceramic-soft-02.ogg, ceramic-soft-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -22.4…-20.2 LUFS | one-shot |
| `impact.cloth.hard` | 3 — cloth-hard-01.ogg, cloth-hard-02.ogg, cloth-hard-03.ogg | Freesound | Creative Commons 0 1.0 | -31.5…-18.4 LUFS | one-shot |
| `impact.cloth.medium` | 3 — cloth-medium-01.ogg, cloth-medium-02.ogg, cloth-medium-03.ogg | Freesound | Creative Commons 0 1.0 | -30.6…-19.1 LUFS | one-shot |
| `impact.cloth.soft` | 3 — cloth-soft-01.ogg, cloth-soft-02.ogg, cloth-soft-03.ogg | Freesound | Creative Commons 0 1.0 | -22.7…-19.4 LUFS | one-shot |
| `impact.glass.hard` | 3 — glass-hard-01.ogg, glass-hard-02.ogg, glass-hard-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -19.5…-19.5 LUFS | one-shot |
| `impact.glass.medium` | 3 — glass-medium-01.ogg, glass-medium-02.ogg, glass-medium-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -19.0…-18.2 LUFS | one-shot |
| `impact.glass.soft` | 3 — glass-soft-01.ogg, glass-soft-02.ogg, glass-soft-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -18.3…-17.0 dBFS RMS | one-shot |
| `impact.metal.hard` | 3 — metal-hard-01.ogg, metal-hard-02.ogg, metal-hard-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -17.6…-16.9 dBFS RMS | one-shot |
| `impact.metal.medium` | 3 — metal-medium-01.ogg, metal-medium-02.ogg, metal-medium-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -16.9…-16.8 dBFS RMS | one-shot |
| `impact.metal.soft` | 3 — metal-soft-01.ogg, metal-soft-02.ogg, metal-soft-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -20.1…-17.6 dBFS RMS | one-shot |
| `impact.paper.hard` | 3 — paper-hard-01.ogg, paper-hard-02.ogg, paper-hard-03.ogg | Freesound | Creative Commons 0 1.0 | -32.4…-21.1 LUFS | one-shot |
| `impact.paper.medium` | 3 — paper-medium-01.ogg, paper-medium-02.ogg, paper-medium-03.ogg | Freesound | Creative Commons 0 1.0 | -33.4…-23.7 LUFS | one-shot |
| `impact.paper.soft` | 3 — paper-soft-01.ogg, paper-soft-02.ogg, paper-soft-03.ogg | Freesound | Creative Commons 0 1.0 | -33.9…-19.8 LUFS | one-shot |
| `impact.plastic.hard` | 3 — plastic-hard-01.ogg, plastic-hard-02.ogg, plastic-hard-03.ogg | Freesound | Creative Commons 0 1.0 | -25.2…-21.8 LUFS | one-shot |
| `impact.plastic.medium` | 3 — plastic-medium-01.ogg, plastic-medium-02.ogg, plastic-medium-03.ogg | Freesound | Creative Commons 0 1.0 | -28.3…-18.6 LUFS | one-shot |
| `impact.plastic.soft` | 3 — plastic-soft-01.ogg, plastic-soft-02.ogg, plastic-soft-03.ogg | Freesound | Creative Commons 0 1.0 | -22.6…-20.6 LUFS | one-shot |
| `impact.tile.hard` | 3 — tile-hard-01.ogg, tile-hard-02.ogg, tile-hard-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -23.9…-22.3 LUFS | one-shot |
| `impact.tile.medium` | 3 — tile-medium-01.ogg, tile-medium-02.ogg, tile-medium-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -22.7…-21.7 LUFS | one-shot |
| `impact.tile.soft` | 3 — tile-soft-01.ogg, tile-soft-02.ogg, tile-soft-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -24.7…-21.6 LUFS | one-shot |
| `impact.wood.hard` | 3 — wood-hard-01.ogg, wood-hard-02.ogg, wood-hard-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -16.9…-16.8 dBFS RMS | one-shot |
| `impact.wood.medium` | 3 — wood-medium-01.ogg, wood-medium-02.ogg, wood-medium-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -17.0…-16.9 dBFS RMS | one-shot |
| `impact.wood.soft` | 3 — wood-soft-01.ogg, wood-soft-02.ogg, wood-soft-03.ogg | Kenney — Impact Sounds | CC0 1.0 | -16.9…-16.8 dBFS RMS | one-shot |
| `liquid.pour` | 3 — pour-01.ogg, pour-02.ogg, pour-03.ogg | Freesound | Creative Commons 0 1.0 | -23.8…-20.2 LUFS | one-shot |
| `liquid.sip` | 3 — sip-01.ogg, sip-02.ogg, sip-03.ogg | Freesound | Creative Commons 0 1.0 | -21.8…-17.4 LUFS | one-shot |
| `liquid.slosh` | 3 — slosh-01.ogg, slosh-02.ogg, slosh-03.ogg | Freesound | Creative Commons 0 1.0 | -31.3…-20.8 LUFS | one-shot |
| `liquid.swallow` | 2 — swallow-01.ogg, swallow-02.ogg | Freesound | Creative Commons 0 1.0 | -21.9…-17.7 LUFS | one-shot |
| `mechanism.door-close` | 3 — door-close-01.ogg, door-close-02.ogg, door-close-03.ogg | Kenney — RPG Audio | CC0 1.0 | -18.6…-16.7 LUFS | one-shot |
| `mechanism.door-creak` | 3 — door-creak-01.ogg, door-creak-02.ogg, door-creak-03.ogg | Freesound | Creative Commons 0 1.0 | -32.0…-16.4 LUFS | one-shot |
| `mechanism.door-knob` | 3 — door-knob-01.ogg, door-knob-02.ogg, door-knob-03.ogg | Freesound | Creative Commons 0 1.0 | -26.2…-22.1 LUFS | one-shot |
| `mechanism.door-latch` | 3 — door-latch-01.ogg, door-latch-02.ogg, door-latch-03.ogg | Freesound | Creative Commons 0 1.0 | -24.3…-16.9 LUFS | one-shot |
| `mechanism.drawer-close` | 3 — drawer-close-01.ogg, drawer-close-02.ogg, drawer-close-03.ogg | Freesound | Creative Commons 0 1.0 | -32.0…-20.4 LUFS | one-shot |
| `mechanism.drawer-open` | 3 — drawer-open-01.ogg, drawer-open-02.ogg, drawer-open-03.ogg | Freesound | Creative Commons 0 1.0 | -33.0…-21.3 LUFS | one-shot |
| `mechanism.key` | 5 — key-01.ogg … key-05.ogg (5) | Freesound | Creative Commons 0 1.0 | -32.6…-18.9 LUFS | one-shot |
| `mechanism.laptop-click` | 1 — laptop-click-01.ogg | Freesound | Creative Commons 0 1.0 | -26.9…-26.9 dBFS RMS | one-shot |
| `mechanism.laptop-lid-close` | 1 — laptop-lid-close-01.ogg | Freesound | Creative Commons 0 1.0 | -23.1…-23.1 LUFS | one-shot |
| `mechanism.laptop-lid-open` | 2 — laptop-lid-open-01.ogg, laptop-lid-open-02.ogg | Freesound | Creative Commons 0 1.0 | -26.3…-21.9 LUFS | one-shot |
| `mechanism.wardrobe-hinge` | 3 — wardrobe-hinge-01.ogg, wardrobe-hinge-02.ogg, wardrobe-hinge-03.ogg | Freesound | Creative Commons 0 1.0 | -20.3…-18.0 LUFS | one-shot |
| `ui.click` | 3 — click-01.ogg, click-02.ogg, click-03.ogg | Freesound | Creative Commons 0 1.0 | -27.9…-27.9 LUFS | one-shot |
| `ui.heartbeat` | 1 — heartbeat-01.ogg | Freesound | Creative Commons 0 1.0 | -23.9…-23.9 LUFS | loop (xfade 0.4 s; emenda ≤1.5 dB) |
| `ui.tinnitus` | 1 — tinnitus-01.ogg | Freesound | Creative Commons 0 1.0 | -30.0…-30.0 LUFS | loop (xfade 0.4 s; emenda ≤0.1 dB) |

## Emenda dos loops

A emenda é construída por crossfade head/tail; a descontinuidade de amostra é
comparada ao passo típico do sinal. A tabela acima mostra a maior diferença de
RMS em 50 ms; `tools/audio/sample-report.json` traz também 5 ms, delta de
amostra e passo típico por arquivo.

## O que ainda é procedural (fallback documentado)

- Ambiência sem gravação específica: pássaros, cachorro, geladeira, ventilador,
  conversas, cozinha, máquina de café, jukebox. Permanecem `todo`/synth.
- Cues de UI/minigame sem equivalente gravado usam `synth:venue` (alguns agora
  têm `sample` de clique).
- O score vertical de horror usa o drone gravado quando decodificado; até lá
  mantém os osciladores (drone/dissonância) como fallback.
- Voz do date/TTS continua no pipeline de fala, não nesta biblioteca.

## Correções do QA em jogo (2026-12-04)

O QA headless contra o build de produção encontrou falhas que faziam a
biblioteca gravada quase nunca tocar. As correções:

- **Pré-carga:** `preloadSamples` usava `map(sampleFileSource)`, então o índice
  do array virava a base da URL (`/0/impact/...`) e o fallback SPA devolvia HTML.
  Agora a URL é `/assets/audio/sfx/...`; `design.stats` expõe
  `{files, decoded, failed, pending, errors}`. Resultado: **197/197** arquivos
  do quarto decodificados, **0** erros; o primeiro impacto de cada material
  toca amostra, não o sintetizador.
- **Voz contínua:** o banco é recalculado a cada `modulate` e uma troca
  (`slosh → pour → drink`) faz crossfade para uma nova fonte em vez de só
  mudar ganho/rate. `design.pickSample` confirma `continuous.liquid.drink`.
- **Gavetas/armários:** o end-stop recebe a direção do joint (`open`/`close`);
  abrir toca `mechanism.drawer-open`, fechar toca `mechanism.drawer-close`.
- **Rolagem:** `rolling` agora é um evento contínuo do barramento; corpos
  dinâmicos redondos em contato emitem `continuous.rolling.<material>` com
  raio, material e superfície (máx. 3 vozes, ~12 Hz).
- **Arrasto:** contato tangencial de um corpo segurado/empurrado emite o
  contrato `finish: 'scrape'` para `continuous.scrape.<material>`, também
  limitado a 3 vozes.
- **Tecido:** roupas agarradas/arrastadas (armário e peças macias) emitem
  `continuous.cloth`; a tampa do notebook usa `mechanism.laptop-lid-open` no
  batente de abertura e `-close` no de fechamento.
- **Superfície da escrivaninha:** colliders estáticos sem perfil eram todos
  `room-structure` (tile). Móveis soltos (mesa, criado, cama, prateleira)
  agora são `room-furnishing` (wood); casca do quarto continua `tile`.
- **Quebra duplicada:** um objeto toca `break.*` uma vez por janela de 150 ms,
  mesmo quando o impacto automático e o evento de dano chegam juntos.
- **Ambiência:** as camas gravadas do quarto começam junto com o room tone
  (`startAmbience('bedroom')`), a cama `ambience.night` faz crossfade com o
  horário da janela e as camas são paradas durante um date e restauradas na
  volta.

## Verificação

```bash
node tools/audio/verify-samples.mjs
node --test tests/audio-samples.test.mjs
```

O verificador checa existência, licença, crédito no ATTRIBUTION, loop/crossfade,
duração, pico e loudness. Os valores deste documento vêm de `ffprobe`/`ffmpeg`
(EBU R128 e `astats`), não de audição humana.

## Precisa de escuta no Quest 2

- Equilíbrio percebido entre materiais (especialmente cerâmica x vidro x metal).
- Naturalidade da repetição em loops de raspagem/rolagem após 30 s.
- Nível do jumpscare e conforto do tell de 1,4 s.
- Se a ambiência de rua/noite compete com as vozes do date.
- Latência percebida do primeiro impacto após o boot (pré-carga).
