# Matriz de áudio material e sons contínuos (Agente C)

Este documento descreve a camada de áudio físico entregue pelo Agente C. Ela **não cria um
segundo sistema de áudio**: continua lendo `content/shared/audio-design.json` e o runtime
`src/audio-design.mjs`. O que muda é que o cue deixa de ser escolhido só por objeto/evento e
passa a ser resolvido por **material × material**, **energia do impacto**, **massa/tamanho do
objeto** e **conteúdo interno**, com fallback para o banco do material.

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `content/shared/audio-design.json` | fontes de verdade: `materials.*.hit/break/scrape`, `objects.*` por objeto, `physicsAudio.*` |
| `src/interaction/physics-audio.mjs` | matriz 8×8, modificadores acústicos, energia, camadas soft/medium/hard, cooldown, agrupamento de contato, limite de vozes, scatterer |
| `src/interaction/continuous-audio.mjs` | mapeamentos puros (scrape, rolling, hinge, slider, knob, lid, cloth, liquid) + mixer start/modulate/stop |
| `src/interaction/interaction-audio-bus.mjs` | assinatura no barramento do Agente A e normalização dos eventos |
| `src/interaction/audio-runtime.mjs` | grafo Web Audio: osciladores/ruído, HRTF, filtros, convolver por sala, `setTargetAtTime` |
| `src/interaction/audio-wiring.mjs` | instalador único para o `main.js` |
| `tests/physics-audio.test.mjs`, `tests/continuous-audio.test.mjs`, `tests/interaction-audio-bus.test.mjs` | testes puros |

## 1. Matriz de interação

A matriz fica em `physicsAudio.matrix`, na ordem
`ceramic, glass, wood, metal, plastic, paper, cloth, tile`. Cada célula aponta para um
`physicsAudio.characters.<id>` com:

```json
{ "bodyHz": 420, "brightness": 1.4, "decay": 1.8, "gain": 1.0, "noise": 0.08 }
```

- `bodyHz` — frequência do corpo ressonante (madeira oca, vidro fino, metal…).
- `brightness` — abertura do filtro/transiente.
- `decay` — comprimento da cauda.
- `gain` — compensação de loudness do par.
- `noise` — quantidade de ruído vs. tom.

A matriz é **simétrica**: `glass×wood` e `wood×glass` devolvem o mesmo personagem. Isso evita
que a ordem dos corpos no solver mude o som. Se o par não existir, o resolvedor usa a linha do
material do objeto e, em último caso, `dull-tap` com `fallback: true`.

### Seleção por objeto

A ordem de resolução do cue é:

1. `physicsAudio.objects.<id>.sounds.<layer>` (conjunto de sons do objeto);
2. `objects.<id>.hit` no catálogo principal (conjunto por objeto do Alyx);
3. `MaterialProfile.impactSoundBank` (ex.: `materials.wood.hit`);
4. `defaults.hit`.

Isso é exatamente o “per-object sound sets with material fallback” do comentário
`a3_02_physics_sounds`. Objetos com poucos sons próprios continuam usando o banco do material;
novos objetos só precisam de uma entrada em `physicsAudio.objects` se tiverem tamanho, massa,
conteúdo ou ressonância diferentes do material genérico.

### Energia, camadas e intensidade

`impactEnergy({ normalSpeed, impulse, massA, massB })` usa:

```
m_eff = (mA * mB) / (mA + mB)        // corpo estático => massa do corpo móvel
E = 0.5 * m_eff * v_n^2              // quando não há impulso
E = impulse^2 / (2 * m_eff)          // quando o solver já devolveu impulso
```

O impulso é preferido porque já contém a resposta do contato. A posição normalizada
`energyPosition` usa escala logarítmica entre `softEnergyJ` e `hardEnergyJ`, corrigida por
`hardness` e `brittleness` do material. As camadas usam crossfade de potência constante:

```
t <= .5: soft = cos(t*π/2), medium = sin(t*π/2)
t >  .5: soft = 0,           medium = cos(u*π/2), hard = sin(u*π/2)
```

O pedido resolvido devolve `layers`, `gain`, `detune` (±38 cents por padrão), `filter`
(lowpass + Q), `variant`, `cue` e `breakStyle`. O runtime aplica todos; nada é decidido no
grafo Web Audio.

### Anti-spam

- **Limiar mínimo** (`minEnergyJ`) e **repouso** (`restingSpeedMps`): objetos apoiados não
  geram loop de impactos.
- **Agrupamento de contato** (`groupingMs`): o mesmo par de corpos em 260 ms vira um evento
  só; o segundo só passa se for pelo menos 18% mais forte.
- **Cooldown por corpo** (`cooldownMs`): repetição do mesmo corpo na mesma camada é descartada;
  uma camada mais forte ainda passa.
- **Limite de vozes** (`voiceLimit`): se o orçamento encheu, a voz mais fraca é roubada apenas
  se o novo evento for pelo menos 4% mais forte.
- **Scatterer**: escolha ponderada sem repetição imediata (janela 2) + jitter de ±cents e
  ±dB, como o scatterer do FMOD.

### Quebra por material

Cada material tem `physicsAudio.breaks.<material>` com `style`, `layers`, `shards` e `tailS`:
cerâmica (`crush`), vidro (`shatter`), madeira (`splinter`), metal (`buckle`), plástico
(`crack`), papel/tecido (`tear`) e ladrilho (`fracture`). O cue de quebra continua vindo de
`materials.<material>.break`; o `breakStyle` só informa ao runtime quantas camadas/estilhaços
sintetizar. Um objeto só quebra automaticamente se o `DamageProfile` estiver habilitado
(`breakable`); um evento explícito `break` do Agente B sempre é honrado.

## 2. Sons contínuos

Todos os mapeamentos são funções puras de estado físico. O mixer recebe
`modulate(id, kind, params)` e devolve comandos `start`, `modulate` e `stop`, sempre com
`setTargetAtTime` (ataque curto, liberação mais longa) para não clickar.

| Interação | Entrada | Saída principal |
| --- | --- | --- |
| Arrastar objeto | velocidade tangencial, força, material, superfície | ganho, lowpass, bandpass, Q, detune, rate |
| Rolagem | velocidade angular, raio, superfície | ganho, `bumpHz`, rate |
| Dobradiça/porta/armário | ângulo, velocidade angular, limites | `creakHz`, ganho, batente (`endStop`) |
| Gaveta | velocidade, posição, curso | `railHz`, ganho, batente |
| Maçaneta | ângulo, velocidade, detente, latch | `turnHz`, clique de detente, clique de trinco |
| Tampa do notebook | ângulo, velocidade, impulso | rangido + baque de fechamento |
| Roupa | velocidade, deformação, massa | `rustleHz`, Q, ganho |
| Líquido | slosh/pour/drink/empty, fill, rate, agitação | ganho, frequência, lowpass, Q |

Uma dobradiça lenta produz um rangido sutil; a mesma dobradiça rápida produz rangido mais
alto/agudo e um impacto de batente. O batente é emitido como um impacto curto separado, não
como parte do loop. O mixer tem orçamento de vozes e `update(at)` remove vozes cuja liberação
terminou; não há loop órfão.

## 3. Oclusão, transmissão e reverb

`src/interaction/occlusion.mjs` separa o que o Steam Audio separa:

1. **ganho** (distância/oclusão);
2. **resposta de frequência** (ar, transmissão pelo material);
3. **estado da porta** (0 fechada … 1 aberta);
4. **reverb por sala** (RT60 e IR gerado).

Porta fechada: −14 dB e lowpass de 700 Hz; parede sem porta: −20 dB e 500 Hz. A transição
usa ataque de 0,1 s e liberação de 0,3 s (research `liquid-and-audio.md`, derivado do guia do
Steam Audio). O runtime usa um `PannerNode` HRTF por voz, um filtro lowpass + ganho de oclusão
por voz e um `ConvolverNode` por sala com IR de ruído decaído exponencialmente. A troca de
sala faz crossfade de potência constante entre os leitos de reverb.

## 4. Referências adotadas

| Referência | Técnica adotada | Tradução para o projeto |
| --- | --- | --- |
| `references/steam-audio/core/src/core/direct_effect.cpp` | `calculateGainAndEQ` separa atenuação de distância, absorção do ar, oclusão e transmissão por banda; normaliza o EQ para não atenuar duas vezes | `occlusion.mjs` devolve `gain` e `lowpassHz` separados; `audio-runtime.mjs` aplica os dois em série |
| `references/steam-audio/core/src/core/api_direct_effect.*` | parâmetros de efeito direto por fonte, não por cena | cada voz tem seu próprio filtro/ganho de oclusão |
| `references/steam-audio/core/src/core/hrtf.cpp` / `api_hrtf.*` | HRTF para localização binaural | `PannerNode` com `panningModel = 'HRTF'` |
| `references/godot-xr-tools/addons/godot-xr-tools/audio/pickable_audio.gd` | sons separados de grab/drop/hit; volume por velocidade | gestos e impactos usam bancos por material/objeto e ganho por velocidade |
| `references/godot-xr-tools/addons/godot-xr-tools/audio/pickable_audio_type.gd` | recurso por tipo com `grab_sound`, `drop_sound`, `hit_sound` | `physicsAudio.objects.<id>.sounds` + `objects.<id>` com fallback de material |
| `research/liquid-and-audio.md` §3–4 | oclusão 0,1/0,3 s, ar `20000*exp(-d/40)`, Sabine RT60, IR por zona, parâmetros com smoothing, scatterer sem repetição, crossfade equal-power | `smoothOcclusion`, `airAbsorption`, `reverbSpec`, `createScatterer`, `equalPowerLayers`, `setTargetAtTime` |
| `research/alyx-commentary.md` (`a3_02_physics_sounds`, `a3_07_sounds`) | ~2.000 sons para 160+ objetos; velocidade + dureza da superfície; tamanho/peso percebido; camadas de conteúdo | matriz 8×8 + override por objeto + massa/tamanho + `contents` (líquido/itens) |
| `research/alyx-commentary.md` (`a4_01_anim_interactables`) | mecanismos analógicos com feedback audível nos dois sentidos e no fim de curso | `mapHinge`, `mapSlider`, `mapKnob`, `mapLid` + `endStop` |
| `research/alyx-commentary.md` (`a3_02_liquid_bottles`) | agitação/espuma derivadas do movimento; fill altera ressonância | `mapLiquid` (slosh/pour/drink/empty) |
| `REFERENCE_GUIDE.md` §4.1–4.3 | matriz material × material, sons contínuos por estado, oclusão/reverb | implementação acima |

## 5. Como testar

```bash
node --test tests/physics-audio.test.mjs
node --test tests/continuous-audio.test.mjs
node --test tests/occlusion.test.mjs
node --test tests/interaction-audio-bus.test.mjs
```

O que só pode ser validado em headset: teste cego de material (8/10), sensação de peso pelo
som, ausência de fadiga em loops longos, latência percebida do impacto e nível real de
conforto do jumpscare. Ver AT-17, AT-18 e AT-19 em `ACCEPTANCE_TESTS.md`.

## 6. Sons gravados e fallback procedural

A partir desta entrega, impactos, quebras, raspagem/rolagem, tecido, papel,
mecanismos e líquidos usam **amostras gravadas** como voz principal. O resolvedor
puro continua devolvendo material, camada (`soft/medium/hard`), ganho, detune,
filtro e variante; o runtime troca a síntese por um banco de arquivos:

| Família | Banco | Seleção |
| --- | --- | --- |
| Impacto | `impact.<material>.<camada>` | material × camada de energia |
| Quebra | `break.<material>` / `break.electronics` | material do objeto; notebook usa eletrônicos |
| Arrasto | `continuous.scrape.<material>` | textura do objeto |
| Rolagem | `continuous.rolling.<material>` | material do objeto |
| Dobradiça | `continuous.hinge` / `continuous.wardrobe` | ID do mecanismo |
| Gaveta / maçaneta / tampa | `continuous.slider` / `knob` / `lid` | tipo do joint |
| Tecido / líquido | `continuous.cloth` / `continuous.liquid.<tipo>` | mapper contínuo |

Cada banco tem 2–5 variações, escolhidas sem repetição imediata (janela 2). O
runtime soma jitter de ±100 cents e ±2 dB, aplica o filtro/ganho da matriz e usa
o mesmo panner HRTF, oclusão e reverb de sala. As camadas soft/medium/hard
tocadas em crossfade usam no máximo duas vozes de amostra.

O gerador procedural **continua como fallback** quando o banco não existe, o
arquivo falhou ou o buffer ainda não terminou de decodificar. O pré-carregamento
é por cena (`design.preloadSamples('bedroom')` no boot e `venue` ao montar o
date), com concorrência limitada a 4 decodificações assíncronas.

A lista completa classe → arquivos → fonte → licença → loudness está em
[`SOUND_LIBRARY.md`](SOUND_LIBRARY.md). A validação é feita por
`tools/audio/verify-samples.mjs` e `tests/audio-samples.test.mjs`.
