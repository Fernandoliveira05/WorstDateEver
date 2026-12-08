# QA visual das pegas do quarto

## Grip round 5 · 4 de dezembro de 2026

**4 fixed.** O puxador do armário deixou de ser a barra
do GLB a 1 mm da folha e passou a ser uma barra procedural de 16 mm de diâmetro
e 160 mm de comprimento, com o eixo a 33 mm da folha. A face posterior fica a
25 mm da porta e a frontal a 41 mm; dois postes e dois pés ligam a barra à
folha. O colisor é só a barra, então o vão atrás dela continua aberto e a porta
segue no mesmo hinge. A captura foi refeita nas duas entradas e nas duas mãos,
com três vistas por combinação em `round5`.

| Objeto e pega | Controle E | Controle D | Tracking E | Tracking D |
| --- | --- | --- | --- | --- |
| [Puxador do armário](../evidence/interaction-framework/grips/wardrobe-handle/round5/controller_right_held_other-side.png) | fixed | fixed | fixed | fixed |

Os 12 JSONs de `round5` mostram as pontas dos dedos atrás da barra: no eixo
local do puxador, a barra ocupa z = -8..+8 mm e a folha fica em z = -33 mm; as
pontas de indicador, médio, anelar e mínimo ficam entre -18,3 e -22,7 mm,
enquanto a ponta do polegar fica em +18,5 mm, do lado da frente. A folga mínima da linha central das falanges fica entre 7,7 e 9,0 mm.
Nas 12 imagens revisadas, os dedos fecham no vão atrás da barra, o polegar
faz oposição pela frente e a mão fica fora da folha. As entradas são sintéticas.

A bancada voltou a desenhar os clones das malhas que o quarto envia aos lotes.
Os [detalhes do build de produção](../evidence/interaction-framework/wardrobe-hardware-production.png)
mostram a folha esquerda acima e a direita abaixo, fechadas na primeira coluna
e abertas pelos puxadores na segunda. Barra, postes e pés acompanham a
dobradiça com os lotes e o LOD da rua ativos.
Nas vistas conferidas, as junções das fixações não apresentaram sobreposição
visível de faces.

## Grip round 4 · 4 de dezembro de 2026

**52 pass, 12 fixed, 4 fail.** Foram comparados os 216 PNGs da rodada com a
round 3, incluindo a tampa do notebook fechada e aberta. A matriz tem 68
combinações de pega, mão inicial e entrada, todas com aquisição registrada no
JSON. As três vistas de cada combinação estão na pasta `round4` do objeto.
`pass` indica uma pega anterior preservada, `fixed` indica uma correção
visível e `fail` indica que o critério visual continua pendente.

| Objeto e pega | Controle E | Controle D | Tracking E | Tracking D |
| --- | --- | --- | --- | --- |
| [Caneca pela alça](../evidence/interaction-framework/grips/mug/round4/controller_right_held_above.png) | fixed | fixed | fixed | fixed |
| [Corpo da caneca com líquido](../evidence/interaction-framework/grips/liquid-cup/round4/controller_left_held_above.png) | fixed | pass | fixed | pass |
| [Prato · borda](../evidence/interaction-framework/grips/plate-rim/round4/controller_right_held_reverse.png) | pass | pass | pass | pass |
| [Prato · apoio inferior](../evidence/interaction-framework/grips/plate-support/round4/controller_right_held_below.png) | pass | pass | pass | pass |
| [Cesto de roupa](../evidence/interaction-framework/grips/basket/round4/controller_right_held_inside.png) | pass | pass | pass | pass |
| [Notebook · borda da tampa](../evidence/interaction-framework/grips/laptop-lid/round4/controller_right_closed_below.png) | pass | pass | pass | pass |
| [Notebook · apoio da base](../evidence/interaction-framework/grips/laptop-base/round4/controller_right_held_below.png) | pass | pass | pass | pass |
| [Garrafa](../evidence/interaction-framework/grips/bottle/round4/controller_right_held_above.png) | pass | pass | pass | pass |
| [Caderno de capa dura](../evidence/interaction-framework/grips/book/round4/controller_right_held_below.png) | pass | pass | pass | pass |
| [Gancho do cabide](../evidence/interaction-framework/grips/hanger/round4/controller_right_held_below.png) | pass | pass | pass | pass |
| [Camiseta dobrada](../evidence/interaction-framework/grips/folded-shirt/round4/controller_right_held_below.png) | pass | pass | pass | pass |
| [Caixa de sapatos](../evidence/interaction-framework/grips/shoe-box/round4/controller_right_held_below.png) | pass | pass | pass | pass |
| [Maçaneta do quarto](../evidence/interaction-framework/grips/door-lever/round4/controller_right_held_other-side.png) | pass | fixed | pass | fixed |
| [Puxador do armário](../evidence/interaction-framework/grips/wardrobe-handle/round4/controller_right_held_other-side.png) | fail | fail | fail | fail |
| [Puxador da gaveta](../evidence/interaction-framework/grips/drawer-handle/round4/controller_left_held_other-side.png) | fixed | fixed | fixed | fixed |
| [Cadeira · duas mãos](../evidence/interaction-framework/grips/chair/round4/controller_right_held_reverse.png) | pass | pass | pass | pass |
| [iClona](../evidence/interaction-framework/grips/phone/round4/controller_right_held_above.png) | pass | pass | pass | pass |

O polegar alcança a face externa da alça da caneca enquanto os dedos centrais
curvam para a abertura. Na pega pelo corpo, o polegar esquerdo agora encosta na
parede lateral abaixo da borda. Na gaveta, o polegar chega por baixo da frente
da barra, em oposição aos dedos que passam por cima. Na maçaneta, o polegar
direito termina sobre a alavanca dentro do comprimento útil. No prato, o
polegar toma novamente a borda por cima, com os dedos embaixo. A tampa do
notebook manteve as poses da round 3 nos dois estados.

**Armário.** A mão se aproxima pelo lado e o polegar fecha contra os dedos na
face oposta da barra. Na lateral, as falanges ainda param antes de passar
totalmente atrás da barra. O ponto mais estreito do vão entre a face posterior
da barra e a folha mede cerca de 1 mm no GLB. Com a espessura dos dedos do
avatar, a pose contorna a lateral disponível. A passagem completa exige mais
espaço no modelo do puxador.

O teste da caneca e do armário confirma a oposição no solver com a malha do
avatar e nos oito JSONs de controle e tracking. A distância do centro da
ponta do polegar ao colisor da barra fica em cerca de 10,5 mm. Com raio
modelado de 8 mm para a almofada, a folga estimada é de 2,5 mm. A contagem topológica encontrou zero arestas abertas
nas duas mãos dos seis avatares, e a tampa é visível nas vistas inferiores da
caneca e do prato. Os testes da rodada rodam com
`node --test tools/hand-qa/round4.test.mjs`.

Para repetir as capturas, rodar o servidor com
`WDE_QA_PORT=4327 WDE_QA_RUNTIME_PASS=round4 node tools/hand-qa/serve.mjs`.
Usar o Chromium e o script CDP descritos em **Reproduzir**, com
`--page http://127.0.0.1:4327/`. Cada objeto deve começar com o quarto
recarregado, em especial a base do notebook, que depende da tampa fechada.

No Quest, validar a aquisição e a soltura com as duas mãos, a continuidade
das poses durante o giro da maçaneta e a abertura da gaveta, a torção do pulso
ao levar a caneca à boca e o custo da primeira resolução de contato. O
tracking da bancada injeta uma aquisição sintética. A inspeção da oclusão e
das transições com articulações reais permanece pendente. [Meta WebXR Hands](https://developers.meta.com/vr/documentation/web/webxr-hands)

## Grip round 3 · 4 de dezembro de 2026

**Modelo de mão único.** A mão do avatar em primeira pessoa passou a ser o
único modelo desenhado em todos os modos — controle, tracking livre, tracking
segurando e venue/menu. A mão articulada WebXR (GLB) carrega apenas com a opção
`?hands=xr`. O tracking usa a mesma malha do avatar com a correção de quadro do
pulso físico e as sondas de recorte das pontas dos dedos contra paredes
(verificadas por teste). A borda do pulso, antes um corte aberto e serrilhado do
GLB do personagem, agora é tampada em um plano fechado (`closeWristCut`).

**Limite de verificação desta rodada.** As imagens desta rodada não foram
inspecionadas por um revisor humano; a avaliação é quantitativa, pelos JSON ao
lado de cada PNG (posições dos ossos e `phalanx_centerline_clearance_m`), e pela
lógica do solver. Os rótulos abaixo marcam a mudança **medida** em relação à
round 2, não uma aprovação visual final. Toda linha continua pendente de
confirmação no Quest.

| Objeto e pega | Round 3 (medido) |
| --- | --- |
| Notebook · borda da tampa | **fixed** · a pose de contato é recalculada quando a tampa gira em relação à base (`movingObstacle`). Os ossos relativos ao pulso mudam 26–150 mm entre fechada e aberta, com folga estável (11–16 mm). |
| Prato · borda | **fixed** · o polegar agora alcança a borda: distância ao contato 134 → 40 mm. Folgas de 11–15 mm nos quatro dedos. |
| Puxador do armário | **fixed** · os dedos fecham em volta da barra: folga do indicador 45 → 11 mm, polegar 69 → 12 mm, anelar 47 → 10 mm, mindinho 51 → 8 mm. |
| Puxador da gaveta | **fixed a regressão** · o ajuste anterior deixava a mão ao lado da barra com o indicador espetado; revertido para os parâmetros da round 2. Os dedos voltam a envolver a barra por cima (indicador 32 → 9 mm de folga), mas o polegar continua atrás/abaixo da barra. |
| Caneca pela alça | **fail** · o polegar continua acima da alça (≈ 20–25 mm), embora os dedos tenham chegado mais perto (indicador 28 → 20 mm). |
| Corpo da caneca | **fail** · o polegar esquerdo segue acima da borda (≈ 105 mm do contato, inalterado em relação à round 2); o ajuste de `center`/`thumb_station` não moveu o polegar nesta vista. |

Imagens em `docs/evidence/interaction-framework/grips/<objeto>/round3/`.

## Grip round 2 · 4 de dezembro de 2026

**Decisão geral REWORK.** A revisão das 216 imagens da bancada teve
**26 pass, 20 fixed e 22 fail** nas 68 combinações. A tampa contribui com
12 vistas fechadas e 12 abertas. Cada PNG tem um JSON com o estado, a zona,
os ossos e o hash da imagem. A distância `phalanx_centerline_clearance_m`
é uma estimativa conservadora da folga entre o segmento ósseo e os colisores.
Nas pegas adaptadas, a menor folga registrada foi de 7,98 mm. A inspeção visual
considera também a superfície renderizada e a oposição do polegar. Para os apoios abertos, o critério é o contato sob a carga.

A bancada usa Chromium headless, WebGL e SwiftShader. Os modos simulam a
aquisição por controle e por mão rastreada e entram na pose autoral do jogo.
A validação nativa e a medição de custo em Quest continuam pendentes.
A vista lateral da maçaneta substitui o verso e inclui a folha da porta.

| Objeto e pega | Controle E | Controle D | Tracking E | Tracking D |
| --- | --- | --- | --- | --- |
| Caneca pela alça | **fail** · [cima](../evidence/interaction-framework/grips/mug/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/mug/round2/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/mug/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/mug/round2/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/mug/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/mug/round2/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/mug/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/mug/round2/tracked_right_held_reverse.png) |
| Corpo da caneca com líquido | **fail** · [cima](../evidence/interaction-framework/grips/liquid-cup/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/round2/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/liquid-cup/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/round2/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/liquid-cup/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/round2/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/liquid-cup/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/round2/tracked_right_held_reverse.png) |
| Prato com biscoitos · borda | **fail** · [cima](../evidence/interaction-framework/grips/plate-rim/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/round2/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/plate-rim/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/round2/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/plate-rim/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/round2/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/plate-rim/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/round2/tracked_right_held_reverse.png) |
| Prato com biscoitos · apoio inferior | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/round2/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/round2/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/round2/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/round2/tracked_right_held_reverse.png) |
| Cesto de roupa · duas mãos | **pass** · [cima](../evidence/interaction-framework/grips/basket/round2/controller_left_held_above.png), [interior](../evidence/interaction-framework/grips/basket/round2/controller_left_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/round2/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/basket/round2/controller_right_held_above.png), [interior](../evidence/interaction-framework/grips/basket/round2/controller_right_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/round2/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/basket/round2/tracked_left_held_above.png), [interior](../evidence/interaction-framework/grips/basket/round2/tracked_left_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/round2/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/basket/round2/tracked_right_held_above.png), [interior](../evidence/interaction-framework/grips/basket/round2/tracked_right_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/round2/tracked_right_held_reverse.png) |
| Notebook · borda frontal da tampa | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/round2/controller_left_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/controller_left_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/controller_left_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/round2/controller_left_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/controller_left_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/controller_left_open_reverse.png) | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_open_reverse.png) | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_left_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_left_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_left_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_left_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_left_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_left_open_reverse.png) | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_right_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_right_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_right_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_right_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_right_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/round2/tracked_right_open_reverse.png) |
| Notebook · base com duas mãos | **pass** · [cima](../evidence/interaction-framework/grips/laptop-base/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/round2/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/laptop-base/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/round2/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/laptop-base/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/round2/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/laptop-base/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/round2/tracked_right_held_reverse.png) |
| Garrafa de água · corpo | **fixed** · [cima](../evidence/interaction-framework/grips/bottle/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/round2/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/bottle/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/round2/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/bottle/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/round2/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/bottle/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/round2/tracked_right_held_reverse.png) |
| Caderno de capa dura | **pass** · [cima](../evidence/interaction-framework/grips/book/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/book/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/book/round2/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/book/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/book/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/book/round2/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/book/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/book/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/book/round2/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/book/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/book/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/book/round2/tracked_right_held_reverse.png) |
| Camisa pendurada · gancho | **fixed** · [cima](../evidence/interaction-framework/grips/hanger/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/round2/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/hanger/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/round2/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/hanger/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/round2/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/hanger/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/round2/tracked_right_held_reverse.png) |
| Camiseta dobrada | **fixed** · [cima](../evidence/interaction-framework/grips/folded-shirt/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/round2/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/folded-shirt/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/round2/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/folded-shirt/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/round2/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/folded-shirt/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/round2/tracked_right_held_reverse.png) |
| Caixa de sapatos | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/round2/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/round2/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/round2/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/round2/tracked_right_held_reverse.png) |
| Maçaneta do quarto | **pass** · [cima](../evidence/interaction-framework/grips/door-lever/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/round2/controller_left_held_below.png), [lateral](../evidence/interaction-framework/grips/door-lever/round2/controller_left_held_other-side.png) | **fixed** · [cima](../evidence/interaction-framework/grips/door-lever/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/round2/controller_right_held_below.png), [lateral](../evidence/interaction-framework/grips/door-lever/round2/controller_right_held_other-side.png) | **pass** · [cima](../evidence/interaction-framework/grips/door-lever/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/round2/tracked_left_held_below.png), [lateral](../evidence/interaction-framework/grips/door-lever/round2/tracked_left_held_other-side.png) | **fixed** · [cima](../evidence/interaction-framework/grips/door-lever/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/round2/tracked_right_held_below.png), [lateral](../evidence/interaction-framework/grips/door-lever/round2/tracked_right_held_other-side.png) |
| Puxador da porta esquerda do armário | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/round2/controller_left_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/round2/controller_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/round2/controller_right_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/round2/controller_right_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/round2/tracked_left_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/round2/tracked_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/round2/tracked_right_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/round2/tracked_right_held_other-side.png) |
| Puxador da gaveta do criado-mudo | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/round2/controller_left_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/round2/controller_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/round2/controller_right_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/round2/controller_right_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/round2/tracked_left_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/round2/tracked_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/round2/tracked_right_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/round2/tracked_right_held_other-side.png) |
| Cadeira pesada · duas mãos | **fixed** · [cima](../evidence/interaction-framework/grips/chair/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/chair/round2/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/chair/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/chair/round2/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/chair/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/chair/round2/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/chair/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/chair/round2/tracked_right_held_reverse.png) |
| iClona · referência | **pass** · [cima](../evidence/interaction-framework/grips/phone/round2/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/round2/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/phone/round2/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/phone/round2/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/round2/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/phone/round2/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/phone/round2/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/round2/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/phone/round2/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/phone/round2/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/round2/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/phone/round2/tracked_right_held_reverse.png) |

### Falhas que restaram

- **Caneca pela alça, 4.** Dois dedos entram no vão, mas o polegar fica
  afastado da alça e a mão ainda parece aberta em uma das vistas úteis.
  [Controle D, verso](../evidence/interaction-framework/grips/mug/round2/controller_right_held_reverse.png)
- **Corpo da caneca, 2.** O polegar esquerdo fica acima da borda enquanto
  os dedos contornam o corpo. O polegar direito alcança o lado oposto.
  [Controle E, verso](../evidence/interaction-framework/grips/liquid-cup/round2/controller_left_held_reverse.png)
- **Borda do prato, 4.** A revisão usa o critério de pinça para esta zona.
  O polegar levantado deixa a borda apoiada nos dedos sem oposição visível.
  [Controle E, baixo](../evidence/interaction-framework/grips/plate-rim/round2/controller_left_held_below.png)
- **Tampa do notebook, 4.** Os dedos permanecem estendidos na frente da
  borda quando a tampa abre. O espaço entre tampa e base limita o
  fechamento calculado com a tampa fechada.
  [Controle D, fechada de baixo](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_closed_below.png)
  [Controle D, aberta de baixo](../evidence/interaction-framework/grips/laptop-lid/round2/controller_right_open_below.png)
- **Puxador do armário, 4.** O afastamento exigido pelo painel deixa o
  polegar suspenso e os dedos sem fechar em volta da barra.
  [Controle E, lateral](../evidence/interaction-framework/grips/wardrobe-handle/round2/controller_left_held_other-side.png)
- **Puxador da gaveta, 4.** As pontas ficam fora da frente da gaveta,
  mas parte dos dedos permanece estendida e o fecho entre polegar e dedos
  fica incompleto.
  [Controle D, lateral](../evidence/interaction-framework/grips/drawer-handle/round2/controller_right_held_other-side.png)

### Reproduzir a rodada

Usar os comandos da bancada no fim deste documento com
`WDE_QA_RUNTIME_PASS=round2`. Os IDs em [bedroom-cases.mjs](../../tools/hand-qa/bedroom-cases.mjs)
incluem as 17 pegas da tabela. Registrar capturas novas com outro valor
para preservar esta rodada.

## Rodada anterior

Revisão técnica em 4 de dezembro de 2026. **Decisão geral REWORK.** A aprovação
humana em headset está pendente. Os PNGs de 584 × 464 px foram renderizados em
WebGL pelo A-Frame e Three.js no Chromium headless com SwiftShader. A bancada
usa os modelos carregados pelo quarto, a mão em primeira pessoa, as zonas
autorais e os pontos de GrabProfile, o grab e a pose de createBedroomPhysics.
O JSON ao lado de cada imagem registra câmera, estado, poses, modo de entrada,
unidades, data e hashes. Para geometria procedural, o hash da fonte identifica
o arquivo que constrói o objeto.

A matriz cobre a alça e o corpo da mesma caneca de café, a borda e o apoio
do mesmo prato, e a tampa e a base do mesmo notebook. Nos objetos de duas mãos,
a coluna indica quem iniciou a pega. A outra mão aparece como apoio. A tampa
abre quando o alvo da mão percorre um arco e o mecanismo Cannon responde.
O ângulo medido está no JSON de cada vista aberta.

**pass** indica contato visual aceitável nas vistas úteis da bancada.
**fixed** indica um defeito observado que o ajuste resolveu na bancada.
**fail** indica contato insuficiente ou defeito visível. Os resultados de
bancada chegam até **VISION_PASS_PENDING_HUMAN**.

| Objeto e pega | Controle E | Controle D | Tracking E | Tracking D |
| --- | --- | --- | --- | --- |
| Caneca pela alça | **fail** · [cima](../evidence/interaction-framework/grips/mug/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/verified/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/mug/verified/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/mug/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/verified/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/mug/verified/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/mug/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/verified/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/mug/verified/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/mug/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/mug/verified/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/mug/verified/tracked_right_held_reverse.png) |
| Copo com líquido · corpo da caneca | **fail** · [cima](../evidence/interaction-framework/grips/liquid-cup/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/verified/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/verified/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/liquid-cup/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/verified/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/verified/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/liquid-cup/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/verified/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/verified/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/liquid-cup/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/liquid-cup/verified/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/liquid-cup/verified/tracked_right_held_reverse.png) |
| Prato com biscoitos · borda | **fixed** · [cima](../evidence/interaction-framework/grips/plate-rim/refit/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/refit/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/refit/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/plate-rim/refit/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/refit/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/refit/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/plate-rim/refit/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/refit/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/refit/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/plate-rim/refit/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-rim/refit/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-rim/refit/tracked_right_held_reverse.png) |
| Prato com biscoitos · apoio inferior | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/review/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/review/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/review/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/review/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/review/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/review/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/review/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/review/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/review/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/plate-support/review/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/plate-support/review/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/plate-support/review/tracked_right_held_reverse.png) |
| Cesto de roupa · duas mãos | **fixed** · [cima](../evidence/interaction-framework/grips/basket/verified/controller_left_held_above.png), [interior](../evidence/interaction-framework/grips/basket/verified/controller_left_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/verified/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/basket/verified/controller_right_held_above.png), [interior](../evidence/interaction-framework/grips/basket/verified/controller_right_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/verified/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/basket/verified/tracked_left_held_above.png), [interior](../evidence/interaction-framework/grips/basket/verified/tracked_left_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/verified/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/basket/verified/tracked_right_held_above.png), [interior](../evidence/interaction-framework/grips/basket/verified/tracked_right_held_inside.png), [verso](../evidence/interaction-framework/grips/basket/verified/tracked_right_held_reverse.png) |
| Notebook · borda frontal da tampa | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/refit/controller_left_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/controller_left_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/controller_left_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/refit/controller_left_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/controller_left_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/controller_left_open_reverse.png) | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/refit/controller_right_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/controller_right_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/controller_right_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/refit/controller_right_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/controller_right_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/controller_right_open_reverse.png) | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_left_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_left_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_left_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_left_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_left_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_left_open_reverse.png) | **fail** · fechada [cima](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_right_closed_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_right_closed_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_right_closed_reverse.png) / aberta [cima](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_right_open_above.png), [baixo](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_right_open_below.png), [verso](../evidence/interaction-framework/grips/laptop-lid/refit/tracked_right_open_reverse.png) |
| Notebook · base com duas mãos | **fixed** · [cima](../evidence/interaction-framework/grips/laptop-base/review/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/review/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/review/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/laptop-base/review/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/review/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/review/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/laptop-base/review/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/review/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/review/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/laptop-base/review/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/laptop-base/review/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/laptop-base/review/tracked_right_held_reverse.png) |
| Garrafa de água · pega de força | **fail** · [cima](../evidence/interaction-framework/grips/bottle/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/verified/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/verified/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/bottle/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/verified/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/verified/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/bottle/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/verified/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/verified/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/bottle/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/bottle/verified/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/bottle/verified/tracked_right_held_reverse.png) |
| Caderno de capa dura | **fixed** · [cima](../evidence/interaction-framework/grips/book/refit/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/book/refit/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/book/refit/controller_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/book/refit/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/book/refit/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/book/refit/controller_right_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/book/refit/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/book/refit/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/book/refit/tracked_left_held_reverse.png) | **fixed** · [cima](../evidence/interaction-framework/grips/book/refit/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/book/refit/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/book/refit/tracked_right_held_reverse.png) |
| Camisa pendurada · gancho | **fail** · [cima](../evidence/interaction-framework/grips/hanger/refit/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/refit/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/refit/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/hanger/refit/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/refit/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/refit/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/hanger/refit/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/refit/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/refit/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/hanger/refit/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/hanger/refit/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/hanger/refit/tracked_right_held_reverse.png) |
| Camiseta dobrada | **fail** · [cima](../evidence/interaction-framework/grips/folded-shirt/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/verified/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/verified/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/folded-shirt/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/verified/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/verified/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/folded-shirt/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/verified/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/verified/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/folded-shirt/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/folded-shirt/verified/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/folded-shirt/verified/tracked_right_held_reverse.png) |
| Caixa de sapatos | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/review/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/review/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/review/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/review/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/review/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/review/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/review/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/review/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/review/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/shoe-box/review/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/shoe-box/review/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/shoe-box/review/tracked_right_held_reverse.png) |
| Maçaneta do quarto | **pass** · [cima](../evidence/interaction-framework/grips/door-lever/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/verified/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/door-lever/verified/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/door-lever/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/verified/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/door-lever/verified/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/door-lever/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/verified/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/door-lever/verified/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/door-lever/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/door-lever/verified/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/door-lever/verified/tracked_right_held_reverse.png) |
| Puxador da porta esquerda do armário | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/verified/controller_left_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/verified/controller_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/verified/controller_right_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/verified/controller_right_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/verified/tracked_left_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/verified/tracked_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/wardrobe-handle/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/wardrobe-handle/verified/tracked_right_held_below.png), [lateral](../evidence/interaction-framework/grips/wardrobe-handle/verified/tracked_right_held_other-side.png) |
| Puxador da gaveta do criado-mudo | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/verified/controller_left_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/verified/controller_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/verified/controller_right_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/verified/controller_right_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/verified/tracked_left_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/verified/tracked_left_held_other-side.png) | **fail** · [cima](../evidence/interaction-framework/grips/drawer-handle/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/drawer-handle/verified/tracked_right_held_below.png), [lateral](../evidence/interaction-framework/grips/drawer-handle/verified/tracked_right_held_other-side.png) |
| Cadeira pesada · duas mãos | **fail** · [cima](../evidence/interaction-framework/grips/chair/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/verified/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/chair/verified/controller_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/chair/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/verified/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/chair/verified/controller_right_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/chair/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/verified/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/chair/verified/tracked_left_held_reverse.png) | **fail** · [cima](../evidence/interaction-framework/grips/chair/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/chair/verified/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/chair/verified/tracked_right_held_reverse.png) |
| iClona · referência | **pass** · [cima](../evidence/interaction-framework/grips/phone/verified/controller_left_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/verified/controller_left_held_below.png), [verso](../evidence/interaction-framework/grips/phone/verified/controller_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/phone/verified/controller_right_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/verified/controller_right_held_below.png), [verso](../evidence/interaction-framework/grips/phone/verified/controller_right_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/phone/verified/tracked_left_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/verified/tracked_left_held_below.png), [verso](../evidence/interaction-framework/grips/phone/verified/tracked_left_held_reverse.png) | **pass** · [cima](../evidence/interaction-framework/grips/phone/verified/tracked_right_held_above.png), [baixo](../evidence/interaction-framework/grips/phone/verified/tracked_right_held_below.png), [verso](../evidence/interaction-framework/grips/phone/verified/tracked_right_held_reverse.png) |

## Observações por pega

- **Caneca pela alça.** O polegar fica alto sem se opor aos dedos que carregam a alça.
- **Copo com líquido · corpo da caneca.** O café aparece na abertura. Os dedos chegam perto demais da boca, e o polegar não fecha a pega no corpo.
- **Prato com biscoitos · borda.** O deslocamento do pulso deixa os dedos sob a borda e mantém livre a superfície dos biscoitos.
- **Prato com biscoitos · apoio inferior.** A palma aberta sustenta o disco e os três biscoitos ficam visíveis nas vistas oblíquas.
- **Cesto de roupa · duas mãos.** As mãos ficam em lados opostos e os dedos contornam o aro. A vista interna substitui o ângulo baixo, que escondia uma mão atrás da trama.
- **Notebook · borda frontal da tampa.** A dobradiça abre pelo gesto. A pinça ainda precisa de oposição do polegar na borda.
- **Notebook · base com duas mãos.** As mãos sustentam as laterais da base com a tampa fechada. A vista inferior mostra a posição relativa dos dedos.
- **Garrafa de água · pega de força.** O pulso virou para envolver o corpo da garrafa. O polegar fica aberto junto ao gargalo e falta uma oposição firme.
- **Caderno de capa dura.** A palma sustenta a capa inferior. O deslocamento do pulso reduz a passagem de dedos pela capa.
- **Camisa pendurada · gancho.** O gancho ganhou uma haste até a gola. O polegar continua afastado do ponto de contato dos outros dedos.
- **Camiseta dobrada.** As pontas mergulham na malha sólida e o polegar não prende tecido pela face oposta.
- **Caixa de sapatos.** A vista inferior mostra a mão sustentando a quina. A caixa esconde quase toda a mão esquerda na vista oposta.
- **Maçaneta do quarto.** A alavanca fica entre a palma e os dedos esquerdos. O polegar direito se estende além da barra. O quadro isola as alavancas dos dois lados da porta.
- **Puxador da porta esquerda do armário.** A pega agora aciona a dobradiça e a palma ficou do lado externo da folha. O polegar ainda se afasta do puxador fino.
- **Puxador da gaveta do criado-mudo.** As pontas aparecem retas atrás da barra. O polegar não se opõe aos dedos sobre o puxador.
- **Cadeira pesada · duas mãos.** As duas mãos ocupam lados opostos do encosto. A vista reversa mostra recortes onde os polegares ainda atravessam o estofado.
- **iClona · referência.** Os dedos ficam junto aos trilhos e ao verso. A interface continua legível com ambas as mãos.

## Defeitos a reproduzir

Os nomes dos arquivos estão nos links da matriz. Em cada linha abaixo,
os ângulos indicados se aplicam a controle e tracking nas mãos marcadas
como fail.

| Pega | Vista que expõe o defeito | Ajuste ainda necessário |
| --- | --- | --- |
| Alça da caneca | Cima e verso | Aproximar o polegar da parte superior da alça e alinhar o indicador à abertura. |
| Corpo da caneca | Cima | Afastar as falanges da boca e fechar o polegar sobre a parede lateral. |
| Tampa do notebook | Baixo, fechada e aberta | Assentar o polegar do outro lado da borda sem ocupar a tela. |
| Garrafa | Cima e verso | Baixar a pegada para a parte cilíndrica e ajustar a oposição do polegar ao diâmetro. |
| Gancho do cabide | Baixo | Usar uma pinça entre polegar e indicador no arco. |
| Camiseta dobrada | Verso e baixo | Agarrar uma borda da dobra sem atravessar a face superior. |
| Maçaneta · mão direita | Cima e baixo | Reposicionar a oposição do polegar direito ao redor da alavanca. |
| Porta do armário | Lateral | Limitar o fechamento do polegar pela face do puxador, incluindo o espaço até a folha. |
| Gaveta | Cima e lateral | Curvar as falanges no vão da barra e limitar a extensão junto à frente da gaveta. |
| Cadeira | Verso | Conformar os polegares à espessura curva do estofado. |

## Cobertura e limites

- A matriz contém 216 PNGs. São 204 vistas de pega e mais 12 da tampa aberta.
  As 68 combinações de caso, mão inicial e modo têm a sequência de três
  vistas prevista. Os ângulos de abertura registrados ficaram entre
  1.09 e 1.09 rad.
- O conjunto inteiro contém 530 PNGs com os respectivos JSONs. As pastas
  baseline, review e verified guardam rodadas anteriores quando existe uma
  captura posterior. A primeira rodada parou no meio de algumas séries.
  Na série baseline da camiseta dobrada, a zona solicitada não existia e
  as imagens mostram o objeto sem uma mão. A rodada review da tampa registra
  também o erro de trajetória sintética do primeiro controle esquerdo.
- A bancada usa três vistas por pega. A série ampla de oito azimutes por
  três inclinações, os enquadramentos no cenário a 30/60/100 cm e as sequências
  nativas no Quest permanecem pendentes. O ângulo por trás da gaveta e da
  porta do armário é ocluído pela madeira. As vistas laterais externas
  registram o melhor ângulo disponível. O modelo em primeira pessoa termina
  no pulso, o que limita a avaliação de postura de braço e cotovelo.
- Controller injeta uma pega com ID de controle. Tracked injeta punho e
  origem dorsal no grab e desenha a mão virtual como o jogo faz ao usar uma
  pose autoral. O proxy físico da mão é inicializado na pose de bancada para
  props soltos, com exceção do iClona. Os mecanismos e o iClona exercitam a
  pose conectada do runtime sem o proxy. Fechamento com dados das articulações
  do usuário, deteção adaptativa, latência, jitter e haptics exigem o headset.

## Validar no Quest

- Alcançar, agarrar, girar, trocar de mão e soltar. Conferir escala da mão,
  postura do pulso, passagem por superfícies, perda de tracking e transição
  entre poses com os dois tipos de entrada.
- Girar a maçaneta, puxar a porta e a gaveta e percorrer toda a trajetória
  da tampa. Conferir batentes, atrito, haptics e contato contínuo da mão.
- Levantar a cadeira, o cesto e o notebook com duas mãos. Testar a janela de
  esforço da cadeira. Inclinar o prato e a caneca, observar biscoitos,
  derramamento e superfície do líquido. Conferir legibilidade e toque com a
  mão livre no telefone.
- Anexar um registro de revisão humana datado com capturas nativas. A
  documentação da Meta orienta a etapa de tracking. [WebXR Hands](https://developers.meta.com/vr/documentation/web/webxr-hands)

## Reproduzir

Rodar o servidor Vite de QA e o Chromium em processos separados, a partir da
raiz do jogo.

~~~sh
WDE_QA_RUNTIME_PASS=rerun node tools/hand-qa/serve.mjs
~~~

~~~sh
chromium --headless=new --no-sandbox --disable-dev-shm-usage \
  --window-size=640,480 --use-angle=swiftshader --enable-unsafe-swiftshader \
  --remote-debugging-port=9222 --user-data-dir="$(mktemp -d)" about:blank
~~~

~~~sh
node tools/tripo-qa/capture_cdp.mjs --asset-id bedroom-laptop-lid
~~~

Os IDs ficam em [bedroom-cases.mjs](../../tools/hand-qa/bedroom-cases.mjs).
O servidor escreve em docs/evidence/interaction-framework/grips, no
subdiretório do objeto seguido do valor de WDE_QA_RUNTIME_PASS.
