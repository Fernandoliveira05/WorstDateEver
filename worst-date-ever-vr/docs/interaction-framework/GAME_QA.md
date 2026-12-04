# QA em jogo — interação física

Harness headless que sobe o build de produção em `dist-qa/` e dirige a cena real
com `?perf` (`window.__wde` e `scene.components['wde-bedroom'].bedroom`). Cada
cenário é um processo separado, pausa o `tick` do A-Frame e avança a física em
passos fixos de 1/120 s, para o resultado ser determinístico. Fora do headset,
as mãos são proxies físicos (`physicalHands.setPose`) ou a alça de mouse
(`scenePhysics.grab/updateGrab`), exatamente como o jogo faz.

```bash
npm run qa:game     # build em dist-qa/ + os 8 cenários
npm test            # testes unitários (inclui as regressões dos fixes)
npm run build       # build de produção normal
```

Saída: um JSON por cenário (PASS/FAIL e números) e um PNG por cenário em
`docs/evidence/interaction-framework/game-qa/`. `dist-qa/` é ignorado pelo git.

## Resultado — 8/8 PASS

| # | Cenário | Resultado | Números verificados |
|---|---|---|---|
| 1 | Beber / entornar | **PASS** | caneca 0,160 → 0 L, 7 `swallow` (127,8 mL), eventos `drink/pour/empty/spill`; superfície líquida com normal Y mín. 0,952 (caneca inclinada) e 0,981 (garrafa); garrafa 0,450 → 0,434 L; 55 chamadas de áudio do barramento de interação |
| 2 | Prato com comida | **PASS** | 3/3 biscoitos antes e depois; deriva máx. 1,3 cm; nenhum abaixo do prato; velocidade máx. dos itens 1,05 m/s; prato 0,998 m/s; 0,845 m de deslocamento com curva de 20° |
| 3 | Objeto pesado | **PASS** | monitor 4,5 kg (1 mão) solta em 1,99 s com `drop/overload`, 9 eventos `strain`; cadeira 8 kg com 2 mãos continua segura após 3,61 s, 0 drops |
| 4 | Arremesso | **PASS** | mão 3 m/s → bola 3,15 m/s (1,29 m); mão 6 m/s → bola 6,30 m/s (1,59 m); cadeira 8 kg a 6 m/s → 3,45 m/s (0,99 m) |
| 5 | Notebook | **PASS** | apoio no tampo com folga 0,00 cm (base 0,928 m = topo do móvel); tampa fechada 0,0°; abre 70,1° pela borda frontal; impacto forte gera 5 fragmentos (máx. 1,93 m/s) e os outros corpos ficam ≤ 0,03 m/s |
| 6 | Armário | **PASS** | porta esquerda abre 62,7° (1,094 rad) pelo puxador; 13 itens/roupas com grip; camiseta retirada 1,25 m e arremessada a 0,87 m/s |
| 7 | Porta e parede | **PASS** | maçaneta 33,3° (0,581 rad) destrava; porta abre 48,4%; mão aberta empurrada contra a parede para em x 2,085 (face 2,225; 13,97 cm de folga) |
| 8 | Tapa | **PASS** | mão aberta a 2,5 m/s varre 0,90 m e empurra a bolinha 81,9 cm a 3,81 m/s, sem grab acidental |

Observação do cenário 8: o acento de áudio `slap` só dispara acima de
0,75 m/s de velocidade normal de impacto; neste empurrão suave o impacto medido
foi 0,57 m/s. O requisito (mão aberta, sem grip, empurra o objeto leve) foi
verificado; o acento sonoro não é critério de PASS.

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

Nenhum outro cenário exigiu mudança de código; os oito passaram com os dois
fixes.

## O que ainda precisa do Quest 2

- Sensação de pega/soltagem com tracking real: os proxies medem posição e
  colisão, não o tremor, o atraso de tracking nem a pose da mão renderizada.
- Peso e força percebidos no braço (monitor de 4,5 kg e cadeira de 8 kg): o
  harness confirma os tempos de 2 s/duas mãos, não o esforço subjetivo.
- Líquido: a superfície fica nivelada nos uniforms e o som dispara no
  barramento, mas inclinação, quantidade e leitura do copo em estereoscopia
  precisam de olho no headset.
- Quebra do notebook e fragmentos: conferir escala, ruído e se os cacos não
  invadem a mão/câmera em VR.
- Portas/armário: o teste abre por script; validar alcance, atrito e o gesto
  natural de girar a maçaneta com a mão rastreada.
- Tapa: o empurrão é físico; validar o haptic e o som de impacto no controle.
