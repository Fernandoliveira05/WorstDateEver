# Progress log

Each agent appends a section here.

## Fase 1 — Fundação de dados, auditoria e plano (2026-12-04)

**Objetivo:** cumprir a Fase 1 do `BRIEF.md` sem alterar o runtime de física, mecanismos,
líquidos ou áudio. A entrega é a camada compartilhada que os Agentes A, B e C vão consumir.

### O que foi feito

- Auditoria do quarto, corredor, venue, cantina e parque, com referências de arquivo e
  função, mapa de lacunas do BRIEF e classificação de partes reutilizáveis.
- Inventário de todos os objetos interativos, incluindo os 67 props de `scene.json`, os
  34 objetos construídos por código, os 4 doces do corredor e os objetos de venue/cantina/
  parque que ainda não têm perfil.
- Catálogo de 105 perfis (101 do quarto + 4 do corredor), 8 materiais e 8 templates com
  herança por `extends`.
- Módulo puro de resolução/validação, com regra de duas mãos, orçamento de 2 s para
  objeto pesado, capacidade de uma mão por força, haptics e pares de material para
  cannon-es.
- 21 testes de aceitação adaptados, com passos, critérios mensuráveis, método de
  verificação e status honesto da Fase 1.
- Backlog ordenado por Agente A (mãos/grab), Agente B (objetos/mecanismos/notebook/
  armário/líquidos/quebra) e Agente C (áudio), com dependências e critérios de conclusão.

### Arquivos criados/alterados

| Arquivo | Conteúdo |
| --- | --- |
| `content/shared/interaction-profiles.json` | catálogo de materiais, templates, defaults, força e 105 objetos |
| `src/interaction/profiles.mjs` | resolução pura, regras de grab/peso, helpers cannon-es e validação |
| `tests/interaction-profiles.test.mjs` | 12 testes do catálogo, perfis, materiais, validação e haptics |
| `docs/interaction-framework/AUDIT.md` | auditoria técnica e mapa de 21 lacunas |
| `docs/interaction-framework/OBJECT_INTERACTION_REGISTRY.md` | inventário completo por cena |
| `docs/interaction-framework/ACCEPTANCE_TESTS.md` | 21 testes adaptados e status da fase |
| `docs/interaction-framework/BACKLOG.md` | ordem A → B → C com tarefas e dependências |
| `docs/interaction-framework/PROGRESS.md` | esta seção |

### Verificação

```bash
node --test tests/interaction-profiles.test.mjs   # 12/12
npm test                                          # 442/442
npm run build                                     # passes; 136 modules transformed
```

`profileDataProblems()` e `validateProfileData()` retornam `[]`. O build emite apenas o
aviso já esperado de chunk maior que 500 kB (`index-*.js` ~1,47 MB, 466 kB gzip).

### O que não foi feito (por escopo)

- O runtime **não consome** `interactableProfile()` ainda; massas, materiais, joints,
  dano, containers, líquidos e haptics continuam nos caminhos antigos.
- Não há corpo físico de mão/PD/CCD, timer real de 2 s, transição automática de mãos,
  predição de captura ou orçamento de força.
- Porta e gavetas continuam cinemáticas; armário continua com `drag`; notebook continua
  aberto e por botão; roupas do armário são estáticas.
- Não há colliders ocos, conteúdo dinâmico, shader/volume de líquido, dano por componente
  no runtime, cue de scrape, oclusão ou AudioDirector novo.
- Nenhum teste foi executado em headset; portanto o placar de aceitação é **0/21**.

### Riscos para o próximo agente

1. **Não criar um segundo catálogo/sistema.** O runtime deve ler o catálogo novo; duplicar
   massas/materiais vai divergir na primeira correção.
2. **IDs são contrato.** Ao criar ou renomear objeto, atualizar catálogo, registro,
   builders e testes na mesma mudança.
3. **Massas são estimativas de projeto**, não medições. Elas precisam ser ajustadas com
   sensação no headset, principalmente monitor, cadeira, cesto e roupas.
4. **`materials.<material>.scrape` ainda não existe** no `audio-design.json`; o perfil
   referencia o contrato futuro e o Agente C precisa criá-lo antes do AT-18.
5. **Import JSON com atributo** (`with { type: 'json' }`) funciona no Node/Vite atuais,
   mas qualquer tooling novo precisa suportar o mesmo formato.
6. **Performance não medida.** O build passa, mas mãos físicas, containers e áudio
   contínuo ainda precisam caber no orçamento de 72 Hz do Quest.

### Próximo passo

Executar o backlog na ordem: A1–A6, depois B1–B8, depois C1–C7. O primeiro marco é A2
(corpo físico da mão) porque AT-01 e quase todos os testes de objeto dependem dele.

## Fase 2 — Agente A · mãos físicas, grab e transporte (2026-12-04)

O quarto e o corredor usam os perfis da Fase 1 nos corpos em Cannon. O boot
valida os IDs e registra os `ContactMaterial` por par. Cada lado usa uma mão
dinâmica de três caixas, com força e torque limitados, proteção contra
atravessar geometria estática e recuperação por caminho desobstruído. A pose
visual acompanha o corpo. Mãos abertas transferem impulso às peças soltas e
o controle recebe pulsos de proximidade, impacto e esforço.

O grab reutiliza zonas autorais e dedos adaptativos, com predição de dois
frames, linha de visão e janela de 150 ms para capturas. O gesto de fechar a
mão mantém também a tolerância existente de aproximação. O objeto continua
dinâmico. Uma segunda mão dirige a mesma pose coordenada, cancela o
temporizador e pode herdar a posse. O último release estima o arremesso com
três amostras ao redor do pico em uma janela de dez. A massa e a força
limitam o drive e o arremesso. O prato começa com três biscoitos e o cesto
com seis blocos independentes.

### Referências aplicadas

- Godot XR Tools `physics_hand.gd` e `collision_hand.gd` orientaram a
  separação entre tracking e corpo de colisão. `grab_point.gd`,
  `grab_point_hand.gd` e `pickable.gd` orientaram o ranking das zonas.
  `grab_driver.gd` orientou a transição para a pose e o alvo único de duas
  mãos. `function_pickup.gd` orientou a janela de aquisição e o histórico
  separado por mão.
- HandsOnVR `Grabber.cs`, `GrabAnchor.cs` e `Grabbable.cs` orientaram a
  aquisição pela âncora local e a promoção da segunda mão. `FollowJoint.cs`
  e `GrabAttacher.cs` orientaram o acompanhamento com atraso e a transição
  progressiva ao prender o objeto.
- HPTK `Pheasy.cs`, `TargetConstraint.cs` e `PuppetController.cs`
  orientaram molas amortecidas com limites e recuperação quando o proxy se
  afasta do tracking. MinimalHandPhysics `ProxyHand.cs` e `SlaveBone.cs`
  orientaram a separação entre rastreamento, colisores reduzidos e esqueleto.
- adaptive-hands `FollowHand.cs` e `RiggedHand.cs` orientaram a verificação
  de obstrução antes da recuperação e o limite visual de flexão no contato.
- `research/alyx-commentary.md` orientou o pulso na entrada da zona de
  captura e a média centrada no pico do arremesso.
  `research/physics-joints-xr.md` e `research/physx-best-practices.md`
  orientaram os limites do drive, as relações de massa abaixo de 10 nos
  recipientes de demonstração e as iterações extras somente em transporte.

### Arquivos e verificação

- Módulos em `src/interaction/` com perfis de runtime, drive, mãos físicas,
  histórico de movimento, recipientes e barramento. Integrados por
  `bedroom-physics.js`, `bedroom-solid-contact.js`, `main.js`, `xr-input.js`,
  `xr-hands.mjs` e `avatar-hands.js`.
- Zonas e input em `bedroom-grips.mjs`, `grip-pose.mjs` e `hand-grab.mjs`.
  Builders do quarto e corredor associam perfis aos corpos. Os IDs novos
  estão em `interaction-profiles.json` e `OBJECT_INTERACTION_REGISTRY.md`.
- `tests/bedroom-physical-runtime.test.mjs` cobre limites de força e torque,
  oclusão e predição de captura, histórico de arremesso, 60 s no canto,
  bloqueio de prop numa parede fina, impulso real, sobrecarga, transferência
  de posse e transporte seguido de tombamento com três e seis peças.
- O commit `1c89309` passou em `npm run build` e nos 454 testes de
  `npm test` em uma cópia do commit. O build ainda avisa sobre chunks acima
  de 500 kB. A execução no checkout compartilhado encontrou uma regressão
  nos presets `continuous` da edição de áudio em andamento.

### Headset e integração

- Executar AT-01 a AT-08 no Quest com mãos e controles, inclusive entrada no
  corredor, contato lateral e cantos. Medir o custo do sweep e do solver
  com duas mãos, haptics e recipientes carregados para AT-21. Conferir
  encaixe dos dedos, soltura suave, pulso de captura e sacudidas do cesto.
- Agente B pode consultar `scenePhysics.physicalHands.get(id)` e a âncora
  local do evento `grab` para dirigir articulações. Portas e gavetas
  existentes continuam no caminho de interação anterior até a migração.
  Ao substituir um colisor, manter o ID de perfil e registrar o corpo para
  eventos de impacto. Testar oclusão com portas móveis, exclusão do par
  segurado e as folgas de recipientes com tampa.
- Agente C pode assinar `scenePhysics.events`. O contrato está em
  [INTERACTION_EVENTS.md](INTERACTION_EVENTS.md). `slap` e `hand-impact`
  representam o mesmo contato físico que já emitiu `impact`.

## Agente C — áudio físico e horror (2026-12-04)

**Objetivo:** fechar C1–C6 sobre o catálogo `audio-design.json` existente: impacto por
material/objeto, loops contínuos, oclusão/reverb, diretor de horror e assinatura no
barramento do Agente A. Nenhum segundo catálogo/sistema de áudio foi criado.

### O que foi feito

- **Matriz de material 8×8** em `physicsAudio.matrix`, com 29 personagens acústicos
  (`bodyHz`, `brightness`, `decay`, `gain`, `noise`) e simetria verificada por teste.
  `physicsAudio.objects` adiciona overrides por objeto (massa, tamanho, ressonância,
  `lowFrequency`, quebra, conteúdo) para monitor, cadeira, relógio, notebook, cesto,
  garrafa, caixa, fones e luminária.
- **Resolvedor de impacto** (`physics-audio.mjs`): energia por impulso ou
  `½ m_eff v_n²`, soft/medium/hard em crossfade equal-power, limiar mínimo, repouso,
  agrupamento de contato, cooldown por corpo, limite de vozes, scatterer sem repetição,
  variação ±cents/±dB, cue por objeto → material → default, quebra por material com
  `breakStyle`, camada de conteúdo (líquido/itens).
- **Sons contínuos** (`continuous-audio.mjs`): scrape, rolling, hinge (lento sutil vs.
  rápido alto + batente), slider, knob (detente + latch), lid (rangido + baque),
  cloth e liquid (slosh/pour/drink/empty). Mixer start/modulate/stop com
  `setTargetAtTime`, limite de vozes e liberação sem loop órfão.
- **Oclusão/reverb** (`occlusion.mjs`): transmissão por material, porta aberta/fechada
  (mínimo 6 dB e perda de agudos), absorção do ar, suavização 0,1/0,3 s, RT60 Sabine,
  IR por sala, crossfade equal-power e `doorOcclusion` para o par de salas.
- **HorrorAudioDirector** (`horror-director.mjs` + `createHorrorScore` em
  `audio-runtime.mjs`): tensão, ameaça, perigo, isolamento, escuridão, fase e sala;
  camadas room tone → drone → dissonância → stinger; transições no próximo compasso;
  silêncio de 3–7 s; eventos ambientais com cooldown e direção relativa à cabeça;
  audio tell antes do susto; jumpscare localizado + hit musical no compasso; cooldown
  de 26 s, recuperação de 18 s, intensidade e modo acessível.
- **Barramento** (`interaction-audio-bus.mjs`): assina `events.mjs` (`on()` que devolve
  cancelamento) e também `off(type, listener)`; normaliza o payload documentado em
  `INTERACTION_EVENTS.md` (`bodyA/bodyB`, `materials`, `impulse`, `point`, `body`,
  `profile`, `velocity`), incluindo `hand-impact`, `catch` e `strain`.
- **Glue Web Audio** (`audio-runtime.mjs`): panners HRTF, filtros/ganho de oclusão por
  voz, ConvolverNode gerado por sala, síntese de impacto/loops/ambiência/stinger e
  `setTargetAtTime` em todos os parâmetros contínuos.
- **Trilha por sentimento** (`src/date/venue-music.js`): novo `setFeeling({cutoff,level})`
  para o diretor escurecer/abaixar a trilha sem cortar; o instalador mapeia
  calm/uneasy/tense/panic/recovery para cortes de 16 kHz a 3,8 kHz.
- **Instalador** (`audio-wiring.mjs`): `installInteractionAudio({events, context, design,
  listener, room, doorOpen, venueMusic, bedroomAudio})` + `update(dt, state)`.

### Referências adotadas (arquivo → ideia)

- `references/steam-audio/core/src/core/direct_effect.cpp` → separação de ganho e EQ
  (`calculateGainAndEQ`), oclusão + transmissão, normalização para não atenuar duas vezes.
- `references/steam-audio/core/src/core/api_direct_effect.*` e `hrtf.cpp`/`api_hrtf.*` →
  efeito direto por fonte e `PannerNode` HRTF.
- `references/godot-xr-tools/.../audio/pickable_audio.gd` e `pickable_audio_type.gd` →
  grab/drop/hit por velocidade e por “tipo” (nosso `objects.<id>` + fallback de material).
- `docs/interaction-framework/research/liquid-and-audio.md` §3–4 → 0,1/0,3 s,
  `20000*exp(-d/40)`, Sabine/IR por sala, scatterer, crossfade equal-power, transições
  no compasso.
- `docs/interaction-framework/research/alyx-commentary.md` (`a3_02_physics_sounds`,
  `a3_07_sounds`, `a4_01_anim_interactables`, `a3_02_liquid_bottles`, `a1_01_music`,
  `a3_06_soundscapes`, `a4_04_strider_sounds`, `a3_03_reviver_foreshadowing`) → conjuntos
  por objeto, tamanho/peso, camadas de conteúdo, mecanismos analógicos, líquido por
  agitação/fill, música como estado, oclusão por porta, tells e silêncio.
- `REFERENCE_GUIDE.md` §4.1–4.4 → matriz, contínuos, oclusão/reverb e AudioDirector.

### Arquivos criados/alterados

| Arquivo | Conteúdo |
| --- | --- |
| `content/shared/audio-design.json` | matriz/personagens, `physicsAudio`, cues de scrape em todos os materiais, 9 objetos com som próprio, 6 eventos de horror, `breaks`, `continuous`, `occlusion`, `rooms`, `director` |
| `src/audio-design.mjs` | presets `physics-impact`, `physics-continuous`, `continuous`, `horror-*` |
| `src/date/venue-music.js` | `setFeeling()` (lowpass + duck da trilha) |
| `src/interaction/physics-audio.mjs` | resolvedor puro de impacto |
| `src/interaction/continuous-audio.mjs` | mapeamentos e mixer de loops |
| `src/interaction/occlusion.mjs` | oclusão, transmissão, ar, reverb |
| `src/interaction/horror-director.mjs` | diretor de tensão/susto |
| `src/interaction/interaction-audio-bus.mjs` | assinante do barramento do Agente A |
| `src/interaction/audio-runtime.mjs` | grafo Web Audio (impacto/loops/ocultação/reverb/score) |
| `src/interaction/audio-wiring.mjs` | instalador para o `main.js` |
| `tests/physics-audio.test.mjs` | 12 testes |
| `tests/continuous-audio.test.mjs` | 12 testes |
| `tests/occlusion.test.mjs` | 9 testes |
| `tests/horror-director.test.mjs` | 10 testes |
| `tests/interaction-audio-bus.test.mjs` | 9 testes |
| `docs/interaction-framework/MATERIAL_AUDIO_MATRIX.md` | documentação técnica da matriz |
| `docs/interaction-framework/HORROR_AUDIO_DESIGN.md` | documentação do diretor e integração |

### Verificação

```bash
node --test tests/physics-audio.test.mjs tests/continuous-audio.test.mjs \
  tests/occlusion.test.mjs tests/horror-director.test.mjs \
  tests/interaction-audio-bus.test.mjs     # 52/52
npm test                                    # 507/507
npm run build                               # passa; 144 módulos, aviso de chunk >500 kB
```

Os testes cobrem limiares, repouso, agrupamento, cooldown, limite de vozes, scatterer sem
repetição, mapeamento de parâmetros, suavização, crossfade, porta aberta/fechada (≥6 dB),
RT60/IR, progressão de tensão, transição no compasso, silêncio, cooldown de evento, tell,
cooldown de susto, recuperação e acessibilidade. O preset `continuous` foi adicionado para
corrigir a regressão que o Agente A tinha visto nos presets de scrape.

### O que o orquestrador precisa ligar

1. **Chamar o instalador** em `src/main.js` (o arquivo é compartilhado com o Agente A; a
   edição não foi feita aqui de propósito). O bloco exato está em
   `HORROR_AUDIO_DESIGN.md` §10 e no cabeçalho de `audio-wiring.mjs`.
2. **Passar `scenePhysics.events`** (ou o barramento que o Agente A expõe) e
   `sound.context`; o instalador assina `impact`, `grab`, `release`, `throw`, `slap`,
   `strain`, `drop`, `catch`, `hand-impact`, `joint`, `damage`, `break` e `liquid`.
3. **Chamar `horror.update(dt, state)`** uma vez por frame, com `threatProximity`,
   `environmentalDanger`, `playerIsolation`, `darkness`, `narrativePhase` e
   `timeSinceLastScare`. O corredor/monstro só precisa publicar esses números.
4. **Avisar a sala e a porta**: `horror.setRoom('corridor')` ao atravessar e
   `horror.setDoorOpen(0..1)` quando a porta mudar. Sem isso a oclusão por porta não
   acompanha o estado físico.
5. **Trilha de venue**: guardar o objeto retornado por `createVenueMusic()` e passá-lo como
   `venueMusic`; o diretor chama `setFeeling`. O quarto pode passar `bedroomAudio: sound`
   para um eventual `setTension(plan)`.

### O que não foi validado / riscos

- Nada foi ouvido em headset: teste cego de material (AT-17), envelope de scrape (AT-18),
  6 dB reais da porta (AT-19), conforto do jumpscare e loop da trilha (AT-20) e orçamento
  de 10 min (AT-21) continuam pendentes.
- `audio-wiring.mjs` não está importado pelo `main.js` enquanto o Agente A edita o arquivo;
  até a chamada existir, o jogo continua com o áudio antigo, sem regressão.
- A oclusão por voz é aplicada no impacto/loop no momento em que ele nasce; loops longos
  já iniciados usam `setOcclusion(key)` para acompanhar a porta. O wiring liga a chave
  `cross-room`, mas o Agente A ainda precisa informar a sala de cada fonte contínua para
  oclusão por objeto individual.
- O ConvolverNode é gerado por sala ao entrar; a primeira troca pode custar alguns ms.
  Medir em Quest antes de aumentar `durationS`/`rt60`.
- O volume final ainda precisa de mixagem no headset; os ganhos do resolvedor são
  normalizados por energia, não por LUFS.

## Fase 2 — Agente B2 · notebook, quebra e líquidos

- O notebook começa fechado no tapete da mesa principal ao lado do monitor.
  A base de 0,78 kg e a tampa de 0,29 kg são corpos dinâmicos. A junta limita
  a tampa a 0–125°, mantém o ângulo em repouso e transmite a força para a
  base. A borda frontal abre por grab e as bordas laterais servem como pegas
  da base. A tela exibe as notas ao abrir, e o toque nas teclas move a peça e
  publica um evento.
- O dano acumula pela energia normal de impacto ou pelo impulso. O perfil
  controla os limiares, a tela racha e solta vidro, a carcaça perde peças
  plásticas, o teclado solta teclas e a dobradiça afrouxa e se desprende.
  Caneca e prato usam os recortes de cerâmica do cenário. O frasco de álcool
  usa fragmentos procedurais. Os fragmentos dormem e expiram em dez segundos.
- A caneca, a garrafa de água e o frasco de álcool têm volume em litros.
  A linha de superfície acompanha a gravidade e oscila com a aceleração.
  Gotas que cruzam a abertura de outro recipiente transferem volume.
  Água e café podem ser bebidos, com eventos de gole. O recipiente vazio
  publica um evento de ressonância ao sofrer impacto.

### Referências aplicadas

- `UnityShaders/Liquid.shader` e `research/liquid-and-audio.md` orientaram o
  corte em espaço de mundo com espuma e cor nas faces de trás. A malha
  interna tem uma tampa geométrica na interseção do plano. O runtime
  integra as seções circulares por altura e ajusta o corte por bisseção.
  A aceleração filtrada alimenta a mola amortecida e o ponto mais baixo
  da borda determina o fluxo.
- `research/alyx-commentary.md` orientou a rachadura no ponto do impacto,
  estágios de dano, recortes pré-fraturados e feedback por tecla. O Blender
  recorta células de Voronoi e exporta o GLB. O asset usa meshopt.
- `research/physics-joints-xr.md` e `research/physx-best-practices.md`
  orientaram os pivôs locais, a razão entre as massas de cerca de 2,7,
  o motor de atrito e a leitura de carga no solver. O adaptador de Cannon
  usa o módulo `MechanicalJoint` do perfil. A leitura do ângulo e o pacote
  do evento seguem o contrato de `src/interaction/mechanisms.mjs`.

### Verificação

`tests/damage.test.mjs`, `tests/liquid.test.mjs` e
`tests/laptop-hinge.test.mjs` cobrem os limiares, a acumulação, os estágios,
a transferência, o consumo, a estabilidade de slosh, a abertura pelo
caminho de grab desktop, a retenção do ângulo e a falha da dobradiça.
O GLB foi inspecionado com glTF Transform e contém 12 peças de tela e
5 de carcaça. Em uma extração do commit `58459e6`, o build passou e
`npm test` passou com 518/518. No checkout compartilhado, o build passou
e `npm test` registrou 536/539. As três falhas foram nos testes em
andamento do Agente B1 para porta, maçaneta e gaveta.

A integração com os helpers de `mechanisms.mjs` depende do commit do
Agente B1. A interface da dobradiça do notebook mantém o corpo livre
após falha e expõe os mesmos campos da implementação compartilhada.

### Headset

AT-12–AT-16 ainda precisam de validação em headset. Conferir a facilidade
de pegar a borda frontal com mão rastreada, o push de mão aberta, a leitura
das rachaduras em movimento, a aparência da superfície em visão estéreo,
a distância da boca e os ganhos do áudio quando o subscriber do Agente C
for conectado no boot.

## Fase 2 — Agente B1 · mecanismos, porta, gavetas e armário

**Objetivo:** entregar o framework reutilizável de mecanismos de 1 grau de
liberdade (hinge/slider/knob) e aplicá-lo à porta do quarto (maçaneta → trinco
→ hinge), às gavetas (slider) e ao armário (hinges + gaveta + conteúdo
grabbable). Nenhum mecanismo é mais uma animação de botão; todos são corpos
dinâmicos conduzidos pela mão (projeção de Alyx) e empurráveis por mão aberta.

### O que foi feito

- **`src/interaction/mechanisms.mjs`** (puro, sem cannon/three): projeção do
  ponto da mão na reta (slider) e no arco (hinge), torção ao redor do eixo
  (knob), integrador 1-DOF com inércia, damping, atrito, mola para fechar,
  batentes macios, limites duros, limite de velocidade, trinco (`createLatch`),
  `openFraction` (0..1) e payload do evento `joint`.
- **`src/interaction/mechanism-runtime.mjs`** (cannon-es): hinge/slider/knob
  sobre corpos dinâmicos, com projeção da velocidade do solver no grau de
  liberdade (porta empurrada continua girando), drive da mão limitado por
  força/torque, trinco que segura a folha e re-engata no fechar, e quebra por
  `breakForceN`/`breakTorqueNm`.
- **Porta do quarto** (`wde_187`): a folha deixa de ser cinemática e vira hinge
  física (limite −105°..5°). A maçaneta (`wde_36`) destrava o trinco; puxar a
  maçaneta também abre/fecha a folha; `pushDoor` (mão aberta) aplica impulso;
  ao voltar para o fechado o trinco re-engata com clique. `doorOpenFraction()`
  e `doorMechanism` ficam expostos para a oclusão (AT-19).
- **Gavetas** (`wde_46/52/54/56/139/149`): migradas para slider físico; arrastar
  o puxador move a bandeja, clique alterna, o conteúdo é acordado ao mover e a
  bandeja continua física para empurrão/batida.
- **Armário**: as duas portas viram hinges e a gaveta de base vira slider,
  ambos com alvo dirigível pelo arrasto de mouse (desktop) e pela mão (XR). O
  interior agora é povoado com 11 peças grabbable/arremessáveis: 3 camisetas
  dobradas, 3 camisas em cabides no varão (cabides levantam do varão), caixa de
  sapatos, chapéu, cachecol e 2 caixas de armazenamento. Perfis novos em
  `interaction-profiles.json` e no registro; `wardrobe.container.contents`
  lista as 11 peças.
- **Eventos** `joint` (`kind: hinge|slider|knob`, `value`, `velocity`, `latched`,
  `limitHit`, `moment: latch|unlatch`) publicados no barramento para o Agente C,
  com seção nova em `INTERACTION_EVENTS.md`.

### Referências aplicadas (arquivo → ideia)

- `godot-xr-tools/.../interactable_hinge.gd` e `interactable_slider.gd` → valor
  escalar 1-DOF derivado do ponto da mão, limites e `default_on_release`
  (nossa mola para fechar).
- `godot-xr-tools/.../interactable_handle.gd` e `interactable_handle_driven.gd`
  → cabo conduzido pela mão que projeta no caminho e snap ao soltar.
- `adaptive-hands/.../XRKnob.cs` → torção da maçaneta por ângulo ao redor do
  eixo (`angleAroundAxis`), com acúmulo e limite.
- `HandsOnVR/.../AngularLimits.cs` → faixa angular com mínimo/máximo e clamp.
- `HPTK/.../AngularConstraint.cs` e `LinealConstraint.cs` → revolute/prismatic
  por bloqueio dos demais eixos e projeção no eixo livre.
- `research/alyx-commentary.md` (`a4_01_anim_interactables`) → projetar a mão no
  caminho de 1 grau de liberdade e escolher a direção que aproxima do controlador.
- `research/physics-joints-xr.md` e `research/physx-best-practices.md` → mola de
  trinco, batentes macios, razão de massa <10, corpos dinâmicos conduzidos por
  velocidade (nunca teleporte), projeção manual no eixo do slider.

### Arquivos criados/alterados

| Arquivo | Conteúdo |
| --- | --- |
| `src/interaction/mechanisms.mjs` | lógica pura 1-DOF (novo) |
| `src/interaction/mechanism-runtime.mjs` | glue cannon-es hinge/slider/knob (novo) |
| `src/interaction/profiles.mjs` | `composeJoint` expõe spring/friction/softStop/unlatch/relatch |
| `src/bedroom-physics.js` | porta (hinge+maçaneta), gavetas (slider), consumo do armário, eventos `joint` |
| `src/bedroom-wardrobe.js` | portas/gaveta físicas + 11 conteúdos grabbable + descritor de física |
| `src/main.js` | passa `wardrobe` e religa arrasto/clique desktop aos alvos dos mecanismos |
| `content/shared/interaction-profiles.json` | 11 perfis novos + `wardrobe.container.contents` |
| `tests/mechanisms.test.mjs` | 14 testes puros |
| `tests/mechanism-runtime.test.mjs` | 7 testes de simulação cannon-es |
| `tests/wardrobe-mechanisms.test.mjs` | 2 testes de integração do armário |
| `tests/bedroom-drawers.test.mjs` | tolerância física no deslocamento da gaveta |
| `tests/physics-audio.test.mjs` | `wardrobe.contents.count` 5 → 11 |
| `docs/interaction-framework/INTERACTION_EVENTS.md` | seção de mecanismos + `doorOpenFraction` |
| `docs/interaction-framework/OBJECT_INTERACTION_REGISTRY.md` | 11 peças e estados físicos |

### Verificação

```bash
node --test tests/mechanisms.test.mjs tests/mechanism-runtime.test.mjs \
  tests/wardrobe-mechanisms.test.mjs          # 23/23
npm test                                      # 541/541
npm run build                                 # passa; aviso de chunk >500 kB
```

Os testes de simulação cobrem: porta presa pelo trinco sob empurrão até girar a
maçaneta, destravar além do ângulo, balanço com inércia e re-tranca no fechar;
limites do slider e da hinge; conteúdo do armário assenta sem tunneling em 10 s;
gaveta carrega o conteúdo sem deixá-lo escapar; e quebra por torque.

### O que não foi validado (headset) / riscos

- O sinal de abertura/fechamento da porta (`pushDoor`, `triggerPull`) e o
  destravar pela torção da maçaneta foram verificados por teste de unidade, mas
  a sensação do trinco, o clique ao fechar e a direção do empurrão precisam de
  AT-09 no Quest.
- A maçaneta é uma alavanca (puxar para baixo gira e destrava), não um botão
  redondo: o "twist" do XRKnob foi mapeado para a rotação da alavanca. Se o
  design quiser um botão giratório real, trocar o driver da maçaneta em
  `bedroom-physics.js` (a lógica de trinco já é independente).
- Os drives da mão usam ganhos e limites (força/torque) estimados; calibrar
  `maxDriveTorque`/`maxDriveSpeed` e as molas de trinco por sensação no Quest.
- O armário não é testado com o GLB real (o teste usa descritores mínimos);
  conferir a geometria das portas/pivôs e o encaixe dos cabides no varão em
  headset (AT-10/AT-11).
- As peças do armário são caixas simples (tecido simplificado, sem o sistema
  de 9 nós do `bedroom-garment.js`); a maciez visual de camisas/cabides fica
  para um refinamento futuro.


## Agente D — interatividade das cenas restantes (2026-12-04)

**Objetivo:** levar venue, cantina, parque e os objetos do corredor para o mesmo
catálogo/runtime do quarto, sem criar um segundo sistema de física, áudio ou dano.
Toda mesa de bar, prato de massa, copo de limonada, fruta do piquenique e item de
vitrine agora resolve um perfil com massa, material, grab, container/líquido/quebra
quando faz sentido.

### O que foi feito

- **Cobertura de dados.** 116 objetos de cena e 26 templates novos no catálogo
  (253 perfis no total): 34 do venue, 33 + menu da cantina, 46 do parque, famílias
  `venue-side-plate`/`venue-side-mug`, mobiliário estático, velas, porta/maçaneta do
  venue e porta/maçaneta/luminária da máquina do corredor. IDs de instância
  (`park-strawberry-00..22`, `park-banana-0..3`, `side-mug <x>/<z>`) resolvem por
  perfil de família sem duplicar tabela de massa.
- **`src/interaction/scene-coverage.mjs`** mapeia id de cena → id de perfil, valida
  com `profileProblems()` e concentra a lista que os testes percorrem.
- **`src/date/scene-profile-runtime.js`** (novo, glue cannon-es):
  `createCannonMaterialSet` instala os mesmos 8 materiais e todos os
  `ContactMaterial` por par; `applyScenePropProfile` aplica perfil, material,
  damping, sono e `dynamicMass` ao corpo; `applyContainerShapes` troca a caixa
  única por `plateShapes`/`hollowBoxShapes` de `containers.mjs`;
  `createSceneLiquids` adapta os props do venue ao `liquid-runtime.mjs` sem
  duplicar shader/slosh; `createSceneEvents` liga `observeImpacts` ao barramento
  `events.mjs`.
- **Venue (`src/date/venue.js`).** Cada prop do layout, comida, spread do parque e
  prop procedural recebe perfil antes de criar o `createGraspProxy`; corpos
  estáticos de mesa/cadeira/estrutura recebem perfil de madeira/tile; a mesa e as
  cadeiras têm `sceneProfileId` explícito. Velas de mesa viraram props dinâmicos
  grabbable. Pratos/tigelas/balde/cesto/caixa recebem colisores compostos. Copos,
  taças, garrafas, xícaras, jarras e vasos têm superfície de líquido, slosh, beber e
  derramar. `viewerPosition`/`viewerDirection` calculam a boca para o gole.
  `createVenueImpacts` recebe o barramento e publica `damage`/`break` (o `impact`
  já vem de `observeImpacts`), então o áudio por material do Agente C funciona no
  venue como no quarto.
- **Cantina e parque** reutilizam o mesmo caminho: talheres/guardanapos/tábua/cesto/
  tigela/caixa, frutas comestíveis e garrafas/copos com líquido. Nada de tabela de
  massa paralela: os testes comparam layout × perfil.
- **Corredor:** a máquina, a estrutura, as 6 portas, a maçaneta e a luminária têm
  perfis; doces já tinham. Os perfis de porta/maçaneta carregam `hinge`/`knob` e
  limites, mas a folha trancada continua visual porque o corpo dela é criado em
  `bedroom-physics.js` (arquivo compartilhado), não em `src/corridor-*.js`.

### Referências aplicadas (arquivo → ideia)

- `references/godot-xr-tools/addons/godot-xr-tools/objects/pickable.gd` e
  `objects/grab_points/grab_point.gd` → reaproveitar as zonas de grab autorais
  (`tabletopGripZones`, `grip_zones` do parque) e resolver massa/material pelo
  perfil, sem reposicionar âncoras manualmente.
- `references/UnityShaders/Liquid.shader` + `research/liquid-and-audio.md` →
  reutilizar o runtime existente (`liquid-runtime.mjs`/`liquid-shader.mjs`) para
  copos, taças, garrafas e jarras do venue/cantina/parque; a superfície continua no
  espaço de mundo e o slosh vem da aceleração do corpo.
- `research/physx-best-practices.md` → colliders compostos e conteúdo como corpos
  independentes (prato com aro, cesto/tigela/caixa ocos), razão de massa baixa e
  sono para mesa de bar; nada de attach rígido no conteúdo.
- `research/alyx-commentary.md` (`a3_02_physics_sounds`, `a3_02_liquid_bottles`) →
  impacto por material/objeto e camada de líquido separada; o venue publica no
  mesmo barramento do quarto em vez de um cue genérico.
- `references/godot-xr-tools/addons/godot-xr-tools/interactables/interactable_hinge.gd`
  → metadados de hinge/knob e limites nos perfis de porta; a integração física
  reutiliza `mechanism-runtime.mjs` onde já existe corpo (quarto/armário).

### Arquivos criados/alterados

| Arquivo | Conteúdo |
| --- | --- |
| `content/shared/interaction-profiles.json` | +116 objetos e 26 templates de cena (append) |
| `src/interaction/scene-coverage.mjs` | mapa id de cena → perfil + validação de cobertura |
| `src/date/scene-profile-runtime.js` | materiais/contatos, apply de perfil, containers, líquidos, eventos |
| `src/date/venue.js` | perfil em todos os props, velas dinâmicas, líquidos, perfis estáticos, eventos |
| `src/date/venue-impacts.js` | emite `damage`/`break` no barramento compartilhado |
| `tests/scene-coverage.test.mjs` | 6 testes de cobertura por cena, massa/material, módulos |
| `tests/scene-interaction.test.mjs` | 3 testes de prato carregado, vidro quebrado e líquidos |
| `docs/interaction-framework/OBJECT_INTERACTION_REGISTRY.md` | status venue/cantina/parque/corredor |

### Verificação

```bash
node --test tests/scene-coverage.test.mjs tests/scene-interaction.test.mjs   # 9/9
npm test                                                                     # 550/550
npm run build                                                                # passa; aviso de chunk >500 kB
```

O teste de cobertura percorre os layouts reais (`venue-layout.json`,
`cantina-layout.json`, `park-layout.json`), as 6 portas do corredor e os 4 doces, e
falha se um id não resolver ou se massa/material/breakSpeed divergirem do layout. O
teste de container carrega um prato com um corpo de comida por 2 s em cannon-es e
confere que ele continua acima do prato. O teste de vidro derruba uma taça com o
`breakSpeed` do perfil e confere que o corpo sai do mundo, os fragmentos entram e os
eventos `damage`/`break` são publicados.

### O que falta / riscos

- **Portas e armários físicos:** as portas do venue são coreografia de evento
  (`bathroom_mishap`) e a porta da cozinha da cantina é malha estática; as portas do
  corredor são folhas trancadas criadas em `bedroom-physics.js`. Os perfis têm
  `MechanicalJoint`, mas ligar `mechanism-runtime.mjs` a elas pede mudança no core
  compartilhado. Não foi feito para não quebrar o evento de banheiro nem o fluxo
  trancado do corredor.
- **Cadeiras:** recebem perfil estático pesado para não desmontar assento, ragdoll e
  QTE. Empurrar uma cadeira de verdade exige corpo dinâmico separado do assento do
  NPC (documentado no registro).
- **Custo no Quest:** cada líquido cria superfície/cap; um cenário de cantina pode
  ter ~10 vasos com líquido. O orçamento de 72 Hz precisa ser medido em headset;
  `reducedEffects()` ainda não reduz o número de vasos.
- **Validação headset-only:** aparência estéreo da superfície do líquido, gole por
  proximidade da boca, prato com comida sem jitter ao inclinar, leitura dos cacos de
  vidro do venue, sensação de peso dos copos/garrafas e o mix do áudio de impacto
  no venue (quando o instalador do Agente C estiver ligado no `main.js`).
- O `venue.js` não é instanciado nos testes Node (depende de three/DOM/GLB); a
  integração é coberta por build + módulos puros + simulação cannon-es. Testar o
  venue real no browser/Quest é obrigatório antes de fechar AT-07/08/15/17.

## Integração — áudio do Agente C, dobradiça do notebook e QA (2026-12-04)

**Objetivo:** ligar o áudio físico/horror do Agente C ao loop do `main.js`,
unificar a dobradiça do notebook no framework reutilizável do Agente B1, e
fazer a QA cruzada (headless) entre mãos, mecanismos, quebra, líquidos e áudio.

### O que foi feito

- **Instalação do áudio** (`main.js` + `audio-wiring.mjs`). `installInteractionAudio`
  é chamado uma única vez, de forma preguiçosa, assim que o `AudioContext` existe
  (no primeiro unlock). O `update(dt, state)` roda a cada frame com entradas reais:
  `threatProximity` do ataque da criatura do corredor (pico que decai em ~3 s),
  `environmentalDanger`/`playerIsolation` da noite + porta + corredor, `darkness`
  da atmosfera do doce + flicker da lâmpada, `unrest` de quebras recentes e
  `narrativePhase` mapeado da fase da história (`approach`→`isolation`→`revelation`).
  `setRoom` acompanha quarto/corredor e o venue montado (picnic/sushi/bistro/bar);
  `setVenueMusic` liga a trilha do encontro ao duck por sentimento; `setDoorOpen`
  mantém a oclusão cross-room em sincronia com a porta física (via
  `scenePhysics.doorOpenFraction()`). O listener recebe `position/forward/up/right`
  derivados de `cameraListenerPose`.
- **Um caminho de áudio por som.** Removidos os cue genéricos que duplicariam o
  áudio por material: o impacto de prop seguro (`prop-impact`) e o
  `keyboard_break` do `propEvent`. O quebra do porta-retrato e do teclado avulso
  agora publica `break` no `scenePhysics.events` (vidro/plástico) para o resolvedor;
  as narrações continuam no handler de prop. A cerâmica/vidro já saía pelo
  `breakables`.
- **Contrato de evento.** O `joint` do notebook passou a publicar `kind: 'lid'`
  (mapeado em `mapLid`: rangido + baque de fechar). `continuousFromJoint` agora
  converte o `value` em **radianos** (contrato de `INTERACTION_EVENTS.md`) para
  **graus** (`angleDeg`), corrigindo o pitch do rangido e a detecção de batente/
  detente/latch de porta, maçaneta e tampa.
- **Dobradiça do notebook unificada** em `mechanism-runtime.mjs` (ver commit
  `d8c93b1`). `createHingeMechanism` ganhou suporte a pivô móvel (`baseBody` +
  `pivotLocal`/`axisLocal`/`leverLocal`), um hold de gravidade com torque limitado
  (a tampa fica onde o jogador deixa), `detach()`, `setHoldTorque()` e getter
  `load`. `laptop-hinge.mjs` foi removido; as constantes de geometria ficaram em
  `bedroom-laptop.js`. A tampa abre só por grab/empurrão (sem botão), segura o
  ângulo, acompanha a base erguida e se desprende além do torque de quebra; o dano
  por componente do B2 ficou intacto.
- **QA headless.** `tests/audio-integration.test.mjs` monta o mundo do quarto,
  agarra e abre a tampa (grab/release/throw/joint), derruba um cubo para um
  `impact` real e emite slap/strain/drop/catch/hand-impact/damage/break/liquid com
  os payloads documentados, conferindo que o subscriber resolve um plano para cada.

### Referências aplicadas (arquivo → ideia)

- `research/physics-joints-xr.md` §1 → âncora/eixo locais ao corpo; hinge ligada a
  outro corpo quando precisa acompanhá-lo (tampa ↔ base). Traduzido em
  `baseBody` + offsets locais no `createHingeMechanism`.
- `research/alyx-commentary.md` `a4_01_anim_interactables` → projetar a mão no
  caminho de 1 DOF (`projectOnArc` do `mechanisms.mjs`) para dirigir a tampa.
- `research/liquid-and-audio.md` §3–4 → ataque/liberação suaves, `setTargetAtTime`
  e oclusão de porta com 0,1/0,3 s, já aplicados pelo grafo do Agente C.
- `HORROR_AUDIO_DESIGN.md` §10 → o bloco exato de integração (`installInteractionAudio`
  + `update` + `setRoom`/`setDoorOpen`) foi seguido à risca no `main.js`.

### Arquivos criados/alterados

| Arquivo | Conteúdo |
| --- | --- |
| `src/main.js` | instalação do áudio, `update` por frame, `setRoom`/`setVenueMusic`/`setDoorOpen`, remoção dos cue genéricos |
| `src/interaction/audio-wiring.mjs` | `setVenueMusic()` + `currentVenueMusic` |
| `src/interaction/interaction-audio-bus.mjs` | conversão radianos→graus em `continuousFromJoint` |
| `src/interaction/mechanism-runtime.mjs` | pivô móvel, hold de gravidade, `detach`/`setHoldTorque`/`load` |
| `src/bedroom-laptop.js` | constantes de geometria, hinge via framework, evento `kind: 'lid'` |
| `src/interaction/laptop-hinge.mjs` | removido |
| `src/bedroom-physics.js` | `break` do porta-retrato/teclado via `scenePhysics.events`; remove `prop-impact` |
| `tests/laptop-hinge.test.mjs` | reescrito para o caminho do mecanismo |
| `tests/audio-integration.test.mjs` | novo: eventos reais + payloads documentados |
| `tests/interaction-audio-bus.test.mjs` | valores em radianos no mapeamento de joint |

### Verificação

```bash
npm test          # 551/551
npm run build     # passa; aviso de chunk >500 kB
```

### O que não foi validado (headset) / riscos

- **Nada foi ouvido no headset.** O áudio por material (AT-17), o envelope de
  scrape/mecanismos (AT-18), os 6 dB reais da porta (AT-19) e o conforto do
  jumpscare (AT-20) continuam pendentes de mixagem e medição no Quest.
- **Dobradiça do notebook:** os ganhos do hold de gravidade (`holdTorque 0.7 Nm`),
  o drive (`maxDriveTorque 8`, `maxDriveSpeed 6`) e o limiar de arrancamento
  (overshoot de ~0.25 rad até o torque cheio) são estimativas; calibrar por
  sensação (a tampa não pode cair sozinha nem resistir demais à mão).
- **`angleDeg` em graus** agora assume que todo `joint.value` de hinge/knob/lid
  está em radianos, como o mecanismo publica. Qualquer emissor futuro que mandar
  graus quebrará o pitch do rangido (o teste em `interaction-audio-bus.test.mjs`
  fixa o contrato).
- **Unidades do resolver de impacto:** o resolvedor usa `materials`/`impulse` do
  `observeImpacts` (correto); o `point` de eventos de dano/quebra do notebook é um
  `CANNON.Vec3` e o de líquido/tecla um `THREE.Vector3`, ambos aceitos por
  `positionArray` do runtime. Não há conversão de coordenadas entre eles.
- **O `venue.js` e o `park`** publicam `impact`/`damage`/`break` no mesmo barramento
  (trabalho do Agente D); o `setRoom` usa `session.venueId` mapeado por
  `VENUE_ROOM` (cafe→picnic). Se um venue novo usar outro id, o reverb cai no
  fallback `bistro`.
- **Desktop (não-XR)** continua funcionando: o instalador é no-op silencioso até o
  primeiro unlock, e o caminho de grab desktop do notebook foi preservado nos
  testes.

## Agente D2 — portas físicas das cenas e cadeiras empurráveis (2026-12-04)

**Objetivo:** fechar a lacuna que o Agente D deixou: portas do venue/parque/corredor
continuavam coreografia visual e cadeiras eram pads estáticos. O QTE do banheiro
precisava continuar funcionando sem congelar a folha como animação.

### O que foi feito

- **Framework de mecanismo de cena** (`src/interaction/scene-mechanisms.mjs`):
  liga um pivô `Object3D` autoral a um `CANNON.Body` dinâmico e reusa
  `createHingeMechanism`. Expõe `push(point, previous)` para mão aberta,
  `drive(value, {force})` para eventos roteirizados, `releaseDrive()`,
  `unlatch()`, `handlePoint()`/`handleDistance()` e sincronização visual por frame.
  A maçaneta é um segundo mecanismo 1‑DOF (`createMechanismState` + `createLatch`)
  que destrava o hinge ao passar de `unlatchDeg`; empurrar a folha antes disso só
  comprime a mola do trinco.
- **Venue/parque** (`src/date/venue.js`): `venue-door-restroom` (hinge + knob latch) e
  `venue-door-entrance` (hinge + friction) agora são corpos físicos com handle
  próprio. O QTE `bathroom_mishap` deixou de escrever `restroom.rotation.y`: ele
  calcula o mesmo ângulo e chama `drive(angle, {force:true})`; ao terminar chama
  `releaseDrive()` e a porta continua empurrável. A saída da NPC para o banheiro e o
  toque desktop na porta usam o mesmo alvo. A entrada abre por proximidade pelo alvo
  do mesmo hinge. O barramento do venue publica `joint`.
- **Corredor** (`src/corridor-shell.js`, `src/bedroom-upgrade.js`, `src/main.js`):
  as 6 folhas trancadas ganharam corpos dinâmicos e handle/knob em um mundo Cannon
  local. Como a história as mantém trancadas, `locked` rejeita abertura e preserva o
  rattle; o corpo e os eventos existem para um evento futuro liberar. `main.js`
  reencaminha `joint`/`impact` do shell para `scenePhysics.events`.
- **Cadeiras** (`src/interaction/chair-runtime.mjs` + `venue.js`): cadeiras
  procedurais do venue viraram compostos dinâmicos de 7,5 kg (assento, encosto, 4 pés
  e 2 montantes). Enquanto o jogador, a date ou um NPC ocupa o assento, o corpo vira
  kinematic; ao esvaziar, volta a dinâmico. Uma mão arrasta no chão, duas mãos
  levantam (`canLift(2)`). A âncora do assento é reescrita a partir do corpo, então
  rotas e `createSeatPose` acompanham a cadeira movida. Cadeiras em movimento
  publicam `impact` com `finish: 'scrape'`.
- **Catálogo/perfis:** `venue-chair-dynamic` (7,5 kg, duas mãos, pushable),
  `venue-door` e `corridor-door` agora declaram massa dinâmica e latch de maçaneta.
  A cobertura de cena inclui o perfil novo.

### Referências aplicadas (arquivo → ideia)

- `godot-xr-tools/.../interactables/interactable_hinge.gd` → valor escalar 1‑DOF,
  limites e mola de fechamento; a folha é conduzida, não teleportada.
- `godot-xr-tools/.../interactables/interactable_handle.gd` e
  `interactable_handle_driven.gd` → a mão projeta no caminho e o handle segue o gesto;
  no nosso caso o handle destrava o bolt e o empurrão usa o mesmo ponto de contato.
- `adaptive-hands/Assets/VRTemplateAssets/Scripts/XRKnob.cs` → torção da maçaneta em
  torno do eixo local, com acúmulo e retorno por mola.
- `research/alyx-commentary.md` (`a4_01_anim_interactables`) → interativos analógicos:
  a mão empurra a folha e a inércia continua o movimento; sem botão.
- `research/physics-joints-xr.md` e `research/physx-best-practices.md` → pivô local,
  corpo dinâmico, limites duros, razão de massa baixa e drive limitado por
  força/torque. O `seat-ik` existente continua sendo a fonte da pose sentada.

### Arquivos criados/alterados

| Arquivo | Conteúdo |
| --- | --- |
| `src/interaction/scene-mechanisms.mjs` | hinge de cena, handle/knob, push, motor de evento, sync visual (novo) |
| `src/interaction/chair-runtime.mjs` | corpo composto de cadeira, occupancy kinematic/dinâmico, push, âncora (novo) |
| `src/date/venue.js` | portas físicas, QTE dirigindo o hinge, cadeiras dinâmicas e occupancy, scrape |
| `src/corridor-shell.js` | 6 portas físicas trancadas + barramento local |
| `src/bedroom-upgrade.js` | expõe `corridorEvents`/`corridorMechanisms` |
| `src/main.js` | reencaminha eventos do corredor ao barramento compartilhado |
| `content/shared/interaction-profiles.json` | `venue-chair-dynamic`; portas dinâmicas com latch |
| `src/interaction/scene-coverage.mjs` | perfil novo na cobertura |
| `tests/scene-mechanisms.test.mjs` | 5 testes de porta/QTE/corredor/cadeira/occupancy |
| `docs/interaction-framework/OBJECT_INTERACTION_REGISTRY.md` | §8.2 portas e assentos |
| `docs/interaction-framework/ACCEPTANCE_TESTS.md` | notas D2 para AT-09/10/18/19/21 |
| `docs/interaction-framework/INTERACTION_EVENTS.md` | IDs de porta de cena e scrape de cadeira |

### Verificação

```bash
node --test tests/scene-mechanisms.test.mjs   # 5/5
npm test                                      # 556/556
npm run build                                 # passa; aviso de chunk >500 kB
```

Os testes headless cobrem: porta do banheiro latched até girar a maçaneta, empurrão
abrindo com inércia, QTE dirigindo o hinge e a folha ainda respondendo depois,
porta trancada rejeitando push/handle, cadeira deslizando com atrito sem atravessar
parede e occupancy alternando kinematic/dinâmico.

### O que só pode ser validado no headset

- Sensação do trinco da maçaneta do venue e do corredor (clique, resistência, direção
  do empurrão) e se o handle visual gira na mão certa.
- QTE do banheiro no Quest: o alvo do motor abre a porta sem briga com a mão do
  jogador e a porta volta a ser empurrável no final.
- Cadeira: arrastar com uma mão sem levantar, levantar com duas, atrito/velocidade no
  piso e o scrape no mix do Agente C.
- Oclusão: as portas do venue ainda não estão mapeadas para o par de salas; ouvir
  apenas a porta do quarto não valida as novas.
- Custo de solver no Quest com 6 corpos de porta + ~8 cadeiras compostas.

### Limites / riscos

- **Cantina e parque:** `cantina_part` e `ParkStatic` são malhas fundidas; a porta da
  cozinha, os armários/geladeira e os bancos não têm nó separado. Não criei proxies
  invisíveis nem dupliquei geometria. Isso está registrado em §8.2.3.
- **Cadeiras da cantina** continuam com pads estáticos; só o venue procedural ganhou
  corpos dinâmicos.
- **Portas do corredor** são físicas mas `locked`; abrir exige um evento de roteiro.
- **Scrape de cadeira** usa `impact` de baixa energia porque o contrato de áudio não
  tem um tipo `scrape` contínuo por objeto. O Agente C pode trocar por um loop se
  quiser; o evento já carrega `finish: 'scrape'`.
- **`handContact` do venue** usa o ponto anterior por mão; se um hand tracking pular
  mais de 35 cm em um frame, o push é descartado (anti-teleporte).

## Review fixes

A revisão da branch `feat/physical-interaction-framework` ganhou regressões
headless que falhavam antes das correções. A revisão também percorreu os
mecanismos e cadeiras adicionados entre `eb999a1` e `7868577`.

| Achado | Correção e verificação |
| --- | --- |
| 1. Armário expulsa conteúdo | `bedroom-wardrobe.js` e `bedroom-physics.js` usam paredes, prateleiras e varão separados, com colisores móveis no referencial das peças e itens apoiados, inicialmente em repouso. O GLB distribuído preserva as 11 posições em até 2 cm durante 5 s, com portas e gaveta fechadas. As peças continuam apoiadas após acordar. |
| 2. Mouse nas portas do armário | O binding usa os IDs dos mecanismos e parte do ângulo físico no início do arrasto. O teste aciona e move as duas folhas. |
| 3. Dedos atravessam parede | `physical-hands.mjs`, `bedroom-solid-contact.js`, `xr-input.js` e `xr-hands.mjs` varrem posições dos dedos e dos pontos de toque a partir do pulso físico. O teste cobre uma ponta a 18 cm do pulso contra uma parede de 22 mm. |
| 4. Dobradiça do notebook | `bedroom-laptop.js` usa a reação angular calculada no batente de abertura. O batente fechado absorve a pressão normal. O teste distingue pressão lenta de 24 mm e arrancamento rápido no limite de abertura. |
| 5. Relógio de áudio | Cada despacho lê o relógio de áudio corrente. `update()` expira vozes de impacto, e dois impactos iguais separados por 310 ms são reproduzidos. |
| 6. Loops órfãos | O copo vazio toca uma ressonância curta. Soltura e queda liberam a voz, emissores inativos começam a desvanecer após 250 ms e a troca de sala ou cena encerra os loops. |
| 7. Áudio das cenas | O mundo do venue registra corpos iniciais e posteriores. O coordenador passa o controlador com o barramento e a trilha, e a desmontagem cancela a assinatura. Impacto e quebra usam o barramento compartilhado. Dobradiças e raspagens das cadeiras usam o mesmo áudio, com cadência individual por cadeira. |
| 8. Porta e transmissão | A origem vem da posição de mundo e dos limites do corredor. O ganho e o passa-baixas seguem a abertura da porta em cada voz, incluindo o envio ao reverb. O teste verifica pelo menos 6 dB de diferença e o corte de agudos no grafo. |
| 9. Maçanetas | Quarto e venue usam torção relativa desde a pega, projetada no eixo da maçaneta. O ferrolho volta a engatar com a maçaneta em repouso e a folha fechada. O movimento da folha vem do arrasto físico. Os testes também cobrem portas e cadeiras do venue fora do alcance da mão. |
| 10. Balde deslocado | `scene-profile-runtime.js` usa centro, orientação e dimensões da caixa autoral para montar o colisor oco. Há casos de corpo centrado e de origem na base. |
| 11. Volume de líquido | `liquid-runtime.mjs` separa as transferências do limite de 48 malhas. A mistura recebe somente o que cabe e o restante publica `liquid` com `kind: 'spill'` e `amount` em litros. O teste conserva o volume com 50 fontes e recipientes vazio, parcial e cheio. |

### Referências aplicadas

- `adaptive-hands/Assets/VRTemplateAssets/Scripts/XRKnob.cs` orientou
  a referência capturada no grab e a torção em um eixo local. O runtime calcula
  a torção a partir do quaternion relativo e entrega o ângulo ao mecanismo de
  retorno. `research/alyx-commentary.md` e os interactables do Godot XR Tools
  orientaram a projeção da trajetória da mão no arco da folha.
- `godot-xr-tools/addons/godot-xr-tools/hands/collision_hand.gd` e
  `adaptive-hands/.../RiggedHand.cs` orientaram a separação da pose rastreada
  e da pose de contato. A varredura de sondas reaproveita a consulta de colisão
  do quarto no Cannon.
- `research/physics-joints-xr.md` e `research/physx-best-practices.md`
  orientaram folgas, apoio e repouso inicial, além da carga de ruptura por
  reação. A dobradiça escalar calcula o impulso angular absorvido pelo batente
  e converte o impulso em torque por subpasso.
- `steam-audio/core/src/core/direct_effect.cpp` e
  `research/liquid-and-audio.md` orientaram o ganho e o filtro de transmissão
  separados no Web Audio, com ataque de 100 ms e liberação de 300 ms. A ideia
  de partículas separadas do volume preserva a superfície inclinada que veio
  de `UnityShaders/Liquid.shader`. O relógio do `AudioContext` dirige os
  intervalos de áudio e a limpeza por frame.

### Verificação e validação restante

`npm test` passou com 571 testes. `npm run build` passou com 165 módulos e
avisos de tamanho de chunk do Vite e compatibilidade entre as versões locais
de npm e Node. No Quest ainda faltam a avaliação visual dos dedos encostados,
a sensação dos mecanismos e a medição do mix, da oclusão e do custo por frame.

## QA visual das pegas do quarto (2026-12-04)

A bancada de Vite e Chromium renderiza as pegas dos props do jogo com a mão
em primeira pessoa. Foram revisadas 216 vistas na matriz de 17 casos, com
controle, tracking sintético, ambas as mãos e os estados da tampa. Os PNGs,
metadados, defeitos ainda visíveis e critérios para Quest estão em
[VISUAL_QA.md](VISUAL_QA.md).

Foram ajustadas as zonas e orientações do pulso, com apoio por baixo de
superfícies finas e a possibilidade de envolver o aro do cesto de cima.
O puxador da porta do armário agora segue a folha e dirige a dobradiça na
pega. Um teste com a geometria entregue do armário cobre aquisição,
movimento e soltura. A revisão ainda encontrou problemas de oposição do
polegar, encaixe dos dedos e interseções. As imagens registram cada caso.

A verificação local executou 576 testes com êxito e gerou o build Vite.
O build manteve o aviso de tamanho de chunk. A aprovação humana em Quest
está pendente.

## Grip round 2 — Contato dos dedos no quarto (2026-12-04)

- A mão de controle e a de tracking usam a mesma zona autoral durante a
  pega. Cada mão, inclusive a de apoio, calcula as rotações dos seus ossos na
  primeira pose da pega e as conserva enquanto acompanha o corpo. O caminho
  por quadro reutiliza os vetores e quaternions da pose.
- O fechamento parte da pose de repouso do rig. Cada falange percorre seu
  arco até encontrar contato, usando amostras ao longo do segmento e uma
  folga de pele de aproximadamente 4 mm somada ao raio do dedo. A consulta
  combina boxes, esferas, cilindros, convexos e malhas triangulares do
  Cannon. A gaveta, a porta e o armário incluem a estrutura atrás do
  puxador. A tampa inclui a base do notebook na captura da pega.
- O polegar busca a face oposta aos dedos e usa as três articulações para
  alcançar o ponto mantendo a folga. Os pontos em
  [bedroom-grips.mjs](../../src/bedroom-grips.mjs) e
  [interaction-profiles.json](../../content/shared/interaction-profiles.json)
  definem o centro e o eixo da parte segurada. A caneca e a garrafa usam
  colisores cilíndricos ajustados ao corpo visível.
- Os casos de regressão cobrem o primeiro contato no arco de fechamento,
  a oposição do polegar, o segmento bloqueado por um painel atrás da
  barra, o afastamento de uma falange bloqueada e as formas do Cannon
  rotacionadas. As três verificações principais falharam quando suas
  correções foram desativadas isoladamente. `npm test` passou com 597 testes.
  `npm run build` passou com o aviso de tamanho de chunk do Vite.
  [Testes de contato](../../tests/finger-contact.test.mjs)
- A revisão de bancada, as falhas que restaram e os links para as 216
  capturas estão em [VISUAL_QA.md](VISUAL_QA.md). A rodada teve 26 pass,
  20 fixed e 22 fail. O desempenho em headset e o gesto nativo de tracking
  ainda exigem validação.

### Referências consultadas

- O limite por dígito de `RiggedHand.cs` guiou a busca de contato.
  `FollowHand.cs` informa como a referência distingue o percurso
  desobstruído do movimento limitado pela geometria.
  [RiggedHand.cs](https://github.com/jeremiah-stevens/adaptive-hands/blob/53f62dbf7023e6c06f9c6c1afdac039e63bc330a/Packages/com.jeremiah-stevens.adaptive-hands/Runtime/Scripts/RiggedHand.cs)
  [FollowHand.cs](https://github.com/jeremiah-stevens/adaptive-hands/blob/53f62dbf7023e6c06f9c6c1afdac039e63bc330a/Packages/com.jeremiah-stevens.adaptive-hands/Runtime/Scripts/FollowHand.cs)
- Godot XR Tools vincula a pose ao ponto de pega e fornece poses para as
  duas mãos. HandsOnVR usa posição e orientação da âncora relativas ao
  objeto e permite substituir a pose e restringir a mão de apoio.
  [Grab point do Godot](https://github.com/GodotVR/godot-xr-tools/blob/6c6189bdfcdf855052ef1aeb9f3e0ec4c7a7eb60/addons/godot-xr-tools/objects/grab_points/grab_point_hand.gd)
  [Poses do Godot](https://github.com/GodotVR/godot-xr-tools/tree/6c6189bdfcdf855052ef1aeb9f3e0ec4c7a7eb60/addons/godot-xr-tools/hands/poses)
  [GrabAnchor.cs](https://github.com/Barliesque/HandsOnVR/blob/eefd0f854453c252f0f60d5ea65d582402febccb/HandsOnVR.Unity/Assets/HandsOnVR/Scripts/Core/GrabAnchor.cs)
- HPTK registra contatos por osso. O comentário de Alyx orientou os
  pontos distintos de apoio da cadeira e a avaliação da pega durante a
  trajetória da tampa.
  [ContactDetectionController.cs](https://github.com/jorgejgnz/HPTK/blob/1b6ff13d34dc1b595cff98f8e790d2e68c2ef202/Runtime/Modules/Part/ContactDetection/ContactDetectionController.cs)
  [Comentário de Alyx](research/alyx-commentary.md)

## Controller fingers (Alyx mapping) — 2026-12-04

- A mão livre do controle agora reproduz o mapeamento de dedos da Alyx a
  partir dos estados analógicos e capacitivos do Touch/Index. O grip fecha
  médio, anelar e mindinho juntos de forma contínua; o gatilho fecha o
  indicador; encostar no gatilho sem apertar deixa o indicador a 30%. O
  polegar desce quando toca o analógico, A/X, B/Y ou o apoio, e sobe quando
  nenhuma dessas superfícies é tocada. Apertar um botão de face recolhe o
  polegar um pouco mais.
- As combinações formam punho, apontar (grip sem toque no gatilho), joia
  (grip + gatilho, polegar solto), pinça (gatilho + polegar) e mão aberta.
  Um filtro exponencial de 50 ms suaviza as transições capacitivas sem
  overshoot; os vetores são reutilizados por quadro, sem alocação no
  caminho de renderização.
- A lógica pura ficou em [controller-fingers.mjs](../../src/controller-fingers.mjs),
  reutilizável por quarto, venue e cantina porque todos passam o mesmo
  `avatarPose`. [main.js](../../src/main.js) lê o layout xr-standard
  (`buttons[0]` gatilho, `[1]` squeeze, `[3]` analógico, `[4]` A/X,
  `[5]` B/Y, `[6]` apoio) e entrega `fingerCurls`/`thumbRaise` no
  `avatarPose`. [avatar-hands.js](../../src/avatar-hands.js) usa o
  mapeamento apenas na mão livre; pegas com `preset`/`contactGrip`/`conform`,
  o gesto de dedo do meio, o apontamento para o celular e o tracking nativo
  continuam com as poses existentes. A aquisição por grip não mudou.
- O polegar ganhou uma componente de abdução em torno do eixo longo da mão,
  além da flexão, para separar "apoiado" de "levantado" (joia).
- [Testes do mapeamento](../../tests/controller-fingers.test.mjs) cobrem
  cada combinação, o toque sem pressão, os quatro sensores do polegar, o
  layout xr-standard, o filtro sem overshoot e a reutilização dos buffers.
  Um teste em [avatar-hands.test.mjs](../../tests/avatar-hands.test.mjs)
  confirma que os valores movem os ossos e que a abdução do polegar age
  fora da flexão. `npm test` passou com 596 testes; `npm run build` passou
  com 167 módulos e o aviso de tamanho de chunk do Vite.
- A conferência visual headless das cinco poses está em
  [controller-fingers/README.md](../evidence/interaction-framework/controller-fingers/README.md).
  O PNG mostra a mão aberta, pinça, punho, apontar e joia. A leitura de
  `touched`, a sensação do filtro e as poses com o controle na mão ainda
  precisam de validação no Quest.

### Referências consultadas

- `OculusTouchInput.cs` confirmou a separação entre gatilho, grip e toque
  capacitivo do polegar, o `SpreadValue` pelas falanges e o lerp curto dos
  valores. `HandEmulator.cs` mostrou o eixo de flexão por osso e o uso de
  `AngleAxis` a partir da rotação de repouso, que orientou o polegar.
  [OculusTouchInput.cs](../../../references/VRPhysicsHands/Scripts/OculusTouchInput.cs)
  [HandEmulator.cs](../../../references/VRPhysicsHands/Scripts/HandEmulator.cs)
  [HandBoneValues.cs](../../../references/VRPhysicsHands/Scripts/HandBoneValues.cs)
- `HandController.cs` lê grip e trigger como features separadas do dispositivo.
  O `hand.gd` do Godot XR Tools mistura as animações de Grip e Trigger, o que
  apoiou manter o indicador independente dos outros dedos.
  [HandController.cs](../../../references/HandsOnVR/HandsOnVR.Unity/Assets/HandsOnVR/Scripts/Core/HandController.cs)
  [hand.gd](../../../references/godot-xr-tools/addons/godot-xr-tools/hands/hand.gd)
- O comentário de Alyx sobre leitura física do corpo e resposta previsível
  guiou a escolha de poses reconhecíveis em vez de valores arbitrários.
  [Comentário de Alyx](research/alyx-commentary.md)

## Grip round 3 + single hand model (2026-12-04)

**Objetivo:** um único modelo de mão (o avatar em primeira pessoa) em todos os
modos, a borda do pulso tampada e a terceira rodada de pegas do quarto. O
trabalho foi retomado de uma árvore de trabalho com alterações não commitadas.

### O que foi feito

- **Modelo de mão único.** `src/main.js` e `src/xr-hands.mjs` desenham a mão
  do avatar em controle, tracking livre, tracking segurando e venue/menu; a mão
  WebXR (GLB) carrega apenas com `?hands=xr` (`enabled`). O tracking usa a mesma
  malha com a correção de quadro do pulso físico (`trackingCorrection`) e as
  sondas de recorte (`clipProbes`) varridas sobre os ossos do avatar já
  adaptados ao pulso de colisão — uma ponta de dedo mais longa não atravessa a
  parede além do ponto seguro. Dois testes em `tests/avatar-hands.test.mjs`
  cobrem “mão livre rastreada usa o avatar e esconde a WebXR por padrão” e
  “ponta rastreada dentro da parede é recortada”.
- **Borda do pulso.** `closeWristCut` em `src/avatar-hands.js` projeta o anel de
  corte do GLB do personagem em um plano e o tampa, fechando a superfície. Um
  teste em `tests/avatar-hands.test.mjs` monta um tubo aberto e confirma que a
  mão extraída não tem arestas de borda.
- **Pegas.** `bedroom-grips.mjs`, `grip-pose.mjs` e `interaction-profiles.json`
  passaram a expor `thumb_direction`, `thumb_center`, `thumb_axis`,
  `thumb_station` e `finger_radius` por zona, e `solveContact` os consome. A
  tampa do notebook registra a base como `movingObstacle` e recalcula a pose
  quando o ângulo muda (`solvedObstacleRotation`), corrigindo a pose fechada
  que ficava em uso após a abertura. O puxador da gaveta voltou aos parâmetros
  da round 2 (a tentativa anterior o havia regredido: mão ao lado da barra,
  indicador espetado).

### Verificação

```bash
npm test          # 600/600
npm run build     # passa; aviso de chunk >500 kB
```

A matriz foi re-renderizada em `docs/evidence/interaction-framework/grips/*/round3/`
e os resultados medidos estão em [VISUAL_QA.md](VISUAL_QA.md): tampa (fixed),
borda do prato (fixed), puxador do armário (fixed), puxador da gaveta
(regressão revertida), alça da caneca (fail, polegar acima) e corpo da caneca
(fail, polegar acima da borda).

### Limites e o que precisa do Quest

- A avaliação desta rodada é quantitativa (JSON de posições dos ossos e
  `phalanx_centerline_clearance_m`), não visual: nenhum PNG foi inspecionado por
  um revisor humano. Os rótulos `fixed`/`fail` medem a mudança em relação à
  round 2 e continuam pendentes de confirmação visual no headset.
- O polegar da alça da caneca e do corpo da caneca segue sem oposição visível;
  o ajuste de `thumb_direction`/`thumb_center` não o assentou nesta rodada e
  precisa de iteração com capturas.
- O polegar do puxador da gaveta permanece atrás/abaixo da barra mesmo com os
  dedos envolvendo a barra por cima.
- O `closeWristCut` foi verificado por teste de fechamento de borda; a aparência
  do tampo em estéreo no Quest (e se o pulso fica oculto pelo antebraço) ainda
  não foi conferida.

## Physics feel + bedroom performance (playtest round) — 2026-12-04

Rodada a partir do playtest no Quest 2: objetos segurados atrasavam em relação
à mão, a pega ficava na pose arbitrária do momento do agarre, arremessar era
difícil, uma quebra podia "explodir" o quarto, e o quarto pesava demais para
72 Hz. Commits: `f1d8d05` (feel), `916b2c7` (física/sono), `eaa72ad`
(batching de cenário).

### Sensação física (`f1d8d05`)

- **Seguir a mão 1:1.** O drive de segurar (`holdDriveOptions`) é normalizado
  por massa (mesma aceleração para todo objeto até a capacidade de uma mão) e
  recebe a velocidade da mão rastreada como feedforward. Só objetos acima do
  orçamento de força ficam para trás/cedem; a regra do objeto pesado (uma mão
  ~2 s e cai, duas mãos seguram) não mudou. A causa principal do atraso era uma
  realimentação: a mão física era puxada para o objeto e o alvo do objeto usava
  o desvio da mão (`gap * .65`), então o atraso se multiplicava (~3×). Agora a
  mão só cede ao objeto, e o desvio só entra no alvo, além de uma zona morta de
  3 cm (`HAND_YIELD_DEADZONE`): parede e peso continuam valendo.
- **Mão física.** Drive linear criticamente amortecido (ganho 25/s, damping
  100/s) com feedforward e termo de correção limitado a 0,5 m/s
  (`maxCorrection`), para não vibrar apertada contra a parede. O drive angular
  manteve os ganhos suaves: com ganhos altos a mão vazia tremia ~1,5 mm contra
  a parede (medido a 72 Hz).
- **Pega autoral por padrão.** No agarre com a mão, um objeto com zonas de
  pega autorais desliza/gira inteiro para a pose autoral em ~120 ms (antes:
  girava, mas deslizava no máximo 4,5 cm). O encaixe dinâmico fica para objetos
  sem zonas e para agarres remotos (raio).
- **Arremesso.** Amostras da mão rastreada, média de 3 em torno do pico numa
  janela de 10 (estilo Alyx); velocidade cheia até a capacidade da mão e queda
  linear acima dela, teto de 9 m/s (antes 6 m/s, com o peso contando desde
  1 kg).
- **Fragmentos.** Nascem com a velocidade do objeto pai + pequena dispersão (antes:
  até 2,2 m/s do impacto), são empurrados para fora de qualquer sólido que
  sobreponham, têm a velocidade limitada por 0,25 s e uma janela sem dano de
  0,3 s em que não quebram outros objetos.

Medido (`tests/physics-feel.test.mjs`, pipeline completo do quarto, mão
rastreada com perfil suave):

| | antes | depois |
|---|---|---|
| desvio garrafa 0,29 kg a 0,6 m/s | 134 mm | 0,3 mm |
| desvio garrafa a 2,5 m/s | 354 mm | 5,2 mm |
| desvio quadro 1,1 kg a 2,5 m/s | 366 mm | 5,2 mm |
| rotação até a pega autoral após 125 ms | 20,9° restantes | < 6° |
| arremesso por cima, 0,3 kg | 3,1 m/s | ≥ 6,5 m/s (~5–8 m) |
| velocidade de nascimento de fragmento | 2,2 m/s | < 1,5 m/s |

Os testes 1–8 de `physics-feel.test.mjs` falham no código anterior (rodados
contra `762bb8e` num worktree separado). Os testes de vizinho intacto e de mão
contra a parede são guardas de regressão (já passavam antes).

### Física do quarto (`916b2c7`)

Causas encontradas com `tools/benchmark-perf.mjs --probe`:

- **Gavetas fora do trilho dentro do passo.** As bandejas são corpos dinâmicos
  cuja pose o slider reescreve a cada passo; dentro do solver, gravidade e
  conteúdo as derrubavam ~1 mm (0,08–0,13 m/s) e a reescrita as levantava de
  volta sob o conteúdo, chutando as 20 bolinhas (restituição 0,77) e as roupas.
  O slider agora trava todos os eixos exceto o do trilho (e o trilho também
  enquanto nada de fora empurra).
- **Gaveta do guarda-roupa dentro da estrutura.** `wde_185` sobrepunha a
  carcaça estática em 7,5 mm; cada passo a empurrava a 0,42 m/s contra as
  roupas. Bandejas deixam de colidir com a estrutura em que estão montadas
  (restrição vazia por par, como as mãos físicas); o trilho segura os limites.
- **Critério de sono do cannon.** Soma |ω| (rad/s) com |v| (m/s): uma bolinha de
  2,6 cm precisava rolar a menos de ~4 mm/s para dormir. Agora o objeto dorme
  por velocidade de superfície (|v| e |ω|·r abaixo de metade do limite durante
  o tempo de sono) ou após três tempos de sono sem transladar (bolinhas presas
  num canto continuavam girando no lugar). Roupas dormem em grupo após 0,85 s
  paradas.
- Iterações do solver 14/18 → 10/12; no máximo 2 subpassos por frame e o
  atraso além de um passo é descartado após um engasgo.

Testes novos (`tests/bedroom-physics-sleep.test.mjs`, os 4 falham em
`f1d8d05`): 20 bolinhas da cena dormem em 3 s, roupa solta assenta e dorme,
bandeja em repouso não sai do trilho no solver, limite de subpassos.

### Renderização (`eaa72ad`)

O export dá um material por cor de tinta: a rua tinha 128 materiais em 140
meshes. Depois do setup, os grupos estáticos (rua, casca do quarto,
acabamentos) compartilham materiais idênticos, fundem as tintas sem textura em
uma malha por rugosidade/metalicidade com a cor em vertex color e juntam o que
sobra por material (`src/bedroom-batching.mjs`). Tudo que se move, alterna
visibilidade, brilha ou é pegável fica intacto.

### Números (build de produção, Chromium headless/SwiftShader, mesma câmera)

`npm run build && node tools/benchmark-perf.mjs`

| | antes (`762bb8e`) | depois (`eaa72ad`) |
|---|---|---|
| draw calls | 985–1007 | 947 |
| triângulos renderizados | 828–838k | 574k |
| programas | 71 | 74 |
| geometrias | 392–414 | 353 |
| corpos / iterações do solver | 166 / 14 | 166 / 10 |
| tick de física por frame de 72 Hz | 3,0 ms | 1,7 ms |
| `world.step` (1/120 s) | 1,5 ms | 0,9 ms |
| dinâmicos acordados após 4 s | 36 de 95 | 2 (lápis e outro objeto ainda assentando) |
| acordados 6 s após acordar tudo | — | 0 |

As capturas antes/depois do quarto são iguais (diferença média 0,05/255; o
máximo vem do tráfego animado).

### Limites e o que precisa do Quest

- **Draw calls continuam longe da meta (~150–200).** O que sobra é dominado por
  objetos individualmente móveis: 153 meshes de props soltos, 123 dos objetos do
  guia, 73 de roupas/cama (skinned), 56 de porta/gavetas, ~50 de pedestres e 71
  de efeitos externos (shaders transparentes). O próximo passo é `BatchedMesh`
  por material para os props (pose escrita por instância a partir da física) e
  esconder conteúdo de gavetas e interior do guarda-roupa quando fechados; não
  coube nesta rodada.
- **Dizimação da rua.** As malhas de tinta da rua têm até 62k triângulos cada,
  mas o GLB-fonte intocado (`assets/source/bedroom/scene.glb.gz`) não está no
  repositório, então `scripts/optimize-assets.mjs scene` não pode ser rodado de
  novo sem simplificar duas vezes. A rua só é desenhada com a janela em vista.
- **Validar no Quest 2:** sensação de segurar/arremessar (ganhos medidos só em
  simulação), estabilidade da mão apertada contra parede/mesa a 72 Hz com
  1–2 subpassos alternados, a pega autoral deslizando objetos grandes (o
  caderno chega a mover ~21 cm o centro ao girar para a pega), quebra de
  cerâmica sobre a mesa ao lado de outros objetos, e o tempo real de física por
  frame (o benchmark é desktop/SwiftShader).
- `tools/benchmark-perf.mjs` ganhou uma fase "acordar tudo e reassentar" e o
  modo `--probe <arquivo>`; `?perf`/`?benchmark` expõem `window.__wde` no build
  de produção.

## Quest 2 performance (date, night, stress) — 2026-12-04

Relatos do Quest: "ao entrar no encontro o jogo congela", "ir para a noite
trava". Medido em Chromium headless sobre o build de produção (GPU real via
ANGLE/GL, cache de shaders frio) com o novo harness `npm run perf`.

### Causas encontradas (perfil de CPU via CDP)

- **Entrar no encontro:** o primeiro quadro do salão compilava/linkava todos os
  programas de shader de forma síncrona (`getProgramInfoLog` esperando o
  driver), incluindo as variantes de profundidade da sombra para cada
  personagem skinned, e subia todas as texturas no mesmo quadro (três mapas
  2048² só no jogo de sushi). Resultado: tarefas de 0,9–1,5 s no desktop
  (minutos de headset congelado no Quest). Além disso `change()` lançava
  exceção no primeiro encontro (`previous.clear()` com o `Map` sombreado), o
  que deixava o salão meio montado.
- **Ir para a noite:** luzes ligadas/desligadas por `visible` mudavam a
  contagem por tipo (dia: 2 pontuais + 1 spot + 2 direcionais; noite: 5 + 3 +
  1). O three.js grava essas contagens na chave de cada programa, então ~70
  programas do quarto recompilavam num único quadro: **5,2–6,9 s**.
- **Durante o encontro:** sombra em tempo real (passe extra que re-skinava
  todos os personagens, dobrando draw calls), duas portas do salão sem sono
  rodando SAT caixa-caixa contra o batente a cada subpasso, e 28 esqueletos
  para 7 conjuntos de ossos (cada um recalcula matrizes e reenvia a textura de
  ossos a cada quadro).

### O que mudou

- `src/date/venue-warmup.mjs`: com o fade segurado no preto (rastreamento da
  cabeça continua), compila a cena montada com `KHR_parallel_shader_compile`
  em blocos sem luz (mesmas chaves de cache dos quadros reais), sobe texturas
  em fatias de ~4 ms (limitadas a 1024 px via `createImageBitmap`), pré-calcula
  esferas de bounding dos skinned e executa o "first use" de cada programa.
  Só a camada do fade é renderizada enquanto isso. `coordinator.js` segura o
  corte até a promessa resolver (com timeout de 15 s).
- `createVenue` cede o event loop entre as fases pesadas (`setTimeout`, porque
  o rAF da janela não roda em sessão XR); a ambiência do salão começa uma
  tarefa depois do swap.
- Encontros sem passe de sombra em tempo real (`?dateShadows` reativa para
  comparação no desktop). O quarto já é desmontado (`root.removeFromParent()`)
  e a física do quarto não avança durante o encontro — agora coberto por teste
  e pelo harness (`bedroomMounted 0`, `bedroomPhysicsSteps 0`).
- `src/light-budget.mjs`: no quarto/corredor, por quadro, mantém só as
  `cap` luzes mais influentes por tipo (2 pontuais, nenhum spot sem sombra; os
  postes da rua ficam só no emissivo), escondendo o resto apenas durante o
  render e com histerese. As contagens por tipo ficam iguais de dia, de noite,
  com abajures ligados e andando pelo corredor; o espelho (camada 27) vê o
  mesmo conjunto. O preenchimento padrão do A-Frame escurece por intensidade,
  não por visibilidade. Depois do load, o conteúdo ainda escondido (corredor,
  loja, fragmentos) é pré-compilado em segundo plano.
- Salão: portas ignoram pares de broadphase com a arquitetura estática (os
  limites da dobradiça já seguram o giro); peças de cada personagem com os
  mesmos ossos compartilham um `Skeleton` (28 → 8).

### Harness (`npm run perf`)

`tools/perf/run.mjs` roda, numa página só e na ordem do jogo: quarto parado →
estresse (93 objetos arremessados/derrubados, frágeis batidos no chão, líquidos
virados) → troca para noite → noite → entrada no encontro → encontro rodando
30 s → volta ao quarto, para cada salão (`--venue rafa,bia,luiza,caio`).
Relata maior long task, TBT, CPU por quadro (média/p95, `tick` + todos os
passes de render), draw calls, triângulos, programas usados no quadro, luzes
por fragmento, skinned visíveis e corpos acordados. Falha (exit 1) em
violação de orçamento; `--no-fail`, `--json`, `--screenshots`, `--gpu`.

Escala assumida (`tools/perf/budgets.mjs`): o Quest 2 tem ~11 ms de main thread
por quadro a 72 Hz e roda este JavaScript ~5x mais devagar que o desktop de
referência → CPU de quadro ≤ 2,5 ms (p95 ≤ 4 ms) aqui; long task de 50 ms aqui
≈ 250 ms no headset (~18 quadros perdidos), então transições não podem passar
de 50 ms. Contadores são por vista (o headset renderiza duas). Tempo de GPU não
é medido. Regras estruturais em `tests/quest-perf-rules.test.mjs`.

### Antes → depois (mesma máquina, mesmo harness; antes = HEAD `b9f7776` só com a correção da exceção em `change()`)

| cenário | maxLT ms | TBT ms | CPU avg/p95 ms | draw calls | triângulos | programas | luzes | skinned | awake |
|---|---|---|---|---|---|---|---|---|---|
| bedroom-idle | 51 → 58 | 1 → 8 | 24.3/36.5 → 34.4/44.9 | 996 → 996 | 1006k → 1006k | 53 → 62 | 5 → 5 | 120 → 120 | 12 → 12 |
| bedroom-stress | 145 → 192 | 250 → 666 | 28.5/47.6 → 51.5/84.3 | 1439 → 1437 | 1020k → 1020k | 52 → 59 | 5 → 5 | 120 → 120 | 32 → 55 |
| night-switch | 6888 → 98 | 6838 → 48 | 3453.1/6888.2 → 34.8/41.3 | 585 → 622 | 915k → 930k | 60 → 64 | 9 → 4 | 120 → 120 | 32 → 42 |
| night | 69 → 50 | 19 → 0 | 17.2/28 → 31.1/40 | 586 → 604 | 915k → 931k | 60 → 64 | 9 → 4 | 134 → 134 | 22 → 31 |
| date-entry/rafa | 1165 → 96 | 1399 → 73 | 23.8/27.5 → 10.4/24.1 | 584 → 604 | 913k → 930k | 17 → 15 | 5 → 5 | 58 → 58 | 18 → 27 |
| date-running/rafa | 179 → 0 | 1717 → 0 | 15.2/34.6 → 7.8/14.4 | 414 → 207 | 223k → 102k | 17 → 15 | 5 → 5 | 58 → 58 | 18 → 27 |
| return-bedroom/rafa | 78 → 0 | 28 → 0 | 26.6/39.1 → 18.5/33.3 | 534 → 560 | 905k → 923k | 52 → 57 | 5 → 5 | 119 → 105 | 17 → 21 |
| date-entry/bia | 1228 → 114 | 1400 → 64 | 23.5/34.1 → 9.7/24.3 | 542 → 569 | 905k → 923k | 19 → 20 | 5 → 5 | 63 → 63 | 16 → 19 |
| date-running/bia | 51 → 59 | 1 → 9 | 7.9/12.1 → 6.2/9.2 | 279 → 155 | 268k → 205k | 19 → 20 | 5 → 5 | 52 → 63 | 16 → 19 |
| return-bedroom/bia | 0 → 0 | 0 → 0 | 17.4/28.7 → 15.4/22.9 | 534 → 561 | 905k → 923k | 51 → 57 | 5 → 5 | 105 → 105 | 13 → 18 |
| date-entry/luiza | 1543 → 103 | 1639 → 53 | 31.2/37.1 → 11.9/22.1 | 542 → 532 | 905k → 910k | 18 → 17 | 6 → 6 | 74 → 74 | 12 → 17 |
| date-running/luiza | 0 → 0 | 0 → 0 | 11.3/21 → 7.8/14.1 | 473 → 262 | 177k → 79k | 18 → 17 | 6 → 6 | 74 → 74 | 12 → 17 |
| return-bedroom/luiza | 0 → 0 | 0 → 0 | 16.5/26.6 → 14.7/23.8 | 532 → 516 | 903k → 904k | 51 → 57 | 5 → 5 | 105 → 95 | 12 → 12 |
| date-entry/caio | 912 → 64 | 977 → 14 | 15.8/25.6 → 7.9/18.8 | 497 → 524 | 886k → 904k | 16 → 18 | 2 → 2 | 65 → 65 | 12 → 12 |
| date-running/caio | 64 → 0 | 19 → 0 | 10.7/20.7 → 5.6/9.1 | 340 → 122 | 262k → 166k | 17 → 18 | 2 → 2 | 65 → 65 | 12 → 12 |
| return-bedroom/caio | 59 → 0 | 9 → 0 | 25.2/36.8 → 17.4/33.3 | 489 → 516 | 886k → 904k | 50 → 57 | 5 → 5 | 95 → 95 | 12 → 12 |

Rodadas repetidas lado a lado: troca para noite 5309/5217 ms → 54/69 ms; quarto
parado e estresse ficam dentro do ruído (a máquina estava com load 4–13 por
causa do outro agente; CPU de quadro do quarto variou 22–34 ms entre rodadas).
Visual conferido por screenshot: salões e quarto noturno iguais ao antes; o
piquenique só perde sombras de contato sutis.

### O que ainda estoura o orçamento

- **CPU do encontro rodando:** 5,6–7,8 ms/quadro no desktop (orçamento 2,5).
  ~58% é submissão de draw calls, ~25% o tick do salão (`updateActor`, física
  do salão, faces), ~10% matrizes de ossos. Próximo passo: fundir as 10–13
  peças de cor chapada de cada personagem numa malha só com cor por vértice
  (≈ −40 draw calls; exige adaptar `face-rig.js` e o tingimento das balas que
  procuram peças por nome de material) e animar NPCs distantes em taxa menor.
- **Skinned visíveis:** 58–74 (orçamento 24) pelo mesmo motivo.
- **Luzes no encontro:** 5–6 (2 direcionais + 3–4 pontuais/spot); não mexi no
  visual autoral dos salões.
- **Entrada no encontro:** 64–114 ms de maior tarefa (orçamento 50). O que
  sobra são quadros do quarto noturno (20–35 ms de CPU por si só) somados a
  fatias da montagem; o custo do quarto é do outro agente (espelho/Reflector
  ~20–40 ms/s, física, ~1000 draw calls).
- **Quarto:** 996 draw calls, ~1M triângulos, 120 skinned (pedestres da rua),
  corpos que não dormem depois do estresse (36–55) — escopo "bedroom perf".
- A porta de entrada do salão continua oscilando a 0,136 m/s mesmo sem contato
  com o batente: vem da trava/drive em `scene-mechanisms.mjs`.

### Validar no Quest 2

Tempo real de link de shader no Adreno 650 durante o fade (o timeout de 15 s
segura o pior caso), taxa de preenchimento/GPU com 5 luzes por fragmento e
sombras desligadas, uso de memória de textura após o limite de 1024 px,
throttling térmico num encontro de vários minutos, e se o fade preto mais
longo (1–3 s) é confortável.

## Bedroom draw calls (Quest 2) — 2026-12-04

Rodada para tirar o quarto da casa dos 900 draw calls sem perder a
interatividade: cada prop continua um corpo rígido próprio, quebrável, pegável e
com física/áudio. Commit `c6aa0a7`.

### O que mudou

- **Gavetas e armário fechados escondem o conteúdo** (`src/bedroom-container-hiding.mjs`).
  As seis gavetas e a cavidade do armário ganham uma caixa local; enquanto o
  trilho não abre ~3,5 cm (ou as duas portas do armário não abrem ~2% do arco),
  os props que começam dentro da caixa saem do render. O corpo continua
  simulado; ao abrir, ao ser segurado ou ao ser tirado da caixa, o mesh volta.
  Na inicialização, 46 props ficam ocultos (as 20 bolinhas, as roupas dobradas,
  o sapo, a caixa de dentes, etc.) e o interior do armário não é desenhado.
- **Batching dos opacos por material** (`src/bedroom-prop-batching.mjs`). Todo mesh
  opaco, não-skinned e sem morph vira uma instância de um `THREE.BatchedMesh` por
  assinatura de material; meshes multi-material são divididos por grupo. 683
  meshes de origem saem das camadas de câmera e passam a viver na camada 30,
  privada, onde o ray picker principal as enxerga. A matriz de cada instância é
  copiada do `matrixWorld` do mesh de origem (só quando muda), então pegar,
  arremessar, quebrar, teclar e abrir gaveta continuam funcionando. Meshes com
  material trocado por mesh (tela do celular/monitor/LCD), cortinas com shader
  próprio, vidro/transparente e o monstro do corredor (opacidade animada) ficam
  de fora. Resultado: 95 batches, 988 instâncias.
- **Um programa por acabamento `Surface`.** O `strength` do shader procedural
  virou uniforme (`wdeSurfaceStrength`) e a `customProgramCacheKey` deixou de
  incluir o valor; todos os acabamentos compartilham o mesmo programa.
- **LOD da rua** (`src/bedroom-street-lod.mjs`). O mesh de tinta fundida da rua
  (367.498 triângulos) é simplificado uma vez no carregamento com
  `meshoptimizer` (attribute-aware em cor/UV/normal) para 73.490 triângulos
  (~0,5–0,8 s no Chromium/SwiftShader desktop). A rua só é desenhada com a janela
  em vista e é vista a 8–25 m através do vidro.
- **Montanhas em uma malha.** Os 13 grupos de `MountainHaze` usavam um
  `ShaderMaterial` com uniform de tint cada; o tint foi para um atributo de
  vértice e as 39 peças estão em uma malha só.
- **Dois pedestres em vez de quatro.** Cada pedestre é 14–15 draw calls
  skinned; as quatro rotas apareciam ao mesmo tempo pela janela.

### Números (mesma câmera, build de produção, Chromium headless)

`renderer.info` limpo depois de um `renderer.render` manual (o benchmark antigo
lia o contador no meio do passe aninhado do espelho, o que inflava/alterava a
leitura). Modo XR: o `Reflector` desktop é desligado e o espelho estéreo plano
entra, como no headset. Câmera inicial (voltada para a janela/escrivaninha):

| | antes (`564c7be`) | depois (`c6aa0a7`) |
|---|---|---|
| draw calls | 854 | **184** |
| triângulos renderizados | 832.700 | **447.352** |
| programas | 74 | **59** |
| geometrias | 356 | **202** |
| meshes desenhadas | 855 | **262** |

Outras duas câmeras fixas (mesmo harness):

| câmera | draw calls antes → depois | triângulos antes → depois |
|---|---|---|
| janela, aproximada | 765 → 145 | 785.558 → 400.210 |
| quarto (armário/cama) | 314 → 131 | 663.238 → 347.176 |
| escrivaninha | 684 → 138 | 716.062 → 385.538 |

### Verificação visual

Capturas PNG do canvas nas três câmeras, com carros/pedestres/nuvens/pássaros
ocultos para a cena ficar determinística, comparadas pixel a pixel (`sharp`):

| câmera | diferença média /255 | pixels com delta > 8 | delta máximo |
|---|---|---|---|
| janela | 0,017 | 0,052% | 158 |
| quarto | 0,008 | 0,018% | 168 |
| escrivaninha | 0,032 | 0,086% | 161 |

A diferença vem das bordas do LOD da rua e de normais de objetos com escala não
uniforme ao virarem instâncias; nenhuma silhueta de prop sumiu e a comparação
visual lado a lado não mostra mudança de layout.

### Testes

`npm test` em um worktree limpo com só esta mudança: 643 testes (642 passam, 1
skip nativo), incluindo os novos:

- `tests/bedroom-prop-batching.test.mjs`: o prop batido segue o corpo, continua
  atingível pelo raio, some quando escondido, materiais idênticos compartilham
  um batch com os mesmos parâmetros, multi-material vira uma instância por grupo,
  material único/transparente/skinned ficam de fora.
- `tests/bedroom-container-hiding.test.mjs`: gaveta fechada esconde, abrir mostra,
  prop segurado/tirado da caixa aparece, e o interior do armário só aparece com
  porta aberta.
- `tests/bedroom-street-lod.test.mjs`: a decimação reduz triângulos de verdade,
  preserva índice/mesh e reconstrói os bounds.

`npm run build` passa.

### Limites e o que precisa do Quest

- **Folga pequena:** 184 draw calls / 447k triângulos na vista inicial. Em XR
  cada olho é desenhado; se o renderer contar os dois olhos, o número do headset
  dobra e a meta de 450k fica no limite. Validar `renderer.info` no Quest com
  `?perf`.
- **95 batches** ainda é muito para 72 Hz; os maiores grupos restantes são a
  rua texturizada (16 materiais únicos), os shaders transparentes externos, os
  dois pedestres e os acabamentos `Surface` do quarto.
- **LOD da rua a 20%** precisa de conferência estereoscópica: a comparação
  headless é 2D e a rua aparece pequena atrás do vidro. Verificar costuras entre
  fachadas e o recorte da silhueta dos prédios.
- **BatchedMesh em WebXR:** as instâncias foram mantidas na camada 27 do espelho
  estéreo e as matrizes são atualizadas no tick; confirmar que o Quest não perde
  instância entre os olhos e que a ordem de profundidade dos poucos transparentes
  (vidro da garrafa/luminária) continua correta.
- **Interação:** validar no headset que pegar/arremessar props batidos não tem
  atraso perceptível, que o teclado do notebook ainda afunda tecla por tecla,
  que quebrar cerâmica/teclado mostra os fragmentos e que abrir/fechar gaveta
  com roupa na borda não faz o conteúdo piscar.
- **Custo de carregamento:** a decimação da rua custa ~0,5 s no desktop; medir no
  Quest (a tela de carregamento já cobre o trabalho, mas o tempo total importa).

## Grip round 4 · 4 de dezembro de 2026

O solver procura uma superfície alcançável para o polegar no lado oposto
aos dedos e avalia as três falanges juntas nas barras estreitas. A alça e
o corpo da caneca, o puxador da gaveta e a maçaneta direita receberam poses
corrigidas. O polegar do prato voltou a apoiar a borda. O fechamento do
pulso passou a usar um teste de área relativo às dimensões do corte.
Implementação e evidência no commit `ea9d8e7`.

A revisão comparou 216 vistas da bancada com a rodada anterior. Nas 68
combinações, foram **52 pass, 12 fixed e 4 fail**. As quatro falhas estão
no puxador do armário. Há oposição do polegar e fechamento lateral, mas
o vão de cerca de 1 mm entre o puxador e a folha impede a passagem completa
dos dedos. A matriz e as capturas estão na [QA visual](VISUAL_QA.md#grip-round-4--4-de-dezembro-de-2026).

Os 16 testes de QA passaram. Eles cobrem o solver, a oposição nas capturas
das duas entradas e a malha fechada das duas mãos dos seis avatares.
`npm test` e `npm run build` passaram na cópia isolada do commit
`564c7be` com as mudanças de pega. No checkout compartilhado, o build
passou e `tests/audio-design.test.mjs` falhou no nível de volume de uma
faixa pendente da ambiência do quarto.

A validação no Quest deve conferir controles e tracking nativos, incluindo
a aquisição, a soltura, a continuidade ao mover os mecanismos, a torção do
pulso e o tempo para resolver o contato no primeiro quadro da pega.

## Quest 2 performance follow-up — 2026-12-04

Segunda rodada sobre o harness `npm run perf`, agora medida contra o build do
commit que fechou os draw calls do quarto (`092c1da`). O código desta rodada
entrou no mesmo commit compartilhado; esta seção foi commitada depois.

### O que mudou

- **Personagens do encontro:** `src/date/character-merge.mjs` funde as 9–17
  peças de cor chapada de cada personagem numa única `SkinnedMesh` com as cores
  dos materiais gravadas em `COLOR_0`. Cada peça de origem vira uma *região*
  (`userData.regions`: intervalo de vértices/índices, nome da malha e material),
  que é como `face-rig.js` agora acha a pele da cabeça, os olhos e as
  sobrancelhas. O tingimento de QTE (`tintWorld`) atualiza o atributo de cor por
  região, porque o material da paleta é branco.
- **Tick do salão:** `updateActor` parou de alocar `slice/map/reduce/filter` por
  personagem e por quadro; anda os segmentos da rota no lugar, reusa a lista de
  ocupantes, pula atores invisíveis e anima os extras a 30 Hz (data e garçom
  continuam por quadro). O IK de assento deixou de refazer a cadeia de ossos até
  a raiz a cada osso.
- **Luzes:** `venueLightCaps()` mantém no máximo duas luzes locais por salão
  (bar: o spot da mesa + um ponto). Os letreiros/luminárias continuam emissivos.
- **Entrada do encontro:** o warm-up desliga `renderer.debug.checkShaderErrors`
  durante o primeiro uso dos programas (cada `getProgramInfoLog` custava ~70 ms
  no frame) e o primeiro `AudioContext` é aquecido na tela de carregamento
  (`audio-warmup.mjs`; a primeira construção custa 60–80 ms). O maior trecho
  ocupado de JS da transição caiu para 20–30 ms no perfil.
- **Espelho:** reflexo em 192×300, atualizado a cada 2–12 quadros conforme
  distância e direção do olhar, só até 9 m e sem props pequenos (<6 cm) na
  camada 27. No Quest o passe continua desligado (plano estéreo estático).
- **Porta do salão:** o corpo do hinge não tinha fator linear zerado; a gravidade
  acumulava 9,82/72 = 0,136 m/s entre a projeção de um passo e a leitura do
  seguinte. O teste `tests/venue-door-drift.test.mjs` fixa o repouso.
- **Corpos do quarto:** as folhas de mecanismo (porta, gavetas, armário) voltaram
  a poder dormir e acordam no `push`/`drive`; bolas de borracha ganharam
  resistência ao rolamento; props e fragmentos dormem após 1,6 s dentro de uma
  esfera de 3 cm. Resultado do estresse em 10 s: 44 → 9–24 acordados (o restante
  são fragmentos e roupas que ainda oscilam; nenhum mecanismo fica preso).

### Antes → depois (mesma máquina; antes = build do commit `092c1da` sem esta rodada)

| cenário | maxLT ms | CPU avg/p95 ms | draw calls | skinned | luzes |
|---|---|---|---|---|---|
| bedroom-idle | 78 → 0 | 32,4/49 → 18,0/27,1 | 236 → 232 | 55 → 55 | 5 → 5 |
| bedroom-stress (10 s depois) | 181 → 158 | 47,8/70,8 → 31,3/45,8 | 361 → 361 | 110 → 110 | 5 → 5 |
| night | 54 → 0–55 | 28,3/42 → 17,7/27,6 | 297 → 345 | 110 → 110 | 4 → 4 |
| date-entry/rafa | 105 → 64–80 | 13,3/33,9 → 11,2/27,5 | 281 → 345 | 58 → 17 | 5 → 4 |
| date-running/rafa | 0 → 0–205* | 6,9/11,9 → 6,4–7,9/15,2 | 207 → 165 | 58 → 17 | 5 → 4 |
| date-running/bia | 0 → 0–71* | 7,3/13,9 → 6,4/12,1 | 155 → 131 | 52 → 16 | 5 → 4 |
| date-running/luiza | 0 → 0–70* | 9,3/16,2 → 5,9/10,7 | 262 → 176 | 74 → 17 | 6 → 4 |
| date-running/caio | 81 → 0–50* | 10,7/20,5 → 4,4/8,4 | 122 → 74 | 65 → 17 | 2 → 2 |
| date-entry/perfil (maior trecho JS) | ~105 → 28 | — | — | — | — |

\* As rodadas finais dividiram a máquina com os outros agentes (load average
15–18, builds e benchmarks concorrentes). Os valores baixos de CPU são os das
rodadas menos carregadas; os picos de long task em `date-running` são ruído de
GC/compilação de outro processo, não aparecem no perfil de CPU (maior trecho de
JS do salão rodando: 20–30 ms). O antes/depois de draw calls, triângulos,
skinned e luzes não depende de carga.

### O que ainda estoura

- **CPU do encontro rodando:** 4,4–7,9 ms/quadro (orçamento 2,5). O tick caiu
  de ~3,4 para ~1,5 ms; o resto é submissão de render (165 draw calls no rafa,
  176 no luiza) e programas. Os personagens já são uma malha por ator e as luzes
  estão no orçamento; para chegar a 2,5 ms seria preciso fundir também a
  arquitetura/props estáticos restantes por material e reduzir os passes de HUD.
- **Entrada do encontro:** o maior trecho de JS agora é 20–30 ms, mas o harness
  ainda registrou 64–135 ms em rodadas com a máquina carregada; o teto de 50 ms
  não é estável nesse checkout compartilhado. Sem carga, o perfil não mostra
  nenhum trecho acima de 30 ms.
- **Skinned do quarto:** 110 no estresse (orçamento 24) continua sendo pedestres
  da rua e avatar, escopo do agente de draw calls.
- **Corpos acordados após 10 s:** 9–24, acima de 4. Os mecanismos não ficam mais
  presos; o que sobra são bolas/fragmentos/roupas que ainda oscilam. Em 25 s o
  número cai para ~3.

### Verificação visual

Screenshots antes/depois do mesmo harness (`--screenshots`) e diferença média
absoluta por pixel (0–255): quarto parado 0,03; encontro rafa 0,74 (0,84% dos
pixels >12); bia 0,34 (0,50%); caio 0,34 (0,66%); luiza 3,93 (4,52%, o bar perde
parte do preenchimento dos neons, que continuam emissivos). Nenhuma diferença
estrutural nos personagens: faces, olhos e roupas continuam nas regiões certas.

### Validar no Quest 2

- Malha fundida com cores por vértice em estereoscopia: conferir costura de
  normais nas emendas das peças e se o tom não muda entre os olhos.
- `face-rig` por região depois da fusão: piscada, gaze e fala nos quatro dates e
  nos convidados; o teste headless cobre calibração e índice restaurado, não a
  aparência final.
- Espelho a 192×300 e 2–12 Hz: confirmar que a atualização escalonada não
  aparenta atraso ao mover a cabeça perto dele.
- Porta/gavetas que dormem: empurrar, pegar a maçaneta e abrir logo depois de
  minutos parado; o `wakeUp` cobre, mas só o headset confirma a sensação.
- Áudio aquecido na tela de carregamento em navegador com autoplay bloqueado.
- Física do estresse: se as bolas ainda rolam demais com a resistência ao
  rolamento nova, ajustar os coeficientes no Quest (o harness não mede GPU).

## Polegar do controle corrigido

A mão livre usa um eixo de flexão próprio do polegar, espelhado entre as
duas mãos. Ao soltar o polegar, a ponta se estende pelo lado do indicador.
Com toque, ela se aproxima das falanges médias no punho. Pressionar um
botão aprofunda a flexão, inclusive quando o controle só informa a pressão.

Os testes usam o rig do `PlayerMan.glb` nas duas mãos. A
[comparação de bancada](../evidence/interaction-framework/controller-fingers/README.md)
mostra abertura, pinça, punho, indicador apontado e joia. No Quest, falta
verificar as transições capacitivas e o enquadramento em primeira pessoa.

## Puxador do armário · 4 de dezembro de 2026

O puxador do armário era uma única malha do GLB com a face posterior a cerca
de 1 mm da folha, sem espaço para as falanges. O `src/bedroom-wardrobe.js`
agora remove essa malha e autora uma barra de 16 mm de diâmetro e 160 mm de
comprimento com o eixo a 33 mm da folha: 25 mm de vão até a porta e 41 mm até
a frente. Dois postes de 5 mm e dois pés de 11 mm ligam a barra à folha; eles
ficam fora da hierarquia da porta e copiam a matriz do batente, para não
reengrossar o colisor. O corpo de pega é só a barra (`contact_grip` centrado
nela), então o vão atrás fica livre, e o hinge continua usando a folha fina.

A bancada refez 12 capturas em `docs/evidence/interaction-framework/grips/wardrobe-handle/round5/`
e os JSONs mostram os dedos atrás da barra e o polegar na frente: pontas entre
-18,3 e -22,7 mm no eixo local (barra em -8..+8 mm, folha em -33 mm) e polegar
em +18,5 mm. A folga mínima da falange é 7,7 mm no indicador; as demais ficam
entre 8,5 e 9,0 mm. A matriz de QA registra as quatro células como
**pending visual review**, porque a revisão das imagens ainda não foi feita.
`tests/wardrobe-handle-standoff.test.mjs` fixa o vão de 25 mm, o diâmetro, o
colisor da barra e o ponto de pega na face frontal. `npm test` (668 testes) e
`npm run build` passaram.

## QA em jogo · 4 de dezembro de 2026

Harness headless novo em `tools/game-qa/` (8 cenários, um processo por cenário)
contra o build de produção em `dist-qa/` com `?perf`, usando o mesmo servidor
estático e CDP do harness de performance. `npm run qa:game` roda tudo e grava um
PNG por cenário em `docs/evidence/interaction-framework/game-qa/`; o resultado
detalhado está em [GAME_QA.md](GAME_QA.md). Placar: **8/8 PASS** — beber
(normal do líquido 0,952–0,999, 7 swallows, áudio chamado 55×), carregar prato
(3/3 biscoitos, 0,845 m a 0,998 m/s), peso (monitor solta em 1,99 s; cadeira
segura com 2 mãos após 3,61 s), arremesso (3 m/s→3,15; 6 m/s→6,30; cadeira
6 m/s→3,45), notebook (apoio 0,00 cm, abre 70,1°, 5 fragmentos sem reação em
cadeia), armário (porta 62,7°, camiseta arremessada), porta (maçaneta 33,3°,
abre 48,4%, mão para 13,97 cm antes da parede) e tapa (bolinha 81,9 cm a
3,81 m/s sem grab).

Dois bugs de física apareceram e foram corrigidos com regressão em
`tests/interaction-qa-fixes.test.mjs`: o drive de um contêiner agora compensa
também a massa dos conteúdos apoiados (`driveBody({ mass })` +
`carriedContentMass` em `bedroom-physics.js`) e os conteúdos são acordados a
cada passo enquanto o contêiner está na mão (antes dormiam e prendiam o corpo no
solver). `npm test` (670) e `npm run build` passam.

## Revisão visual do armário e do QA em jogo · 4 de dezembro de 2026

Barra, postes e pés agora acompanham cada folha no lote de malhas. O colisor
da folha ignora o conjunto do puxador e a pega continua na barra, com 25 mm
de vão. A bancada passou a desenhar as malhas clonadas e as 12 vistas da
rodada 5 foram revisadas. O build mostrou as duas folhas abertas pelos
puxadores, com as roupas visíveis.

Os oito PNGs foram refeitos no quarto com as câmeras em coordenadas de mundo.
O tapa passou a exigir contato com a bola apoiada na mesa. No notebook, os
colisores dos cacos agora usam a escala do GLB. Resultados e limites das
medições em [GAME_QA.md](GAME_QA.md).

## Troca de cenários e personagens — 2026-12-04

Branch `feat/new-maps-characters`. Inventário completo, tabelas e evidências em
[`ASSET_SWAP.md`](ASSET_SWAP.md).

### O que mudou

- **Sushi:** `japones.blend` v3 (Isa) substitui o salão procedural e os 15 GLBs
  de banco de assets. Luz num lightmap Cycles 2048² (lanternas do autor como
  sombreadoras no bake, lanternas emissivas à parte), 2 point lights.
- **Bar:** o Boteco da Esquina (`bar-de-rua.blend`) com bake por vértice e as
  texturas da Isa (os UVs se perdiam no join; o asfalto estava atrás de um mix).
- **Bistrô / parque:** reconstruídos com menos decimação (Cantina 164 → 200 k na
  sala; parque com o chão perto da toalha como autoral). Cachorro dálmata e NPCs
  novos no parque.
- **Personagens:** Paty vira a Bia (29,9 k triângulos); Kenji, Yuki, Tiago,
  Bia garçonete, dois clientes do bar e dois do parque, todos com o esqueleto
  comum, 8 clipes e ossos de rosto. Cowgirl/Roxo/Topete ganharam rosto que pisca
  e fala sobre os próprios olhos/boca modelados (`createModelledFaceRig`).
- **IK de assento:** pernas curtas não esticam mais até o pé plantado; altura do
  assento do bistrô vem do colisor da Cantina.
- **Cachorro:** idle exportava congelado (chaves Euler descartadas); corrigido.
- **Líquidos:** 15 recipientes de vidro dos venues sem o líquido assado, com
  casco translúcido só no material de vidro (`shellMaterials`) e anéis
  internos medidos na fonte.
- **Código morto:** casca procedural dos salões, fallbacks de mesa/cadeira/vela,
  `VENUE_MODELS`, `dressVenueShell`, `makeVenueSign`, `drawVenuePrint`; o
  bistrô deixou de baixar ~20 GLBs que não mostrava.

### Desempenho (date-running)

| venue | draw calls | triângulos | CPU avg/p95 ms |
|---|---|---|---|
| sushi | 120 → 115 | 192 664 → 285 546 | 3,2 / 4,3 |
| bistrô | 130 → 129 | 205 537 → 312 880 | 2,6 / 3,7 |
| bar | 96 → 90 | 237 148 → 279 929 | 3,8 / 6,4 |
| piquenique | 74 → 74 | 187 238 → 193 701 | 2,1–2,4 / 3,1–3,7 |

Comparado ao "Quest 2 performance follow-up" (165 / 131 / 176 / 74 draw calls,
4,4–7,9 ms): menos draw calls em todos os salões assados e CPU na mesma faixa ou
menor, com mais triângulos (orçamento 500 k). A entrada do primeiro encontro
continua em 55–73 ms de long task (compilação a frio), como antes; os seguintes
ficam em 0. Os estouros do quarto (draw calls, skinned, luzes) não mudaram.

### Verificação

`npm test` 677/677, `npm run build`, `npm run qa:game` 8/8, auditoria de
animação sem FAIL (31 linhas, 4 venues + pedestres), comparações de luz com os
alvos em `docs/evidence/asset-swap/lighting/`.

## Líquido visível em garrafas transparentes

O quarto e os recipientes que ficaram fora da rodada dos venues agora também
mostram o líquido simulado. `desk-water-bottle` (plástico claro, 0,26; começa
com 0,30 L de 0,50 L), `wde_137` (0,30, anéis conferidos na malha) e o vaso de
flores (0,28) ganharam casco quase incolor restrito ao material do vidro. Os
perfis de vidro genéricos (copos, taças, canecas, garrafa do bar e condimentos)
também receberam `shellOpacity`/`shellColor`/`shellMaterials`, com os anéis
internos medidos na malha. A luminária de lava continua estática: o vidro a
0,40 deixa a cera visível, mas não ganha superfície livre porque a lâmpada não é
derramável.

O líquido opaco desenha antes (`renderOrder` 1) e escreve profundidade; o casco
translúcido desenha depois (2) com `depthWrite: false`, então o fundo não vaza
pela parede da frente. Como o casco já nasce transparente antes do batching,
ele fica fora dos lotes opacos de `static-matrices.mjs` e
`bedroom-prop-batching.mjs`. A água ficou azul mais profundo, a banda de
menisco foi alargada para 0,0035 m e clareada, e o tampão da superfície é mais
claro que o corpo. `tools/game-qa/liquid-glass.mjs` captura cada vaso a 30 cm,
na altura da superfície, em quatro estados, e exige pelo menos 12% de diferença
de luminância ou RGB entre o pixel acima e o abaixo da linha d'água projetada.
Regressão em `tests/liquid.test.mjs`; imagens em
`docs/evidence/interaction-framework/liquids/`.

## Correções de áudio (QA em jogo) — 2026-12-04

Branch `feat/new-maps-characters`. QA headless (Chromium contra o build de
produção) e evidências em `/tmp/wde-sound-qa/`. O QA apontou falhas que
mantinham a biblioteca gravada quase toda fria; as correções ficam em
`src/audio-design.mjs`, `src/interaction/{audio-runtime,interaction-audio-bus,
sample-library,continuous-audio,physics-audio}.mjs`, `src/bedroom-physics.js` e
hooks mínimos em `src/main.js`.

### O que foi corrigido

- **Pré-carga (crítica):** `map(sampleFileSource)` passava o índice como `base`
  da URL (`/0/impact/...`), o fallback SPA devolvia HTML e nenhum buffer
  decodificava. Agora as URLs são `/assets/audio/sfx/...`; `design.stats`
  expõe `{files, decoded, failed, pending, errors, lastScope}`.
- **Voz contínua:** o banco é recalculado no `modulate`; `slosh → pour →
  drink` faz crossfade para uma fonte nova (`continuous.liquid.drink`) em vez
  de só atualizar ganho/rate.
- **Gavetas/armários:** o end-stop usa a direção do joint; abrir toca
  `mechanism.drawer-open`, fechar toca `mechanism.drawer-close`.
- **Rolagem e arrasto:** o barramento ganhou `rolling` e `cloth`. Corpos
  redondos em contato emitem `continuous.rolling.<material>`; contato
  tangencial de corpo segurado/empurrado emite `finish:'scrape'` para
  `continuous.scrape.<material>`. Emissão a ~12 Hz com no máximo 3 vozes por
  categoria.
- **Tecido e tampa:** roupas agarradas/arrastadas emitem `continuous.cloth`;
  a tampa do notebook usa `mechanism.laptop-lid-open` e `-close` nos batentes.
- **Superfície da escrivaninha:** colliders estáticos sem perfil eram todos
  `room-structure` (tile). Móveis soltos (mesa, criado, cama, prateleira) viram
  `room-furnishing` (wood); a casca do quarto continua `tile`.
- **Quebra duplicada:** `break.*` toca uma vez por `objectId` em 150 ms, mesmo
  com impacto automático + evento de dano no mesmo frame.
- **Ambiência:** `startAmbience('bedroom')` começa com o room tone, a cama
  `ambience.night` faz crossfade com o horário da janela (inclusive mudanças
  diretas de `scenery.setTime`) e as camas param durante o date e voltam no
  retorno ao quarto.

### QA em jogo (build de produção, porta de preview própria)

| Verificação | Antes | Depois |
| --- | --- | --- |
| buffers do quarto decodificados | 0/206; 174/174 nulos nos venues | **197/197, 0 erros** |
| URLs de pré-carga | `/0/impact/...` (HTML do SPA) | `/assets/audio/sfx/...` |
| primeiro impacto por material | sintetizador (banco frio) | amostra (`impact.<material>.<layer>`) |
| gaveta/armário | sempre `drawer-close` | `drawer-open` ao abrir, `-close` ao fechar |
| drink | começava em `liquid.slosh` e não trocava | pick de `continuous.liquid.drink` |
| rolagem / arrasto / tecido | sem voz | `rolling/plastic-02.ogg`, `scrape/wood-03.ogg`, `cloth-rustle-03.ogg` |
| quebra de vidro | 2 cues `break.glass` para o mesmo objeto | 1 cue por objeto |
| ambiência do quarto | nunca começava | 4 camas ativas; noite faz crossfade |

### Desempenho (harness `tools/perf/run.mjs`)

Rodada A/B com o mesmo host e o mesmo build-base (`8fca70c`), antes e depois
das correções. O harness mede a partir do boot, então as janelas de `night` e
`date-running` incluem a decodificação única de 197/166 arquivos (antes o bug
de pré-carga fazia essas janelas não decodificarem nada). Carga do host
oscilou (load average 4–12 durante as rodadas).

| cenário | CPU avg/p95 antes | depois |
| --- | --- | --- |
| bedroom-idle | 10,7 / 16,5 ms | 10,4 / 15,9 ms |
| bedroom-stress | 17,3 / 24,9 ms | 16,7 / 24,0 ms |
| night | 12,2 / 19,1 ms | 18,1 / 31,0 ms (pré-carga de 197 arquivos) |
| date-running | 5,1 / 8,3 ms | 8,8 / 14,1 ms (pré-carga de 166 arquivos do venue) |

O quarto ocioso e o stress ficam dentro do ruído (±0,6 ms). O custo novo é a
decodificação única no boot e a varredura de contatos a 12 Hz, limitada a três
vozes por categoria; depois que a pré-carga termina, o cenário de date não tem
regressão sustentada.

### Verificação

`npm test` 686/686, `npm run build`, `npm run qa:game` 8/8. QA de áudio:
197/197 buffers, 0 erros de decode, primeiro impacto de cada material com
amostra.

## Líquidos e materiais dos venues — 2026-12-04

- **Garrafa do Boteco:** o corpo da garrafa fica dentro do balde de gelo e os
  dois volumes contêm o ponto do ponteiro. O `press` pegava o balde (maior) e
  o erguia através da garrafa a ~7 m/s; o vidro quebrava no primeiro frame e a
  superfície do líquido desaparecia. O `press` agora usa a mesma ordem de
  `grabCandidates` (o corpo menor vence quando os dois contêm o dedo). A
  garrafa aparece cheia com o perfil `boteco-beer-bottle` (0,619 L de 0,754 L)
  e o QA captura o venue `bar` de verdade, não mais a garrafa do bistro.
- **Taça de vinho:** a captura do bistro acontecia durante o fade de entrada
  (frame escuro), e a pegada com `wrist` inclinava a taça para o lado. O QA
  espera `date.starting()` terminar e usa `grabNear` sem wrist. O vinho passou
  para `#560d1f`, 40% da taça (0,115 L de 0,288 L); o tampão aparece inclinado.
  Contraste medido: vertical 0,425; 30° 0,426; 60° 0,438; após derramar 0,356
  (mínimo exigido 0,20). Imagens em
  `docs/evidence/interaction-framework/liquids/wine-glass-*.png`.
- **Materiais:** as xícaras de sushi resolvem `ceramic` (impacto
  `materials.ceramic.hit`, quebra `materials.ceramic.break` em 3,0 m/s) e o
  bule resolve `metal` sem dano. O catálogo de áudio do objeto `sake-flask`
  ainda dizia `ceramic`; agora diz `metal` e o bule é “Bule de ferro”. O perfil
  genérico `sake-flask` também virou metal sem quebra. Regressão em
  `tests/venue-materials.test.mjs`.
- **Varredura dos vidros:** os únicos nomes de material mistos foram
  `cantina-salt`, `cantina-pepper` e `cantina-cheese-shaker` (corpo de vidro +
  tampa de metal); o corpo é de vidro, então o material foi mantido. Nenhum
  objeto de vidro ficou com material de cerâmica/madeira/metal puro.
- **Verificação:** `npm test` 695/695, `npm run build`, `npm run qa:game` 8/8 e
  `WDE_QA_DIST=dist-fix node tools/game-qa/liquid-glass.mjs` (20/20 checks).

## Quarto e noite rumo ao orçamento do Quest 2 — 2026-12-04

Branch `feat/new-maps-characters`. Os encontros já rodam perto de 3 ms, mas o
quarto (8,0 ms) e a noite (9,4 ms) continuavam acima do orçamento de 2,5 ms.
Esta rodada atacou os maiores itens medidos com `tools/perf/profile.mjs`
(agora com `--scenario idle|night`).

### Perfil (build de produção, Chromium headless/GL, self time por função JS)

| categoria | idle | night | o que representa |
| --- | --- | --- | --- |
| submissão de render (projectObject/getProgram/setProgram/getParameters/renderBufferDirect/refreshUniforms/setValue) | ~25% | ~26% | custo por draw call × 209/391 |
| matrizes (updateMatrixWorld/multiplyMatrices/updateWorldMatrix) | ~12% | ~13% | cena (1840 objetos) + ossos |
| passo de física (world.step/internalStep/solve/project/contactos) | ~8% | ~9% | solver + corpos acordados |
| sync de `propBatches` (update/syncVisibility, 997 instâncias) | ~4,6% | ~4% | compara matriz × visibilidade |
| upload de ossos (texSubImage2D dos SkinnedMesh) | ~2,3% | ~2% | uma textura de ossos por malha skinned |
| espelho (Reflector 192×300, camada 27+26) | amortizado 2–12 Hz | amortizado | passe aninhado, não por quadro |
| sombra | desligada no desktop | desligada | `DATE_SHADOWS` só no encontro |

O tick do quarto (A-Frame + `bedroom.tick`) é ~28% do total, dentro dele a
física e a sync dos batches; o resto é o `WebGLRenderer.render`. A submissão e
as matrizes dominam — ambas escalam com draw calls e objetos.

### O que mudou

- **Pedestres da rua fundidos** (`bedroom-scenery.js` + `street-walker-lod.mjs`).
  Cada pedestre era 10–15 peças skinned de cor chapada (uma draw call e um
  `skeleton.update` por peça). Reaproveitei `mergeCharacterSkins` + `shareSkeletons`
  do caminho dos personagens do encontro: cada pedestre virou uma `SkinnedMesh`.
  O ciclo de caminhada é limitado por distância (meio da rua ~20 Hz, fim da rua
  ~12 Hz, taxa cheia só junto à janela).
- **Corpo do avatar fundido** (`bedroom-avatar.js`). O corpo em primeira pessoa
  (12 peças skinned, só visto no espelho) também vira uma malha só; as mãos
  continuam recortadas da geometria fundida (teste `avatar-merge.test.mjs`).
- **Perfil de cenas** (`tools/perf/profile.mjs`): `--scenario idle|night` para
  quebrar os quadros do quarto da mesma forma que o encontro.

### Antes → depois (mesma máquina; antes = `268cebc`, depois = `9cbeab7`)

| cenário | draw calls | triângulos | programas | luzes | skinned |
| --- | --- | --- | --- | --- | --- |
| bedroom-idle | 232 → 209 | 654 160 → 654 160 | 39 → 40 | 5 → 5 | 55 → 21 |
| bedroom-stress | 365 → 343 | 807 878 → 807 776 | 38 → 39 | 5 → 5 | 110 → 76 |
| night | 400 → 391* | 798 628 → 798 628 | 44 → 45 | 4 → 4 | 110 → 76 |

\* O `night` roda depois do stress; as draw calls variam 369–400 entre rodadas
por causa dos fragmentos/roupas arremessadas. A redução confiável é a de skinned
(−34: 25 peças dos pedestres → 2 + 12 do avatar → 1).

CPU (média/p95, ms): os contadores acima não dependem de carga; o tempo de CPU medido oscilou com a máquina (load 9–12 pelo QA de líquidos do outro agente em swiftshader, acima do teto de 3), então não é comparável. Referência de máquina quieta: quarto 8,0/13,6, noite 9,4/14,9 ms.

### Verificação visual

Screenshots `before`/`after` do quarto parado (pedestres e carros ocultos para a
cena ficar determinística), diferença média absoluta por pixel: **0,017/255**
(0,025% dos pixels com delta > 8; máximo vem do tráfego/avatar animados). As
silhuetas fundidas preservam cores e triângulos (testes de merge), sem mudança
de layout visível.

### O que ainda estoura o orçamento (e por quê)

- **CPU ~8–9 ms** (orçamento 2,5): dominado por submissão de render (~25%) e
  matrizes (~12%). Para chegar mais perto seria preciso fundir os 95 batches de
  props restantes e congelar as matrizes dos props adormecidos.
- **Draw calls na noite (391, orçamento 200)**: o cenário `night` roda depois do
  stress; ~55 malhas skinned são roupas "desdobradas" pelo arremesso + fragmentos.
  O quarto parado já está em 209 (perto dos 200).
- **Programas na noite (45, orçamento 40)**: materiais visíveis só à noite
  (postes emissivos, fixtures da janela).
- **Luzes no parado (5, orçamento 4)**: o sol/lua pela janela é um spot com
  sombra (`SpotLight+shadow`), fora do teto do `light-budget`; removê-lo
  escurece o quarto de dia.
- **Triângulos (654 k no parado, orçamento 500 k)**: malhas de props soltos e a
  rua já decimada; reduzir exigiria decimar props interativos.
- **Corpos acordados (7, orçamento 2)**: 6 partes de roupa + o paletó ficam
  "sleepy" com velocidade ~0; o settle dos grupos macios ainda não os dorme.

### Verificação

`npm test` 692/692, `npm run build`, `npm run qa:game` 8/8.

## Líquido contido nos recipientes

Depois que os cascos de vidro ficaram translúcidos (`8fca70c`, `268cebc`,
`e6e083f`, `7b318be`), qualquer anel `interior` mais largo que a parede interna
real passou a aparecer atravessando o vidro/cerâmica. O problema era maior no
fundo (anéis começando abaixo do piso interno), no ombro/gargalo das garrafas e
em recipientes não circulares; a garrafa de 600 ml do boteco ainda estava
deitada ~11,6° na malha, mas o líquido era um lathe vertical.

### O que mudou

- **Auditoria de todos os 40 `LiquidContainer`** em
  `tools/liquid-audit/audit.mjs`. O GLB (ou o lathe procedural do quarto) é
  carregado no Node com `GLTFLoader` + `MeshoptDecoder`, no mesmo frame local
  que o runtime usa. Fatias horizontais viram contornos fechados; o raio interno
  é a **menor** distância da borda ao eixo (conservador para copos quadrados,
  canecas ovais e jarras com bico). O piso interno sai da primeira superfície
  horizontal acima da base; copos de vinho começam na boca da taça, não no pé.
- **Ajuste dos anéis** com recuo de `max(1,5 mm, 4% do raio)`, primeiro anel a
  ~1 mm do piso, 4–10 anéis e refinamento só onde a corda entre dois anéis
  cruzaria a parede. O `fillL` só cai quando o volume ajustado é menor que o
  volume inicial: `sake-flask` (legado) 0,26 → 0,083 L, `bar-bottle` 0,45 →
  0,390 L, `flower-vase` 0,20 → 0,191 L e `cantina-flower-vase` 0,20 → 0,183 L.
  `capacityL` não mudou.
- **Garrafa inclinada**: `LiquidContainer.rotation` (quaternion opcional) gira o
  grupo do líquido junto com a garrafa; `liquid-runtime` leva a normal da
  gravidade e o bico para o frame do grupo antes de cortar o lathe.
- **Tampa do corte**: o buffer agora é dimensionado para o pior caso
  (3 × segmentos pontos de corte por faixa). A tampa continua sendo construída
  apenas pelos anéis recortados do casco, com o mesmo plano do shader.

### Verificação

`tests/liquid-containment.test.mjs` reconstrói o casco de 24 segmentos e a tampa
recortada e amostra 0/30/60/90° × 25/50/90% × 8 azimutes contra a parede medida
no fixture `tests/fixtures/liquid-containers.json`. Antes → depois (pior
penetração, mm): `cantina-flower-vase` 50,93 → 0; `sushi-ramen` 43,60 → 0;
`wde_78` 39,08 → 0; `flower-vase` 33,80 → 0; `sushi-teapot` 31,60 → 0;
`boteco-beer-bottle` 24,48 → 0; `wine-glass` 28,75 → 0; `bar-bottle` 19,99 → 0.
Tabela completa em `tools/liquid-audit/report.mjs`. Evidência (12 imagens,
vertical e 60°, close-up) em
`docs/evidence/interaction-framework/liquids/containment/`.

`npm test` 738/738, `npm run build -- --outDir dist-liq2` e `npm run qa:game`
8/8.

## Quarto e noite — rodada 2 (matrizes estáticas + sync por lista suja) — 2026-12-04

Branch `feat/new-maps-characters`. A rodada anterior congelou a cena estática e
baixou o quarto para 209 draw calls, mas o perfil ainda mostrava `updateMatrixWorld`
+ `multiplyMatrices` (~9% do quadro) e a sync dos `propBatches` (~4,6% sobre 997
instâncias). Esta rodada ataca os dois: congela as matrizes dos props **adormecidos**
e troca a varredura integral dos batches por uma lista suja alimentada pela física.

### O que mudou

- **Props adormecidos congelam a matriz** (`bedroom-physics.js`). O laço de sync
  por quadro só chama `setPose` (e o `updateMatrixWorld(true)` forçado) para o
  corpo acordado ou segurado. Ao dormir, a subárvore do prop recebe
  `matrixAutoUpdate = false` (teclado e roupas macias ficam de fora: animam teclas/
  ossos por conta própria); ao acordar, ela é descongelada antes do `setPose`.
  Antes, mesmo parado, cada prop compunha e multiplicava a matriz **duas vezes por
  quadro** (uma no `setPose`, outra no `scene.updateMatrixWorld` do render).
- **Sync por lista suja** (`bedroom-prop-batching.mjs`). `createPropBatches`
  monta um índice reverso objeto → registros e ganha `syncObjects(objects)`: a
  física expõe `scenePhysics.movedObjects` (props acordados + porta/gavetas/
  armário + teclado + maçaneta) e o `main.js` re-sincroniza só essas instâncias.
  A visibilidade deixou de ser varrida todo quadro: `containerHiding.update()`
  agora retorna `changed` e só então dispara `syncVisibility()`. Os atores da rua
  (carros, pássaros, nuvens — também batidos) entram no conjunto movido.
- **`c6b0ec3` (subpassos 2→4)** não muda o custo medido: no desktop a 60+ fps o
  harness roda ~1,7 subpassos por quadro, então o teto de 4 nunca é atingido no
  quarto parado/noite.

### Antes → depois (mesma máquina, build de produção, Chromium headless/GL)

Antes = `7b318be` (load 2,2–2,8); depois = `7b318be` + esta rodada (load 2,4–2,7).
Medianas de duas rodadas. Os contadores (draw calls, triângulos, programas,
skinned) não mudam — a rodada é só de CPU; o tempo medido oscila com a carga.

| cenário | CPU avg/p95 (ms) antes | depois |
| --- | --- | --- |
| bedroom-idle | 9,8 / 16,9 | 8,8 / 15,4 |
| bedroom-stress | 13,6 / 22,6 | 11,6 / 17,1 |
| night | 12,1 / 22,1 | 9,0 / 13,8 |
| date-running/rafa | 3,9 / 6,9 | 3,5 / 5,7 |

Perfil de self-time (idle, 8 s): `(idle)` 32,8% → **43,9%** (~11% menos trabalho
por segundo); `updateMatrixWorld` 5,3% → 4,5%, `multiplyMatrices` 3,1% → 2,6%,
`updateWorldMatrix` 1,0% → 0,9%. A noite caiu ~25% na média e ~37% no p95.

### Verificação visual

Screenshots determinísticos (tráfego e avatar ocultos) de `bedroom-idle` e `night`
antes/depois, comparados pixel a pixel: diferença média absoluta **0,0001/255**
(idle) e **0,0025/255** (night), ambas muito abaixo de 2/255. O máximo local vem
da reflexão do espelho/avatar animados; nenhuma silhueta sumiu nem congelou.

`npm test` 738/738, `npm run build`, `npm run qa:game` 8/8 (abrir gavetas/portas/
armário, arremessar props, carregar prato, teclar e quebrar seguem funcionando).
Regressões novas em `bedroom-prop-batching.test.mjs` (sync por objeto movido) e
`bedroom-physics-sleep.test.mjs` (prop adormecido congela; acordado volta a mover).

### O que ainda estoura o orçamento (e a próxima alavanca)

- **CPU ~8,5–11,5 ms** (orçamento 2,5): agora dominada pela submissão de render
  (~7–8%: `projectObject`/`getProgram`/`setValue`/`renderBufferDirect`), matrizes
  restantes (avatar, pedestres, carros, ossos skinned — ~8%), upload de ossos
  (`texSubImage2D` + skeleton, ~4,7%) e física (~3,4%). A próxima alavanca é
  **reduzir draw calls**: fundir os ~95 batches de props (atlas de texturas das
  fachadas `Exterior-*`/`Surface-*`) e transformar os fragmentos de quebra em um
  `InstancedMesh` por material.
- **Draw calls na noite (364, orçamento 200)**: ~55 skinned de roupas desdobradas
  pelo arremesso + ~35 fragmentos. O quarto parado já está em 209 (perto de 200).
- **Triângulos (655k, orçamento 500k)**: malhas de props soltos + rua decimada;
  (a correção de líquidos `a096636` adicionou ~900 tri de anéis internos).
- **Programas na noite (47, orçamento 40)** e **skinned (76)** seguem como na
  rodada anterior (pedestres + avatar + roupas).
- **Corpos acordados no parado (7, orçamento 2)**: 6 partes de roupa + paletó
  ainda "sleepy"; o settle dos grupos macios não os dorme.

### Nota de concorrência

O commit `a096636` (correção de líquidos, outro agente) entrou na branch no meio
desta rodada. Ele é ortogonal (mexe em `liquid-runtime`/`liquid-shader`/perfis) e
as medições acima isolam esta rodada em `7b318be`; re-medindo o código entregue
(`a096636` + esta rodada), a noite sobe ~2 ms (10,8 avg) por causa dos anéis de
líquido, sem relação com as mudanças de matriz/batch.

## Quarto e noite — rodada 3 (skinned, corpos, programas, triângulos, fragmentos) — 2026-12-07

Branch `feat/new-maps-characters`. A rodada 2 congelou matrizes e trocou a sync
dos batches por lista suja, mas o perfil ainda apontava: ~4,7% de upload de
textura de ossos (76 skinned), 7 corpos acordados em repouso, 47+ programas à
noite e 655k triângulos. Esta rodada ataca esses números diretamente e deixa os
fragmentos de quebra desenhados por lote.

### O que mudou

- **Roupas skinned assadas ao repousar** (`garment-bake.mjs` +
  `bedroom-physics.js`). Cada peça de roupa (moletom, meia, camiseta, jaqueta,
  paletó, travesseiros, lagarta) é uma malha skinned para 3/9 ossos simulados
  pelo corpo macio. Quando o grupo dorme, a pose atual dos ossos é assada nas
  geometrias (via `SkinnedMesh.applyBoneTransform`, a mesma matemática do shader)
  e a malha skinned é trocada por uma estática; ao pegar/empurrar, o skinning
  volta. Assar é barato (~1 ms por peça) e uma vez por repouso. Skinned: 76 → 3
  (2 pedestres + avatar) e o upload de ossos (`texSubImage2D`) cai de ~2,3% para
  ~1,2% do quadro.

- **Corpos macios dormem de verdade** (`bedroom-physics.js`). O torque de
  dobra/drape e a restrição point-to-point rígida mantinham as 6 partes de roupa
  + o paletó em "sleepy" (velocidade ~0) sem nunca dormir. O critério de
  "parado" passou a ser deslocamento (todas as partes dentro de uma esfera de
  3 cm por 1,6 s), e as gavetas deslizantes (que reescrevem a velocidade a cada
  passo) usam o mesmo dwell. Corpos acordados em repouso: 7 → 0; pegar continua
  acordando.

- **Um programa para todos os acabamentos** (`bedroom-style.js` + `main.js`).
  O `applySurfaceTexture` assava a intensidade no fonte do shader e criava um
  `customProgramCacheKey` por intensidade (`bedroomSurfaceFinish:0.82` etc.).
  A intensidade virou uniforme (`wdeSurfaceStrength`) com o valor por material
  atualizado em `onBeforeRender`, e a chave é uma só (`bedroomSurface`). Programas
  à noite: 55 → 30; custo do `onBeforeRender` ~1,4% do quadro.

- **Rua decimada mais agressivamente** (`bedroom-street-lod.mjs`). As fachadas
  `Surface-*-Projected` resistiam à simplificação com atributos (o UV projetado
  muda sob colapso de aresta e o simplificador não descia de ~99%). Para essas,
  cai num `simplify` só de posição com erro maior (8 cm, invisível a 8–25 m pelo
  vidro), que só re-indexa os vértices (normais/UVs intactos). Rua de ~202k para
  ~130k; quarto parado de 655k para 547k triângulos.

- **Fragmentos de quebra por lote** (`fragment-batching.mjs` +
  `bedroom-physics.js`). Cada caco/vidro/tecla era uma draw call própria. As
  malhas-fonte ficam na camada 30 e renderizam por um `BatchedMesh` por material
  (a assinatura agrupa os materiais compartilhados); a matriz é copiada do corpo
  só enquanto acordado, e remover/assentar esconde a instância. Uma caneca
  quebrada passa de ~31 para 5 draw calls.

- **Pedestres da rua** (`bedroom-scenery.js`): quando o exterior some da vista
  (janela/espelho fora do enquadramento), o `mixer` dos pedestres não roda, então
  não há trabalho de ossos para eles.

### Antes → depois (mesma máquina; antes = `b0cb54b`; depois = load 2,2–2,8)

Os contadores (draw calls, triângulos, programas, skinned, acordados) não
dependem de carga; o tempo de CPU oscila com a carga da máquina (navegador
LibreWolf do usuário, ~40% de CPU no host).

| cenário | CPU avg/p95 antes | depois | draw calls | triângulos | programas | skinned | awake |
| --- | --- | --- | --- | --- | --- | --- | --- |
| bedroom-idle | 8,8/15,4 | 6,7/10,0 | 209 → 209 | 655k → 547k | 40 → 26 | 21 → 3 | 7 → 0 |
| bedroom-stress | 11,6/17,1 | 12,2/20,4 | 345 → 351 | 808k → 703k | 41 → 28 | 76 → 3 | 10 → 3 |
| night | 9,0/13,8 | 8,7/15,3 | 364 → 364 | 797k → 689k | 47–55 → 34 | 76 → 3 | 6 → 0 |
| date-running/rafa | 3,5/5,7 | 6,0/11,1 | 124 → 124 | 296k → 296k | 15 → 15 | 6 → 6 | — |

\* O `night` roda depois do stress; os contadores variam com os fragmentos e
roupas arremessadas. A redução confiável é a de skinned (−73), acordados (−7),
programas (−21 na noite) e triângulos (−108k no parado). O `date-running` medido
varia com a carga (o venue não mudou nesta rodada).

### Verificação visual

Screenshots determinísticos (tráfego e avatar ocultos) de `bedroom-idle`,
`night`, armário aberto com roupas arremessadas e fragmentos após quebrar uma
caneca, comparados pixel a pixel antes/depois (`tools/shot-scenes.mjs` +
`tools/diff-shots.mjs`):

| cena | diferença média /255 | pixels >8 |
| --- | --- | --- |
| bedroom-idle | 0,18 | 0,30% |
| night | 1,25 | 3,08% |
| armário aberto | 0,28 | 0,16% |
| fragmentos | 1,03 | 1,88% |

Todas abaixo de 2/255. O `night` vem da silhueta da rua decimada (e da
intensidade do acabamento, agora correta por material); `fragmentos` vem do lote
+ do tempo de física levemente diferente. Nenhuma silhueta sumiu; as roupas
assadas ficam idênticas ao skinning original (armário aberto 0,28/255).

### Verificação

`npm test` 738/738, `npm run build`, `npm run qa:game` 8/8 (pegar/arremessar
roupa assada e cacos caindo/colidindo continuam funcionando).

### O que ainda estoura o orçamento (e por quê)

- **Draw calls (209 parado, 364 noite, orçamento 200)**: os ~95 lotes de props
  (um por material `Surface`/`Paint` único) e a rua texturizada continuam sendo
  o grosso. Fundir exigiria atlas de textura das fachadas e cor por vértice nos
  props, fora do escopo desta rodada. Os fragmentos já são por lote.
- **Triângulos (547k parado, 689k noite, orçamento 500k)**: os props soltos
  (238k batidos) e os 80k da cama/armário são o resto; a rua já foi decimada até
  o piso do simplificador (~25k na fachada de concreto). Reduzir exigiria decimar
  props interativos próximos.
- **CPU (~6,7–12 ms, orçamento 2,5)**: dominada pela submissão de render
  (draw calls × 209–364) e pelas matrizes; o ganho de skinned/upload de ossos já
  foi colhido. O `onBeforeRender` dos acabamentos soma ~1,4%.
- **Luzes (5 no parado, orçamento 4)**: o sol/lua pela janela é um spot com
  sombra, fora do teto do `light-budget` (removê-lo escurece o quarto de dia).

### Validar no Quest 2

- Malhas assadas em estereoscopia: conferir que a costura das emendas não muda
  entre os olhos e que pegar uma roupa em repouso restaura o skinning sem "pop".
- BatchedMesh dos fragmentos em WebXR: ordem de profundidade dos cacos e
  visibilidade entre os dois olhos.
- A decimação da rua a ~30%: silhueta dos prédios e costuras das fachadas.
