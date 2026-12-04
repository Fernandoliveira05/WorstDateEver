# Object interaction registry

Inventário dos objetos que o framework precisa cobrir. A coluna **perfil** indica se o
objeto já tem entrada em `content/shared/interaction-profiles.json` (Fase 1) ou se ainda
é apenas runtime. O runtime continua sendo a fonte de verdade de posição, collider e
comportamento; o perfil é a camada de dados reutilizável.

Legenda de módulos: `PB` PhysicsBody, `MP` MaterialProfile, `GP` GrabProfile,
`MJ` MechanicalJoint, `DP` DamageProfile, `CT` Container, `LQ` LiquidContainer,
`HP` HapticProfile. Todos os perfis resolvidos têm `PB`, `MP` e `HP`; os demais são
opcionais.

---

## 1. Resumo de cobertura

| Cena | Objetos | Com perfil | Observação |
| --- | ---: | ---: | --- |
| Quarto — props de `scene.json` | 67 | 67 | Tabela §2 |
| Quarto — construídos por código | 34 | 34 | Tabela §3 |
| Corredor — doces | 4 | 4 | `candy-*` |
| Corredor — máquina, portas, lâmpadas | 10 | 5 | Famílias de perfil; §5 |
| Venue — base e variantes | ~40 | 34 | Runtime com perfis; §6 |
| Cantina (bistro autoral) | 33 + menu | 33 + menu | Runtime com perfis; §7 |
| Parque | 46 | 46 | Runtime com perfis; §8 |

**Total de perfis no catálogo:** 253. O catálogo cobre todo o quarto, os doces do
corredor, o venue procedural, os 33 props + menu da cantina, os 46 props do parque e
as famílias da máquina/portas/lâmpadas do corredor. A cobertura é verificada por
`tests/scene-coverage.test.mjs`.

---

## 2. Quarto — 67 props de `public/assets/bedroom/scene.json`

Fonte: `scene.props`; carregados por `createBedroomPhysics`
(`src/bedroom-physics.js:152`). Massas são estimativas de projeto, não medições.

| ID | Nome | Categoria | Material | Massa (kg) | Grip | Mãos | Módulos |
| --- | --- | --- | --- | ---: | --- | ---: | --- |
| `wde_36` | Maçaneta | mechanism | metal | 0.23 | handle | 1 | MJ knob (door-latch) |
| `wde_37` | Travesseiro de linho | soft | cloth | 0.126 | wrap | 1 | — |
| `wde_38` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_39` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_40` | Travesseiro de linho | soft | cloth | 0.126 | wrap | 1 | — |
| `wde_41` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_42` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_43` | Moletom dobrado | soft | cloth | 0.09 | wrap | 1 | — |
| `wde_44` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_45` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_46` | Gaveta do criado-mudo | mechanism | wood | 0.23 | handle | 1 | MJ slider (drawer); CT drawer/4 |
| `wde_47` | Meia sem par | soft | cloth | 0.039 | wrap | 1 | — |
| `wde_48` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_49` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_50` | Ponta do cordão | mechanism | plastic | 0.23 | pinch | 1 | MJ pull (cord) |
| `wde_51` | Telefone iClona | device | plastic | 0.19 | flat_edge | 1 | DP 5.2 m/s |
| `wde_52` | Gaveta da escrivaninha | mechanism | wood | 0.23 | handle | 1 | MJ slider (drawer); CT drawer/6 |
| `wde_53` | Carimbo de emergência | tool | plastic | 0.04 | handle | 1 | — |
| `wde_54` | Gaveta da escrivaninha | mechanism | wood | 0.23 | handle | 1 | MJ slider (drawer); CT drawer/6 |
| `wde_55` | Caixa de dentes de mentira | novelty | plastic | 0.03 | wrap | 1 | — |
| `wde_56` | Gaveta da escrivaninha | mechanism | wood | 0.23 | handle | 1 | MJ slider (drawer); CT drawer/6 |
| `wde_57`–`wde_76` | 20 bolinhas de borracha | toy | plastic | 0.035 | power | 1 | — |
| `wde_77` | Mouse | device | plastic | 0.09 | palm_support | 1 | — |
| `wde_78` | Caneca de cerâmica | cup | ceramic | 0.23 | handle | 1 | CT cup/1; LQ coffee 0.16/0.3 L; DP acumulativo |
| `wde_106` | Prato de sobremesa | plate | ceramic | 0.23 | support | 2 | CT support/5; DP 3.1 m/s |
| `wde_128` | Lagarta de borracha | soft | cloth | 0.114 | wrap | 1 | — |
| `wde_129` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_130` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_131` | Caderno de capa dura | book | paper | 0.42 | flat_edge | 2 | — |
| `wde_132` | Teclado | device | plastic | 0.45 | flat_edge | 2 | DP 3.9 m/s |
| `wde_133` | Chaves e chaveiro | key | metal | 0.06 | precision | 1 | — |
| `wde_134` | Lápis com borracha | writing | wood | 0.008 | precision | 1 | — |
| `wde_135` | Maconha | consumable | paper | 0.01 | pinch | 1 | — |
| `wde_136` | LSD | consumable | paper | 0.001 | pinch | 1 | — |
| `wde_137` | Álcool | bottle | glass | 0.23 | power | 1 | LQ alcohol 0.10/0.12 L, derramável; DP acumulativo |
| `wde_138` | DMT | consumable | paper | 0.002 | pinch | 1 | — |
| `wde_139` | Gaveta do armário | mechanism | wood | 0.23 | handle | 1 | MJ slider (drawer); CT drawer/8 |
| `wde_140` | Camiseta de algodão | soft | cloth | 0.039 | wrap | 1 | — |
| `wde_141` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_142` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_143` | Jaqueta com zíper | soft | cloth | 0.039 | wrap | 1 | — |
| `wde_144` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_145` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_146` | Paletó com lapelas | soft | cloth | 0.039 | wrap | 1 | — |
| `wde_147` | Borda esquerda | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_148` | Borda direita | soft | cloth | 0.042 | wrap | 1 | — |
| `wde_149` | Gaveta do armário | mechanism | wood | 0.23 | handle | 1 | MJ slider (drawer); CT drawer/8 |
| `wde_150` | Sapo de mola | toy | metal | 0.055 | wrap | 1 | — |

Os 20 IDs de bolinhas são `wde_57` a `wde_76`, todos com o template `rubber-ball`.

---

## 3. Quarto — 34 objetos construídos por código

| ID | Nome | Fonte | Massa (kg) | Grip | Mãos | Módulos |
| --- | --- | --- | ---: | --- | ---: | --- |
| `bedside-clock` | Despertador | `src/bedroom-nightstand.js` | 0.31 | wrap | 1 | DP 4.5 m/s |
| `Luminária de lava` | Luminária de lava | `src/bedroom-props.js` | 0.55 | wrap | 1 | LQ lava 0.28/0.35 L; DP 2.8 m/s |
| `Notebook dobrável` | Base do notebook | `src/bedroom-laptop.js` | 0.78 | bordas esquerda e direita | 1–2 | MJ hinge 0–125°; DP da tela, dobradiça, carcaça e teclado |
| `laptop-lid` | Tampa do notebook | `src/bedroom-laptop.js` | 0.29 | pinça na borda frontal | 1 | Corpo dinâmico ligado à base até a quebra da dobradiça |
| `wardrobe-box-plum` | Caixa de armazenamento | `src/bedroom-props.js` | 0.35 | wrap | 1 | CT box/4 |
| `wardrobe-box-rose` | Caixa de armazenamento | `src/bedroom-props.js` | 0.35 | wrap | 1 | CT box/4 |
| `laundry-basket` | Cesto de roupa | `src/bedroom-props.js` | 0.68 | handle | 1 | CT basket/8 |
| `desk-headphones` | Fones de ouvido | `src/bedroom-props.js` | 0.21 | wrap | 1 | — |
| `desk-water-bottle` | Garrafa térmica | `src/bedroom-props.js` | 0.29 | power | 1 | LQ water 0.45/0.5 L, bebível e derramável |
| `desk-chair` | Cadeira | `src/bedroom-furniture.js` | 8 | wrap | 2 | — |
| `desk-monitor` | Monitor | `src/bedroom-furniture.js` | 4.5 | support | 2 | DP 5.2 m/s |
| `shelf-book-1` | Livro da prateleira | `src/bedroom-style.js` | 0.14 | flat_edge | 1 | — |
| `shelf-book-2` | Livro da prateleira | `src/bedroom-style.js` | 0.165 | flat_edge | 1 | — |
| `shelf-book-3` | Livro da prateleira | `src/bedroom-style.js` | 0.19 | flat_edge | 1 | — |
| `shelf-book-4` | Livro da prateleira | `src/bedroom-style.js` | 0.215 | flat_edge | 1 | — |
| `shelf-book-5` | Livro da prateleira | `src/bedroom-style.js` | 0.24 | flat_edge | 1 | — |
| `shelf-plant` | Vaso de planta | `src/bedroom-style.js` | 0.37 | wrap | 1 | DP 3 m/s |
| `wardrobe` | Armário | `src/bedroom-wardrobe.js` | 45 | — | — | CT cabinet/12 |
| `wardrobe-door-left` | Porta esquerda do armário | `src/bedroom-wardrobe.js` | 2.4 | handle | 1 | MJ hinge (wardrobe-door) |
| `wardrobe-door-right` | Porta direita do armário | `src/bedroom-wardrobe.js` | 2.4 | handle | 1 | MJ hinge (wardrobe-door) |
| `wardrobe-drawer` | Gaveta de base do armário | `src/bedroom-wardrobe.js` | 1.6 | handle | 1 | MJ slider (drawer); CT drawer/6 |
| `wardrobe-shirt-1`–`wardrobe-shirt-3` | Camisetas dobradas do armário | `src/bedroom-wardrobe.js` | 0.09 | wrap | 1 | — |
| `wardrobe-hanging-shirt-1`–`wardrobe-hanging-shirt-3` | Camisas penduradas em cabides | `src/bedroom-wardrobe.js` | 0.16 | wrap | 1 | — |
| `wardrobe-shoe-box` | Caixa de sapatos | `src/bedroom-wardrobe.js` | 0.22 | wrap | 1 | CT box/2 |
| `wardrobe-hat` | Chapéu | `src/bedroom-wardrobe.js` | 0.08 | wrap | 1 | — |
| `wardrobe-scarf` | Cachecol | `src/bedroom-wardrobe.js` | 0.06 | wrap | 1 | — |
| `wardrobe-storage-box-1`–`wardrobe-storage-box-2` | Caixas de armazenamento | `src/bedroom-wardrobe.js` | 0.35 | wrap | 1 | CT box/4 |
| `wde_187` | Porta do quarto | `scene.json` | 18 | — | — | MJ hinge (door) |
| `wde_32` | Espelho | `scene.json` | 6 | — | — | DP 2.4 m/s |
| `wde_34` | Cortina esquerda | `scene.json` | 0.9 | wrap | 1 | MJ slider (curtain) |
| `wde_35` | Cortina direita | `scene.json` | 0.9 | wrap | 1 | MJ slider (curtain) |
| `picture-1` | Quadro do rio | `src/bedroom-upgrade.js` | 1.1 | flat_edge | 1 | DP 2.6 m/s |
| `picture-2` | Quadro da costa | `src/bedroom-upgrade.js` | 1.1 | flat_edge | 1 | DP 2.6 m/s |
| `picture-3` | Quadro do gato | `src/bedroom-upgrade.js` | 1.1 | flat_edge | 1 | DP 2.6 m/s |
| `ceiling-fan` | Ventilador de teto | `src/bedroom-upgrade.js` | 2.2 | — | — | MJ rotor (fan-blades) |
| `wde_181` | Caixa interna da gaveta | `scene.json` | 1.1 | — | — | CT drawer/6 |
| `wde_182` | Caixa interna da gaveta | `scene.json` | 1.1 | — | — | CT drawer/6 |
| `wde_183` | Caixa interna da gaveta | `scene.json` | 1.1 | — | — | CT drawer/6 |
| `wde_184` | Caixa interna da gaveta | `scene.json` | 1.1 | — | — | CT drawer/6 |
| `wde_185` | Caixa interna da gaveta | `scene.json` | 1.1 | — | — | CT drawer/6 |
| `wde_186` | Caixa interna da gaveta | `scene.json` | 1.1 | — | — | CT drawer/6 |

### 3.1 Objetos especiais sem corpo próprio

| Objeto | Comportamento atual | Fonte |
| --- | --- | --- |
| Telefone / tela | Raycast, itens, mensagens, início do date | `src/bedroom-phone.js:79`, `src/main.js:602`–`707` |
| Teclado | 44 teclas individuais; quebra em duas metades | `src/bedroom-keyboard.js:10`, `bedroom-physics.js:879` |
| Luminária de lava | Toque liga/desliga emissão | `src/main.js:382` |
| Monitor | Botão liga/desliga material da tela | `src/main.js:568` |
| Ventilador | `toggleFan` | `src/bedroom-upgrade.js:366` |
| Quadros | Impacto derruba/balança e quebra vidro | `src/bedroom-upgrade.js:308` |
| Espelho | Quebra por impacto via `dropFrame` | `bedroom-physics.js:841` |
| Cordão da lâmpada | Puxar dispara `triggerPull` | `bedroom-physics.js:421` |
| Cama/colchão | Superfície macia/colisão estática | `src/bedroom-garment.js`, `bedroom-soft-materials.js` |
| Roupas e objetos do armário | Corpos dinâmicos grabbable/arremessáveis | `src/bedroom-wardrobe.js` |
| Sapo de mola | Salto automático (`frogLaunch`) | `bedroom-physics.js:947` |
| Doces do corredor | Dispensa e consumo | `src/main.js:519`–`568` |

---

## 4. Gavetas, portas e conteúdos do quarto

| Mecanismo | ID | Movimento | Conteúdo | Estado |
| --- | --- | --- | --- | --- |
| Gaveta do criado-mudo | `wde_46` | +Z, 0,31 m | `wde_181` | Cinemático |
| Gaveta 1 da escrivaninha | `wde_52` | −Z, 0,32 m | `wde_182` | Cinemático |
| Gaveta 2 da escrivaninha | `wde_54` | −Z, 0,32 m | `wde_183` | Cinemático |
| Gaveta 3 da escrivaninha | `wde_56` | −Z, 0,32 m | `wde_184` | Cinemático |
| Gaveta 1 do armário | `wde_139` | −Z, 0,33 m | `wde_185` | Cinemático |
| Gaveta 2 do armário | `wde_149` | −Z, 0,33 m | `wde_186` | Cinemático |
| Gaveta de base do armário | `wardrobe-drawer` | +Z, 0,46 m | — | Slider físico |
| Porta do quarto | `wde_187` | Hinge Y, −105°..5° | — | Hinge física + maçaneta (knob) |
| Portas do armário | `wardrobe-door-*` | Hinge Y, 0..95° | 11 peças grabbable | Hinge física |

---

## 5. Corredor

Fonte: `src/corridor-layout.js`, `src/corridor-shell.js`, `src/corridor-candy-shop.js`.

### 5.1 Doces (4 perfis)

| ID | Nome | Massa (kg) | Material | Grip | Estado |
| --- | --- | ---: | --- | --- | --- |
| `candy-pacoca` | Paçoca | 0.055 | plastic | pinch | Perfil + dispensa |
| `candy-tamarindo` | Bala de tamarindo | 0.055 | plastic | pinch | Perfil + dispensa |
| `candy-morango` | Pirulito de morango | 0.055 | plastic | pinch | Perfil + dispensa |
| `candy-hortela` | Bala de hortelã | 0.055 | plastic | pinch | Perfil + dispensa |

- A máquina `Doces da madrugada` fica em `[-11,424, 0,002, 5,04]`
  (`CORRIDOR.shopAt`), com botões por doce em `buildCandyShop`
  (`src/corridor-candy-shop.js:1`).
- Os doces nascem escondidos (`startsHidden`), são dispensados na bandeja e consumidos
  por `eatCandy`.

### 5.2 Portas e estrutura

| Objeto | Quantidade | Observação |
| --- | ---: | --- |
| Portas de cela/corredor | 6 | `DOORS` em `src/corridor-layout.js:81`; trava e maçaneta |
| Lâmpadas de teto | 3 | `LAMPS`, flicker; `src/corridor-layout.js:90` |
| Tubulações | 2 | `PIPES`, `src/corridor-layout.js:116` |
| Criatura do corredor | 1 | `buildCorridorCreature`, `src/corridor-creature-model.js` |
| Porta do quarto | 1 | Transição para o quarto (`wde_187`) |

As 6 portas são bloqueadas; `corridor-shell.js:376`–`432` constrói folha, maçaneta e
estado. Os perfis `corridor-door`, `corridor-door-handle`, `corridor-lamp`,
`corridor-machine` e `corridor-structure` resolvem os corpos/fixtures; a folha e a
maçaneta carregam metadados `hinge`/`knob` prontos para o runtime de mecanismos.
Transformar a porta trancada em hinge física exige editar `bedroom-physics.js`
(arquivo compartilhado), então ficou registrado no `PROGRESS.md` para o integrador.

---

## 6. Venue (café, sushi, bistro, bar)

Fonte: `src/date/venue.js`. A variante `cafe` usa o parque (`sceneVariant: "picnic"`),
`sushi` e `bar` usam a sala procedural, `bistro` usa a cantina autoral (§7).

### 6.1 Props base (todas as variantes procedurais)

| ID | Nome | Massa | Material | Observação |
| --- | --- | ---: | --- | --- |
| `cup` | Xícara | ~0,23 | ceramic | Quebra; QTE |
| `plate` | Prato | ~0,23 | ceramic | Superfície de apoio |
| `menu` | Cardápio | 0,24 | paper | Abre/fecha, páginas |

Em mesas extras, `venue.js:725`–`731` cria `side-plate` e `side-mug` por lado.

### 6.2 Comidas por variante

| Variante | IDs | Massa | Material | Quebra |
| --- | --- | ---: | --- | ---: |
| `sushi` | `sushi-platter` (0,55), `sake-flask` (0,38), `shoyu-dish` (0,30), `sushi-nigiri` (0,07), `sushi-onigiri` (0,11), `sushi-ramen` (0,34), `sake-cup` (0,095), `chopsticks` (0,06) | ver IDs | ceramic/wood | 3,0–3,7 |
| `bistro` | `cake-slice` (0,34), `coffee-cup` (0,30), `bistro-towel` (0,13), `bistro-sauce` (0,19), `wine-glass` (0,16), `water-glass` (0,19), `bar-bottle` (0,31) | ver IDs | cloth/plastic/glass | 2,55–3,15 |
| `bar` | `beer-mug` (0,62), `petiscos-bowl` (0,42), `hot-sauce` (0,28), `bistro-mustard` (0,19), `water-glass` (0,17), `beer-bucket` (0,31), `bar-bottle` (0,32) | ver IDs | glass/ceramic/plastic/metal | 2,7–3,45 |
| `cafe` (parque) | `cake-slice`, `coffee-cup` | 0,34 / 0,30 | ceramic | 3,15 |

- `beer-bucket`, `petiscos-bowl`, `sushi-platter`, `sushi-ramen`, pratos e a cesta de
  pão usam `Container` com colliders compostos (fundo + paredes/aro) do módulo
  `containers.mjs`; o conteúdo continua sendo corpos independentes.
- `wine-glass`, `water-glass`, `bar-bottle`, canecas, xícaras e copos usam
  `LiquidContainer` + `liquid-runtime.mjs`: superfície alinhada à gravidade, slosh,
  derramar, beber e transferência para outro recipiente.
- Pratos e tigelas aceitam conteúdo físico independente; o prato do minigame de
  comida continua carregando o modelo servido como filho visual (o mesmo caminho que
  já movia a refeição com o prato).
- Cadeiras e mesas recebem perfis estáticos (`venue-table`, `venue-chair`) com massa
  declarada; continuam fixas para não quebrar assentos, ragdoll e QTEs. Empurrar uma
  cadeira exigiria um corpo dinâmico separado do assento do NPC (backlog).

### 6.3 Mesas, cadeiras e portas

| Objeto | Quantidade | Fonte |
| --- | ---: | --- |
| Mesas | 4 + balcão | `venue-layout.json` |
| Cadeiras | 1 por assento | `venue.js:643`–`677` |
| Portas (entrada, banheiro, cozinha) | 3 | `venue.js:369`–`399` |
| Assentos/NPCs | 5–6 | `seats` + `routes` |
| Luzes | 3 mantidas | `venue.js:1496`–`1502` |

Portas do venue são visuais/scripted para o evento de banheiro; os perfis
`venue-door`/`venue-door-handle` carregam metadados hinge/knob, mas o runtime físico
delas depende do caminho compartilhado de mecanismos e ficou documentado como risco.

---

## 7. Cantina da Nonna (bistro autoral)

Fonte: `content/shared/cantina-layout.json` + `public/assets/cantina/`.
Os 33 props são carregados por `loadCantina` (`src/date/cantina.js:195`) e viram corpos
em `venue.js:700`–`718`.

| ID | Massa (kg) | Material | Grip | Comestível | Quebra (m/s) |
| --- | ---: | --- | --- | :---: | ---: |
| `cantina-bread-basket` | 0.3 | wood | power | não | — |
| `cantina-lemonade-jug` | 0.48 | glass | power | não | 3.05 |
| `cantina-lemonade-glass-1` | 0.18 | glass | power | não | 2.95 |
| `cantina-lemonade-glass-2` | 0.18 | glass | power | não | 2.95 |
| `cantina-salt` | 0.12 | glass | pinch | não | 3 |
| `cantina-pepper` | 0.12 | glass | pinch | não | 3 |
| `cantina-cheese-shaker` | 0.16 | glass | power | não | 3 |
| `cantina-flower-vase` | 0.26 | ceramic | power | não | 3.4 |
| `cantina-spaghetti` | 0.36 | ceramic | lateral | sim | 3.4 |
| `cantina-lasagna` | 0.32 | ceramic | lateral | sim | 3.4 |
| `cantina-napkin-1` | 0.04 | cloth | pinch | não | — |
| `cantina-napkin-2` | 0.04 | cloth | pinch | não | — |
| `cantina-fork-1` | 0.05 | metal | pinch | não | — |
| `cantina-fork-2` | 0.05 | metal | pinch | não | — |
| `cantina-knife-1` | 0.05 | metal | pinch | não | — |
| `cantina-knife-2` | 0.05 | metal | pinch | não | — |
| `cantina-spoon-1` | 0.05 | metal | pinch | não | — |
| `cantina-spoon-2` | 0.05 | metal | pinch | não | — |
| `cantina-caprese` | 0.32 | ceramic | lateral | sim | 3.4 |
| `cantina-gnocchi` | 0.32 | ceramic | lateral | sim | 3.4 |
| `cantina-neighbour-wine-bottle` | 0.32 | glass | power | não | 3 |
| `cantina-neighbour-wine-glass-1` | 0.16 | glass | power | não | 2.85 |
| `cantina-neighbour-wine-glass-2` | 0.16 | glass | power | não | 2.85 |
| `cantina-tiramisu` | 0.28 | ceramic | lateral | sim | 3.35 |
| `cantina-bar-glass` | 0.16 | glass | power | não | 2.85 |
| `cantina-bruschetta` | 0.08 | ceramic | pinch | sim | — |
| `cantina-parmegiana` | 0.2 | ceramic | pinch | sim | — |
| `cantina-wine-bottle` | 0.34 | glass | power | não | 3 |
| `cantina-wine-glass` | 0.16 | glass | power | não | 2.85 |
| `cantina-pizza-slice` | 0.1 | ceramic | pinch | sim | — |
| `cantina-bread-slice` | 0.07 | ceramic | pinch | sim | — |
| `cantina-olive-oil` | 0.2 | glass | power | não | 3 |
| `cantina-vinegar` | 0.2 | glass | power | não | 3 |

Todos os 33 props têm perfil resolvido (`venue-glass`, `venue-bottle`, `venue-food`,
`venue-utensil`, `venue-napkin`, `venue-container`). Garrafas, taças, jarras, copos e
vasos com água carregam `LiquidContainer`; pratos de massa usam `Container` com aro;
talheres e guardanapos continuam grabbable. O dano por impacto usa o `breakSpeed` do
perfil e os recortes procedurais de `venue-impacts.js`.

### 7.1 Cena e mecanismos da cantina

| Objeto | Tipo | Observação |
| --- | --- | --- |
| `menu` | prop | Cardápio no `propAnchor` |
| `CantinaTablecloths` | cloth shader | Vento por `uWindTime` |
| `CantinaCurtains` | cloth shader | Vento |
| `CantinaFan_1` / `CantinaFan_2` | rotor | 1,25 rad/s |
| `Caixa_Registradora` | âncora de áudio | Som de caixa |
| `Bar_Balcao_e_Adega` | âncora | Balcão/adega |
| `Passa_Pratos` | âncora | Passa-pratos |
| `Porta_Vaivem_Cozinha` | âncora | Porta da cozinha |
| `Cozinha_Sala` | âncora | Cozinha |
| `Janela_Oeste_2` | âncora | Janela |
| `Rua_e_Calcada` | âncora | Rua |
| `Relogio_Parede` | âncora | Relógio |
| `Radio_Cantina` | âncora | Rádio |

As âncoras são criadas em `src/date/cantina.js:136`–`152` para o áudio espacial. A
porta da cozinha e os armários fazem parte da malha estática autoral; não há folha
separada para dirigir um hinge físico, então o perfil de mobiliário é estático.

---

## 8. Parque (piquenique)

Fonte: `content/shared/park-layout.json` + `src/date/picnic.js`.
Os 46 props são carregados por `loadPicnicSpread` (`src/date/picnic.js:88`).

| ID | Qtd. | Massa (kg) | Material | Grip | Comestível | Container |
| --- | ---: | ---: | --- | --- | :---: | --- |
| `picnic_basket` | 1 | 0.75 | wood | park-basket | não | — |
| `picnic_blanket` | 1 | 0 (cloth) | cloth | park-blanket | não | — |
| `picnic_kombucha` | 1 | 0.38 | glass | park-kombucha | não | — |
| `park-cup-0` / `park-cup-1` | 2 | 0.10–0.11 | glass | park-cup | não | — |
| `park-cheese-plate` | 1 | 0.24 | ceramic | park-plate | não | — |
| `park-cheese-bread` | 1 | 0.08 | cloth | park-bread | sim | — |
| `park-board` | 1 | 0.28 | wood | park-board | não | — |
| `picnic_sandwich` | 1 | 0.13 | paper | park-sandwich | sim | — |
| `park-crate` | 1 | 0.30 | wood | park-crate | não | — |
| `park-napkins` | 1 | 0.04 | paper | park-napkins | não | — |
| `park-bowl` | 1 | 0.18 | wood | park-bowl | não | — |
| `park-banana-0..3` | 4 | 0.075 | cloth | park-banana | sim | `park-bowl` |
| `park-grapes` | 1 | 0.09 | cloth | park-grapes | sim | `park-bowl` |
| `park-orange` | 1 | 0.12 | cloth | park-orange | sim | `park-bowl` |
| `park-mango` | 1 | 0.14 | cloth | park-mango | sim | `park-bowl` |
| `park-papaya` | 1 | 0.16 | cloth | park-papaya | sim | `park-bowl` |
| `park-strawberry-00..22` | 23 | 0.008 | cloth | park-strawberry | sim | `park-crate` |
| `park-book-open` | 1 | 0.22 | paper | park-book | não | — |
| `park-book-manual` | 1 | 0.18 | paper | park-book | não | — |
| `park-book-poems` | 1 | 0.18 | paper | park-book | não | — |

Todos os 46 props resolvem perfis (`park-produce`, `park-book`, `park-plate`,
`park-container`, `park-basket`, `park-cloth`, `park-cup`, `venue-glass`,
`venue-bottle`). O cesto, a tigela, a caixa de morangos e a tábua usam `Container`;
a kombucha e os copos usam `LiquidContainer`; frutas e sanduíche são comestíveis.

### 8.1 Cena e mecanismos do parque

| Objeto | Comportamento | Fonte |
| --- | --- | --- |
| Cesto | Tampas `front/back` abrem juntas; handle hook | `picnic.js:64`–`79` |
| Toalha | Cloth com `setPull` e 4 bordas macias | `picnic.js:54`–`62`, `park-scene.js` |
| Vegetação | Vento em vertex shader | `park-wind.mjs` |
| Céu | `buildParkSky` | `park-sky.js` |
| Colisores estáticos | 38 | `park-layout.json` |
| Âncoras de ambiência | 7 | `park-layout.json` |

Os props do parque usam o mesmo pipeline de `gripZones` e `createGraspProxy` do venue
(`picnic.js:114`–`126`) e agora resolvem o perfil do catálogo no mesmo ponto em que o
corpo é criado. O cesto continua com tampas `front/back` (abrem juntas pelo handle).

---

## 8.2 Estado físico de portas e assentos (Agente D2)

O runtime de cenas (`src/interaction/scene-mechanisms.mjs`) agora liga corpos
dinâmicos de cannon-es aos pivôs visuais autorais; a folha continua sendo o mesmo
corpo empurrado pela mão aberta, e a maçaneta é um segundo mecanismo 1‑DOF que
destrava o trinco. `src/interaction/chair-runtime.mjs` faz o mesmo para cadeiras.

### 8.2.1 Portas físicas

| ID de runtime | Cena | Mecanismo | Observação |
| --- | --- | --- | --- |
| `venue-door-restroom` | venue/piquenique | hinge + knob latch | Porta do banheiro; o QTE de banheiro dirige o alvo do mesmo hinge e, ao terminar, a folha volta a ser física. |
| `venue-door-entrance` | venue (não-cantina) | hinge + friction | Abre por proximidade e por empurrão; o alvo automático é liberado quando ninguém está perto. |
| `corridor-door-<x>` | corredor | hinge + knob latch, `locked` | Seis folhas reais em um mundo local; permanecem trancadas pela história, mas o corpo existe, aceita empurrão e publica eventos. |
| `cantina` (porta da cozinha) | cantina | — | A malha `cantina_part` é única no GLB; não há folha separada para dirigir. O perfil e a âncora de áudio continuam válidos. |
| bancos do parque | parque | — | `ParkStatic` é uma malha única; os colisores continuam estáticos. |

As portas do venue publicam `joint` (hinge/knob) no mesmo barramento do quarto.
O corredor publica no barramento local do shell; `main.js` reencaminha `joint` e
`impact` para `scenePhysics.events`, então o áudio do Agente C escuta os dois.

### 8.2.2 Assentos

| ID de runtime | Corpo | Regra |
| --- | --- | --- |
| `chair-player_seat` | composto dinâmico 7,5 kg | Kinemático enquanto o jogador está sentado (`seating`/`dialogue`/`ending`/`completed`). |
| `chair-date_seat` | composto dinâmico 7,5 kg | Kinemático enquanto a date está visível e sentada. |
| `chair-chat_near` / `chair-chat_far` | composto dinâmico 7,5 kg | Kinemático enquanto o NPC está sentado; livre quando o NPC sai. |
| `chair-restroom_guest` / `chair-entry_guest` | composto dinâmico 7,5 kg | Segue a atividade do ator (sentado/andando). |
| `chair-spare_1` / `chair-spare_2` | composto dinâmico 7,5 kg | Sempre livres para empurrar/arrastar. |

Cadeiras livres: uma mão arrasta pelo chão (o alvo é preso na altura do corpo),
duas mãos podem levantar (`canLift(2)`); a massa é 7,5 kg e o perfil é
`venue-chair-dynamic`. A âncora de assento (`seats[id].position/yaw`) é reescrita
a partir do corpo a cada frame, então rotas de NPC e a pose sentada acompanham
uma cadeira movida. Cadeiras dianteiras da cantina e bancos do parque são malha
estática autoral; permanecem com os pads estáticos para o ragdoll.

### 8.2.3 Limites honestos

- O GLB da cantina e o cenário do parque são malhas fundidas; não há nó de porta,
  armário, geladeira ou banco para animar. A porta da cozinha e os armários da
  cantina continuam apenas âncoras de áudio/perfil estático.
- As portas do corredor estão trancadas pela história: o corpo é físico e
  empurrável, mas `locked` rejeita abertura até um evento de roteiro liberar.
- A oclusão do Agente C ainda lê `scenePhysics.doorOpenFraction()` (porta do
  quarto). As portas do venue não estão ligadas a esse par de salas.

---

## 9. Prioridade de perfis para a próxima fase

> **Status (Agente D):** itens 1–3 concluídos no runtime das cenas. O item 4
> (duas mãos/conteúdo oco) reutiliza `containers.mjs` e os perfis de mesa/cesto;
> a validação de sensação continua dependente de headset.

1. **Agente B:** cantina (33) e parque (46), porque já têm layout JSON e materiais
   consistentes; reutilizam os templates `ceramic-breakable`, `book`, `soft-linen` e
   `rubber-ball`.
2. **Agente B:** venue procedural (cup/plate/menu + comidas), começando pelos que quebram
   e pelos containers (`beer-bucket`, `park-bowl`, `park-crate`).
3. **Agente B:** máquina de doces e 6 portas do corredor (mecanismos), depois de A fechar
   o contrato de hinges/sliders.
4. **Agente A:** laptop, monitor, cesto e caixas são os casos de teste de duas mãos e
   conteúdo oco.

> Massas e limiares são estimativas. O agente que implementar o runtime deve ajustar com
> playtest no headset e registrar a mudança no catálogo, não em código bespoke.

## Corpos adicionados no runtime de mãos

| IDs | Material | Uso |
| --- | --- | --- |
| `player-hand` | `cloth` | Perfil das duas mãos físicas. Cada mão tem sua própria instância. |
| `room-structure`, `room-furnishing`, `bedside-lamp-static` | `tile`, `wood`, `wood` | Colisores estruturais e móveis fixos do quarto. |
| `corridor-structure`, `corridor-machine` | `tile`, `metal` | Colisores do corredor e da máquina de doces. |
| `ceramic-shard`, `glass-shard`, `frame-fragment`, `keyboard-key-fragment`, `keyboard-case-fragment` | `ceramic`, `glass`, `wood`, `plastic`, `plastic` | Perfis reutilizados por fragmentos de impacto. |
| `plate-biscuit-1` a `plate-biscuit-3` | `wood` | Biscoitos soltos no prato `wde_106`. |
| `basket-block-1` a `basket-block-6` | `wood` | Blocos soltos no `laundry-basket`. |

O prato tem fundo com borda segmentada. O cesto usa fundo e quatro paredes.
As caixas fechadas do armário têm paredes, fundo e tampa. O catálogo define
a massa de cada peça e o conteúdo inicial de cada recipiente.
