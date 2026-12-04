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
