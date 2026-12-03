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

---

## 1. As três camadas narrativas

Cada cue tem `"layer": "diegetic" | "metadiegetic" | "nondiegetic"`. A camada
define **como** o som é tocado (posição, filtro, ducking), não só o volume.

### Diegético (`diegetic`)

Existe no mundo da história. O personagem percebe de onde vem, então o som é
posicionado (pan) e perde volume com a distância.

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

A voz do date/TTS continua **diegética** e não foi roteada para outra camada.

---

## 2. Como trocar ou adicionar um som (3 passos)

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

## 3. Checklist por objeto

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

## 4. Ambiência e música por ambiente

A ambiência é uma **lista de cues** em `ambience[<ambiente>]`. A música fica em
`music[<ambiente>]` e aponta para uma `song` existente do motor procedural
(`VENUE_SONGS`: `picnic`, `sushi`, `bistro`, `bar`).

| Ambiente | Ambiência | Música | Camada da música | Fonte na cena |
| --- | --- | --- | --- | --- |
| Quarto (`bedroom`) | ruído de quarto (synth) + pássaros/cachorro/ventilador (`todo`) | sem música | — | — |
| Corredor (`corridor`) | drone + zumbido da lâmpada (synth) + cidade/sussurro (`todo`) | sem música | — | — |
| Bistrô (`bistro`) | murmurinho, cozinha, café, rua (`todo`) | `bistro` | diegética | rádio no balcão |
| Sushi (`sushi`) | conversa, faca, chef, avenida (`todo`) | `sushi` | diegética | caixa de som do balcão |
| Bar (`bar`) | conversa alta, copos, porta, cozinha (`todo`) | `bar` | diegética | jukebox na parede |
| Piquenique (`picnic`) | pássaros, vento, crianças, trânsito (`todo`) | `picnic` | não diegética | trilha do encontro |
| Café (`cafe`, variante picnic) | pássaros, espresso, mesas, vento (`todo`) | `picnic` | não diegética | trilha do encontro |

A música já entra no bus da camada certa: rádio/jukebox tocam no bus diegético;
trilha sem fonte toca no bus não diegético e abaixa quando o date fala.

---

## 5. Eventos de história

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

## 6. Onde está o código

| Arquivo | Papel |
| --- | --- |
| `content/shared/audio-design.json` | Catálogo único (este documento descreve como editar). |
| `src/audio-design.mjs` | Resolver, três buses, cache de arquivos, presets `synth:`/`todo`. |
| `src/date/prop-audio.js` | Síntese procedural de impacto/queda/quebra por material. |
| `src/food-eating.js` | Síntese procedural de mastigação. |
| `src/date/venue-music.js` | Motor procedural das músicas; agora roteado pelo bus da camada. |
| `src/date/venue.js` | Dispara cues do salão e escolhe a camada da música. |
| `src/main.js` | Resolver do quarto/salão, `makeBedroomSound`, `venueSound`. |
| `tools/audio-design-report.mjs` | Gera o resumo markdown abaixo. |
| `tests/audio-design.test.mjs` | Garante catálogo válido, cobertura dos props e fallback. |

### Regras técnicas rápidas

- O runtime **não aloca nada por frame**: os buses são criados uma vez por
  `AudioContext`; arquivos são buscados/decodificados só na primeira reprodução.
- `todo` é silencioso de propósito e loga uma vez em dev.
- Os volumes atuais foram mantidos iguais aos do código antigo. Trocar o
  `source` é o que muda o áudio.
- Não roteie a voz do date para outra camada: ela continua diegética como antes.

---

## 7. Resumo automático (gerado do JSON)

### Resumo automático do catálogo

Gerado por `node tools/audio-design-report.mjs`.

| Métrica | Valor |
| --- | --- |
| Cues no catálogo | 326 |
| Prontos com síntese procedural (`synth:`) | 95 |
| Prontos com arquivo (`file:`) | 0 |
| Pendentes (`todo`) | 157 |
| Desativados de propósito (`null`, ex.: objeto que não quebra) | 74 |

### Cues por seção

| Seção | Synth | Arquivo | Todo | Null | Total |
| --- | --- | --- | --- | --- | --- |
| Materiais | 23 | 0 | 8 | 1 | 32 |
| Objetos | 18 | 0 | 109 | 73 | 200 |
| Ambiências | 3 | 0 | 25 | 0 | 28 |
| Eventos | 48 | 0 | 13 | 0 | 61 |

### Objetos: quebra / queda / impacto / uso

| Objeto | Material | Quebra | Queda | Impacto | Usos |
| --- | --- | --- | --- | --- | --- |
| PROP-013 | plastic | não quebra | synth | synth | tap: todo, unlock: todo, message: todo |
| picnic_basket | wood | não quebra | synth | synth | open: todo, close: todo, carry: todo |
| picnic_blanket | cloth | não quebra | synth | synth | pull: todo, shake: todo |
| picnic_sandwich | paper | synth | synth | synth | eat: synth, unwrap: todo |
| picnic_kombucha | glass | synth | synth | synth | drink: todo, open: todo |
| picnic-produce | cloth | não quebra | synth | synth | place: todo |
| sushi-platter | ceramic | synth | synth | synth | — |
| sake-flask | ceramic | synth | synth | synth | pour: todo |
| shoyu-dish | ceramic | synth | synth | synth | — |
| sushi-nigiri | ceramic | synth | synth | synth | eat: synth |
| sushi-onigiri | ceramic | synth | synth | synth | eat: synth |
| sushi-ramen | ceramic | synth | synth | synth | slurp: todo |
| sake-cup | ceramic | synth | synth | synth | drink: todo, clink: synth |
| chopsticks | wood | synth | synth | synth | tap: todo, pick: todo |
| cake-slice | ceramic | synth | synth | synth | eat: synth |
| coffee-cup | ceramic | synth | synth | synth | drink: todo, stir: todo |
| bistro-towel | cloth | não quebra | synth | synth | unfold: todo |
| bistro-sauce | plastic | synth | synth | synth | squeeze: todo |
| wine-glass | glass | synth | synth | synth | drink: todo, toast: synth |
| water-glass | glass | synth | synth | synth | drink: todo, sip: todo |
| bar-bottle | glass | synth | synth | synth | pour: todo, open: todo |
| beer-mug | glass | synth | synth | synth | drink: todo, clink: synth |
| petiscos-bowl | ceramic | synth | synth | synth | shake: todo |
| hot-sauce | glass | synth | synth | synth | squeeze: todo |
| bistro-mustard | plastic | synth | synth | synth | squeeze: todo |
| beer-bucket | metal | synth | synth | synth | lift: todo |
| cup | ceramic | synth | synth | synth | — |
| plate | ceramic | synth | synth | synth | — |
| side-plate | ceramic | synth | synth | synth | — |
| side-mug | ceramic | synth | synth | synth | — |
| menu | paper | não quebra | synth | synth | page_turn: synth, open: synth, close: synth |
| door | wood | não quebra | synth | synth | rattle: synth, open: synth, close: synth |
| drawer | wood | não quebra | synth | synth | open: todo, close: todo |
| lamp | metal | não quebra | synth | synth | toggle: synth |
| frog | metal | não quebra | synth | synth | squeak: synth |
| keyboard | plastic | synth | synth | synth | type: todo |
| mirror | glass | não quebra | synth | synth | tap: todo |
| monitor | plastic | synth | synth | synth | toggle: todo |
| curtain | cloth | não quebra | synth | synth | open: todo, close: todo |
| wardrobe | wood | synth | synth | synth | open: todo, close: todo |
| bed | cloth | não quebra | synth | synth | sit: todo |
| park-produce-0 | cloth | não quebra | synth | synth | place: todo |
| park-produce-1 | cloth | não quebra | synth | synth | place: todo |
| park-bottle-0 | glass | synth | synth | synth | pour: todo, open: todo |
| park-bottle-1 | glass | synth | synth | synth | pour: todo, open: todo |
| park-bottle-2 | glass | synth | synth | synth | pour: todo, open: todo |
| park-lantern | paper | synth | synth | synth | light: todo, swing: todo |
| park-mushroom-0 | cloth | não quebra | synth | synth | pick: todo |
| park-mushroom-1 | cloth | não quebra | synth | synth | pick: todo |
| wde_36 | metal | não quebra | synth | synth | rattle: synth, turn: todo |
| wde_37 | cloth | não quebra | synth | synth | punch: todo |
| wde_38 | cloth | não quebra | synth | synth | — |
| wde_39 | cloth | não quebra | synth | synth | — |
| wde_40 | cloth | não quebra | synth | synth | punch: todo |
| wde_41 | cloth | não quebra | synth | synth | — |
| wde_42 | cloth | não quebra | synth | synth | — |
| wde_43 | cloth | não quebra | synth | synth | unfold: todo |
| wde_44 | cloth | não quebra | synth | synth | — |
| wde_45 | cloth | não quebra | synth | synth | — |
| wde_46 | wood | não quebra | synth | synth | open: todo, close: todo |
| wde_47 | cloth | não quebra | synth | synth | pick: todo |
| wde_48 | cloth | não quebra | synth | synth | — |
| wde_49 | cloth | não quebra | synth | synth | — |
| wde_50 | cloth | não quebra | synth | synth | pull: todo |
| wde_51 | plastic | não quebra | synth | synth | tap: todo, unlock: todo, message: todo |
| wde_52 | wood | não quebra | synth | synth | open: todo, close: todo |
| wde_53 | plastic | não quebra | synth | synth | stamp: todo |
| wde_54 | wood | não quebra | synth | synth | open: todo |
| wde_55 | plastic | não quebra | synth | synth | open: todo |
| wde_56 | wood | não quebra | synth | synth | open: todo |
| wde_57 | plastic | não quebra | synth | synth | bounce: todo |
| wde_58 | plastic | não quebra | synth | synth | bounce: todo |
| wde_59 | plastic | não quebra | synth | synth | bounce: todo |
| wde_60 | plastic | não quebra | synth | synth | bounce: todo |
| wde_61 | plastic | não quebra | synth | synth | bounce: todo |
| wde_62 | plastic | não quebra | synth | synth | bounce: todo |
| wde_63 | plastic | não quebra | synth | synth | bounce: todo |
| wde_64 | plastic | não quebra | synth | synth | bounce: todo |
| wde_65 | plastic | não quebra | synth | synth | bounce: todo |
| wde_66 | plastic | não quebra | synth | synth | bounce: todo |
| wde_67 | plastic | não quebra | synth | synth | bounce: todo |
| wde_68 | plastic | não quebra | synth | synth | bounce: todo |
| wde_69 | plastic | não quebra | synth | synth | bounce: todo |
| wde_70 | plastic | não quebra | synth | synth | bounce: todo |
| wde_71 | plastic | não quebra | synth | synth | bounce: todo |
| wde_72 | plastic | não quebra | synth | synth | bounce: todo |
| wde_73 | plastic | não quebra | synth | synth | bounce: todo |
| wde_74 | plastic | não quebra | synth | synth | bounce: todo |
| wde_75 | plastic | não quebra | synth | synth | bounce: todo |
| wde_76 | plastic | não quebra | synth | synth | bounce: todo |
| wde_77 | plastic | não quebra | synth | synth | click: todo |
| wde_78 | ceramic | synth | synth | synth | drink: todo, place: todo |
| wde_106 | ceramic | synth | synth | synth | place: todo |
| wde_128 | plastic | não quebra | synth | synth | squeak: todo |
| wde_129 | cloth | não quebra | synth | synth | — |
| wde_130 | cloth | não quebra | synth | synth | — |
| wde_131 | paper | não quebra | synth | synth | open: todo, page: todo |
| wde_132 | plastic | synth | synth | synth | type: todo |
| wde_133 | metal | não quebra | synth | synth | jingle: todo |
| wde_134 | wood | não quebra | synth | synth | write: todo |
| wde_135 | paper | não quebra | synth | synth | open: todo |
| wde_136 | paper | não quebra | synth | synth | open: todo |
| wde_137 | glass | synth | synth | synth | open: todo |
| wde_138 | glass | synth | synth | synth | open: todo |
| wde_139 | wood | não quebra | synth | synth | open: todo |
| wde_140 | cloth | não quebra | synth | synth | unfold: todo |
| wde_141 | cloth | não quebra | synth | synth | — |
| wde_142 | cloth | não quebra | synth | synth | — |
| wde_143 | cloth | não quebra | synth | synth | zip: todo |
| wde_144 | cloth | não quebra | synth | synth | — |
| wde_145 | cloth | não quebra | synth | synth | — |
| wde_146 | cloth | não quebra | synth | synth | shake: todo |
| wde_147 | cloth | não quebra | synth | synth | — |
| wde_148 | cloth | não quebra | synth | synth | — |
| wde_149 | wood | não quebra | synth | synth | open: todo |
| wde_150 | metal | não quebra | synth | synth | squeak: synth |

### Ambiência por ambiente

| Ambiente | Cues | Prontos | Pendentes |
| --- | --- | --- | --- |
| bedroom | 4 | 1 | 3 |
| corridor | 4 | 2 | 2 |
| bistro | 4 | 0 | 4 |
| sushi | 4 | 0 | 4 |
| bar | 4 | 0 | 4 |
| picnic | 4 | 0 | 4 |
| cafe | 4 | 0 | 4 |

### Música por ambiente

| Ambiente | Camada | Fonte na cena | Song |
| --- | --- | --- | --- |
| bistro | diegetic | rádio pequeno no balcão do bistrô | bistro |
| sushi | diegetic | caixa de som pendurada no balcão | sushi |
| bar | diegetic | jukebox encostado na parede | bar |
| picnic | nondiegetic | trilha do encontro (sem fonte na cena) | picnic |
| cafe | nondiegetic | trilha do encontro (sem fonte na cena) | picnic |

### Eventos de história

| Evento | Camada | Status | Notas |
| --- | --- | --- | --- |
| entrance | diegetic | synth | O date entra no salão: sino/chime já existente. |
| step | diegetic | synth | Passo do date: baque grave curto já existente. |
| ambience | diegetic | synth | Pulso de ambiência já existente, a cada 6 s. |
| impact | diegetic | synth | Impacto em personagem: baque procedural existente. |
| prop_impact | diegetic | synth | Objeto bateu numa superfície: voz procedural por material. |
| prop_break | diegetic | synth | Objeto quebrou: voz procedural com estilhaços. |
| eat | diegetic | synth | Mastigação procedural existente. |
| menu_page | diegetic | synth | Página do cardápio virando. |
| interaction_clink | diegetic | synth | Louça/taça se tocando na mesa. |
| interaction_hit | nondiegetic | synth | Acerto de minigame/QTE. |
| interaction_miss | nondiegetic | synth | Erro de minigame. |
| interaction_perfect | nondiegetic | synth | Acerto perfeito. |
| interaction_combo | nondiegetic | synth | Combo de acertos. |
| interaction_start | nondiegetic | synth | Minigame começou. |
| interaction_warning | nondiegetic | synth | Aviso de timing. |
| interaction_countdown | nondiegetic | synth | Contagem regressiva. |
| interaction_drop | nondiegetic | synth | Objeto cai no minigame. |
| interaction_fail | nondiegetic | synth | Falha no minigame. |
| interaction_success | nondiegetic | synth | Sucesso no minigame. |
| interaction_beat | nondiegetic | synth | Batida do ritmo. |
| interaction_pulse | nondiegetic | synth | Pulso do ritmo. |
| interaction_downbeat | nondiegetic | synth | Downbeat do ritmo. |
| interaction_toss | nondiegetic | synth | Arremesso no minigame. |
| interaction_bite | diegetic | synth | Mordida/garfada durante o minigame. |
| qte_start | nondiegetic | synth | QTE começou. |
| qte_end | nondiegetic | synth | QTE terminou. |
| qte_tick | nondiegetic | synth | Contagem do QTE. |
| friend_arrival | diegetic | synth | Amigo chega à mesa. |
| water_spill | diegetic | synth | Copo derrama: água e pânico na mesa. |
| wrong_order | diegetic | synth | Garçom traz o pedido errado. |
| loud_guest | diegetic | synth | Cliente fala alto na mesa ao lado. |
| bathroom_mishap | diegetic | synth | Porta do banheiro emperra. |
| dropped_menu | diegetic | synth | Cardápio cai no chão. |
| awkward_friend | diegetic | synth | Visita inesperada chega. |
| waiter_arrives | diegetic | todo | Garçom se aproxima: passos e talheres na bandeja; ainda sem som dedicado. |
| water_spill_after | diegetic | todo | Água escorrendo da mesa para o chão depois do acidente. |
| basket_open | diegetic | todo | Tampa do cesto de piquenique abrindo: vime e tecido. |
| basket_close | diegetic | todo | Tampa do cesto de piquenique fechando: encaixe de vime. |
| door_latch | diegetic | synth | Trinco da porta abrindo: som procedural existente. |
| door_locked | diegetic | synth | Porta trancada balançando: som procedural existente. |
| door_knob | diegetic | synth | Maçaneta/batente da porta: clique procedural. |
| frog_call | diegetic | synth | Sapo coaxando no quarto. |
| teleport | nondiegetic | synth | Stinger de teleporte: tom procedural existente. |
| keyboard_break | diegetic | synth | Teclado quebrando: estilhaço procedural. |
| lamp_toggle | diegetic | synth | Interruptor do abajur: clique procedural. |
| fan_toggle | diegetic | synth | Interruptor do ventilador: clique curto procedural. |
| key_jingle | diegetic | synth | Chaves sendo pegas: clique curto; ainda é o tom genérico. |
| shop_dispense | diegetic | synth | Doce caindo na bandeja da máquina. |
| ui_click | nondiegetic | todo | Clique de menu/UI: tick curto e seco. |
| phone_notification | nondiegetic | todo | Notificação do celular: vibração, bipe e brilho. |
| match | nondiegetic | synth | Deu match: acorde ascendente procedural existente. |
| mint | metadiegetic | synth | Onda de hortelã entra na cabeça: tom procedural existente, sem pan. |
| candy_kicks_in | metadiegetic | synth | O doce bate: zumbido/onda na cabeça; usa o tom de hortelã existente como base. |
| monster_glimpse | metadiegetic | todo | Vislumbre do monstro: sussurro seco e batimento que sobe; ainda sem som. |
| monster_sting | metadiegetic | synth | Sting do monstro no corredor: cordas procedurais existentes. |
| night_falls | nondiegetic | todo | A noite cai: sino grave/transição; ainda sem som. |
| date_leaves | diegetic | todo | O date vai embora: cadeira arrastando, passos e porta. |
| heartbeat | metadiegetic | todo | Batimento cardíaco do personagem, acelerando com o nervosismo. |
| tinnitus | metadiegetic | todo | Zumbido no ouvido após o doce/impacto. |
| inner_echo | metadiegetic | todo | Eco interno das falas do date, como pensamento. |
| hint | nondiegetic | todo | Dica do tutorial: sino suave e curto. |
