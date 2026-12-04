# Backlog de implementação

Ordem de trabalho para as próximas fases. A Fase 1 deixou a camada de dados pronta; este
backlog começa no runtime e termina no áudio, sem voltar a criar sistemas paralelos.

**Ordem obrigatória:** Agente A (mãos/grab) → Agente B (objetos/mecanismos/notebook/
armário/líquidos/quebra) → Agente C (som).

O Agente B depende dos contratos de posse e de eventos do Agente A. O Agente C depende do
estado físico e dos mecanismos do Agente B para emitter som contínuo e oclusão. Trabalho
de catálogo pode ser adiantado, mas a integração e o aceite seguem essa ordem.

## Baseline da Fase 1

| Item | Estado |
| --- | --- |
| `content/shared/interaction-profiles.json` | 105 perfis: 67 props de cena, 34 objetos de código, 4 doces do corredor |
| Materiais | 8: ceramic, glass, wood, metal, plastic, paper, cloth, tile |
| Módulos | PhysicsBody, MaterialProfile, GrabProfile, MechanicalJoint, DamageProfile, Container, LiquidContainer, HapticProfile |
| Helpers | `interactableProfile`, `interactableEntry`, `requiresTwoHands`, `oneHandHoldSeconds`, `shouldDropOneHand`, `cannonMaterialPair`, validação |
| Testes | `npm test`: 442/442 verdes; `tests/interaction-profiles.test.mjs`: 12 testes |
| Build | `npm run build` passa, com aviso de chunk > 500 kB |
| Runtime | **não consome** o catálogo novo; nenhum arquivo de runtime foi alterado na Fase 1 |

## Contratos que todas as fases devem respeitar

1. **Perfil é dado imutável.** Estado vivo (volume, ângulo, saúde, posse) fica em um
   objeto de instância separado; nunca mutar o resultado de `interactableProfile()`.
2. **ID é estável.** O `id` do catálogo deve ser o mesmo usado no corpo/scene; novos
   objetos entram no catálogo e no `OBJECT_INTERACTION_REGISTRY.md` na mesma mudança.
3. **Uma única fonte de massa/material.** O runtime não deve manter uma segunda tabela
   divergente de massa. O perfil é a referência; o builder ainda pode corrigir forma e
   collider.
4. **Eventos compartilhados.** A criar na Fase 2: `grab`, `release`, `impact`, `joint`,
   `damage`, `liquid` e `break`. O áudio e os haptics escutam; não são chamados
   diretamente por cada objeto.
5. **Física primeiro, animação depois.** Um mecanismo pode usar damping/limites, mas não
   pode ser apenas uma animação de botão quando um joint estável é viável.
6. **Sem bypass de colisão.** Objeto segurado e conteúdo de container continuam corpos
   físicos; attach rígido só é aceitável como proxy temporário documentado.
7. **Aceite é no headset.** `npm test` e `npm run build` são obrigatórios, mas o teste de
   aceitação correspondente em `ACCEPTANCE_TESTS.md` precisa de vídeo/telemetria no Quest.

---

# Agente A — mãos, grab, peso e duas mãos

Objetivo: transformar o catálogo em comportamento de mão física, com grab assistido,
arremesso por força e política de duas mãos. Nenhum trabalho de B ou C deve começar antes
de A1–A2 estarem estáveis.

## A1 — Adaptador de perfis no runtime (P0)

**Entrega:** um módulo de leitura que resolve `id → perfil` e fornece massa, material,
grab, haptics e limites ao runtime, sem importar A-Frame no teste puro.

**Arquivos prováveis:** `src/interaction/runtime-profiles.mjs` (novo), `src/bedroom-physics.js`,
`src/bedroom-props.js`, `src/bedroom-furniture.js`, `src/date/venue.js`.

**Tarefas:**

- mapear cada corpo do quarto e do corredor para seu `id` do catálogo;
- validar no boot que todo corpo interativo resolve (`hasInteractable`);
- substituir massas hard-coded de grab por `PhysicsBody.mass` onde não houver razão de
  collider;
- expor `material` para o futuro barramento de impacto;
- criar um teste que carregue a cena e compare todos os IDs;
- registrar IDs sem perfil como erro de desenvolvimento, não fallback silencioso.

**Pronto quando:** todos os objetos do quarto/corredor resolvem, o runtime não mantém uma
segunda tabela de massas e `npm test` continua verde.

**Depende:** nada. **Aceite:** base para AT-02 a AT-06.

## A2 — Corpo físico da mão, PD e colisão contínua (P0)

**Entrega:** a mão deixa de ser só visual/raycast e passa a ter corpo próprio, conduzido
por PD até o alvo rastreado, com recuperação e CCD contra paredes e móveis.

**Arquivos prováveis:** `src/hand-grab.mjs`, `src/grasp.mjs`, `src/physics-world.mjs`,
`src/bedroom-solid-contact.js`, `src/main.js`.

**Tarefas:**

- criar corpo/collider de mão e antebraço com massa pequena e grupos de colisão;
- PD com limites de força e velocidade; corrigir divergência tracking × corpo;
- colisão contínua ou subpassos dedicados para a mão e para objetos rápidos;
- manter o objeto segurado entre a mão e a parede, sem atravessar;
- recuperação quando a mão fica presa ou perde tracking por vários frames;
- testes de simulação: parede, canto, objeto segurado e 60 s de pressão sem tunneling.

**Pronto quando:** AT-01 passa em headset e o teste automatizado de tunneling fica verde.

**Depende:** A1.

## A3 — Grab assistido, poses e captura no ar (P0)

**Entrega:** `GrabProfile` dirige raio, pose, line-of-sight e predição de velocidade.

**Arquivos prováveis:** `src/grasp.mjs`, `src/grip-pose.mjs`, `src/hand-grab.mjs`,
`src/bedroom-grips.mjs`, `src/main.js`.

**Tarefas:**

- usar `assistRadiusM` do perfil e manter o `closeGrace` existente;
- prever a posição do alvo por 1–2 frames e rejeitar grab através de parede/mesa;
- escolher a pose por `gripType`, `gripZonesRef` e autoria existente;
- cobrir notebook, venue, cantina e parque com poses que já usam o mesmo contrato;
- limitar o snap da mão a ≤ 10 cm; preservar a velocidade do objeto no release;
- testes de captura em movimento, oclusão e alinhamento de alça.

**Pronto quando:** AT-03 e AT-04 passam em headset; nenhum grab atravessa geometria.

**Depende:** A2.

## A4 — Arremesso por aceleração, massa e força (P1)

**Entrega:** release usa histórico de velocidade, massa e `throwScale`/força; o clamp fixo
de 5,5 m/s deixa de ser a regra principal.

**Arquivos prováveis:** `src/physics-world.mjs`, `src/bedroom-physics.js`, `src/main.js`,
`src/date/venue.js`.

**Tarefas:**

- estimar velocidade em uma janela de 3–5 frames, com filtro e rejeição de outliers;
- aplicar limite dependente de `strength`, massa e `throwScale`;
- respeitar `maxForceN`/`maxTorqueNm` durante o drive;
- manter aceleração/inércia visíveis em objetos pesados;
- testar release parado, arremesso lateral, objeto pesado e objeto preso;
- expor telemetria de velocidade para o aceite.

**Pronto quando:** AT-05 passa em headset e o teste de release não produz velocidade
infinita/NaN.

**Depende:** A2, A3.

## A5 — Orçamento de 2 s e transição uma ↔ duas mãos (P0)

**Entrega:** `requiresTwoHands`, `oneHandSeconds` e `hands` controlam o hold real.

**Arquivos prováveis:** `src/hand-grab.mjs`, `src/bedroom-physics.js`, `src/grasp.mjs`,
`src/main.js`.

**Tarefas:**

- iniciar timer quando um objeto `heavy` é segurado por uma mão;
- aos 2 s, soltar/derrubar com transição visual e haptic, não teleportar;
- permitir segunda mão a qualquer momento; ao entrar, cancelar o timer;
- ao sair uma das mãos, reiniciar o timer e manter o objeto na outra;
- garantir que objetos leves nunca entram nessa política;
- testar força 1 e 2, 1,99 s e 2,0 s, e transição nos dois sentidos.

**Pronto quando:** AT-06 passa em headset e o teste unitário cobre os limites do timer.

**Depende:** A4.

## A6 — Haptics e orçamento do quarto (P1)

**Entrega:** `HapticProfile` deixa de ser metadado e vira pulso por toque, impacto,
resistência e frequência; a integração não destrói o frame budget.

**Arquivos prováveis:** `src/main.js`, `src/hand-grab.mjs`, `src/physics-world.mjs`.

**Tarefas:**

- ligar `touch`, `impact`, `resistance` e `frequencyHz` aos eventos de contato;
- limitar pulsos por frame e evitar vibração contínua em objeto parado;
- medir custo de corpos de mão, contatos e CCD no Quest;
- criar teste de curva/limites (já existe no perfil) e integração com o loop;
- documentar o que é sensação e só pode ser validado no headset.

**Pronto quando:** haptics são sentidos sem spam e AT-01/05/06 continuam passando.

**Depende:** A2–A5.

---

# Agente B — mecanismos, containers, notebook, líquidos e quebra

Objetivo: aplicar os módulos de objeto do catálogo em joints reais, conteúdo removível,
laptop físico, dano por componente e líquidos. B não deve reescrever o sistema de mãos de
A; deve consumir `grab`/`release`/`impact`.

## B1 — Runtime genérico de joints (P0)

**Entrega:** hinge, slider, knob e latch em cannon-es, com estado, limites, atrito,
damping e evento de movimento.

**Arquivos prováveis:** `src/interaction/joints.mjs` (novo, puro para limites/estado),
`src/bedroom-physics.js`, `src/bedroom-wardrobe.js`, `src/main.js`.

**Tarefas:**

- criar constraints `HingeConstraint`/prismatic (`LockConstraint` + eixo) a partir de
  `MechanicalJoint`;
- implementar latch de knob com estado `latched` e liberação por rotação;
- limitar ângulo/curso, aplicar atrito e damping, impedir curso inverso;
- emitir `joint` com id, tipo, posição/ângulo e velocidade;
- permitir que o objeto seja empurrado/puxado por mão e por outro corpo;
- testes puros de limites/estado + teste de simulação de hinge/slider.

**Pronto quando:** um cubo de teste abre/fecha com hinge e outro desliza com slider sem
explodir; não há botão.

**Depende:** A1, A2.

## B2 — Porta do quarto com maçaneta e dobradiça (P0)

**Entrega:** `wde_36` destrava com rotação e `wde_187` gira em hinge física.

**Arquivos prováveis:** `src/bedroom-physics.js`, `src/bedroom-grips.mjs`,
`src/interaction/joints.mjs`.

**Tarefas:**

- substituir `triggerPull`/`pushDoor` cinemático por hinge com limite 0–90°;
- exigir rotação da maçaneta (`wde_36`) para liberar o latch;
- aplicar impulso no ponto de contato (empurrar) e força no puxador (puxar);
- garantir colisão da folha com batente, mão e objetos;
- manter som/evento de trava e fim de curso;
- testar abrir sem girar, girar sem puxar, empurrar e puxar.

**Pronto quando:** AT-09 passa em headset.

**Depende:** B1.

## B3 — Gavetas e armário físicos (P0)

**Entrega:** gavetas do quarto/armário e portas do armário usam joints, não poses
cinemáticas/`drag`.

**Arquivos prováveis:** `src/bedroom-physics.js`, `src/bedroom-wardrobe.js`,
`src/interaction/joints.mjs`.

**Tarefas:**

- migrar `wde_46`, `wde_52`, `wde_54`, `wde_56`, `wde_139`, `wde_149` para slider;
- migrar portas do armário para hinge com limite e damping;
- migrar gaveta inferior do armário para slider;
- manter puxadores solidários à peça e colisão com o móvel;
- remover `drag`/`settleDoors` como caminho principal, deixando fallback só se necessário;
- testar batente, fim de curso, puxão rápido e empurrão.

**Pronto quando:** AT-10 passa em headset.

**Depende:** B1.

## B4 — Conteúdo removível do armário (P1)

**Entrega:** roupas/cabides/caixas são corpos independentes, agarraveis e arremessáveis.

**Arquivos prováveis:** `src/bedroom-wardrobe.js`, `src/bedroom-garment.js`,
`src/bedroom-physics.js`, `content/shared/interaction-profiles.json`.

**Tarefas:**

- escolher 3–5 peças representativas (camiseta, jaqueta, paletó, caixa) e dar-lhes
  corpo/collider e perfil;
- manter tecido macio como compound/segmentos, sem attach ao armário;
- permitir tirar, soltar, arremessar e fechar a porta com peça para fora;
- evitar jitter de tecido contra o interior;
- adicionar IDs ao registro e aos testes de cobertura.

**Pronto quando:** AT-11 passa em headset e o catálogo continua validando.

**Depende:** B3, A5.

## B5 — Notebook fechado, tampa física e dano por componente (P0)

**Entrega:** notebook na mesa principal, fechado, com hinge 0–135°, tampa fisica e quatro
componentes de dano.

**Arquivos prováveis:** `src/bedroom-props.js`, `src/bedroom-physics.js`,
`src/interaction/joints.mjs`, `src/bedroom-fragments.js`, `tools/blender/` se houver
separação de malha.

**Tarefas:**

- posicionar a base no tampo e iniciar `lidAngle = 0` (fechado);
- criar corpo da tampa e hinge; remover o botão e o `lidTarget = 1.24`;
- limitar 0–135°, com atrito/damping e parada estável;
- mapear tela, dobradiça, carcaça e teclado para `DamageProfile.components`;
- permitir falha independente (ex.: hinge travada, tela rachada, teclado morto);
- usar Blender apenas se a malha não separar limpa; documentar o asset;
- testar posição, abertura, queda e dano por componente.

**Pronto quando:** AT-12, AT-13 e AT-14 passam em headset.

**Depende:** B1, A2.

## B6 — Containers ocos, prato e cesto (P0)

**Entrega:** colliders compostos reais para prato, cesto e caixas, com conteúdo dinâmico e
sem attach.

**Arquivos prováveis:** `src/bedroom-physics.js`, `src/bedroom-props.js`,
`src/interaction/containers.mjs` (novo), `scene.json`.

**Tarefas:**

- criar colliders de fundo/paredes para prato, cesto e caixas;
- instanciar conteúdo como corpos independentes, com massa e material do perfil;
- garantir support surface, atrito e repouso sem jitter;
- permitir carregar, inclinar, derramar e recolher;
- evitar tunneling em inclinação rápida com subpassos/CCD;
- testar prato com 3 objetos e cesto com 5.

**Pronto quando:** AT-07 e AT-08 passam em headset.

**Depende:** A2, A5, B1.

## B7 — Quebra orientada por `DamageProfile` (P1)

**Entrega:** limiares, saúde e fragmentos vêm do perfil, não de `if` por prop.

**Arquivos prováveis:** `src/bedroom-physics.js`, `src/date/venue-impacts.js`,
`src/bedroom-fragments.js`, `tools/blender/`.

**Tarefas:**

- ligar `DamageProfile` ao evento de impacto (massa, velocidade, material, superfície);
- acumular saúde por componente quando existir; fragmentar no limiar;
- escolher número/tamanho de fragmentos e banco de quebra pelo material;
- manter peças grandes jogáveis e remover fragmentos pequenos com orçamento;
- usar Blender para fracturas específicas só quando necessário;
- testar cerâmica, vidro, madeira, metal e laptop.

**Pronto quando:** AT-14 e parte física de AT-17 estão prontas para o áudio.

**Depende:** B5, A4.

## B8 — Líquidos, superfície, slosh, beber e derramar (P1)

**Entrega:** volume real por recipiente, shader de superfície alinhado à gravidade,
slosh, consumo e transferência.

**Arquivos prováveis:** `src/interaction/liquids.mjs` (novo, puro para volume),
`src/bedroom-props.js`, shader/material de líquido, `src/food-eating.js`, `src/main.js`.

**Tarefas:**

- criar estado de líquido clonado do perfil (não mutar o catálogo);
- implementar superfície horizontal com inclinação e slosh amortecido;
- beber por proximidade da boca reduzindo volume e emitindo evento;
- derramar transfere volume e gera partículas/som;
- impedir volume negativo/duplicado e líquido fora do recipiente;
- testar caneca, garrafa e um recipiente vazio de destino.

**Pronto quando:** AT-15 e AT-16 passam em headset.

**Depende:** B6, A3.

## B9 — Cobertura de objetos fora do quarto (P2)

**Entrega:** perfis e registro para corredor (máquina, portas, lâmpadas), venue, cantina
(33 props + menu) e parque (46 props), reutilizando os mesmos módulos.

**Arquivos prováveis:** `content/shared/interaction-profiles.json`,
`docs/interaction-framework/OBJECT_INTERACTION_REGISTRY.md`, builders de
`src/date/` e `src/park*`.

**Tarefas:**

- adicionar IDs estáveis e perfis para os objetos interativos que faltam;
- mapear materiais para os 8 bancos existentes (sem inventar material novo sem áudio);
- cobrir grips e containers específicos (cesta de picnic, copos, pratos);
- manter o registro sincronizado e um teste de cobertura por cena;
- não bloquear A/B/C: esta tarefa é incremental.

**Pronto quando:** o registro não tem mais “runtime sem perfil” nos objetos interativos.

**Depende:** A1, B1–B8.

## B10 — Persistência de estado físico (P2)

**Entrega:** porta, gavetas, laptop, líquidos e dano sobrevivem a save/restore, se o jogo
salvar a cena.

**Arquivos prováveis:** `src/interaction/state.mjs` (novo), `src/save*`, builders.

**Tarefas:**

- definir estado serializável por objeto (joint, health, fill, posse);
- hidratar sem reexecutar animação de abertura;
- validar saves antigos com defaults seguros;
- testar round-trip e save corrompido.

**Pronto quando:** abrir/fechar, quebrar e encher sobrevivem a reload sem teleporte.

**Depende:** B1–B8.

---

# Agente C — áudio físico e horror

Objetivo: fazer o som nascer dos eventos e materiais do runtime, com camadas contínuas,
oclusão e direção de tensão. C não deve criar uma segunda tabela de materiais; lê
`MaterialProfile`/`DamageProfile`.

## C1 — Barramento de áudio por evento e material (P0)

**Entrega:** impacto/grab/release/joint/damage/liquid publicam eventos; o áudio resolve o
cue pelo perfil e pelo contexto.

**Arquivos prováveis:** `src/audio-design.mjs`, `content/shared/audio-design.json`,
`src/main.js`, `src/date/venue-impacts.js`.

**Tarefas:**

- normalizar o evento (`id`, material, superfície, massa, velocidade, posição);
- escolher `materials.<material>.hit`/`.break` e variar sample/intensidade;
- remover o `sound.play` genérico e o `keyboard_break` universal do quarto;
- limitar voz por frame e priorizar eventos próximos;
- testar resolução de cue, fallback e ausência de material.

**Pronto quando:** AT-17 passa em headset e o quarto não usa mais cue genérico.

**Depende:** A1, A4, B7.

## C2 — Banco e síntese de impacto por material (P0)

**Entrega:** oito bancos distinguíveis com intensidade, brilho e cauda por material.

**Arquivos prováveis:** `content/shared/audio-design.json`, `src/audio-design.mjs`,
`tools/audio/` se houver geração.

**Tarefas:**

- completar `hit`/`break` para ceramic, glass, wood, metal, plastic, paper, cloth, tile;
- mapear intensidade por massa × velocidade e superfície;
- adicionar variação sem repetição audível;
- medir loudness e evitar clipping;
- teste cego de material e teste de cue.

**Pronto quando:** 8/10 no teste cego e AT-17 aprovado.

**Depende:** C1.

## C3 — Scrape e som contínuo (P0)

**Entrega:** contato contínuo gera loop com volume/pitch por velocidade e para ao perder
contato.

**Arquivos prováveis:** `src/audio-design.mjs`, `content/shared/audio-design.json`,
`src/physics-world.mjs`, `src/main.js`.

**Tarefas:**

- adicionar `materials.<material>.scrape` ao catálogo (contrato já referenciado pelo
  perfil);
- iniciar/parar loop por contato e velocidade, com crossfade curto;
- limitar loops simultâneos e priorizar o contato mais forte;
- separar scrape de impacto e de mecanismo;
- testar início/fim, velocidade zero e perda de contato.

**Pronto quando:** AT-18 passa em headset sem loops órfãos.

**Depende:** C1, A2, B1.

## C4 — Áudio de mecanismos, containers e líquidos (P1)

**Entrega:** dobradiça, trilho, latch, conteúdo e líquido têm camadas próprias.

**Arquivos prováveis:** `src/audio-design.mjs`, `content/shared/audio-design.json`,
`src/interaction/joints.mjs`, `src/interaction/liquids.mjs`.

**Tarefas:**

- mapear início/fim de curso, atrito e latch para cues;
- emitir passos de conteúdo em container e impacto de peças;
- emitir slosh/pour/drink por volume e velocidade;
- evitar som de mecanismo quando o joint está parado;
- testar abertura lenta/rápida e recipiente vazio.

**Pronto quando:** AT-10/11/15/16 têm áudio coerente e não há spam.

**Depende:** B1, B6, B8, C1.

## C5 — Oclusão, transmissão e reverb (P1)

**Entrega:** portas/paredes alteram o som de forma mensurável, com transição suave.

**Arquivos prováveis:** `src/audio-design.mjs`, `src/main.js`,
`content/shared/audio-design.json`.

**Tarefas:**

- definir zonas/portais (quarto ↔ corredor) e estado da porta;
- aplicar low-pass/ganho por oclusão, sem cortar o som;
- adicionar reverb por cômodo/venue com orçamento;
- testar porta aberta/fechada/entreaberta e fonte nos dois lados;
- medir pelo menos 6 dB de diferença no ponto de escuta.

**Pronto quando:** AT-19 passa em headset.

**Depende:** B2, C1.

## C6 — AudioDirector de tensão e horror (P1)

**Entrega:** trilha/ambiência responde a tensão, quebra, ameaça, jumpscare e recuperação.

**Arquivos prováveis:** `src/audio-design.mjs` (ou `src/audio-director.mjs` novo),
`content/shared/audio-design.json`, `src/main.js`.

**Tarefas:**

- definir estados (calmo, inquieto, tenso, pânico, recuperação) e histórico;
- ligar eventos físicos e proximidade de ameaça a um valor de tensão com histerese;
- fazer crossfade de camadas/stems em 1–2 s, sem corte;
- garantir recovery de 15–30 s e cooldown de stingers;
- testar progressão determinística, silêncio e spam.

**Pronto quando:** AT-20 passa em headset e não há loop audível.

**Depende:** C1–C5, eventos de B.

## C7 — Mix, performance e regressão (P0)

**Entrega:** mix final sem clipping, com orçamento de vozes e sem regressão de frame time.

**Arquivos prováveis:** `src/audio-design.mjs`, `src/main.js`, `src/vr-trace.js`,
`tests/audio*.test.mjs`.

**Tarefas:**

- limitar vozes/loops e liberar nós Web Audio ao parar;
- normalizar loudness por banco e evitar competição entre impacto e música;
- medir custo de áudio e memória em 10 min;
- rodar `npm test` e `npm run build` em cada entrega;
- executar AT-21 com A/B/C integrados.

**Pronto quando:** AT-21 passa e não há erros de console/estouro de voz.

**Depende:** C1–C6 e integração final.

---

## Ordem resumida

| Ordem | IDs | Bloqueia |
| ---: | --- | --- |
| 1 | A1 → A2 | Todo o resto |
| 2 | A3 → A4 → A5 → A6 | B2–B8 e C3–C4 |
| 3 | B1 → B2 → B3 | C5 e metade dos testes de objeto |
| 4 | B4 → B5 → B6 → B7 → B8 | AT-07 a AT-16 |
| 5 | C1 → C2 → C3 → C4 | AT-17/18 |
| 6 | C5 → C6 → C7 | AT-19/20/21 |
| 7 | B9 → B10 | Cobertura total e save |

## Critério de conclusão por tarefa

Uma tarefa só fecha quando:

1. o comportamento existe no runtime e não é apenas dados;
2. `npm test` e `npm run build` passam;
3. o teste de aceitação mapeado tem evidência de headset;
4. o `OBJECT_INTERACTION_REGISTRY.md` e o catálogo foram atualizados se houver objeto novo;
5. a seção correspondente foi anexada ao `PROGRESS.md`, com riscos e o que não foi
   validado.
