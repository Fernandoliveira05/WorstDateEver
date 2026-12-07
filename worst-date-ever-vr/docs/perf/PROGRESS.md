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
