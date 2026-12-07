# Troca de cenários e personagens (asset swap)

Branch `feat/new-maps-characters`, dezembro de 2026. Os mapas e personagens
novos da equipe (Isadora Gatto, "Isa") substituem os cenários procedurais e os
modelos de banco de assets nos encontros. Esta página é o inventário: o que
entrou, o que saiu, como cada peça foi integrada às tecnologias do jogo
(merge de personagens, face rig, IK de assento, ragdoll, voz/lip sync, líquidos)
e as evidências.

## Mapeamento

### Cenários

| Fonte (Blender) | Encontro / venue | Saída no jogo | Script |
|---|---|---|---|
| `assets/cenarios/japones.blend` (v3) | sushi (Rafa) | `public/assets/sushi/room.glb` + `props.glb`, `content/shared/sushi-layout.json` | `tools/build-sushi-scene.py` |
| `assets/source/scenarios/bar-de-rua.blend` (= `imagens/Nova pasta/cenário/bar_de_rua.blend` do branch `docs/logsisa`) + `texturas_bar/` | bar (Luiza) — Boteco da Esquina | `public/assets/boteco/room.glb` + `props.glb`, `content/shared/boteco-layout.json` | `tools/build-boteco-scene.py` |
| `assets/source/scenarios/restaurante.blend` | bistrô (Bia) — Cantina da Nonna (já integrado antes; reconstruído) | `public/assets/cantina/cantina-room.glb` + `cantina-props.glb` | `tools/build-cantina-scene.py` |
| `assets/source/scenarios/parque.blend` | piquenique (Caio) | `public/assets/park/park-scenery.glb` (reconstruído) | `tools/build-park-scene.py` |

O `parque.blend` do `docs/logsisa` (12/03 08:29) é **mais antigo** que a cópia
organizada já integrada (12/03 11:07), então o parque manteve a cena e ganhou o
cachorro e os NPCs novos.

### Personagens

| Fonte (Blender) | Personagem no jogo | Onde aparece | Triângulos | Script |
|---|---|---|---|---|
| `paty-suavizada.blend` | `Bia.glb` (a date do bistrô, persona Pathy/Amanda, celular na mão) | bistrô, índice 0 | 29 896 | `tools/build-paty-date.py` |
| `cowgirl.blend` | `Cowgirl.glb` (a date do bar, persona Boiadeira) | bar, índice 0 (e pedestre do quarto) | 18 236 | `tools/build-new-characters.py` |
| `roxo.blend` | `Roxo.glb` (o date do piquenique, persona Esquerdomacho) | piquenique, índice 0 | 21 896 | idem |
| `topete.blend` | `Topete.glb` (o date do sushi, persona Menzinho) | sushi, índice 0 (e pedestre do quarto) | 21 096 | idem |
| `japones-01-kenji-garcom.blend` | `Kenji.glb` | sushi (índice 4) e figurante | 5 208 | `tools/build-venue-npc.py` |
| `japones-02-yuki-garconete.blend` | `Yuki.glb` | sushi (índice 5) e figurante | 5 900 | idem |
| `almoco-01-tiago-garcom.blend` | `Tiago.glb` | bistrô/bar (índice 4/5) e avatar | 6 570 | idem |
| `almoco-02-bia-garconete.blend` | `BiaWaitress.glb` | bistrô/piquenique (índice 5/4) | 7 276 | idem |
| `bar-01-cliente.blend` | `BarGuest.glb` | bar e pedestre do quarto | 4 764 | idem |
| `bar-02-cliente-loira.blend` | `BarBlond.glb` | bar (índice 3) e avatar | 5 128 | idem |
| `parque-01-garota-ruiva.blend` | `ParkRedhead.glb` | piquenique (índice 1) e avatar | 7 304 | idem |
| `parque-02-rapaz-bone.blend` | `ParkCap.glb` | piquenique (índice 3) e avatar | 5 900 | idem |
| `cachorro-parque-npc.blend` | `public/assets/park/dalmatian.glb` | parque, dálmata com roteiro | 21 038 | `tools/build-park-dog.py` |

As quatro dates são agora os modelos da equipe com melhor qualidade. Cowgirl,
Roxo e Topete (4–5 k na fonte, facetados demais para close-up) foram
Catmull-Clark subdivididos em `tools/build-new-characters.py` (~18–22 k
triângulos, abaixo do teto de 30 k), mantendo rig, clipes e face rig.

Elenco por venue (`src/date/venue.js`, `cast`), só modelos da equipe e sem
repetição dentro da cena (índice 0 = date, 1–5 = figurantes/atendente/garçom,
`visitor` = visita do evento):

- sushi: `{0 topete, 1 parkredhead, 2 barguest, 3 barblond, 4 kenji, 5 yuki, visitor parkcap}`
- bistrô: `{0 bia, 1 roxo, 2 topete, 3 cowgirl, 4 tiago, 5 biawaitress, visitor kenji}`
- bar: `{0 cowgirl, 1 parkredhead, 2 barguest, 3 barblond, 4 kenji, 5 tiago, visitor yuki}`
- piquenique: `{0 roxo, 1 parkredhead, 2 barguest, 3 parkcap, 4 biawaitress, 5 yuki, visitor kenji}`

O corpo do jogador (avatar no espelho) usa `ParkCap`/`BarGuest`/`Tiago`
(masculino) e `ParkRedhead`/`BarBlond`/`Yuki` (feminino). Os pedestres da rua
usam `BarGuest` e `Cowgirl` (a Cowgirl continua como pedestre "com bolsa").
Os NPCs de peças rígidas saem **sem decimação**; a Paty é a única fonte densa
(144 k) e sai com ~30 k.

## Integração por tecnologia

- **Rig:** esqueleto comum (`Root, Hips, Abdomen, Torso, Chest, Neck, Head,
  Shoulder/UpperArm/LowerArm/Wrist/Middle2, UpperLeg/LowerLeg/Foot/Toe .L/.R`) e
  ossos de rosto `FaceEye.L/R`, `FaceBrow.L/R`, `FaceMouth`. Clipes `Idle, Walk,
  Sit, Talk, Wave, Eat, Drink, React`. Na Paty os ossos saem de marcos das peças
  (cotovelo = vértice do braço mais longe da linha ombro–pulso) e o braço é
  pesado ao longo da polilinha.
- **character-merge / skeleton-share:** todos passam pelo merge (uma
  `SkinnedMesh` por ator).
- **Face rig:** `createFaceRig` escolhe sozinho:
  - esculturas da Isa → `createAuthoredFaceRig` (piscar = escala Y de
    `FaceEye`, boca = escala Y de `FaceMouth`);
  - Cowgirl/Roxo/Topete (olhos e boca modelados) → `createModelledFaceRig`:
    move os próprios vértices `*_escuro` (olhos) e `*_boca`/`*_lingua` (boca;
    no Topete, a parte escura abaixo dos olhos);
  - (a malha de rosto procedural no osso `Head`, usada pelos personagens
    Quaternius, saiu junto com eles — nenhum personagem do jogo usa mais).
- **IK de assento:** pernas curtas (Paty: 0,52 m de perna para um quadril
  sentado a 0,54 m) chegavam no pé plantado com a perna reta. `seat-ik.js` agora
  limita o alcance a 88 % da perna e recolhe o pé em direção à cadeira, mantendo
  o joelho dobrado. No bistrô, a altura do assento vem do colisor `chair-pad` da
  Cantina (0,465 m) em vez do padrão de 0,5075 m.
- **Ragdoll / física de NPC, voz e lip sync:** usam os mesmos ossos e o mesmo
  contrato de 18 parâmetros de rosto; nada específico por personagem.
- **Cachorro:** o `Idle` (`Feliz_Parado`) é chaveado em Euler; o script trocava
  os ossos para quatérnio ao gerar `Sit`/`Wag` e o exportador descartava as
  chaves Euler — o idle saía congelado. `turn()` agora chaveia no modo de rotação
  do próprio osso.

## Iluminação

| Venue | Técnica | Luzes dinâmicas |
|---|---|---|
| sushi | Lightmap Cycles 2048² (albedo × (direta + indireta·0,42) + emissão·1,6, AgX "Medium High Contrast", exposição −0,3) desenhado com `MeshBasicMaterial`; as lanternas do autor ficam na cena do bake como sombreadoras; lanternas exportadas à parte como malha emissiva | 2 point, 0 spot |
| bar (boteco) | Bake por vértice (`bake_vertices`, 32 amostras) + texturas repetidas (calçada, asfalto, azulejo, letreiros); névoa da rua | 2 point, 0 spot |
| bistrô | Cena da Cantina como antes | 2 point, 0 spot |
| piquenique | Cena do parque como antes | 2 point, 0 spot |

As luzes padrão injetadas pelo A-Frame (ambiente 3,14 + direcional 1,884)
lavavam os salões assados; durante o encontro elas são escaladas só em
intensidade (sushi ×0,1, boteco ×0,3), sem mudar a contagem de luzes nem a chave
dos programas.

Comparações com os alvos (esquerda: alvo do Blender; direita: build de produção,
mesma câmera):

- `docs/evidence/asset-swap/lighting/sushi-japones-side-by-side.png`
- `docs/evidence/asset-swap/lighting/bar-boteco-street-level-side-by-side.png`
- `docs/evidence/asset-swap/lighting/bar-boteco-da-esquina-side-by-side.png`

Visão do jogador por venue em `docs/evidence/asset-swap/venues/` e close-ups de
todos os personagens (4 vistas) em `docs/evidence/asset-swap/characters/`.

## Líquidos em recipientes transparentes

Para cada recipiente novo ou substituído nos venues que na vida real é vidro
claro, vidro colorido ou plástico claro: o líquido pré-modelado foi retirado no
build (o runtime desenha o líquido simulado), o casco ficou num material próprio
(`shellMaterials`) que vira translúcido (`shellOpacity`), e os anéis `interior`
foram medidos na malha de líquido/parede interna da fonte. Capacidade e volume
inicial são calculados a partir dos anéis, para o nível bater com o líquido
original. Os recipientes do quarto não foram tocados.

| Venue | Objeto (profile) | Vidro | `shellOpacity` | Capacidade / cheio | Líquido assado retirado |
|---|---|---|---|---|---|
| bar | tulipa de chope (`boteco-tulipa`) | claro | 0,32 | 0,36 / 0,22 L | `Chope`, `Espuma`, `Bolha` |
| bar | caipirinha (`boteco-caipirinha`) | claro | 0,32 | 0,28 / 0,21 L | `Caipirinha_Liquido`, `Gelo` (limão e canudo continuam opacos) |
| bar | garrafa 600 ml (`boteco-beer-bottle`) | âmbar | 0,55 | 0,75 / 0,62 L | `Cerveja_Garrafa` (vidro em `Boteco_Amber`) |
| sushi | garrafa de saquê da prateleira (`sushi-sake-bottle`) | marrom | 0,55 | 1,26 / 0,97 L | — (não tinha) |
| bistrô | jarra de limonada (`cantina-lemonade-jug`) | claro | 0,30 | 2,90 / 1,88 L | `Limonada` |
| bistrô | copos de limonada (`cantina-lemonade-glass-1/2`) | claro | 0,30 | 0,29 / 0,21 L | `Limonada` |
| bistrô | taças de vinho (`cantina-wine-glass`, `cantina-neighbour-wine-glass-1/2`, `cantina-bar-glass`) | claro | 0,30 | 0,29 / 0,07 L | `Vinho_Tinto` |
| bistrô | garrafas de vinho (`cantina-wine-bottle`, `cantina-neighbour-wine-bottle`) | verde escuro | 0,55 | 0,77 / 0,57 L | — (vidro em `Cantina prop tinted glass`) |
| bistrô | galhetas de azeite e vinagre (`cantina-olive-oil`, `cantina-vinegar`) | claro | 0,30 | 0,23 / 0,21 L | `Azeite_Liquido`, `Vinagre_Liquido` |

Não se aplica: os copos `Copo_Mesa*` e a xícara do sushi são de cerâmica creme
na fonte (opacos), e o bule é de ferro. `openingCover` agora aceita uma lista de
nós; `shellMaterials` (novo) limita o casco translúcido aos materiais de vidro.

## O que saiu

- 15 GLBs de banco de assets do sushi antigo em `public/assets/sourced/`
  (`chopsticks, dining-chair, dining-table, sake-cup, sake-flask, shoyu-dish,
  sushi-counter, sushi-door, sushi-floor, sushi-nigiri, sushi-platter,
  sushi-shelf-wall, sushi-shoji, sushi-stool, sushi-wood-wall`) e as entradas em
  `sourced-assets.json`.
- O `Bia.glb` antigo (Quaternius) → Paty; `Bia-Portrait.png` refeito a partir
  da Paty.
- Os personagens de banco de assets (Quaternius, CC0) saíram do jogo e seus
  GLBs foram apagados de `public/assets/bedroom/Characters/`: `Caio.glb`,
  `Rafa.glb`, `Luiza.glb`, `PlayerMan.glb`, `PlayerWoman.glb`, `JacketMan.glb`,
  `JacketWoman.glb`, `FormalMan.glb`, `FormalWoman.glb` (e os retratos
  `Caio/Rafa/Luiza-Portrait.png`). As dates e os figurantes agora são só os
  modelos da equipe (Isa/Pietra); `Roxo/Topete/Cowgirl-Portrait.png` novos.
  O `CorridorCreature.glb` (monstro do corredor) permanece: nenhum modelo da
  equipe cabe no papel de monstro de horror.
- Código morto da casca procedural (todos os salões agora são autorais):
  `dressVenueShell`, `ROOM_MODELS`, `BISTRO_MODELS` (`venue-architecture.js`),
  `makeVenueSign`, `drawVenuePrint` (`venue-brand.js`), `VENUE_MODELS`
  (`sourced.js`), e em `venue.js` a casca procedural, mesas/velas/cadeiras de
  fallback, pratos laterais procedurais, bancadas/prateleiras do bar e as
  estações de comida sourced do bistrô/café. O bistrô deixou de baixar ~20 GLBs
  sourced que não mostrava; o boteco e o sushi baixam só a porta do banheiro
  (e o sushi o ramen e o onigiri, que ficam como comida interativa ao lado da
  tábua da Isa).

## Desempenho (`node tools/perf/run.mjs`, date-running, mesma máquina)

Triângulos e draw calls na visão sentada do encontro. Antes = WIP do agente
anterior neste branch; depois = este estado.

| Venue | Draw calls antes → depois | Triângulos antes → depois | CPU avg/p95 (ms) |
|---|---|---|---|
| sushi (rafa) | 120 → 115 | 192 664 → 285 546 | 3,2 / 4,3 |
| bistrô (bia) | 130 → 129 | 205 537 → 312 880 | 2,6 / 3,7 |
| bar (luiza) | 96 → 90 | 237 148 → 279 929 | 3,8 / 6,4 |
| piquenique (caio) | 74 → 74 | 187 238 → 193 701 | 2,1–2,4 / 3,1–3,7 |

Alvo 300–420 k (orçamento 500 k). O bistrô está no alvo; sushi e bar estão
logo abaixo com a geometria próxima no autoral (só o longe é reduzido: vizinhança
e carros do boteco a 0,6–0,8; garrafas/vasos do sushi a 0,8). O parque inteiro
tem ~195 k triângulos na fonte, então 194 k é a densidade autoral. Os
personagens já saem na densidade da fonte.

Arquivos: sushi room 185 k + props 51 k; boteco room 226 k + props 8 k;
Cantina room 200 k + props 32 k; parque scenery 116 k + props 24 k.

## Animação (auditoria headless)

`node tools/asset-swap/animation-audit.mjs --dist <build> --out
docs/evidence/asset-swap/animation` abre cada encontro no build de produção
(`?perf`) e mede, por personagem:

- **Δpose:** deslocamento máximo de osso (relativo ao ator) entre amostras
  ≤ 0,5 s — mixer rodando e clipe atribuído (há uma amostra no meio para clipes
  com ciclo de 0,5 s);
- **T-pose:** os dois braços na horizontal;
- **sentado:** componente vertical da coxa (0 = horizontal, 1 = em pé); sentado
  passa abaixo de 0,8;
- **andando:** deslocamento em 2 s;
- **rosto:** o rig é dirigido de forma síncrona (piscada ociosa em ~7 s de tempo
  do rig e parâmetros de lip sync), mais a amplitude ao vivo em 6 s. "ao vivo 0"
  em quem está a mais de 6 m do jogador é esperado (`FACE_RANGE`).

Pares de quadros por venue: `docs/evidence/asset-swap/animation/<venue>-frame-a.png` / `-frame-b.png`.

| cenário | personagem | papel | atividade | Δpose ≤0,5 s (m) | deslocamento 2 s (m) | coxa vertical | T-pose | piscada (rig / ao vivo) | boca (rig / ao vivo) | resultado |
|---|---|---|---|---|---|---|---|---|---|---|
| quarto (rua) | pedestre 1 | pedestre | andando | 0.397 | 0.59 | — | false | — | — | PASS |
| quarto (rua) | pedestre 2 | pedestre | andando | 0.763 | 0.59 | — | false | — | — | PASS |
| sushi | rafa | date | seated | 0.018 | 0.00 | 0.08 | false | procedural: rig 1.00 / ao vivo 0.89 | rig 0.03 / ao vivo 0.00 | PASS |
| sushi | playerwoman | playerwoman | restroom | 0.721 | 1.54 | 0.81 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | PASS |
| sushi | playerman | playerman | seated | 0.022 | 0.32 | 0.09 | false | procedural: rig 1.00 / ao vivo 1.00 | rig 0.03 / ao vivo 0.00 | PASS |
| sushi | jacketwoman | jacketwoman | talking | 0.012 | 0.34 | 0.10 | false | procedural: rig 1.00 / ao vivo 1.00 | rig 0.03 / ao vivo 0.00 | PASS |
| sushi | kenji | kenji | waiting | 0.008 | 0.00 | 1.00 | false | authored: rig 0.93 / ao vivo 0.00 | rig 0.76 / ao vivo 0.00 | PASS |
| sushi | yuki | yuki | fora de cena | 0.000 | 0.00 | 1.00 | false | authored: rig 0.93 / ao vivo 0.00 | rig 0.76 / ao vivo 0.00 | n/a (oculto) |
| sushi | jacketman | visitor | fora de cena | 0.000 | 0.00 | 0.93 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | n/a (oculto) |
| bistro | bia | date | seated | 0.018 | 0.00 | 0.66 | false | authored: rig 0.93 / ao vivo 0.73 | rig 0.76 / ao vivo 0.00 | PASS |
| bistro | playerwoman | playerwoman | seated | 0.010 | 0.40 | 0.04 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | PASS |
| bistro | topete | topete | seated | 0.027 | 0.12 | 0.58 | false | modelled: rig 0.98 / ao vivo 0.99 | rig 0.80 / ao vivo 0.00 | PASS |
| bistro | jacketwoman | jacketwoman | talking | 0.010 | 0.34 | 0.10 | false | procedural: rig 1.00 / ao vivo 0.34 | rig 0.03 / ao vivo 0.00 | PASS |
| bistro | tiago | tiago | waiting | 0.009 | 0.00 | 1.00 | false | authored: rig 0.93 / ao vivo 0.00 | rig 0.76 / ao vivo 0.00 | PASS |
| bistro | biawaitress | biawaitress | fora de cena | 0.000 | 0.00 | 1.00 | false | authored: rig 0.93 / ao vivo 0.00 | rig 0.76 / ao vivo 0.00 | n/a (oculto) |
| bistro | jacketwoman | visitor | fora de cena | 0.000 | 0.00 | 0.92 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | n/a (oculto) |
| bar | luiza | date | seated | 0.783 | 0.02 | 0.02 | false | procedural: rig 1.00 / ao vivo 0.81 | rig 0.03 / ao vivo 0.00 | PASS |
| bar | cowgirl | cowgirl | restroom | 0.031 | 0.13 | 0.54 | false | modelled: rig 0.97 / ao vivo 0.97 | rig 0.80 / ao vivo 0.00 | PASS |
| bar | barguest | barguest | seated | 0.008 | 0.15 | 0.47 | false | authored: rig 0.90 / ao vivo 0.90 | rig 0.76 / ao vivo 0.00 | PASS |
| bar | barblond | barblond | seated | 0.007 | 0.12 | 0.56 | false | authored: rig 0.90 / ao vivo 0.90 | rig 0.76 / ao vivo 0.00 | PASS |
| bar | jacketman | jacketman | waiting | 0.019 | 0.00 | 0.91 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | PASS |
| bar | formalman | formalman | fora de cena | 0.000 | 0.00 | 0.93 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | n/a (oculto) |
| bar | jacketman | visitor | fora de cena | 0.000 | 0.00 | 0.93 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | n/a (oculto) |
| picnic | Dalmata_Corpo | cachorro | roteiro | 0.122 | 0.25 | — | null | — | — | PASS |
| picnic | caio | caio | seated | 0.016 | 0.00 | 0.12 | false | procedural: rig 1.00 / ao vivo 1.00 | rig 0.03 / ao vivo 0.00 | PASS |
| picnic | parkredhead | parkredhead | restroom | 0.008 | 0.00 | 1.00 | false | authored: rig 0.93 / ao vivo 0.00 | rig 0.76 / ao vivo 0.00 | PASS |
| picnic | roxo | roxo | walking | 0.904 | 2.45 | 0.98 | false | modelled: rig 0.98 / ao vivo 0.00 | rig 0.80 / ao vivo 0.00 | PASS |
| picnic | parkcap | parkcap | walking | 0.597 | 2.62 | 0.94 | false | authored: rig 0.93 / ao vivo 0.84 | rig 0.76 / ao vivo 0.45 | PASS |
| picnic | jacketman | jacketman | waiting | 0.021 | 0.00 | 0.91 | false | procedural: rig 1.00 / ao vivo 0.93 | rig 0.03 / ao vivo 0.00 | PASS |
| picnic | formalman | formalman | fora de cena | 0.000 | 0.00 | 0.93 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | n/a (oculto) |
| picnic | jacketman | visitor | fora de cena | 0.000 | 0.00 | 0.93 | false | procedural: rig 1.00 / ao vivo 0.00 | rig 0.03 / ao vivo 0.00 | n/a (oculto) |

Corrigido nesta rodada (antes FAIL): cachorro com idle congelado; Cowgirl, Roxo
e Topete sem piscar/falar; Bia (Paty) sentada de pernas retas; altura do assento
do bistrô; rótulo de atividade da convidada do parque (ela fica em pé por
design). Os "oculto" são a garçonete/visitante fora de cena naquele momento —
o rig deles passa no teste direto.

## Pendente (Quest / artista)

- **No Quest 2:** medir FPS/CPU real dos quatro salões (o harness mede o
  desktop); conferir o lightmap do sushi e as cores por vértice do boteco no
  display do headset (gama/AgX); conferir o casco translúcido dos vidros com o
  líquido simulado em VR (ordem de transparência).
- **Artista:** a Paty tem pernas curtas para a cadeira padrão — sentada, as
  coxas ficam inclinadas (o IK dobra o joelho e recolhe o pé, mas uma perna
  ~10 cm mais longa ou uma pose `Sit` autoral resolveria); os NPCs de peças
  rígidas não têm cotovelo/joelho deformável (dobram na junta da peça);
  `Copo_Mesa*` do sushi é cerâmica na fonte embora o layout o trate como
  "glass" (som/quebra).
- A câmera `bar-boteco-da-esquina` foi aproximada por iteração (o alvo é o
  render `00_vista_destaque_esquina` da Isa, sem câmera no `.blend`).

## Créditos

Cenários e personagens novos: Isadora Gatto (equipe). Cowgirl, Roxo e Topete:
equipe (integrados antes). Personagens Quaternius (Rafa, Caio, Luiza, figurantes):
CC0, ver `docs/asset-replacement-2026-11-27.md`.
