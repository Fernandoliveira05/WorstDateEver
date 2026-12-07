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

### Pendências da rodada (próximos passos)

- Draw calls ainda acima de 200 (179 idle / 322 noite).
- Triângulos ainda acima do alvo (559 k idle / 678 k noite; alvos 500 k / 550 k).
- Luzes ainda em 5 no idle (orçamento 4): encaixar o sol/spot da janela.
