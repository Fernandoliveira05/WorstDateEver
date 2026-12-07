# Áudio do Worst Date Ever — guia do time

Este documento explica o desenho de som do jogo em português simples. A fonte
de verdade é **um único arquivo**:

- [`content/shared/audio-design.json`](../content/shared/audio-design.json)

Tudo que é som passa por ele: impacto de objeto, quebra, uso, ambiência de cada
ambiente, música, eventos de história e as três camadas narrativas. A ideia é
que qualquer pessoa do time consiga **ver e editar o desenho de som sem mexer
em código**.

> Resumo rápido: hoje quase todo o som é procedural (sintetizado no navegador).
> O catálogo aponta para esses sons existentes com `synth:`. Quando alguém
> gravar/baixar um som melhor, basta soltar o arquivo em `public/assets/audio/`
> e trocar `synth:` por `file:` no JSON. Nada mais precisa mudar.
>
> **Novo:** o áudio é 3D de verdade. Cada cue declara (ou herda por padrão) um
> `spatial`: `object`, `emitter`, `room` ou `head`. Veja a seção 2.

---

## 1. As três camadas narrativas

Cada cue tem `"layer": "diegetic" | "metadiegetic" | "nondiegetic"`. A camada
define **como** o som é tocado (posição, filtro, ducking), não só o volume.

### Diegético (`diegetic`)

Existe no mundo da história. O personagem percebe de onde vem, então o som sai
da posição real da fonte num PannerNode 3D, com distância e direção (HRTF para
objetos próximos). O listener é atualizado todo frame a partir da câmera/headset.

Exemplos do nosso jogo:

- a taça de vinho quebrando na mesa (`wine-glass` → `break`);
- o passo do date chegando (`step`);
- a xícara batendo no prato (`interaction_clink`);
- a jukebox do bar e o rádio do bistrô (`music.bar` / `music.bistro`);
- o sapo de mola coaxando (`frog`).

### Metadiegético (`metadiegetic`)

Existe só dentro da cabeça/percepção do personagem. É **head-locked** (sempre no
centro da cabeça), passa por um filtro/eco de doce e não tem pan.

Exemplos do nosso jogo:

- o zumbido/onda quando a hortelã bate (`candy_kicks_in`, `mint`);
- o sting do monstro no corredor (`monster_sting`);
- o sussurro do monstro quando o doce bate (`monster_glimpse`, ainda `todo`);
- batimento cardíaco, tinnitus e eco interno (`heartbeat`, `tinnitus`,
  `inner_echo`, ainda `todo`).

### Não diegético (`nondiegetic`)

Está fora do mundo da história: UI, trilha sem fonte na cena, stingers e dicas.
É seco, sem pan, e **abaixa sozinho enquanto o date fala** (`duckDuringSpeech`).

Exemplos do nosso jogo:

- cliques e acertos de QTE/minigame (`interaction_*`, `qte_*`);
- o som de “deu match” (`match`);
- a trilha do piquenique/café (`music.picnic` / `music.cafe`, sem rádio na cena);
- teleporte e dicas (`teleport`, `hint`).

A voz do date/TTS continua **diegética** e não foi roteada para outra camada:
ela sai da cabeça dela (PannerNode preso ao osso da cabeça, atualizado todo
frame enquanto fala) e entra no bus diegético.

---

## 2. Modos espaciais: objeto / emissor / sala / cabeça

Todo cue tem um modo espacial. Se o JSON não trouxer `"spatial"`, o runtime
deduz pelo contexto (seção do catálogo + camada + posição enviada na hora):

| `spatial` | O que significa | Exemplos no jogo | Como soa |
| --- | --- | --- | --- |
| `object` | O **objeto afetado** é a fonte. A posição é a do objeto no instante do evento; se o som for sustentado, o panner segue o objeto. | taça quebrando, garrafa batendo na mesa, garfo caindo, comida na boca, maçaneta, toque no celular | PannerNode na posição mundial, HRTF, `refDistance` ~0,6 m |
| `emitter` | Um **ponto fixo da sala**: jukebox, rádio, cozinha, ventilador de teto, geladeira, fonte, pássaros numa árvore, trânsito na janela, murmúrio das mesas. | `music.bar` (jukebox), cozinha do bistrô, lâmpada do corredor | PannerNode fixo no `anchor`/`position`, `equalpower`, alcance maior |
| `room` | **Leito da sala**: tom/reverb que envolve o jogador, sem direção. Tem ganho por ambiente para sumir ao sair da sala. | room tone do quarto, drone do corredor, vento do parque | sem panner; passa por um gain de sala (`setRoomGain`) |
| `head` | **Sempre na cabeça**, igual em qualquer lugar. UI, trilha sem fonte, batimento, zumbido do doce, sussurro interno. | cliques de QTE, match, trilha do piquenique, `heartbeat`, `monster_sting` | estéreo seco no bus da camada, sem posição |

### Defaults (quando `spatial` não está no JSON)

| Seção | Regra |
| --- | --- |
| `objects.*`, `materials.*` | sempre `object` |
| `ambience.<ambiente>[]` | `emitter` se o cue tiver `position`/`anchor` (ou `emitters`); senão `room` |
| `music.<ambiente>` | `emitter` se a camada for `diegetic` e houver `position`/`anchor`; senão `head` |
| `events.*` | `diegetic` + posição enviada pelo código → `object`; `diegetic` sem posição → `room`; `metadiegetic`/`nondiegetic` → `head` |

Um `"spatial"` explícito sempre vence o default. Assim todo cue antigo continua
funcionando sem edição.

### Como declarar no JSON

```json
"wine-glass": {
  "name": "Taça de vinho",
  "material": "glass",
  "break": {
    "layer": "diegetic",
    "source": "file:assets/audio/objects/wine-glass-break.ogg",
    "volume": 0.9,
    "spatial": "object",
    "refDistance": 0.6,
    "rolloff": 1.1,
    "maxDistance": 18,
    "notes": "Taça de cristal estourando na mesa."
  }
}
```

Emissor com âncora de cena (o importador só precisa nomear o nó):

```json
"bar": [
  {
    "layer": "diegetic",
    "source": "file:assets/audio/ambience/bar-jukebox-hum.ogg",
    "volume": 0.35,
    "spatial": "emitter",
    "anchor": "jukebox",
    "position": [4.55, 1.0, -4.75],
    "refDistance": 1.4,
    "maxDistance": 30,
    "notes": "Zumbido da jukebox entre músicas."
  }
]
```

Vários emissores dentro de um mesmo cue (pássaros em três árvores, dois
ventiladores de teto):

```json
{
  "layer": "diegetic",
  "source": "todo",
  "volume": 0,
  "spatial": "emitter",
  "notes": "Pássaros no parque, em três árvores.",
  "emitters": [
    { "position": [-7, 3.2, -5] },
    { "position": [6, 2.8, -9] },
    { "anchor": "Ventilador_1_Pas" }
  ]
}
```

O código do salão resolve `anchor` para a posição mundial do nó; se o nó não
existir, usa `position`. `emitters[].cue` é opcional: sem ele o cue do pai é
usado.

### Distâncias e direcionamento

- `refDistance` (m): distância em que o som ainda está no volume nominal.
  Objetos ~0,5–1 m; emissores de sala ~1,2–2 m; fontes distantes (trânsito) 3–4 m.
- `rolloff` (1/m): quão rápido cai. Objetos ~1,1; emissores ~0,8; 0 desliga a
  atenuação.
- `maxDistance` (m): teto da atenuação (não é corte abrupto).
- `directional` (opcional, só faz sentido em emissor): cone.
  `{ "inner": 90, "outer": 180, "gain": 0.3 }` (graus e ganho fora do cone).
- `loop` / `crossfadeSeconds` (opcional, para ambiência): `true` mantém o loop;
  `crossfadeSeconds: 2` faz um crossfade curto no fim de faixas longas (evita o
  clique do loop e mantém o leito contínuo).

### Regra de ouro para arquivos posicionais

Grave/baixe **mono** para tudo que for `object` ou `emitter`. Se o arquivo for
estéreo, o PannerNode não consegue direcionar e o som “achata”. `room` e `head`
podem ser estéreo.

### Voz do date (TTS)

A voz sai de `src/date/npc-speech.js` como `MediaElementSource -> Analyser ->
PannerNode -> bus diegético`, presa à cabeça do date e atualizada por frame.
O analisador continua medindo o nível antes do panner, então o lip sync não
muda. Se o `AudioContext` estiver suspenso ou o grafo falhar, o elemento de
áudio segue no output nativo (nunca fica mudo).

---

## 3. Como trocar ou adicionar um som (3 passos)

1. **Ache o cue** no JSON. Exemplo: a taça de vinho quebrando.
   ```json
   "wine-glass": { "name": "Taça de vinho", "material": "glass" }
   ```
   Como o objeto não tem `break` próprio, ele herda de
   `materials.glass.break`. Para trocar só a taça, crie um `break` no objeto:
   ```json
   "wine-glass": {
     "name": "Taça de vinho",
     "material": "glass",
     "break": {
       "layer": "diegetic",
       "source": "file:assets/audio/objects/wine-glass-break.ogg",
       "volume": 0.9,
       "pitchJitter": 0.06,
       "notes": "Taça de cristal estourando na mesa de madeira."
     }
   }
   ```
2. **Solte o arquivo** em `public/assets/audio/...` usando o caminho que você
   escreveu depois de `file:`. O caminho do JSON **não** leva `public/`:
   `public/assets/audio/objects/wine-glass-break.ogg` vira
   `file:assets/audio/objects/wine-glass-break.ogg`.
3. **Rode o relatório** para conferir que o cue saiu de `todo`:
   ```bash
   node tools/audio-design-report.mjs
   ```
   Pronto. Não precisa reiniciar código nem editar `main.js`/`venue.js`.

### Convenção de nomes

```
public/assets/audio/
  objects/      wine-glass-break.ogg, picnic-basket-open.ogg, phone-tap.ogg
  surfaces/     glass-on-wood.ogg, ceramic-on-tile.ogg
  ambience/     bistro-crowd.ogg, picnic-birds.ogg, corridor-lamp.ogg
  music/        bistro-radio.ogg, bar-jukebox.ogg
  events/       water-spill.ogg, waiter-arrives.ogg, monster-whisper.ogg
  ui/           match.ogg, menu-click.ogg
```

- Use **kebab-case**, sem espaços nem acentos.
- **Diegético/posicional:** mono, 44.1 kHz, `.ogg` (fallback `.mp3`). Mono é
  importante para o pan funcionar.
- **Música/ambiência estéreo:** estéreo, 44.1 kHz, `.ogg` (ou `.mp3`).
- Evite arquivos enormes: 10–30 s para loops de ambiência; música em loop.
- `volume` é 0..1. `pitchJitter` é 0..1 (variação aleatória de tom por
  reprodução, útil para impactos).

### Formatos aceitos no JSON

| `source` | O que faz |
| --- | --- |
| `synth:<preset>` | Usa um som procedural que já existe. Não muda o áudio atual. |
| `file:assets/audio/...ogg` | Carrega e decodifica o arquivo uma vez, com cache por `AudioContext`. |
| `todo` | **Não toca nada** e escreve um `console.debug` uma vez em dev. É a marca de “ainda falta”. |
| `null` | Desliga o som de propósito (ex.: objeto que não quebra). |

Presets `synth:` atuais: `prop` (impacto/queda/quebra por material), `eat`
(mastigação), `venue` (tom genérico de evento), `bedroom-*` (trilha sonora
específica do quarto/corredor, registrada em `main.js`).

---

## 4. Checklist por objeto

Para **cada objeto interativo**, o catálogo deve responder quatro perguntas:

| Pergunta | Campo | Exemplo |
| --- | --- | --- |
| O que acontece quando **quebra**? | `break` | taça/caneca: vidro/cerâmica estourando |
| O que acontece quando **cai**? | `drop` | baque surdo no carpete, estalo na madeira |
| O que acontece quando **bate numa superfície**? | `hit` + `materials`/`surfaces` | vidro na mesa de madeira × vidro na grama |
| O que acontece quando é **usado**? | `use.{drink,eat,open,tap,...}` | gole, mordida, tampa do cesto, página, toque no celular |

O impacto depende de **material do objeto × material da superfície**. O jogo já
conhece estes materiais de objeto: `ceramic`, `glass`, `wood`, `metal`,
`plastic`, `paper`, `cloth`, `tile`.

Superfícies cadastradas (`surfaces`): `wood` (mesa/piso), `tile` (ladrilho),
`grass` (grama), `cloth` (toalha/tecido), `metal` (bandeja/balde), `carpet`
(carpete), `stone` (calçada). Cada uma tem `damp` (0..1, quanto abafa) e
`lowpass` (corte de brilho em Hz).

### Ordem de fallback (o que o runtime procura primeiro)

1. `objects[<id>][<evento>]` — som específico daquele objeto;
2. `objects[<id>].use[<evento>]` — som de uso daquele objeto;
3. `materials[<material>][<evento>]` — som do material;
4. `defaults[<evento>]` — som genérico;
5. `defaults.default` — último recurso (`todo`).

Assim o time pode cadastrar só o que é diferente. Uma taça nova de vidro herda
tudo de `glass` sem escrever nada além de `{ "material": "glass" }`.

---

## 5. Ambiência e música por ambiente

A ambiência é uma **lista de cues** em `ambience[<ambiente>]`. A música fica em
`music[<ambiente>]` e aponta para uma `song` existente do motor procedural
(`VENUE_SONGS`: `picnic`, `sushi`, `bistro`, `bar`).

Cada ambiente combina um **leito de sala** (`room`) com alguns **emissores**
(`emitter`). O runtime inicia os loops com `startAmbience(venueId)`; cues
`todo` são registrados com posição para o designer só soltar o arquivo depois.

| Ambiente | Leito de sala | Emissores (posição/âncora) | Música | Modo da música |
| --- | --- | --- | --- | --- |
| Quarto (`bedroom`) | AC/room tone (synth) | pássaros e rua na janela (`wde_196`), cachorro, ventilador, geladeira | sem música | — |
| Corredor (`corridor`) | drone do corredor (synth) | zumbido da lâmpada em `[-3.25, 2.2, 5.04]`, cidade no fim | sem música | — |
| Bistrô (`bistro`) | murmúrio de clientes (`ambience.bistro-murmur`) | talheres/louça no `Passa_Pratos`, máquina de café, rua em `Janela_Oeste_2`, ventiladores | `bistro` | `emitter` no rádio `[4.76, 1.15, -3.57]` |
| Sushi (`sushi`) | tom de sala + sopro de conversa (`ambience.sushi-room-tone`) | faca na tábua no `sushi-counter`, koto na `sushi-kitchen`, avenida em `sushi-entry` | `sushi` | `emitter` na caixa `[0, 2.0, -6.6]` |
| Bar (`bar`) | murmúrio de rua + risadas (`ambience.bar-crowd`) | copos/garrafas no `boteco-counter`, pagode/rádio na `jukebox`, rua em `boteco-street` | `bar` | `emitter` na âncora `jukebox` |
| Piquenique (`picnic`) | leito do parque licenciado (`file:` com crossfade) + vento | pássaros em 3 árvores, crianças, trânsito do lado da cidade | `picnic` | `head` (sem fonte na cena) |
| Café (`cafe`, variante picnic) | leito do parque licenciado (`file:` com crossfade) | pássaros, espresso, mesas | `picnic` | `head` (sem fonte na cena) |

A música diegética (rádio/jukebox) é roteada por um panner no ponto da fonte e
segue o listener; a trilha sem fonte (`picnic`/`cafe`) vai para o bus não
diegético, na cabeça, e abaixa quando o date fala. O leito de sala usa
`setRoomGain` para sumir ao sair do ambiente (quarto ↔ corredor).

O bistrô e o sushi usam **faixas licenciadas** (`music.<ambiente>.files`, dois
arquivos alternados), não mais só a síntese procedural. O parque usa o leito
licenciado `park-spring-newlocknew.ogg` em `room`, em loop com crossfade de 2 s.
Créditos e licenças: [`public/assets/audio/ATTRIBUTION.md`](../public/assets/audio/ATTRIBUTION.md).

Os leitos de bar/bistrô/sushi (`ambience.bar-*`, `ambience.bistro-*`,
`ambience.sushi-*`) são **sintetizados proceduralmente** por
[`tools/audio/synthesize-ambience.mjs`](../../tools/audio/synthesize-ambience.mjs)
(CC0, sem gravação externa); ver a seção “Ambiência de salão sintetizada” do
`ATTRIBUTION.md`.

### 5.1 Música dirigida pelo estado do encontro

Além do escurecimento do HorrorAudioDirector (`venueMusic.setFeeling`, tensão),
o motor agora recebe o **estado do encontro** (`interest` / `awkwardness` /
`patience` / `safety`, de `src/date/session-core.mjs`) via
`venueMusic.setRelationship`, mapeado em `relationshipToFeeling`
(`src/date/venue-music.js`):

| Dimensão | Camada | Efeito audível |
| --- | --- | --- |
| `interest` alto | `warmth` | pad suave e cheio, mais brilho (cutoff sobe) |
| `awkwardness` alto | `dissonance` | rub dissonante esparso, nível cai |
| `patience` baixo | `tension` | pulso rítmico fora do tempo |
| `safety` baixo | `drone` | drone grave e inquieto |

As quatro camadas têm ganho contínuo (sem alocação por passo) e sobem/descem
com `setTargetAtTime` (~0,6 s), sem pops. O `main.js` lê
`date.getView().session.relationship` a cada frame e o repassa por
`audio-wiring.update` → `setRelationship`.

---

## 6. Eventos de história

Eventos ficam em `events[<id>]` e são disparados pelo `audioCue(kind, ...)` do
salão. Nomes existentes: `water_spill`, `wrong_order`, `loud_guest`,
`bathroom_mishap`, `dropped_menu`, `awkward_friend`, `friend_arrival`,
`entrance`, `step`, `ambience`, `mint`, `qte_*`, `interaction_*`, `impact`,
`prop_impact`, `prop_break`, `eat`, `menu_page`.

Novos eventos de história previstos: `waiter_arrives`, `candy_kicks_in`,
`monster_glimpse`, `monster_sting`, `night_falls`, `phone_notification`,
`match`, `date_leaves`, `heartbeat`, `tinnitus`, `inner_echo`, `hint`.

Onde cada tipo de evento é chamado:

- salão/data: `src/date/venue.js` → `audioCue(...)` → `announce` →
  `src/main.js` → `venueSound(...)` → `src/audio-design.mjs`;
- quarto/corredor: `src/main.js` → `makeBedroomSound()` + `playDesignEvent(...)`;
- impactos de props: `src/date/venue-impacts.js` → `sound('prop_impact' ...)`;
- comida: `src/food-eating.js` (`playEatSound`);
- música: `src/date/venue-music.js` (`createVenueMusic`).

---

## 7. Onde está o código

| Arquivo | Papel |
| --- | --- |
| `content/shared/audio-design.json` | Catálogo único (este documento descreve como editar). |
| `src/audio-design.mjs` | Resolver, `spatial`/defaults, listener 3D, PannerNode/pool, `startAmbience`, três buses e cache de arquivos. |
| `src/date/prop-audio.js` | Síntese procedural de impacto/queda/quebra por material (mono quando espacial). |
| `src/food-eating.js` | Síntese procedural de mastigação (mono quando espacial). |
| `src/date/venue-music.js` | Motor procedural das músicas; diegética com panner no rádio/jukebox, trilha na cabeça. |
| `src/date/venue.js` | Dispara cues do salão com a posição mundial do objeto; voz do date presa à cabeça. |
| `src/date/npc-speech.js` | TTS: `MediaElementSource -> Analyser -> Panner` com fallback nativo se o contexto falhar. |
| `src/main.js` | Listener por frame, `beginVenueAmbience`, `venueSound`, `makeBedroomSound`. |
| `tools/audio-design-report.mjs` | Gera o resumo markdown abaixo, incluindo o modo espacial. |
| `tests/audio-design.test.mjs` | Catálogo, defaults espaciais, âncoras, orientação do listener, pool e fallback do TTS. |

### Regras técnicas rápidas

- O listener é atualizado **por frame** com a posição e a orientação da câmera
  (desktop) ou do headset (XR). Não há pan “chutado” por offset.
- O runtime **não aloca panners por frame**: há um pool por `AudioContext`
  (máx. 16 vozes curtas; a mais antiga cede o lugar). Sons sustentados
  (música, voz, emissores) ficam fora do pool e nunca são roubados.
- Emissores de sala são resolvidos uma vez no início da ambiência; atualizar a
  posição de um emissor em movimento usa `provider` (sem alocar no loop).
- `todo` é silencioso de propósito e loga uma vez em dev.
- Os volumes atuais foram mantidos iguais aos do código antigo. Trocar o
  `source` é o que muda o áudio.
- Não roteie a voz do date para outra camada: ela continua diegética como antes.

---

## 8. Resumo automático (gerado do JSON)

## Resumo automático do catálogo

Gerado por `node tools/audio-design-report.mjs`.

| Métrica | Valor |
| --- | --- |
| Cues no catálogo | 415 |
| Prontos com síntese procedural (`synth:`) | 118 |
| Prontos com arquivo (`file:`) | 2 |
| Pendentes (`todo`) | 204 |
| Desativados de propósito (`null`, ex.: objeto que não quebra) | 91 |

## Modo espacial por cue

| Modo | Cues | Significado |
| --- | --- | --- |
| objeto | 223 | Panner na posição do objeto que soou, seguindo-o se for sustentado. |
| emissor | 31 | Panner fixo em um ponto/âncora da sala (rádio, cozinha, árvore). |
| sala | 42 | Leito não direcional, com ganho por ambiente. |
| cabeça | 33 | Sempre igual, sem posição (UI, trilha, batimento). |

## Cues por seção

| Seção | Synth | Arquivo | Todo | Null | Total |
| --- | --- | --- | --- | --- | --- |
| Materiais | 23 | 0 | 8 | 1 | 32 |
| Objetos | 41 | 0 | 151 | 90 | 282 |
| Ambiências | 3 | 2 | 30 | 0 | 35 |
| Eventos | 48 | 0 | 13 | 0 | 61 |

## Objetos: quebra / queda / impacto / uso

| Objeto | Material | Espacial | Quebra | Queda | Impacto | Usos |
| --- | --- | --- | --- | --- | --- | --- |
| PROP-013 | plastic | object | não quebra | synth | synth | tap: todo, unlock: todo, message: todo |
| picnic_basket | wood | object | não quebra | synth | synth | open: todo, close: todo, carry: todo |
| picnic_blanket | cloth | object | não quebra | synth | synth | pull: todo, shake: todo |
| picnic_sandwich | paper | object | synth | synth | synth | eat: synth, unwrap: todo |
| picnic_kombucha | glass | object | synth | synth | synth | drink: todo, open: todo |
| picnic-produce | cloth | object | não quebra | synth | synth | place: todo |
| sushi-platter | ceramic | object | synth | synth | synth | — |
| sake-flask | ceramic | object | synth | synth | synth | pour: todo |
| shoyu-dish | ceramic | object | synth | synth | synth | — |
| sushi-nigiri | ceramic | object | synth | synth | synth | eat: synth |
| sushi-onigiri | ceramic | object | synth | synth | synth | eat: synth |
| sushi-ramen | ceramic | object | synth | synth | synth | slurp: todo |
| sake-cup | ceramic | object | synth | synth | synth | drink: todo, clink: synth |
| chopsticks | wood | object | synth | synth | synth | tap: todo, pick: todo |
| cake-slice | ceramic | object | synth | synth | synth | eat: synth |
| coffee-cup | ceramic | object | synth | synth | synth | drink: todo, stir: todo |
| bistro-towel | cloth | object | não quebra | synth | synth | unfold: todo |
| bistro-sauce | plastic | object | synth | synth | synth | squeeze: todo |
| wine-glass | glass | object | synth | synth | synth | drink: todo, toast: synth |
| water-glass | glass | object | synth | synth | synth | drink: todo, sip: todo |
| bar-bottle | glass | object | synth | synth | synth | pour: todo, open: todo |
| beer-mug | glass | object | synth | synth | synth | drink: todo, clink: synth |
| petiscos-bowl | ceramic | object | synth | synth | synth | shake: todo |
| hot-sauce | glass | object | synth | synth | synth | squeeze: todo |
| bistro-mustard | plastic | object | synth | synth | synth | squeeze: todo |
| beer-bucket | metal | object | synth | synth | synth | lift: todo |
| cup | ceramic | object | synth | synth | synth | — |
| plate | ceramic | object | synth | synth | synth | — |
| side-plate | ceramic | object | synth | synth | synth | — |
| side-mug | ceramic | object | synth | synth | synth | — |
| menu | paper | object | não quebra | synth | synth | page_turn: synth, open: synth, close: synth |
| door | wood | object | não quebra | synth | synth | rattle: synth, open: synth, close: synth |
| drawer | wood | object | não quebra | synth | synth | open: todo, close: todo |
| lamp | metal | object | não quebra | synth | synth | toggle: synth |
| frog | metal | object | não quebra | synth | synth | squeak: synth |
| keyboard | plastic | object | synth | synth | synth | type: todo |
| mirror | glass | object | não quebra | synth | synth | tap: todo |
| monitor | plastic | object | synth | synth | synth | toggle: todo |
| curtain | cloth | object | não quebra | synth | synth | open: todo, close: todo |
| wardrobe | wood | object | synth | synth | synth | open: todo, close: todo |
| bed | cloth | object | não quebra | synth | synth | sit: todo |
| park-produce-0 | cloth | object | não quebra | synth | synth | place: todo |
| park-produce-1 | cloth | object | não quebra | synth | synth | place: todo |
| park-bottle-0 | glass | object | synth | synth | synth | pour: todo, open: todo |
| park-bottle-1 | glass | object | synth | synth | synth | pour: todo, open: todo |
| park-bottle-2 | glass | object | synth | synth | synth | pour: todo, open: todo |
| park-lantern | paper | object | synth | synth | synth | light: todo, swing: todo |
| park-mushroom-0 | cloth | object | não quebra | synth | synth | pick: todo |
| park-mushroom-1 | cloth | object | não quebra | synth | synth | pick: todo |
| wde_36 | metal | object | não quebra | synth | synth | rattle: synth, turn: todo |
| wde_37 | cloth | object | não quebra | synth | synth | punch: todo |
| wde_38 | cloth | object | não quebra | synth | synth | — |
| wde_39 | cloth | object | não quebra | synth | synth | — |
| wde_40 | cloth | object | não quebra | synth | synth | punch: todo |
| wde_41 | cloth | object | não quebra | synth | synth | — |
| wde_42 | cloth | object | não quebra | synth | synth | — |
| wde_43 | cloth | object | não quebra | synth | synth | unfold: todo |
| wde_44 | cloth | object | não quebra | synth | synth | — |
| wde_45 | cloth | object | não quebra | synth | synth | — |
| wde_46 | wood | object | não quebra | synth | synth | open: todo, close: todo |
| wde_47 | cloth | object | não quebra | synth | synth | pick: todo |
| wde_48 | cloth | object | não quebra | synth | synth | — |
| wde_49 | cloth | object | não quebra | synth | synth | — |
| wde_50 | cloth | object | não quebra | synth | synth | pull: todo |
| wde_51 | plastic | object | não quebra | synth | synth | tap: todo, unlock: todo, message: todo |
| wde_52 | wood | object | não quebra | synth | synth | open: todo, close: todo |
| wde_53 | plastic | object | não quebra | synth | synth | stamp: todo |
| wde_54 | wood | object | não quebra | synth | synth | open: todo |
| wde_55 | plastic | object | não quebra | synth | synth | open: todo |
| wde_56 | wood | object | não quebra | synth | synth | open: todo |
| wde_57 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_58 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_59 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_60 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_61 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_62 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_63 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_64 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_65 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_66 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_67 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_68 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_69 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_70 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_71 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_72 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_73 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_74 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_75 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_76 | plastic | object | não quebra | synth | synth | bounce: todo |
| wde_77 | plastic | object | não quebra | synth | synth | click: todo |
| wde_78 | ceramic | object | synth | synth | synth | drink: todo, place: todo |
| wde_106 | ceramic | object | synth | synth | synth | place: todo |
| wde_128 | plastic | object | não quebra | synth | synth | squeak: todo |
| wde_129 | cloth | object | não quebra | synth | synth | — |
| wde_130 | cloth | object | não quebra | synth | synth | — |
| wde_131 | paper | object | não quebra | synth | synth | open: todo, page: todo |
| wde_132 | plastic | object | synth | synth | synth | type: todo |
| wde_133 | metal | object | não quebra | synth | synth | jingle: todo |
| wde_134 | wood | object | não quebra | synth | synth | write: todo |
| wde_135 | paper | object | não quebra | synth | synth | open: todo |
| wde_136 | paper | object | não quebra | synth | synth | open: todo |
| wde_137 | glass | object | synth | synth | synth | open: todo |
| wde_138 | glass | object | synth | synth | synth | open: todo |
| wde_139 | wood | object | não quebra | synth | synth | open: todo |
| wde_140 | cloth | object | não quebra | synth | synth | unfold: todo |
| wde_141 | cloth | object | não quebra | synth | synth | — |
| wde_142 | cloth | object | não quebra | synth | synth | — |
| wde_143 | cloth | object | não quebra | synth | synth | zip: todo |
| wde_144 | cloth | object | não quebra | synth | synth | — |
| wde_145 | cloth | object | não quebra | synth | synth | — |
| wde_146 | cloth | object | não quebra | synth | synth | shake: todo |
| wde_147 | cloth | object | não quebra | synth | synth | — |
| wde_148 | cloth | object | não quebra | synth | synth | — |
| wde_149 | wood | object | não quebra | synth | synth | open: todo |
| wde_150 | metal | object | não quebra | synth | synth | squeak: synth |
| park-strawberry | cloth | object | não quebra | synth | synth | eat: synth |
| park-banana | cloth | object | não quebra | synth | synth | eat: synth |
| park-grapes | cloth | object | não quebra | synth | synth | eat: synth |
| park-orange | cloth | object | não quebra | synth | synth | eat: synth, peel: todo |
| park-mango | cloth | object | não quebra | synth | synth | eat: synth |
| park-papaya | cloth | object | não quebra | synth | synth | eat: synth |
| park-bread | cloth | object | não quebra | synth | synth | eat: synth |
| park-cup | glass | object | synth | synth | synth | drink: todo, clink: synth |
| park-plate | ceramic | object | synth | synth | synth | place: todo |
| park-board | wood | object | não quebra | synth | synth | place: todo |
| park-crate | wood | object | não quebra | synth | synth | open: todo |
| park-napkins | paper | object | não quebra | synth | synth | pull: todo |
| park-bowl | wood | object | não quebra | synth | synth | place: todo |
| park-book | paper | object | não quebra | synth | synth | read: todo, page_turn: todo |
| cantina-bread-basket | wood | object | não quebra | synth | synth | place: todo |
| cantina-lemonade-jug | glass | object | synth | synth | synth | pour: todo |
| cantina-lemonade-glass-1 | glass | object | synth | synth | synth | drink: todo, toast: synth |
| cantina-lemonade-glass-2 | glass | object | synth | synth | synth | drink: todo, toast: synth |
| cantina-salt | glass | object | não quebra | synth | synth | shake: todo |
| cantina-pepper | glass | object | não quebra | synth | synth | shake: todo |
| cantina-cheese-shaker | glass | object | não quebra | synth | synth | shake: todo |
| cantina-flower-vase | ceramic | object | synth | synth | synth | place: todo |
| cantina-spaghetti | ceramic | object | synth | synth | synth | eat: synth, scrape: todo |
| cantina-lasagna | ceramic | object | synth | synth | synth | eat: synth |
| cantina-napkin-1 | cloth | object | não quebra | synth | synth | unfold: todo |
| cantina-napkin-2 | cloth | object | não quebra | synth | synth | unfold: todo |
| cantina-fork-1 | metal | object | não quebra | synth | synth | tap: todo, pick: todo |
| cantina-fork-2 | metal | object | não quebra | synth | synth | tap: todo, pick: todo |
| cantina-knife-1 | metal | object | não quebra | synth | synth | tap: todo, pick: todo |
| cantina-knife-2 | metal | object | não quebra | synth | synth | tap: todo, pick: todo |
| cantina-spoon-1 | metal | object | não quebra | synth | synth | tap: todo, pick: todo |
| cantina-spoon-2 | metal | object | não quebra | synth | synth | tap: todo, pick: todo |
| cantina-caprese | ceramic | object | synth | synth | synth | eat: synth |
| cantina-gnocchi | ceramic | object | synth | synth | synth | eat: synth |
| cantina-neighbour-wine-bottle | glass | object | synth | synth | synth | pour: todo, open: todo |
| cantina-neighbour-wine-glass-1 | glass | object | synth | synth | synth | drink: todo, toast: synth |
| cantina-neighbour-wine-glass-2 | glass | object | synth | synth | synth | drink: todo, toast: synth |
| cantina-tiramisu | ceramic | object | synth | synth | synth | eat: synth |
| cantina-bar-glass | glass | object | synth | synth | synth | drink: todo, toast: synth |
| cantina-wine-bottle | glass | object | synth | synth | synth | pour: todo, open: todo |
| cantina-wine-glass | glass | object | synth | synth | synth | drink: todo, toast: synth |
| cantina-pizza-slice | ceramic | object | synth | synth | synth | eat: synth |
| cantina-bread-slice | ceramic | object | synth | synth | synth | eat: synth |
| cantina-olive-oil | glass | object | synth | synth | synth | pour: todo |
| cantina-vinegar | glass | object | synth | synth | synth | pour: todo |
| cantina-bruschetta | ceramic | object | synth | synth | synth | eat: synth |
| cantina-parmegiana | ceramic | object | synth | synth | synth | eat: synth |

## Ambiência por ambiente

| Ambiente | Cues | Prontos | Pendentes | Modos espaciais |
| --- | --- | --- | --- | --- |
| bedroom | 6 | 1 | 5 | room, emitter |
| corridor | 4 | 2 | 2 | room, emitter, head |
| bistro | 5 | 0 | 5 | emitter |
| sushi | 4 | 0 | 4 | emitter |
| bar | 5 | 0 | 5 | emitter |
| picnic | 6 | 1 | 5 | room, emitter |
| cafe | 5 | 1 | 4 | room, emitter |

## Música por ambiente

| Ambiente | Camada | Espacial | Fonte na cena | Song |
| --- | --- | --- | --- | --- |
| bistro | diegetic | emitter | file:assets/audio/music/bistro-bugumi-todays-diary.ogg | bistro |
| sushi | diegetic | emitter | file:assets/audio/music/sushi-mogomogo-jazz-06.ogg | sushi |
| bar | diegetic | emitter | jukebox encostado na parede | bar |
| picnic | nondiegetic | head | trilha do encontro (sem fonte na cena) | picnic |
| cafe | nondiegetic | head | trilha do encontro (sem fonte na cena) | picnic |

## Eventos de história

| Evento | Camada | Espacial (padrão) | Status | Notas |
| --- | --- | --- | --- | --- |
| entrance | diegetic | room | synth | O date entra no salão: sino/chime já existente. |
| step | diegetic | room | synth | Passo do date: baque grave curto já existente. |
| ambience | diegetic | room | synth | Pulso de ambiência já existente, a cada 6 s. |
| impact | diegetic | room | synth | Impacto em personagem: baque procedural existente. |
| prop_impact | diegetic | room | synth | Objeto bateu numa superfície: voz procedural por material. |
| prop_break | diegetic | room | synth | Objeto quebrou: voz procedural com estilhaços. |
| eat | diegetic | room | synth | Mastigação procedural existente. |
| menu_page | diegetic | room | synth | Página do cardápio virando. |
| interaction_clink | diegetic | room | synth | Louça/taça se tocando na mesa. |
| interaction_hit | nondiegetic | head | synth | Acerto de minigame/QTE. |
| interaction_miss | nondiegetic | head | synth | Erro de minigame. |
| interaction_perfect | nondiegetic | head | synth | Acerto perfeito. |
| interaction_combo | nondiegetic | head | synth | Combo de acertos. |
| interaction_start | nondiegetic | head | synth | Minigame começou. |
| interaction_warning | nondiegetic | head | synth | Aviso de timing. |
| interaction_countdown | nondiegetic | head | synth | Contagem regressiva. |
| interaction_drop | nondiegetic | head | synth | Objeto cai no minigame. |
| interaction_fail | nondiegetic | head | synth | Falha no minigame. |
| interaction_success | nondiegetic | head | synth | Sucesso no minigame. |
| interaction_beat | nondiegetic | head | synth | Batida do ritmo. |
| interaction_pulse | nondiegetic | head | synth | Pulso do ritmo. |
| interaction_downbeat | nondiegetic | head | synth | Downbeat do ritmo. |
| interaction_toss | nondiegetic | head | synth | Arremesso no minigame. |
| interaction_bite | diegetic | room | synth | Mordida/garfada durante o minigame. |
| qte_start | nondiegetic | head | synth | QTE começou. |
| qte_end | nondiegetic | head | synth | QTE terminou. |
| qte_tick | nondiegetic | head | synth | Contagem do QTE. |
| friend_arrival | diegetic | room | synth | Amigo chega à mesa. |
| water_spill | diegetic | room | synth | Copo derrama: água e pânico na mesa. |
| wrong_order | diegetic | room | synth | Garçom traz o pedido errado. |
| loud_guest | diegetic | room | synth | Cliente fala alto na mesa ao lado. |
| bathroom_mishap | diegetic | room | synth | Porta do banheiro emperra. |
| dropped_menu | diegetic | room | synth | Cardápio cai no chão. |
| awkward_friend | diegetic | room | synth | Visita inesperada chega. |
| waiter_arrives | diegetic | room | todo | Garçom se aproxima: passos e talheres na bandeja; ainda sem som dedicado. |
| water_spill_after | diegetic | room | todo | Água escorrendo da mesa para o chão depois do acidente. |
| basket_open | diegetic | room | todo | Tampa do cesto de piquenique abrindo: vime e tecido. |
| basket_close | diegetic | room | todo | Tampa do cesto de piquenique fechando: encaixe de vime. |
| door_latch | diegetic | room | synth | Trinco da porta abrindo: som procedural existente. |
| door_locked | diegetic | room | synth | Porta trancada balançando: som procedural existente. |
| door_knob | diegetic | room | synth | Maçaneta/batente da porta: clique procedural. |
| frog_call | diegetic | room | synth | Sapo coaxando no quarto. |
| teleport | nondiegetic | head | synth | Stinger de teleporte: tom procedural existente. |
| keyboard_break | diegetic | room | synth | Teclado quebrando: estilhaço procedural. |
| lamp_toggle | diegetic | room | synth | Interruptor do abajur: clique procedural. |
| fan_toggle | diegetic | room | synth | Interruptor do ventilador: clique curto procedural. |
| key_jingle | diegetic | room | synth | Chaves sendo pegas: clique curto; ainda é o tom genérico. |
| shop_dispense | diegetic | room | synth | Doce caindo na bandeja da máquina. |
| ui_click | nondiegetic | head | todo | Clique de menu/UI: tick curto e seco. |
| phone_notification | nondiegetic | head | todo | Notificação do celular: vibração, bipe e brilho. |
| match | nondiegetic | head | synth | Deu match: acorde ascendente procedural existente. |
| mint | metadiegetic | head | synth | Onda de hortelã entra na cabeça: tom procedural existente, sem pan. |
| candy_kicks_in | metadiegetic | head | synth | O doce bate: zumbido/onda na cabeça; usa o tom de hortelã existente como base. |
| monster_glimpse | metadiegetic | head | todo | Vislumbre do monstro: sussurro seco e batimento que sobe; ainda sem som. |
| monster_sting | metadiegetic | head | synth | Sting do monstro no corredor: cordas procedurais existentes. |
| night_falls | nondiegetic | head | todo | A noite cai: sino grave/transição; ainda sem som. |
| date_leaves | diegetic | room | todo | O date vai embora: cadeira arrastando, passos e porta. |
| heartbeat | metadiegetic | head | todo | Batimento cardíaco do personagem, acelerando com o nervosismo. |
| tinnitus | metadiegetic | head | todo | Zumbido no ouvido após o doce/impacto. |
| inner_echo | metadiegetic | head | todo | Eco interno das falas do date, como pensamento. |
| hint | nondiegetic | head | todo | Dica do tutorial: sino suave e curto. |
