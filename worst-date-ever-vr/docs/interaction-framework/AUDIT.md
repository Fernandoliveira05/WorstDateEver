# Project and object audit

Fase 1 do framework de interação física. Este documento descreve o que já existe no projeto,
onde cada mecânica vive hoje e quais lacunas do `BRIEF.md` ainda precisam de implementação.
Ele é a base para os agentes A (mãos/grab), B (objetos/mecanismos) e C (áudio).

- Branch: `feat/physical-interaction-framework`
- Stack verificada: A-Frame 1.8 + three.js + cannon-es 0.20, Vite, WebXR no navegador do Quest.
- Testes: `npm test` (`node --test`); build: `npm run build`.
- Documentos irmãos: `REFERENCE_GUIDE.md`, `OBJECT_INTERACTION_REGISTRY.md`,
  `ACCEPTANCE_TESTS.md`, `BACKLOG.md`, `PROGRESS.md`.

> `src/profiles.mjs` é o catálogo de personagens do date (Caio/Rafa/Bia/Luiza) e **não** tem
> relação com este framework. Os perfis de interação vivem em `src/interaction/profiles.mjs`.

---

## 1. Stack e loop de simulação

| Item | Implementação atual | Referência |
| --- | --- | --- |
| Passo fixo | 1/72 s, até 3 sub-passos, delta máximo 0,05 s | `src/physics-world.mjs:6`, `stepPhysics` em `src/physics-world.mjs:182` |
| Mundo | `CANNON.World` com solver e contatos por material | `createPhysicsWorld` em `src/physics-world.mjs:21` |
| Corpos dinâmicos | `addDynamicBox`; massa dinâmica guardada em `body.userData.dynamicMass` | `src/physics-world.mjs:44`, `src/bedroom-physics.js:87` |
| Corpos estáticos/cinemáticos | `addStaticBox`, `makeStatic`, `makeKinematic` | `src/physics-world.mjs:32`, `:62`, `:72` |
| Sincronização visual | `syncObjectFromBody` copia posição/quaternion | `src/physics-world.mjs:187` |
| Hand drive | corpo segurado vira cinemático e é movido por `moveKinematic`/`driveHeldBody` | `src/physics-world.mjs:129`, `:162` |
| Colisão mão–objeto | `createSolidContact` + `bumpProp` | `src/bedroom-solid-contact.js:36`, `src/bedroom-physics.js:697` |
| Limite de velocidade | `driveHeldBody(..., maxSpeed = 5.5)` e `releaseProp(..., maxLinearSpeed = 5.5)` | `src/physics-world.mjs:162`, `src/bedroom-physics.js:653` |

O quarto é montado por `createBedroomPhysics` (`src/bedroom-physics.js:65`): ele lê
`public/assets/bedroom/scene.json`, cria os 67 props de cena, os corpos de gaveta/porta,
as peças macias, as roupas e os fragmentos. A cena é dividida em objetos nomeados por
`organizeBedroomObjects` (`src/scene-objects.js:23`).

---

## 2. Mãos, input e poses

| Capacidade | Onde está | Estado |
| --- | --- | --- |
| Tracking de mãos | `HandPosePipeline` | `src/hand-pose.mjs:166` |
| Tracking de controles | `controllerInput` / `xrSources` | `src/main.js:934`, `:929` |
| Pose de mão de avatar | `createAvatarHand`, `handBasis`, `trackedHandBasis` | `src/avatar-hands.js:65`, `:13`, `:22` |
| Malha de mão XR | `createXrHands` | `src/xr-hands.mjs:48` |
| Estado de grab | `updateHandGrab` | `src/hand-grab.mjs:98` |
| Classificação de gesto | `classifyHandActions`, `wrapClosure` | `src/hand-actions.mjs:99`, `:47` |
| Detecção adaptativa | `evaluateGrips`, `createGraspProxy`, `updateGraspHold` | `src/grasp.mjs:449`, `:242`, `:639` |
| Poses autorais | `authoredGrip`, `objectGrip`, `heldGripPose`, `twoHandPose` | `src/grip-pose.mjs:316`, `:251`, `:291`, `:301` |
| Zonas de grip do quarto | `bedroomGripZones` | `src/bedroom-grips.mjs:289` |
| Loop de mãos no quarto | `handInteractions` | `src/main.js:1305` |
| Grab por controller/ray | `pressAt` | `src/main.js:733` |
| Grab por mão rastreada | `handGrabTarget`, `findAdaptiveGrab` | `src/main.js:1214`, `:1258` |

**O que já funciona**

- Grab por aperto de mão, pinça de precisão e "grab assist" de ~10 cm (`HAND_GRAB.palmRadius`).
- Buffer de fechamento (`closeGrace = 0,6 s`) e tolerância de perda de tracking
  (`dropoutFrames = 12`, ~0,17 s) em `src/hand-grab.mjs:19`.
- Poses autorais para cabos, alças, bordas, superfícies e objetos macios
  (`src/bedroom-grips.mjs`).
- Segunda mão opcional para objetos com dimensão ≥ 0,17 m, via `otherHand`
  (`src/bedroom-physics.js:467`) e `twoHandPose`.
- Mão aberta empurra/slapa: `bumpProp` aplica impulso sem botão de grip
  (`src/bedroom-physics.js:697`), chamado por `contactBedroom` (`src/main.js:1195`).
- Haptics simples por pulso de atuador em `haptic` (`src/main.js:1771`).

**Lacunas relevantes**

- A mão rastreada **não tem corpo físico próprio**: a posição do avatar é guiada, mas o
  contato é resolvido por raycast/proxy, não por um rigidbody de mão com PD.
- Não existe controlador PD, limite de força por dedo, colisão contínua dedicada da mão
  nem recuperação quando tracking e mão física divergem.
- `driveHeldBody` limita a velocidade a 5,5 m/s; não há orçamento de força por massa/força
  do jogador nem resistência dependente do peso.
- Não existe orçamento de 2 s para objeto pesado segurado com uma mão; `objectGrip` e
  `otherHand` decidem apenas por geometria. Os perfis novos já carregam a regra
  (`oneHandSeconds`, `requiresTwoHands`), mas o runtime ainda não a consome.
- Não há transição automática um-mão → duas-mãos por massa; a segunda mão só entra se o
  jogador apertar grip perto do mesmo objeto.

---

## 3. Objetos do quarto

### 3.1 Props de cena (`scene.json`)

Os 67 props são carregados em `createBedroomPhysics` (`src/bedroom-physics.js:152`) e
recebem corpo, superfície de contato e proxy de grasp. Os dados de `scene.json` definem
shapes, massa, `gripZones`, gaveta, quebra e maciez.

- Mesa/criado-mudo/escrivaninha: caneca (`wde_78`), prato (`wde_106`), telefone (`wde_51`),
  mouse (`wde_77`), teclado (`wde_132`), lápis (`wde_134`), chaves (`wde_133`), caderno
  (`wde_131`), itens consumíveis (`wde_135`–`wde_138`), carimbo (`wde_53`), dentes falsos
  (`wde_55`).
- Gavetas: três da escrivaninha (`wde_52`, `wde_54`, `wde_56`), uma do criado-mudo
  (`wde_46`), duas do armário (`wde_139`, `wde_149`). As caixas internas são
  `wde_181`–`wde_186`.
- Cama/roupeiro: dois travesseiros, quatro bordas, moletom, meia, camiseta, jaqueta,
  paletó e lagarta de borracha (`wde_37`–`wde_49`, `wde_128`–`wde_130`,
  `wde_140`–`wde_148`).
- Brinquedos: 20 bolinhas de borracha (`wde_57`–`wde_76`) e sapo de mola (`wde_150`).
- Porta: folha `wde_187` e maçaneta `wde_36`; cordão `wde_50`.

### 3.2 Objetos construídos por código

- `addBedroomProps` (`src/bedroom-props.js:6`): luminária de lava, notebook, duas caixas
  de armário, cesto de roupa, fones, garrafa térmica.
- `extractFurniture` (`src/bedroom-furniture.js:3`): cadeira (8 kg) e monitor (4,5 kg).
- `buildNightstandAccessories` (`src/bedroom-nightstand.js:3`): despertador e objetos do
  criado-mudo.
- `styleBedroom` / `addBedAndShelf` (`src/bedroom-style.js:30`, `:136`): 5 livros e vaso
  de planta.
- `createWardrobe` (`src/bedroom-wardrobe.js:17`): armário, duas portas, gaveta inferior.
- `upgradeBedroom` (`src/bedroom-upgrade.js:43`): ventilador, três quadros, espelho,
  cortinas e o corredor.
- `createWardrobe` também constrói roupas decorativas no interior (cabides e tecidos),
  mas elas **não** são rígidos removíveis.

### 3.3 Mecanismos existentes

| Mecanismo | Implementação | Observação |
| --- | --- | --- |
| Porta do quarto | Corpo cinemático + eixo Y; `pushDoor`; latch via `triggerPull` | `src/bedroom-physics.js:341`–`430`, `:770` |
| Maçaneta | Objeto `wde_36`, puxada dispara `latch` | `src/bedroom-physics.js:421` |
| Gavetas | Corpo cinemático por `travel`, `setPose`, `motion` | `src/bedroom-physics.js:380`–`403` |
| Cordão | `createPullCord`, `hitCord` | `src/bedroom-cord.js:1`, `bedroom-physics.js:404` |
| Armário | Portas por `drag()` e `settleDoors()`; gaveta por damp | `src/bedroom-wardrobe.js:122`–`165`, `:218` |
| Ventilador | Rotor girando por `toggleFan` | `src/bedroom-upgrade.js:366` |
| Cortinas | `createCurtain` | `src/bedroom-curtain.js:8` |
| Quadros | Queda/balanço em `strike`/`tick` | `src/bedroom-upgrade.js:308`, `:426` |

**Lacunas**

- Porta: o latch é disparado pela puxada; não há joint de dobradiça com limite, atrito,
  momento angular ou reação a empurrão depois de destravada (há `pushDoor`, mas a folha
  continua cinemática).
- Gavetas: o trilho é cinemático, sem atrito, limite físico ou colisão de conteúdo.
- Armário: portas são animação por arrasto, não hinges; roupas do interior são estáticas.
- Notebook: começa aberto (`lidTarget = 1.24`) e abre/fecha por botão, não pela tampa
  (`src/bedroom-props.js:113`). A tampa não tem corpo, dobradiça ou dano.
- Não existe estado persistente de mecanismos.

---

## 4. Containers, líquidos, comida e quebra

### 4.1 Containers

- Prato/caneca usam `Container` no catálogo novo; o runtime atual não tem colliders
  ocos. `wde_106` é uma superfície de apoio, não um corpo composto.
- Cesto de roupa (`laundry-basket`) tem aro e ripas, mas o conteúdo é visual; não há
  colliders independentes para roupas soltas.
- Caixas do armário são caixas fechadas; não há tampa física.
- Garrafas e caneca têm `LiquidContainer` no catálogo, mas nenhum shader/volume no runtime.
- `food-eating.js` implementa comer por dwell na boca (`EAT`, `createMouthTimer`) e
  partículas de migalhas; não há mordida geométrica nem estado de comida.

### 4.2 Quebra

- Props de cena com `fractures` quebram em `fracture` (`src/bedroom-physics.js:801`):
  escolhe padrão por ângulo/impacto, esconde o objeto e solta fragmentos.
- Quadros quebram em `dropFrame` (`src/bedroom-physics.js:841`), com estilhaços de vidro.
- Teclado parte ao meio em `splitKeyboard` (`src/bedroom-physics.js:879`).
- No venue, `createVenueImpacts` faz shatter genérico por material
  (`src/date/venue-impacts.js:71`).
- O limiar é `def.breakSpeed`; não há saúde acumulada por componente no runtime do quarto.
- O laptop tem 4 componentes no catálogo novo (tela, dobradiça, carcaça, teclado), mas o
  runtime ainda não os consome.

### 4.3 Líquidos

- Nenhum shader de superfície, slosh, inclinação, derramamento ou consumo existe hoje.
- A garrafa térmica e a caneca têm volumes iniciais no catálogo (0,45 L e 0 L).
- `LiquidContainer.surface = "gravity"` é apenas metadado nesta fase.

---

## 5. Áudio e haptics

| Capacidade | Onde está | Estado |
| --- | --- | --- |
| Catálogo único | `content/shared/audio-design.json` | 8 materiais, objetos, ambiências, eventos |
| Resolução de cue | `resolveCue`, `playObject`, `playEvent` | `src/audio-design.mjs:435`–`472`, `:831` |
| Impacto por material | `playSynth('prop')` → `playPropSound` | `src/audio-design.mjs:716` |
| Eventos do quarto | `propEvent`, `playDesignEvent` | `src/main.js:399`, `:1831` |
| Haptics | `haptic` | `src/main.js:1771` |
| Áudio do venue | `createVenueImpacts`, `audioCue` | `src/date/venue-impacts.js:5`, `venue.js:1472` |

**O que já funciona**

- O venue escolhe som por material + superfície + velocidade e já usa o catálogo
  (`venue-impacts.js` envia `material`, `surface`, `speed`).
- O quarto tem eventos de porta, trava, gaveta, teclado, sapo, teleporte e quebra.
- O catálogo tem bancos `materials.<material>.hit`, `.drop`, `.break`, `.use`.

**Lacunas**

- O quarto usa `sound.play` genérico para impacto (`src/main.js:410`) e sempre
  `keyboard_break` para quebra (`:454`), sem consultar material.
- Não há cue de `scrape` no catálogo; o novo perfil referencia
  `materials.<material>.scrape` como contrato futuro (ver §7).
- Não há som contínuo por estado (dobradiça, trilho, atrito, líquido).
- Não há oclusão/transmissão/Steam Audio.
- `HapticProfile` do catálogo novo ainda não é lido pelo loop; `haptic` usa valores fixos.

---

## 6. Partes reutilizáveis (não substituir)

- `src/physics-world.mjs`: passo, corpos, release, drive, sync.
- `src/bedroom-solid-contact.js`: consulta de contato sólido.
- `src/grasp.mjs`: proxy OBB, classificação e hold adaptativo.
- `src/hand-grab.mjs`: máquina de estados de grab.
- `src/grip-pose.mjs`: poses autorais e de objeto.
- `src/bedroom-grips.mjs`: zonas do quarto.
- `src/bedroom-physics.js`: pipeline de props, gavetas, porta, quebra, teclado.
- `src/audio-design.mjs` + `content/shared/audio-design.json`: resolução e síntese.
- `src/food-eating.js`: comer por dwell.
- `src/date/venue-impacts.js`: impacto por material no venue.
- `src/date/physical-interactions.mjs` e `src/date/venue-grips.js`: ações e zonas do date.

O catálogo novo **não** substitui esses módulos; ele é a camada de dados que os agentes
seguintes devem consultar (`interactableProfile(id)`), mantendo os módulos como runtime.

---

## 7. Lacunas vs. BRIEF (mapa de trabalho)

| # | Pedido do BRIEF | Estado atual | Onde falta |
| --- | --- | --- | --- |
| 1 | Mãos sempre colidem, nunca atravessam | Parcial: `bumpProp` empurra, mas mão não é rígida | Agente A: corpo/PD da mão, CCD, recuperação |
| 2 | Mão aberta empurra/slapa | Funciona para props dinâmicos | Agente A: validar em paredes e objetos grandes |
| 3 | Poses autorais por objeto | Existe para o quarto | Agente A/B: cobrir venue/park/laptop |
| 4 | Grab assist e pegar no ar | Raio ~10 cm + close grace | Agente A: predição de velocidade e line-of-sight |
| 5 | Arremesso por aceleração/peso/força | `moveKinematic` + clamp 5,5 m/s | Agente A: histórico de velocidade, força, massa |
| 6 | Objetos pesados com inércia | Massa existe; sem orçamento de força | Agente A: `maxForceN`, resistência, atraso |
| 7 | Uma mão ~2 s em pesado, depois duas | Só dados no catálogo | Agente A: timer e drop |
| 8 | Transição 1↔2 mãos | Segunda mão opcional por tamanho | Agente A: política por massa/`requiresTwoHands` |
| 9 | Prato/bucket com conteúdo real | Sem colliders ocos | Agente B: compound oco, conteúdo dinâmico |
| 10 | Porta por maçaneta + empurrar/puxar | Latch por puxada; folha cinemática | Agente B: hinge + knob joint |
| 11 | Gavetas/armário físicos | Cinemáticos/animados | Agente B: prismatic/hinge + atrito |
| 12 | Armário com roupas removíveis | Roupas estáticas | Agente B: peças rígidas/macias removíveis |
| 13 | Notebook fechado na mesa principal | Aberto e no lugar errado? Ver nota | Agente B: posição, tampa física, hinge |
| 14 | Dano por componente no notebook | Só dados | Agente B: componentes e estados |
| 15 | Líquido com superfície/slosh/drink | Só dados | Agente B: shader, volume, consumo |
| 16 | Quebra por material | Padrões fixos por prop | Agente B: usar `DamageProfile` |
| 17 | Impacto por material | Parcial no venue; quarto genérico | Agente C: resolver cue por material |
| 18 | Scrape/áudio contínuo | Inexistente | Agente C: cues contínuos e loop |
| 19 | Oclusão ao fechar porta | Inexistente | Agente C: oclusão/transmissão |
| 20 | Música de horror dinâmica | Existe direção parcial no date | Agente C: AudioDirector |
| 21 | Performance no Quest | Sem medição nesta fase | Todos + orquestrador |

> **Nota sobre o notebook:** o código atual já o posiciona em
> `[-0,43, 1,035, 2,795]` (`src/bedroom-props.js:84`), sobre a mesa principal, mas ele
> começa **aberto** e usa botão. O BRIEF pede começar fechado e abrir pela tampa.

---

## 8. O que esta fase entregou

- `content/shared/interaction-profiles.json`: catálogo de 105 perfis (101 do quarto +
  4 doces do corredor), 8 materiais, 8 templates.
- `src/interaction/profiles.mjs`: resolução pura, regras de duas mãos/2 s, pares de
  material para cannon-es, validação e helpers.
- `tests/interaction-profiles.test.mjs`: 12 testes.
- `OBJECT_INTERACTION_REGISTRY.md`: inventário de quarto, corredor, venue/cantina e parque.
- `ACCEPTANCE_TESTS.md`: 21 testes adaptados.
- `BACKLOG.md`: ordem de trabalho por agente.

## 9. Verificação

```bash
npm test
npm run build
```

O que só pode ser validado no headset: sensação de peso, latência de grab, conforto das
poses, haptics, oclusão percebida e frame budget no Quest.
