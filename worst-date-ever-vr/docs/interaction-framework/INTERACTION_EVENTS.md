# Eventos de interação física

O mundo do quarto e do corredor expõe um barramento por instância em
`scenePhysics.events`. `events.on(tipo, listener)` devolve uma função de
cancelamento. Os listeners são síncronos. `events.emit(tipo, payload)`
também está disponível para mecanismos e objetos que compartilhem esse mundo.

## Identidade e unidades

- `body.userData.profileId` resolve o perfil imutável do catálogo e
  `body.userData.interactionId` identifica a instância quando ela tem ID
  próprio. Colisores estruturais podem compartilhar um perfil.
- `body.userData.profile` expõe o perfil resolvido para a força do jogador.
  `body.material.name` corresponde a uma chave de `MATERIALS`.
- Posições e distâncias são em metros, velocidades em m/s, velocidades
  angulares em rad/s e impulso em N·s. Vetores de eventos de impacto e
  arremesso são `CANNON.Vec3` em coordenadas de mundo.
- `hand` é o ID do input. Mão rastreada usa `left` ou `right`, controle
  usa `controller-left` ou `controller-right`. Outros inputs incluem
  `mouse` e `reader`.

## Eventos emitidos

| Evento | Payload | Momento |
| --- | --- | --- |
| `grab` | `{ id, objectId, hand, body, profile, material, support, grip, hands }` | A posse da primeira ou segunda mão começa. `hands` indica quantas mãos estão ativas após o evento. |
| `release` | Campos de `grab` com `reason` | Uma mão termina a posse. Se `hands === 1`, a mão restante continua segurando. |
| `throw` | Campos comuns de grip, `velocity`, `angularVelocity` | A última mão soltou e o histórico forneceu velocidade de arremesso. O corpo segue dinâmico. |
| `impact` | `{ bodyA, bodyB, materials, normalSpeed, impulse, point }` | Primeiro contato com velocidade de aproximação de pelo menos 0,3 m/s. Um evento por par no subpasso. `materials` segue a ordem dos corpos e `impulse` soma os impulsos normais do par no solver. |
| `slap` | Campos de `impact`, `{ hand, body, profile, objectId, material }` | Mão aberta e livre colide com um corpo dinâmico a pelo menos 0,75 m/s. O impacto original já foi emitido. |
| `strain` | Campos comuns de grip, `seconds`, `amount` | Uma mão está usando a janela de esforço de um objeto de duas mãos. `amount` vai de 0 a 1. |
| `drop` | Campos comuns de grip e `reason` | A última mão perdeu o objeto por `overload`, `slip` ou `tracking-lost`. Vem depois de `release`. |
| `catch` | `{ id, objectId, hand, body, profile }` | Um candidato entrou na zona de captura. Dispara um pulso de proximidade e não altera a posse. |
| `hand-impact` | Campos de `impact`, `{ hand, profile, pulse }` | Impacto associado a uma mão, com intensidade e duração em `pulse` para o atuador. |

Os campos comuns de grip são `{ id, objectId, hand, body, profile,
material, support, grip }`. `support` identifica a mão secundária no
momento do evento. `grip.anchor`, `grip.position` (o pulso) e
`grip.orientation` estão no referencial do objeto. `grip.profile`
identifica a pose dos dedos e `grip.zone` pode identificar a zona autoral.

Portas e gavetas existentes continuam usando as ações de `propEvent`.
Mecanismos, quebra e líquidos podem publicar seus eventos `joint`, `damage`,
`break` e `liquid` no mesmo barramento. A posse e o movimento de props
transportáveis passam por `grab`, `updateGrab` e `release` em
`scenePhysics`. Ao prender um mecanismo à mão, use a âncora local e avance
sua restrição no subpasso físico. Use `scenePhysics.physicalHands.get(id)`
para ler o corpo da mão quando ela estiver disponível.

## Notebook, quebra e líquidos

| Evento | Payload adicional | Momento |
| --- | --- | --- |
| `joint` | `{ objectId, kind: 'lid', value, velocity, limitHit, latched, detached, material, point }` | A tampa muda de ângulo ou velocidade, pressiona um batente ou se desprende. Ângulo em rad e velocidade em rad/s. `kind: 'lid'` seleciona o mapeador de tampa do áudio (rangido + baque de fechar). |
| `damage` | `{ objectId, component, amount, stage, previousStage, material, point }` | Um impacto ou uma sobrecarga consome saúde de um componente. A quantidade é em unidades de saúde. Estágios 0, 1 e 2 indicam íntegro, danificado e quebrado. |
| `break` | Campos de `damage` em estágio 2 e `normalSpeed` | Uma vez por componente, após aplicar as consequências físicas e visuais. `normalSpeed` mede a velocidade do impacto em m/s ou a velocidade equivalente da borda da tampa em m/s em uma falha por carga da junta. |
| `liquid` | `{ objectId, kind, rate, fill, material, point, agitation? }` | `kind` é `slosh`, `pour`, `drink` ou `empty`. `fill` é uma fração de 0 a 1. O fluxo em `rate` é em L/s, a agitação é adimensional e a ressonância de recipiente vazio usa taxa zero. |
| `swallow` | `{ objectId, amount, point }` | Uma porção de até um gole foi consumida. `amount` é em litros. |
| `touch` | `{ objectId, kind: 'key', material, point }` | O jogador pressionou uma tecla individual do notebook. |

Os dois corpos do notebook publicam dano sob o ID `Notebook dobrável`.
A tampa tem seu próprio ID de grab, `laptop-lid`. Os eventos de líquido e
tecla usam `THREE.Vector3` para o ponto em coordenadas de mundo. Os eventos
de dano, quebra e dobradiça usam `CANNON.Vec3`.

## Mecanismos: porta, gavetas e armário

Os mecanismos ambientais (porta do quarto, gavetas da escrivaninha/criado‑mudo
e portas/gaveta do armário) publicam eventos `joint` no mesmo barramento
`scenePhysics.events`, produzidos pelo framework reutilizável
`src/interaction/mechanisms.mjs` + `mechanism-runtime.mjs`.

| Evento | Payload | Momento |
| --- | --- | --- |
| `joint` | `{ objectId, kind: 'hinge' \| 'slider' \| 'knob', value, velocity, latched, limitHit, moment }` | O valor (`value`) mudou, a velocidade (`velocity`) é relevante ou um batente (`limitHit`) foi tocado. Ângulo em rad (hinge/knob) e distância em m (slider); velocidade em rad/s ou m/s. |
| `joint` (momento) | Campos de `joint` com `moment: 'latch' \| 'unlatch'` | A dobradiça da porta engatou/destravou o trinco (o clique de fechar e a liberação da maçaneta). |

`latched` só é significativo para a porta (`kind: 'hinge'`, `latch: 'knob'`):
fica `true` enquanto a folha está presa pelo trinco e `false` depois que a
maçaneta destrava, até a folha fechar de novo. O `moment` é emitido uma vez por
transição; o evento `joint` comum é emitido a cada subpasso em que o mecanismo
se move, para o áudio contínuo de dobradiça/trilho.

### Mecanismos de cena (venue, parque e corredor)

As portas do venue usam os IDs de runtime `venue-door-restroom` e
`venue-door-entrance`. As seis folhas do corredor usam
`corridor-door-<x>` e vivem em um mundo Cannon local; `main.js` reencaminha
`joint` e `impact` para `scenePhysics.events`. O payload é o mesmo das portas
do quarto (`kind: 'hinge'`, valor em rad, `latched`, `moment`).

Cadeiras livres publicam `impact` com `finish: 'scrape'`, `materials:
['wood', <piso>]`, `normalSpeed` igual à velocidade horizontal e `impulse`
baixo, a cada ~160 ms enquanto deslizam. O resolvedor de material do Agente C
trata o evento como contato de raspagem; não é um impacto de queda.

### Fração de abertura para oclusão

`scenePhysics.doorOpenFraction()` devolve um número de 0 a 1 (0 = fechada,
1 = totalmente aberta), calculado por `openFraction(value, { min, max,
closed })` de `mechanisms.mjs`. O Agente C pode assinar `joint` da porta
(`objectId: 'wde_187'`) ou ler `doorOpenFraction()` para interpolar a
oclusão/transmissão entre quarto e corredor (AT‑19), inclusive o estado
entreaberto. O estado da porta também é exposto em `scenePhysics.doorMechanism`
(`value`, `velocity`, `latched`).

