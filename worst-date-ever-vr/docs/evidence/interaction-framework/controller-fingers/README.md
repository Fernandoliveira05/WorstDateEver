# Poses dos dedos com os controles

As cinco poses do mapeamento de dedos foram aplicadas às duas mãos do
`PlayerMan.glb` com `controllerFingerTargets` e `createAvatarHand`. A câmera
fica atrás do punho, com o dorso e o lado do polegar visíveis.

![Mãos esquerda e direita nas poses aberta, pinça, punho, apontar e joia](poses.png)

Na [comparação antes da correção](poses-antes.png), o polegar levantado
gira para trás do dorso, perto do punho. Com toque, a ponta fica afastada
das falanges do indicador e do médio.

| Pose | Entrada usada | Resultado |
| --- | --- | --- |
| Aberta | Sem toque ou pressão | Dedos estendidos, polegar levantado ao lado do indicador |
| Pinça | Gatilho 0,8 e toque do polegar | Indicador curvado e polegar aproximado, com os demais dedos estendidos |
| Punho | Grip 1, gatilho 1 e toque do polegar | Polegar recolhido sobre a lateral do indicador, junto às falanges médias |
| Apontar | Grip 1 e toque do polegar, com gatilho livre | Indicador estendido e demais dedos recolhidos |
| Joia | Grip 1 e gatilho 1, sem toque do polegar | Quatro dedos fechados e polegar estendido ao lado do indicador |

As duas folhas usaram os mesmos enquadramentos e entradas. O Chromium
headless com SwiftShader renderizou cada pose com Three.js, a partir de um
clone do rig. A página temporária de bancada foi agrupada com esbuild.

No headset, conferir as duas mãos em estereoscopia durante as transições
de toque, pressão e soltura no analógico, nos botões e no apoio do polegar.
Conferir a posição do polegar sobre o indicador no punho, a leitura do gesto
de joia com a rotação real do controle e a passagem da mão livre para a
pegada de um objeto.
