# Progress log

Each agent appends a section here.

## Fase 1 — Fundação de dados, auditoria e plano (2026-12-04)

**Objetivo:** cumprir a Fase 1 do `BRIEF.md` sem alterar o runtime de física, mecanismos,
líquidos ou áudio. A entrega é a camada compartilhada que os Agentes A, B e C vão consumir.

### O que foi feito

- Auditoria do quarto, corredor, venue, cantina e parque, com referências de arquivo e
  função, mapa de lacunas do BRIEF e classificação de partes reutilizáveis.
- Inventário de todos os objetos interativos, incluindo os 67 props de `scene.json`, os
  34 objetos construídos por código, os 4 doces do corredor e os objetos de venue/cantina/
  parque que ainda não têm perfil.
- Catálogo de 105 perfis (101 do quarto + 4 do corredor), 8 materiais e 8 templates com
  herança por `extends`.
- Módulo puro de resolução/validação, com regra de duas mãos, orçamento de 2 s para
  objeto pesado, capacidade de uma mão por força, haptics e pares de material para
  cannon-es.
- 21 testes de aceitação adaptados, com passos, critérios mensuráveis, método de
  verificação e status honesto da Fase 1.
- Backlog ordenado por Agente A (mãos/grab), Agente B (objetos/mecanismos/notebook/
  armário/líquidos/quebra) e Agente C (áudio), com dependências e critérios de conclusão.

### Arquivos criados/alterados

| Arquivo | Conteúdo |
| --- | --- |
| `content/shared/interaction-profiles.json` | catálogo de materiais, templates, defaults, força e 105 objetos |
| `src/interaction/profiles.mjs` | resolução pura, regras de grab/peso, helpers cannon-es e validação |
| `tests/interaction-profiles.test.mjs` | 12 testes do catálogo, perfis, materiais, validação e haptics |
| `docs/interaction-framework/AUDIT.md` | auditoria técnica e mapa de 21 lacunas |
| `docs/interaction-framework/OBJECT_INTERACTION_REGISTRY.md` | inventário completo por cena |
| `docs/interaction-framework/ACCEPTANCE_TESTS.md` | 21 testes adaptados e status da fase |
| `docs/interaction-framework/BACKLOG.md` | ordem A → B → C com tarefas e dependências |
| `docs/interaction-framework/PROGRESS.md` | esta seção |

### Verificação

```bash
node --test tests/interaction-profiles.test.mjs   # 12/12
npm test                                          # 442/442
npm run build                                     # passes; 136 modules transformed
```

`profileDataProblems()` e `validateProfileData()` retornam `[]`. O build emite apenas o
aviso já esperado de chunk maior que 500 kB (`index-*.js` ~1,47 MB, 466 kB gzip).

### O que não foi feito (por escopo)

- O runtime **não consome** `interactableProfile()` ainda; massas, materiais, joints,
  dano, containers, líquidos e haptics continuam nos caminhos antigos.
- Não há corpo físico de mão/PD/CCD, timer real de 2 s, transição automática de mãos,
  predição de captura ou orçamento de força.
- Porta e gavetas continuam cinemáticas; armário continua com `drag`; notebook continua
  aberto e por botão; roupas do armário são estáticas.
- Não há colliders ocos, conteúdo dinâmico, shader/volume de líquido, dano por componente
  no runtime, cue de scrape, oclusão ou AudioDirector novo.
- Nenhum teste foi executado em headset; portanto o placar de aceitação é **0/21**.

### Riscos para o próximo agente

1. **Não criar um segundo catálogo/sistema.** O runtime deve ler o catálogo novo; duplicar
   massas/materiais vai divergir na primeira correção.
2. **IDs são contrato.** Ao criar ou renomear objeto, atualizar catálogo, registro,
   builders e testes na mesma mudança.
3. **Massas são estimativas de projeto**, não medições. Elas precisam ser ajustadas com
   sensação no headset, principalmente monitor, cadeira, cesto e roupas.
4. **`materials.<material>.scrape` ainda não existe** no `audio-design.json`; o perfil
   referencia o contrato futuro e o Agente C precisa criá-lo antes do AT-18.
5. **Import JSON com atributo** (`with { type: 'json' }`) funciona no Node/Vite atuais,
   mas qualquer tooling novo precisa suportar o mesmo formato.
6. **Performance não medida.** O build passa, mas mãos físicas, containers e áudio
   contínuo ainda precisam caber no orçamento de 72 Hz do Quest.

### Próximo passo

Executar o backlog na ordem: A1–A6, depois B1–B8, depois C1–C7. O primeiro marco é A2
(corpo físico da mão) porque AT-01 e quase todos os testes de objeto dependem dele.
