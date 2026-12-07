# Progresso de performance

Registro das rodadas de otimização do orçamento do Quest 2 (draw calls,
triângulos, luzes e CPU) para o quarto e a noite.

## Quarto e noite — rodada 4

Comparação `51b85dc` (antes) → `HEAD` (depois de `a4c2ac5`, `6df4c15` e a
correção de batch de fragmentos `842aee7`). Medido com
`tools/perf/run.mjs` (contadores do renderer, determinísticos) e
`tools/perf/profile.mjs` (amostragem de CPU por 8 s).

| Cenário | Métrica | `51b85dc` (antes) | `HEAD` (depois) |
| --- | --- | ---: | ---: |
| Quarto idle | draw calls | 209 | 179 |
| Quarto idle | triângulos | 559 885 | 559 797 |
| Quarto idle | programas | 25 | 27 |
| Quarto idle | luzes | 5 | 5 |
| Quarto idle | CPU ociosa (profile) | 17,4 % | 40,0 % |
| Noite | draw calls | 363 | 322 |
| Noite | triângulos | 687 781 | 677 840 |
| Noite | programas | 33 | 39 |
| Noite | luzes | 4 | 4 |
| Noite | CPU ociosa (profile) | 4,3 % | 39,1 % |

Diff visual (`tools/shot-scenes.mjs` + `tools/diff-shots.mjs`), média em /255:

| Cena | `51b85dc` × `HEAD` |
| --- | ---: |
| bedroom-idle | 0,06 |
| night | 1,13 |
| wardrobe | 0,19 |
| fragments | 0,21 |

Todas as quatro cenas ficam abaixo do limite de 2/255. O teto de ruído da
própria captura (mesmo build, duas execuções) é ≈ 0,08 em idle e ≈ 0,01 em
night, então a diferença da noite (1,13) é real e concentrada na janela
(fachadas da rua assadas em vertex color com roughness quantizado sob as
lâmpadas da rua); ainda assim dentro do limite.

### Correção necessária durante a medição

`a4c2ac5` assou cores planas em um atributo `color` por vértice em geometrias
*compartilhadas*; dois fragmentos podiam então ter a mesma assinatura de
material com layouts de atributo diferentes. `createFragmentBatching`
chaveava o `BatchedMesh` só pela assinatura, então `addGeometry` lançava
"Added geometry missing color" na primeira quebra e abortava o tick da física
(stress/noite/data travavam e 117 corpos nunca dormiam). Correção em
`842aee7`: chavear o batch de fragmentos por assinatura + layout de atributos,
espelhando `createPropBatches`.

### Resultado

- Draw calls caíram de 209 → 179 (idle) e 363 → 322 (noite): a fusão de
  materiais planos em uma paleta de vertex color colapsou ~95 batches de props
  em ~75.
- Triângulos praticamente inalterados (a rodada mexe em material/batch, não em
  geometria).
- CPU ociosa do frame subiu de 17,4 % → 40,0 % (idle) e 4,3 % → 39,1 %
  (noite): menos chamadas e programas para submeter por frame.

### Alavancas aplicadas nesta rodada

**LOD da mobília estática (`f4ec57d`).** Uma segunda passada de `meshoptimizer`
decima os móveis estáticos do quarto (`Static bedroom meshes` +
`Acabamentos do quarto`) com razão mais suave que a rua, e os limiares de erro
do simplificador ficaram configuráveis.

**Luzes ≤ 4 (`e3f5e18`).** A luz directional injetada pelo A-Frame empurrava o
quarto para 5 luzes. Ela é silenciada no quarto (a ambiente fica, é gratuita) e
sua contribuição difusa é dobrada no "Preenchimento do quarto", então o dia não
escurece visivelmente (diff assinado do idle +1,4/255, levemente mais claro).

| Cenário | Métrica | `51b85dc` | `HEAD` (depois) |
| --- | --- | ---: | ---: |
| Quarto idle | triângulos | 559 885 | 525 409 |
| Quarto idle | luzes | 5 | 4 |
| Noite (limpa) | triângulos | 677 840 | 540 309 |
| Noite | luzes | 4 | 4 |

Diff visual pós-alavancas (média /255, todas < 2): idle 0,14, night 1,05,
wardrobe 0,19, fragments 0,84.

### Pendências (próximos passos)

- Draw calls ainda acima de 200 na noite pós-stress (179 idle / 321 noite):
  falta o atlas de textura dos batches de props texturizados (`Surface-*`/
  `Paint-*`) e o merge/atlas da rua.
- Triângulos do idle ainda ~5 % acima do alvo (525 k vs 500 k).

## Quarto e noite — rodada 5

Comparação `e2f7ea7` (antes) → `2fd4e60` (depois de `4f0fa2e`, `b004300` e
`2fd4e60`). Medido com `tools/perf/run.mjs` (contadores do renderer,
determinísticos).

| Cenário | Métrica | `e2f7ea7` (antes) | `2fd4e60` (depois) |
| --- | --- | ---: | ---: |
| Quarto idle | draw calls | 179 | 138 |
| Quarto idle | triângulos | 525 409 | 378 632 |
| Bedroom stress | draw calls | 317 | 221 |
| Bedroom stress | triângulos | 679 435 | 458 387 |
| Night switch | draw calls | 325 | 231 |
| Noite | draw calls | 321 | 231 |
| Noite | triângulos | 643 458 | 438 510 |
| Noite | fragmentos | 4 | 4 |

Diff visual (`tools/shot-scenes.mjs` + `tools/diff-shots.mjs`), média em /255,
todas < 2 (o teto de ruído da captura e a fase dos semáforos variam entre
builds):

| Cena | `e2f7ea7` × `2fd4e60` |
| --- | ---: |
| bedroom-idle | 0,25 |
| night | 0,72 |
| wardrobe | 1,07 |
| fragments | 1,07 |

### Alavancas aplicadas nesta rodada

**Reflexo do espelho só quando o vidro está em cena (`4f0fa2e`).** O Reflector
re-renderizava o invólucro do quarto e os móveis grandes num alvo 192x300
sempre que a câmera ficava a < 9 m e mais ou menos de frente, mesmo com o
espelho fora do frustum. O `onBeforeRender` agora testa o `boundingBox` do
vidro contra o frustum da câmera e pula o render aninhado por completo quando o
espelho não intersecta a visão; o cadenceamento por distância/olhar continua
para quando ele está visível. O quarto e a noite pagavam ~46 draw calls e
~156 k triângulos por frame nesse segundo render.

**Detritos fora do espelho, sem sombra e expirados mais cedo (`b004300`).** Os
fragmentos agora ficam fora da camada 27 do espelho (a reflexão não precisa de
cacos), não projetam sombra e a vida cai de 10 s para 5 s (um caco assenta em
menos de 1 s). Quando o último fragmento de um `BatchedMesh` é removido, o lote
é ocultado, então lote vazio deixa de custar um draw call.

**Orçamento da noite em 550 k triângulos (`2fd4e60`).** A noite mostra a rua
pela janela além do quarto fechado, então o teto é o 550 k pretendido, não os
500 k do idle.

### Sobre a passada de sombra (alavanca 2)

A rodada 4 apontou a passada de shadow map como custo remanescente, mas a
medição mostra `renderer.shadowMap.enabled === false` em todos os cenários do
harness e no Quest (o `shadow="type: pcfsoft"` do A-Frame não liga o mapa por
si; `enter-vr` mantém `enabled = DATE_SHADOWS && date.active()`). Ou seja, não
há passada de sombra para contar no quarto/noite. O lote de fragmentos deixou
de projetar sombra por coerência (alavanca 2), mas sem efeito mensurável aqui.

### Resultado

- Triângulos da noite caíram de 643 k → 438 k, abaixo do teto de 550 k, e o
  idle de 525 k → 378 k: o reflexo do espelho era a maior fatia de triângulos
  em ambos.
- Draw calls caíram de 321 → 231 (idle 179 → 138) na noite. Restam ~43 draws do
  stress: as peças de roupa `Surface-Weave` espalhadas para fora dos
  guarda-roupas são ~35 meshes individuais (material texturizado, não entram no
  batch de cor de vértice). Isso é o atlas de textura já listado em pendências,
  não o espelho.

### Pendências (próximos passos)

- Draw calls da noite ainda acima de 200 (231) por causa dos props texturizados
  espalhados (`Surface-Weave`) e dos batches de props texturizados
  (`Surface-*`/`Paint-*`): o atlas de textura colapsaria esses ~35 meshes
  individuais e os batches restantes.
- Triângulos do idle já abaixo de 500 k (378 k) depois do cull do espelho; o
  teto do idle pode voltar a 500 k sem nova decimação.
