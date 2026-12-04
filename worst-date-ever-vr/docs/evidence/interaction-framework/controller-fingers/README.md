# Controller fingers — evidência de bancada

Contact sheet das cinco poses do mapeamento de dedos dos controles
(`src/controller-fingers.mjs`) aplicadas à mão em primeira pessoa do
`PlayerMan.glb` com `createAvatarHand`.

![As cinco poses: aberta, pinça, punho, apontar e joia](poses.png)

| Pose | Entrada usada | O que deve aparecer |
| --- | --- | --- |
| aberta (nada) | nenhum botão | dedos estendidos, polegar levantado |
| pinça | gatilho 0,8 + toque de polegar | indicador e polegar fechados, ulnares abertos |
| punho | grip 1 + gatilho 1 + polegar tocando | todos os dedos fechados, polegar recolhido |
| apontar | grip 1, sem toque no gatilho, polegar tocando | indicador estendido, ulnares fechados |
| joia | grip 1 + gatilho 1, polegar sem toque | punho fechado com o polegar abduzido/levantado |

## Como a imagem foi gerada

- Vite local servindo o projeto; Chromium headless (`--headless=new`,
  SwiftShader) renderizou a página temporária `tmp-fingers.html`.
- Cada pose carrega um clone do rig, recebe `fingerCurls`/`thumbRaise` do
  módulo e é renderizada em um canvas de 360 × 380 px.
- A página temporária não faz parte do commit; apenas o PNG e este README.
- A câmera olha a palma por cima e pela frente. O polegar "levantado" é a
  abdução no espaço local da mão; a leitura de "joia" depende da rotação do
  controle no headset.

## Limites

Esta é uma verificação geométrica de bancada, não uma aprovação em Quest.
Ainda faltam no headset: leitura real de `GamepadButton.touched`, sensação do
filtro de 50 ms, ausência de saltos nas transições capacitivas e a leitura
das poses com o controle na mão.
