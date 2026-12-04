# QA em jogo — interação física

O harness roda o build de produção de `dist-qa/` no Chromium com `?perf`.
O jogo monta o quarto com os lotes de malhas e o LOD da rua ativos. Depois do
primeiro quadro, cada processo pausa o tick do quarto, envia poses sintéticas
a 72 Hz e avança a física, que usa passos internos de 1/120 s.

As câmeras de evidência usam coordenadas de mundo e os controles de câmera
ficam desativados durante o teste. Cada captura usa o estado do cenário no
momento da ação. O harness atualiza a visibilidade dos contêineres e os lotes
para esse quadro. Caneca e prato usam a pega de mouse para as medições e uma
pose ilustrativa da mão. Nas outras pegas, o avatar usa as poses sintéticas
do próprio teste.

```bash
npm run qa:game
npm test
npm run build
```

O script emite um JSON por cenário e grava os oito PNGs na pasta
[`game-qa`](../evidence/interaction-framework/game-qa/). Os PNGs do notebook e
do armário têm dois quadros em ordem cronológica.

## Resultado · 8/8 PASS

| # | Evidência | Medições |
|---|---|---|
| 1 | [Beber](../evidence/interaction-framework/game-qa/01-drinking.png) | Caneca de 160 mL esvazia em 7 eventos `swallow`, com 127,8 mL engolidos. A captura mostra o primeiro gole, com 105 mL na caneca. Normal Y mínima de 0,952 para a caneca e 0,981 para a garrafa. |
| 2 | [Carregar o prato](../evidence/interaction-framework/game-qa/02-plate-carry.png) | 3/3 biscoitos após 0,845 m, com giro de 20° e deriva máxima de 1,3 cm. |
| 3 | [Levantar a cadeira](../evidence/interaction-framework/game-qa/03-heavy-object.png) | Monitor de 4,5 kg solto por sobrecarga em 1,99 s com uma mão. Cadeira de 8 kg segura após 3,61 s e elevada 40 cm com duas mãos. |
| 4 | [Arremessar a bola](../evidence/interaction-framework/game-qa/04-throw.png) | A bola sai a 3,15 e 6,30 m/s com a mão a 3 e 6 m/s. A cadeira sai a 3,45 m/s com a mão a 6 m/s. A captura mostra a bola do arremesso rápido em voo. |
| 5 | [Abrir e quebrar o notebook](../evidence/interaction-framework/game-qa/05-laptop.png) | Base apoiada no tapete e tampa aberta a 70,1°. O impacto quebra a tela e a carcaça no trecho livre do tampo, com 17 fragmentos e pico de 1,51 m/s. Sem quebras secundárias, com velocidade residual máxima de 0,025 m/s nos outros corpos. |
| 6 | [Abrir o armário e retirar a camiseta](../evidence/interaction-framework/game-qa/06-wardrobe.png) | Folhas abertas pelos puxadores a 56,3° e 56,4°, com 13 itens de pega. A camiseta sai 0,86 m antes da soltura e é arremessada a 0,87 m/s. |
| 7 | [Destravar e abrir a porta](../evidence/interaction-framework/game-qa/07-door.png) | Maçaneta gira 33,3° e destrava. A porta gira 50,9° (48,4% dos 105° de curso da dobradiça). O centro do proxy da mão para 13,97 cm antes da face da parede. |
| 8 | [Bater na bola](../evidence/interaction-framework/game-qa/08-slap.png) | A bola parte em repouso sobre o tampo. A mão aberta a 2,5 m/s desloca a bola 16,4 cm (15,4 cm na direção do golpe) e gera um evento `slap` com velocidade normal de 2,88 m/s. |

O valor anterior de **0,00 cm** para o notebook é a diferença arredondada
entre o limite inferior do colisor e o topo do colisor do tapete, ambos a
0,928 m do piso. A medida descreve o apoio físico. No impacto sobre a região
ocupada da mesa, objetos vizinhos se moveram e também houve quebras. A antiga
medição de vizinhança calma foi feita com uma queda isolada no piso.

Os **81,9 cm** do tapa anterior vinham quase inteiramente da queda vertical
da bola, que começava fora do tampo. O teste agora exige apoio em repouso, deslocamento na direção da varredura e um
`slap` identificado pelo ID da própria bola.

## Bugs encontrados e corrigidos

### 1. Contêiner apoiava o peso dos conteúdos, mas o drive só compensava a própria massa

Prato/cesto com conteúdo afundavam mesmo com a mão no alvo: o `driveBody`
escalava a compensação de gravidade pela massa do corpo do contêiner, enquanto
os conteúdos transferiam o peso por contato. A 1 mão o prato carregado caía em
vez de acompanhar a mão.

- `src/interaction/body-drive.mjs`: `driveBody` aceita `mass` (padrão
  `body.mass`) para a compensação de gravidade.
- `src/bedroom-physics.js`: `carriedContentMass()` soma a massa dos conteúdos
  apoiados e o drive do contêiner usa `body.mass + carga`.
- Regressão: `tests/interaction-qa-fixes.test.mjs` →
  *a held support container compensates the mass of its contents* (prato com 3
  biscoitos fica a < 1 cm do alvo por 2 s).

### 2. Conteúdos dormindo prendiam o contêiner no solver

Depois de alguns segundos parados, os blocos/biscoitos dormem. Ao levantar o
contêiner, o solver tratava os corpos dormindo como estáticos e o contêiner
ficava preso no lugar (o cenário 2 congelava com a mão subindo).

- `src/bedroom-physics.js`: enquanto um contêiner com `supportSurface` está
  seguro, `wakeContainerContents()` é chamado a cada passo.
- Regressão: `tests/interaction-qa-fixes.test.mjs` →
  *lifting a resting container wakes its sleeping contents* (cesto com 6 blocos
  dormindo sobe > 15 cm com a mão).

### 3. Os colisores do notebook quebrado ignoravam a escala do GLB

O impacto sobre a mesa expôs que as caixas físicas dos cacos usavam as
dimensões da geometria quantizada antes da escala do nó. Caixas muito maiores
que os cacos visíveis entravam nos objetos próximos. O spawn agora aplica a
escala de mundo da malha ao medir cada colisor. O teste em
`tests/laptop-hinge.test.mjs` quebra o notebook com o GLB do jogo e confere o
tamanho dos colisores.

O PNG usa uma queda inclinada no trecho livre da mesa para expor a fratura
da tela. O prato e o livro foram afastados da área de impacto para esse
ensaio. O critério de vizinhança exige ausência de quebras secundárias e
velocidade residual abaixo de 1 m/s nos outros corpos.

## O que ainda precisa do Quest 2

- Sensação de pega/soltagem com tracking real: os proxies medem posição e
  colisão, e as capturas mostram as mãos sintéticas. Ainda faltam o tremor, o atraso e
  as poses geradas pelo tracking real.
- Peso e força percebidos no braço (monitor de 4,5 kg e cadeira de 8 kg): o
  harness confirma os tempos de 2 s/duas mãos, não o esforço subjetivo.
- Líquido: a superfície fica nivelada nos uniforms e o som dispara no
  barramento, mas inclinação, quantidade e leitura do copo em estereoscopia
  precisam de olho no headset.
- Quebra do notebook e fragmentos: conferir escala, ruído e se os cacos não
  invadem a mão/câmera em VR.
- Portas/armário: o teste abre por script; validar alcance, atrito e o gesto
  natural de girar a maçaneta com a mão rastreada.
- Tapa: o empurrão é físico; validar a vibração do controle e o som de impacto.
