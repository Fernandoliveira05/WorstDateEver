# Testes de aceitação

Checklist adaptado dos 21 testes obrigatórios do `REFERENCE_GUIDE.md` §7 para o quarto,
corredor, venue, cantina e parque deste projeto. Cada teste descreve uma condição
observável, não uma opinião. A Fase 1 entrega a fundação de dados e a auditoria; ela
**não** implementa o runtime de mãos, mecanismos, líquidos ou áudio.

- Branch de referência: `feat/physical-interaction-framework`
- Alvo: Meta Quest no navegador, A-Frame 1.8 + cannon-es 0.20
- Catálogo: `content/shared/interaction-profiles.json` (105 perfis)
- Helpers puros: `src/interaction/profiles.mjs`
- Testes automatizados: `tests/interaction-profiles.test.mjs` e demais `tests/*.test.mjs`
- Build: `npm run build`

## Situação nesta fase

**Aprovados em headset: 0/21.** Após os Agentes A (mãos/grab), B1 (mecanismos),
B2 (notebook/quebra/líquidos) e C (áudio), e a integração final, **todos os
testes AT-01 a AT-20 têm runtime implementado e coberto por teste automatizado,
mas nenhum foi validado no Quest** (os 21 continuam pendentes de evidência em
headset, conforme o protocolo abaixo). AT-21 (orçamento de 72 Hz) nunca foi
medido.

| Situação | Testes | Quantidade |
| --- | --- | ---: |
| Implementado (código + teste), pendente de headset | AT-01 … AT-20 | 20 |
| Não medido (performance) | AT-21 | 1 |
| Implementado (código + teste), pendente de headset | AT-22 | 1 |

Legenda: **Implementado** significa que o runtime existe, o `npm test` cobre a
lógica e o `npm run build` passa; **não é aprovação** — um teste só passa
quando os critérios forem verificados em headset na mesma sessão. Os rótulos
`Status Fase 1` dentro de cada teste abaixo são históricos; o estado real atual
é "implementado, pendente de headset".

## Protocolo de evidência

Para cada execução, registrar:

1. commit e build usados (`git rev-parse --short HEAD`, `npm run build`);
2. headset, navegador e versão do Quest Browser;
3. vídeo contínuo da sessão, sem cortes entre os passos;
4. log do console e, quando houver, trace de `src/vr-trace.js`;
5. resultado por passo: **passou**, **falhou** ou **bloqueado**, com o motivo.

Um teste só passa se **todos** os critérios passarem na mesma sessão. Falhas de conforto,
perda de tracking e tunneling contam como falha, mesmo que o resultado visual pareça
correto em alguns frames.

---

## AT-01 — Mãos não atravessam paredes do quarto e do corredor

- **Pré-condições:** quarto e corredor carregados; mãos rastreadas e controles disponíveis.
- **Passos:**
  1. encostar a palma e o punho na parede por 5 s, em três alturas;
  2. empurrar a mão contra o canto, a moldura da porta e a janela;
  3. segurar uma bolinha (`wde_57`) e pressioná-la contra a parede;
  4. repetir no corredor, inclusive perto da máquina de doces.
- **Aprova se:** a malha da mão não penetra mais de 2 cm de forma sustentada; não há
  solavanco, explosão de velocidade ou perda de tracking; o objeto segurado permanece
  entre a mão e a parede; não há tunneling em 60 s de pressão.
- **Verificação:** vídeo em vista de espelho, log de contatos e posição do corpo da mão.
- **Status Fase 1:** **não implementado**. A mão é guiada visualmente; o contato usa
  `bumpProp`/raycast e não um rigidbody de mão com PD e CCD
  (`src/bedroom-solid-contact.js`, `src/bedroom-physics.js`).

## AT-02 — Mão aberta empurra e slapa sem apertar grip

- **Pré-condições:** objetos soltos na mesa e no chão; mão aberta.
- **Passos:**
  1. empurrar a bolinha (`wde_57`) com a palma;
  2. slapar o mouse (`wde_77`) e o caderno (`wde_131`);
  3. empurrar uma bolinha contra a parede e contra a cama;
  4. repetir com velocidade lenta, média e rápida.
- **Aprova se:** o objeto acelera na direção do movimento, sem grip; o impulso cresce com
  a velocidade e a massa; objetos pesados resistem mais; a mão não atravessa o objeto em
  velocidade lenta.
- **Verificação:** vídeo e teste unitário de impulso; comparar massas e velocidades.
- **Status Fase 1:** **parcial**. `bumpProp` já aplica impulso sem grip
  (`src/bedroom-physics.js:697`, chamado em `src/main.js:1195`), mas não há corpo físico
  de mão nem garantia contra penetração em paredes/objetos grandes.

## AT-03 — Poses de grab alinham dedos a alças e geometria

- **Pré-condições:** caneca (`wde_78`), garrafa (`desk-water-bottle`), maçaneta
  (`wde_36`), puxador de gaveta (`wde_52`), prato (`wde_106`) e notebook.
- **Passos:**
  1. pegar cada objeto por três ângulos diferentes com cada mão;
  2. girar o pulso e inclinar o objeto durante o hold;
  3. soltar, reposicionar e repetir 10 vezes por objeto.
- **Aprova se:** em pelo menos 9/10 tentativas por objeto, polegar e indicador fecham
  sobre a alça/borda correta; nenhum dedo atravessa a geometria; o punho não faz uma
  rotação não natural; o objeto não escorrega para fora da pose.
- **Verificação:** vídeo aproximado e inspeção das matrizes de pose; testes de grip
  existentes em `tests/`.
- **Status Fase 1:** **parcial**. Há poses autorais e zonas de grip do quarto
  (`src/bedroom-grips.mjs`, `src/grip-pose.mjs`), mas o notebook não tem tampa física e
  venue/parque ainda não foram cobertos por poses novas.

## AT-04 — Pegar objetos em movimento com grab assistido

- **Pré-condições:** bolinha e telefone; alvo em movimento.
- **Passos:**
  1. jogar a bolinha para cima e tentar pegá-la sem fechar a mão antes do tempo;
  2. soltar o telefone de 1,2 m e tentar agarrá-lo no ar;
  3. repetir com a mão vindo de lado e de frente.
- **Aprova se:** pelo menos 8/10 capturas por objeto; a mão não teleporta mais de 10 cm
  para o alvo; a velocidade do objeto é preservada no momento do grab; não há captura
  através de parede ou mesa.
- **Verificação:** vídeo em 60 fps, log de posição/velocidade e teste de `closeGrace` e
  `assistRadiusM`.
- **Status Fase 1:** **parcial**. O grab assistido de ~10 cm e o `closeGrace` já existem
  (`src/hand-grab.mjs:19`), mas não há predição de velocidade nem verificação de
  line-of-sight.

## AT-05 — Objetos pesados exibem inércia e resistência por força

- **Pré-condições:** caneca (0,23 kg), monitor (4,5 kg) e cadeira (8 kg).
- **Passos:**
  1. levantar e balançar cada objeto com uma mão;
  2. tentar mover o monitor e a cadeira na mesma velocidade da caneca;
  3. puxar o objeto preso contra uma mesa e tentar arrancá-lo;
  4. repetir com força do jogador em 1 e 2 no perfil.
- **Aprova se:** o objeto pesado acelera e para com atraso visível; a velocidade máxima
  cai com a massa; a força aplicada fica dentro de `maxForceN`; não há mola, oscilação ou
  snap para a mão; força 2 aumenta a capacidade de forma mensurável.
- **Verificação:** vídeo, telemetria de velocidade e comparação com
  `interactableProfile(id, { strength })`.
- **Status Fase 1:** **parcial**. Massa e `maxForceN`/`maxTorqueNm` já estão no catálogo,
  mas `driveHeldBody` limita a velocidade em 5,5 m/s e não aplica orçamento de força
  (`src/physics-world.mjs:162`).

## AT-06 — Transição entre uma e duas mãos

- **Pré-condições:** monitor (4,5 kg), cadeira (8 kg) e caneca (0,23 kg).
- **Passos:**
  1. pegar o monitor com uma mão e mantê-lo por 1 s, 2 s e 4 s;
  2. aproximar a segunda mão e fechar o grip;
  3. soltar a segunda mão e manter a primeira;
  4. repetir com a caneca e com força 2.
- **Aprova se:** o objeto pesado cai ou escorrega ao completar 2 s com uma mão; com duas
  mãos fica estável; ao soltar uma das mãos, o timer reinicia e o objeto não duplica; a
  caneca permanece de uma mão; a transição não gera teleporte nem troca de posse.
- **Verificação:** vídeo com cronômetro e log de `heldSeconds`/mãos ativas.
- **Status Fase 1:** **parcial**. O perfil já calcula `requiresTwoHands`,
  `oneHandSeconds: 2` e `hands: 2` (`src/interaction/profiles.mjs:126`), e o runtime tem
  segunda mão opcional por tamanho (`src/bedroom-physics.js:467`), mas não consome a
  política de massa nem implementa o drop de 2 s.

## AT-07 — Prato transporta vários objetos soltos

- **Pré-condições:** prato (`wde_106`) e três objetos pequenos (bolinha, chaves e lápis).
- **Passos:**
  1. apoiar os três objetos no prato;
  2. levantar o prato pelas bordas e andar 3 m;
  3. girar 180°, inclinar levemente e parar de repente;
  4. repetir com a mão esquerda.
- **Aprova se:** os três objetos permanecem apoiados por 30 s de movimento normal; não
  atravessam o prato; o jitter visual fica abaixo de 5 mm; inclinar o prato derruba os
  objetos; nenhum conteúdo é “colado” ao prato.
- **Verificação:** vídeo, log de contatos e inspeção do corpo composto.
- **Status Fase 1:** **não implementado**. O perfil marca `supportSurface: true` e
  `hollow: false`, mas o prato do runtime é uma superfície, não um corpo composto com
  conteúdo dinâmico.

## AT-08 — Cesto/balde carrega vários objetos e derrama ao inclinar

- **Pré-condições:** cesto de roupa (`laundry-basket`); cinco objetos pequenos. O projeto
  ainda não tem um balde dedicado; o cesto é o equivalente mais próximo.
- **Passos:**
  1. colocar cinco objetos dentro do cesto;
  2. levantar pelas alças e andar;
  3. inclinar 30°, 60° e 90°;
  4. sacudir e virar o cesto de cabeça para baixo.
- **Aprova se:** os objetos caem por gravidade e colidem entre si; o cesto não os contém
  por attach; o derramamento começa no ângulo esperado; não há jitter nem objetos
  atravessando o fundo; o cesto continua agarravel.
- **Verificação:** vídeo e log de contatos; inspeção dos colliders ocos.
- **Status Fase 1:** **não implementado**. O cesto é visual e o conteúdo é decorativo;
  não há colliders independentes nem `Container.contents` instanciado.

## AT-09 — Porta do quarto destrava com maçaneta, empurra e puxa

- **Pré-condições:** porta (`wde_187`) e maçaneta (`wde_36`) no quarto.
- **Passos:**
  1. girar a maçaneta sem puxar;
  2. empurrar a folha pelo centro e pela borda;
  3. puxar pelo puxador depois de destravada;
  4. soltar, tentar abrir sem girar a maçaneta e fechar.
- **Aprova se:** a porta só abre depois de girar a maçaneta; a folha gira em torno da
  dobradiça com limite de 0–90°; empurrar e puxar produzem respostas diferentes; a porta
  colide com o batente e com a mão; fechar não é uma animação de botão.
- **Verificação:** vídeo de ambos os lados e log do estado `latched`/ângulo.
- **Status Fase 1:** **parcial**. `triggerPull` dispara o latch e `pushDoor` move a folha,
  mas o latch é acionado pela puxada e a folha é cinemática, sem hinge físico
  (`src/bedroom-physics.js:341`–`430`, `:770`).

## AT-10 — Gavetas e armário abrem por manipulação física

- **Pré-condições:** gavetas (`wde_46`, `wde_52`, `wde_54`, `wde_56`, `wde_139`,
  `wde_149`), armário e puxadores.
- **Passos:**
  1. puxar cada gaveta pelo puxador em velocidades diferentes;
  2. empurrar até o batente e puxar até o fim do trilho;
  3. abrir e fechar as duas portas do armário;
  4. puxar a gaveta inferior do armário.
- **Aprova se:** cada mecanismo percorre seu limite físico; há atrito e massa; não abre
  por botão; o puxador acompanha a peça; a gaveta não atravessa o móvel; as portas do
  armário giram em dobradiças com limite.
- **Verificação:** vídeo, log de deslocamento/ângulo e teste de colisão.
- **Status Fase 1:** **parcial**. Gavetas do quarto usam corpos cinemáticos por `travel`;
  portas do armário usam `drag`/`settleDoors` e não são hinges
  (`src/bedroom-physics.js:380`–`403`, `src/bedroom-wardrobe.js:122`–`165`).

## AT-11 — Armário contém objetos removíveis independentes

- **Pré-condições:** portas abertas; roupas, cabides e caixas no interior.
- **Passos:**
  1. entrar no armário e identificar três peças;
  2. pegar cada peça, puxar para fora e soltar no quarto;
  3. jogar uma peça contra a cama e outra contra o chão;
  4. fechar as portas com peças para fora e reabrir.
- **Aprova se:** cada peça é um corpo independente, agarravel e arremessável; não está
  parented nem presa ao armário; colide com portas, chão e outros objetos; o armário pode
  ser fechado sem teleportar o conteúdo.
- **Verificação:** vídeo e inspeção de hierarquia/corpos; teste de grab e release.
- **Status Fase 1:** **não implementado**. `createWardrobe` constrói roupas decorativas
  estáticas; o catálogo descreve o armário e as portas, mas não peças removíveis
  individuais.

## AT-12 — Notebook começa fechado sobre a mesa principal

- **Pré-condições:** quarto recém-carregado.
- **Passos:**
  1. olhar para a mesa principal, ao lado do monitor;
  2. medir a altura da base e a folga até o tampo;
  3. confirmar o ângulo inicial da tampa;
  4. reiniciar a cena e repetir.
- **Aprova se:** o notebook está em `[-0,43, 1,035, 2,795]` ou posição equivalente sobre a
  mesa principal; começa com tampa fechada (0°); a base repousa no tampo com folga menor
  que 5 mm; não flutua, não cruza o monitor e não cai ao iniciar.
- **Verificação:** captura de tela, log de posição/quaternion e inspeção do `scene.json`.
- **Status Fase 1:** **parcial**. O notebook já está sobre a mesa principal
  (`src/bedroom-props.js:84`), mas começa aberto (`lidTarget = 1.24`) e usa botão
  (`src/bedroom-props.js:113`).

## AT-13 — Tampa do notebook abre e fecha fisicamente

- **Pré-condições:** notebook fechado; mão livre.
- **Passos:**
  1. agarrar a borda da tampa, não um botão;
  2. abrir devagar até 45°, 105° e 135°;
  3. tentar passar de 135° e forçar o fechamento;
  4. soltar no meio do movimento.
- **Aprova se:** a tampa gira em uma dobradiça com limite de 0–135°; o movimento segue a
  mão e tem inércia/atrito; não abre por botão; a tampa não atravessa a base; soltar no
  meio mantém uma posição estável.
- **Verificação:** vídeo, log do ângulo da hinge e inspeção do collider da tampa.
- **Status Fase 1:** **não implementado**. O perfil descreve a hinge
  (`MechanicalJoint.role = "laptop-lid"`, `limitsDeg: [0, 135]`), mas o runtime usa alvo
  de botão e não tem corpo de tampa.

## AT-14 — Notebook sofre dano por componente

- **Pré-condições:** notebook fechado/aberto; superfícies de mesa e tile.
- **Passos:**
  1. derrubar de 0,8 m sobre um canto;
  2. abrir além do limite e forçar a dobradiça;
  3. bater na tampa e na carcaça;
  4. pressionar o teclado e observar cada componente.
- **Aprova se:** tela, dobradiça, carcaça e teclado têm saúde/limiar independentes;
  quebrar um componente muda o comportamento visual e sonoro; a dobradiça pode falhar
  sem apagar a tela; o dano é acumulativo e não um `if` global por velocidade.
- **Verificação:** vídeo de cada dano, log de saúde por componente e comparação com
  `DamageProfile.components`.
- **Status Fase 1:** **dados prontos**. O perfil tem quatro componentes (tela, dobradiça,
  carcaça, teclado) e limiares, mas o runtime do quarto não os consome.

## AT-15 — Copos mostram nível de líquido alinhado à gravidade e slosh

- **Pré-condições:** caneca com café (`wde_78`) e garrafa com água
  (`desk-water-bottle`).
- **Passos:**
  1. inclinar a caneca 15°, 45° e 90°;
  2. girar e sacudir;
  3. comparar a linha do líquido com a horizontal;
  4. repetir com a garrafa e com volumes diferentes.
- **Aprova se:** a superfície fica horizontal em relação à gravidade dentro de 2°; o nível
  acompanha o volume; o slosh começa e amortece em menos de 2 s; não há z-fighting,
  vazamento visual ou líquido fora do recipiente.
- **Verificação:** vídeo em ângulos conhecidos, captura de tela e leitura de
  `LiquidContainer.fillL`.
- **Status Fase 1:** **dados prontos**. `LiquidContainer` descreve capacidade, volume,
  superfície `gravity` e slosh, mas não existe shader nem volume no runtime.

## AT-16 — Beber e derramar reduzem o volume armazenado

- **Pré-condições:** caneca com café e garrafa com água; boca e outro recipiente.
- **Passos:**
  1. aproximar a caneca da boca e beber;
  2. derramar a garrafa em uma caneca vazia;
  3. beber até esvaziar e tentar continuar;
  4. virar o recipiente e recolher o líquido.
- **Aprova se:** beber reduz o volume e o nível visual; derramar transfere volume para o
  recipiente de destino; o volume nunca fica negativo; o som e as partículas acompanham
  o fluxo; o líquido não é duplicado.
- **Verificação:** vídeo, leitura de volume antes/depois e teste de conservação.
- **Status Fase 1:** **dados prontos**. Os volumes iniciais existem no catálogo
  (0,45 L de água; 0 L de café), mas não há consumo, derramamento nem transferência.

## AT-17 — Impactos produzem sons dependentes do material

- **Pré-condições:** cerâmica (`wde_78`), vidro (`wde_137`), madeira (livro), metal
  (chaves), plástico (mouse), tecido (travesseiro) e papel.
- **Passos:**
  1. deixar cada objeto cair de 0,3 m e 1 m sobre tile e madeira;
  2. arremessar cada objeto contra a parede;
  3. comparar intensidade, brilho e cauda;
  4. repetir com os olhos vendados e nomear o material.
- **Aprova se:** cada material dispara seu banco `materials.<material>.hit`; a
  intensidade acompanha massa e velocidade; cerâmica/vidro quebram com banco próprio;
  não há `keyboard_break` genérico para todos; o teste cego acerta pelo menos 8/10.
- **Verificação:** gravação de áudio, log de cue e teste A/B.
- **Status Fase 1:** **parcial**. O venue já escolhe material/superfície/velocidade, mas o
  quarto usa som genérico e quebra sempre com `keyboard_break`
  (`src/main.js:410`, `:454`; `src/date/venue-impacts.js`).

## AT-18 — Deslizar, raspar e mecanismos produzem áudio contínuo

- **Pré-condições:** caneca, cadeira, gaveta, porta e armário.
- **Passos:**
  1. arrastar a caneca pela mesa devagar e rápido;
  2. arrastar a cadeira pelo chão;
  3. abrir/fechar gaveta e porta lentamente;
  4. parar no meio do movimento e retomar.
- **Aprova se:** o som começa e para com o contato; volume/pitch acompanham a velocidade;
  não há cliques nem loops órfãos; `materials.<material>.scrape` é usado; o mecanismo tem
  camada própria (dobradiça/trilho) separada do impacto.
- **Verificação:** vídeo com áudio, análise de envelope e log de início/fim do loop.
- **Status Fase 1:** **não implementado**. O catálogo novo referencia
  `materials.<material>.scrape` como contrato futuro, mas o banco ainda não existe no
  `audio-design.json` e não há camada contínua.

## AT-19 — Fechar a porta altera a oclusão do som

- **Pré-condições:** fonte sonora no corredor e outra no quarto; porta fechada e aberta.
- **Passos:**
  1. tocar a mesma fonte no corredor com a porta aberta;
  2. fechar a porta e repetir;
  3. abrir 20 cm e repetir;
  4. ouvir de dois pontos do quarto.
- **Aprova se:** com a porta fechada, a fonte do corredor fica mensuravelmente mais baixa
  e mais abafada (pelo menos 6 dB de diferença e perda de agudos); abrir a porta reverte
  gradualmente; a fonte do quarto não é alterada; não há corte abrupto.
- **Verificação:** gravação no ponto de escuta, medição de nível e vídeo do estado da
  porta.
- **Status Fase 1:** **não implementado**. Não há oclusão, transmissão ou reverb por
  portal; o áudio é espacial, mas não conhece o estado da porta.

## AT-20 — Música de horror responde à tensão do gameplay

- **Pré-condições:** cena integrada com date, objetos e eventos de horror.
- **Passos:**
  1. iniciar em estado calmo e registrar a trilha;
  2. quebrar um objeto, provocar uma ameaça e entrar em tensão;
  3. resolver a ameaça e aguardar a recuperação;
  4. repetir com eventos aleatórios e jumpscare.
- **Aprova se:** camadas de música/ambiência mudam dentro de 1–2 s; a transição não é um
  corte seco; após a resolução, a trilha retorna ao estado calmo em 15–30 s; não há spam
  de stingers nem looping audível.
- **Verificação:** gravação de 2 min, marcação dos eventos e comparação de stems.
- **Status Fase 1:** **parcial**. Existe perfil de trilha por venue e direção parcial no
  date, mas não há um `AudioDirector` ligado a tensão, medo, silêncio e recuperação.

## AT-21 — Cena integrada atende ao orçamento do Quest

- **Pré-condições:** build de produção, Quest alvo, cena completa com mãos, objetos,
  mecanismos, líquidos e áudio.
- **Passos:**
  1. jogar 10 min cobrindo quarto, corredor, venue e parque;
  2. abrir gavetas, armário, porta, laptop e containers;
  3. derrubar e quebrar objetos; beber e derramar;
  4. coletar frame time, draw calls, memória e erros de console.
- **Aprova se:** frame time p95 ≤ 13,9 ms (72 Hz) e menos de 5% dos frames acima do
  orçamento; nenhum crescimento monotônico de memória acima de 10% em 10 min; sem erros
  de física/NaN; a interação continua responsiva sob carga.
- **Verificação:** `src/vr-trace.js`, console remoto e captura de profiler; repetir após
  5 min e 10 min.
- **Status Fase 1:** **não medido**. O build atual passa, mas não houve execução em
  headset nem medição de performance.

## AT-22 — Dedos da mão livre seguem o mapeamento da Alyx nos controles

- **Pré-condições:** Quest com Touch (ou Index via WebXR xr-standard), mão livre sem
  objeto na mão, tracking de mãos desligado.
- **Passos:**
  1. soltar todos os botões e observar a mão aberta com o polegar levantado;
  2. encostar o indicador no gatilho sem apertar (≈30% de flexão) e depois afastá-lo
     (indicador estendido);
  3. apertar o grip devagar até o fim e confirmar médio, anelar e mindinho juntos e
     contínuos;
  4. com o grip apertado, soltar o toque do gatilho para apontar;
  5. segurar grip + gatilho e levantar o polegar de todas as superfícies para a pose de
     joia; encostar o polegar no analógico/A/X/B/Y/apoio para recolhê-lo;
  6. no mesmo teste, pegar um objeto e confirmar que a pose autoral da pega continua
     mandando nos dedos.
- **Aprova se:** cada transição capacitiva é suave (~40–60 ms, sem estalo); as cinco
  poses são reconhecíveis; o indicador fica independente do grip; o polegar desce/sobe
  com o toque e recolhe um pouco ao apertar botão de face; a pega e o tracking nativo
  não regridem.
- **Verificação:** vídeo contínuo no headset, log dos botões `touched`/`value` e
  comparação com a evidência de bancada em
  [controller-fingers](../evidence/interaction-framework/controller-fingers/README.md).
- **Status Fase 1:** **implementado, pendente de headset**. A lógica pura e os testes
  estão em `src/controller-fingers.mjs` e `tests/controller-fingers.test.mjs`; a bancada
  headless renderizou as cinco poses, mas a leitura real dos sensores capacitivos e a
  sensação do filtro ainda não foram validadas no Quest.

---

## Notas de integração do Agente D2 (portas e assentos)

- **AT-09 (porta):** o mesmo caminho de maçaneta → trinco → hinge agora vale para
  `venue-door-restroom`, `venue-door-entrance` e as seis `corridor-door-*`. Testes
  headless em `tests/scene-mechanisms.test.mjs` cobrem trinco, empurrão, QTE e porta
  trancada. Falta sentir o clique do trinco e a direção do empurrão no Quest.
- **AT-10 (gavetas/armário):** inalterado no quarto. Na cantina, a porta de cozinha e os
  armários continuam parte da malha `cantina_part`; não há folha separada para hinge.
  O registro §8.2.3 documenta essa limitação.
- **AT-18 (scrape):** cadeiras livres publicam um `impact` de baixa energia
  (`finish: 'scrape'`, velocidade horizontal) a cada ~160 ms enquanto deslizam, além dos
  impactos normais. O envelope do loop de scrape ainda precisa ser ouvido no headset.
- **AT-19 (oclusão):** a porta do quarto segue expondo `doorOpenFraction()`. As portas
  do venue/corredor publicam `joint`, mas ainda não estão mapeadas para o par de salas
  do Agente C; o corredor reencaminha eventos para o barramento compartilhado.
- **AT-21 (orçamento):** cada porta física é um `CANNON.Body` dinâmico; cada cadeira é um
  composto de 9 formas. Medir o custo do solver no Quest com as 6 portas do corredor e
  as cadeiras do venue.

---

## Ordem de execução sugerida

1. AT-01 a AT-06 depois do Agente A (mãos/grab).
2. AT-07 a AT-16 depois do Agente B (objetos/mecanismos/containers/líquidos).
3. AT-17 a AT-20 depois do Agente C (áudio).
4. AT-21 por último, com a cena integrada.

AT-07/08 dependem do corpo de mão de AT-06 e da fundação de containers; AT-10/11 dependem
de joints físicos; AT-13/14 dependem de AT-12; AT-15/16 dependem do estado de líquido.
AT-17–20 dependem dos eventos e do estado gerados por essas mecânicas.
