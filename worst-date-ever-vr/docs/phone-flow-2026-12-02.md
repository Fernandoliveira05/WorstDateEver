# Fluxo do celular no quarto — 2026-12-02

Correções de playtest no caminho entre o match e o primeiro encontro.

## Fluxo novo

1. **Intro → identidade → preferência → curtir** (sem mudanças).
2. **Match**: foto, resposta da pessoa e **um único botão**:
   `COMBINAR PARA HOJE À NOITE`.
   - Ele dispara `ADVANCE_TIME`, que agora vai de `match` direto para `prep`
     (o hub). A tela `wait` deixou de existir no fluxo novo, mas continuar em
     `PHASES.WAIT` é válido para saves antigos.
3. **Hub de preparação** (`prep`, `wait` e `exit` mostram a mesma tela):
   - **Roupa** — mostra o look atual e `TROCAR ROUPA`.
   - **Doce (opcional)** — a única escolha opcional, em um cartão maior.
     Mostra o doce já comido ou, quando ainda não há, a instrução explícita:
     soltar o celular, sair pela porta do quarto e ir até a máquina no fim do
     corredor; escolher o doce na máquina e levá-lo à boca.
   - **IR AO ENCONTRO** — faz `CHOOSE_SUBSTANCE` e chama `date.start(state)`.
   - **RECOMEÇAR** — reset do jogo, em um botão pequeno.

O doce **é** a droga. Não existe mais a linha "Algo pra coragem" nem os
controles `‹` / `›` no hub. A escrivaninha (itens e bandeja) continua
funcionando em silêncio para quem a encontra: o evento `prep` ainda chama
`selectItem`, que envia `SET_SUBSTANCE`; o valor escolhido é confirmado no
`IR AO ENCONTRO`. O final de DMT continua alcançável pela bandeja.

`EAT_CANDY` continua disponível no hub; o `save()` redesenha a tela, então o
doce aparece imediatamente na linha "Doce" (inclusive o nome). O aviso/toast do
`main.js` continua funcionando.

## Doces no corredor

- A máquina fica no fim do corredor (`src/corridor-candy-shop.js`). O jogador
  escolhe o doce tocando na linha da máquina (`shopAction` em `main.js`) quando
  está à noite e perto dela.
- O doce cai na bandeja da máquina; ao segurá-lo, o toast diz
  **"Leve o doce à boca para comer."** (VR) ou
  "Segure o doce e pressione E para comer." (desktop).
- Comer na boca chama `phone.eatCandy` → `EAT_CANDY`, que grava `state.candy`.

## Orientação no quarto

Enquanto o hub está aberto, **não há doce comido** e o encontro ainda não
começou, `src/bedroom-candy-hints.js` (que substitui o antigo
`bedroom-prep-hints.js`, removido) mostra pistas baratas:

- um pulso emissivo suave na **maçaneta** da porta do quarto (materiais
  clonados por mesh, para não alterar o material compartilhado da porta);
- uma etiqueta flutuante **"Doces → corredor"** perto da porta;
- um aquecimento no **painel iluminado da máquina** (o próprio `shop.tick`
  mistura um âmbar quando `setHint(true)`, sem material novo).

Tudo é restaurado/escondido quando o doce é comido, o encontro começa, a fase
muda ou o jogo reinicia. A checagem roda por frame, mas só faz matemática e
`emissive`/cor já existentes; não cria objetos nem aloca vetores por frame.

## Noite

Regra pura em `src/game-machine.mjs`:

```js
storyTime(phase, windowTime) // 2 em wait/prep/exit/aftermath
```

- `phone.windowTime()` usa essa regra.
- `main.js updateStory()` usa a mesma regra para `requestedTime`.
- `applyRoomTime()` roda todo frame (sem o antigo `!corridorContains`) e só
  aplica cada efeito quando o valor muda: `scenery.setTime`,
  `setDefaultFill`, `bedside.setClockTime`, `setDoorAvailable`,
  `setCorridorAvailable` e `setReducedEffects` ficam guardados por
  `appliedTime` / `appliedNight` / `appliedReduced` ou pelos getters de
  `scenery`.
- Entrar no corredor antes da noite ainda força o corredor escuro:
  `requestedTime !== 2 && corridorContains ? 2 : requestedTime`.
- `cycleWindow()` não altera mais a janela durante as fases de história; um
  `windowTime` salvo por save antigo não consegue mais impedir a noite.

## Onde ficam os itens da escrivaninha

Posições vindas do GLB e de `public/assets/bedroom/scene.json` (não inventadas),
mantidas apenas para o mecanismo silencioso da bandeja:

- Maconha `wde_135`: `[1.580, 0.935, 2.920]`
- LSD `wde_136`: `[1.458, 0.935, 2.920]`
- Álcool `wde_137`: `[1.336, 0.944, 2.920]`
- DMT `wde_138`: `[1.214, 0.930, 2.920]`
- Bandeja (`data.station.position`): `[1.410, 0.994, 2.750]`

Nada disso é anunciado no celular ou no quarto.

## Roupa

`TROCAR ROUPA` → `phone.appearance()` → `updateStory()` →
`avatar.activate(state.avatarGender, state.appearance)`. O avatar troca entre
`Player*`, `Jacket*` e `Formal*`; o corpo aparece no espelho (camada de
reflexo 26) e em VR. Portanto a troca é visível e a linha foi mantida.

## Compatibilidade de saves

- `wait`, `prep` e `exit` continuam fases válidas.
- Save antigo em `wait` cai no hub; `FEEL_ANXIOUS` ainda leva `wait → prep`.
- Save antigo em `exit` também abre o hub e pode trocar roupa antes de iniciar.
- `prep`, `appearance` e `windowTime` são opcionais na validação; saves sem
  esses campos são completados por `initialState()`.
- Save antigo que só tinha `substance` usa esse valor como escolha inicial da
  bandeja (o hub não o mostra).
- `date/coordinator.js` já monta o handoff só com os campos do contrato, então
  os campos novos do save não quebram o servidor.

## Testes

`tests/game-machine.test.mjs` cobre:

- `match → prep` direto e noite forçada;
- `wait` legado caindo no hub;
- save antigo sem os campos novos;
- `storyTime()` para todas as fases e `windowTime` inválido;
- bandeja silenciosa: `SET_SUBSTANCE` aceita índices 1–4 apenas no hub,
  rejeita fora dele e `CYCLE_SUBSTANCE` não existe mais;
- validação de `prep`, `appearance` e `windowTime` corrompidos.

`tests/phone-interaction.test.mjs` foi atualizado para o fluxo real: abrir o
app, combinar a noite, conferir que o hub só anuncia Roupa e Doce, conferir a
instrução da máquina, comer doce no hub (o nome aparece na hora) e só então
iniciar o encontro.

`tests/candies.test.mjs` monta o handoff do contrato como o
`date/coordinator.js` faz (sem os campos novos do save).

Resultado: `npm test` 333/333 e `npm run build` OK.
