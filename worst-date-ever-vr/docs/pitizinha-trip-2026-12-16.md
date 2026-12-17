# Pitizinha: a viagem (easter egg) — 2026-12-16

A **Pitizinha** é um easter egg: um saquinho roxo escondido no fundo da
**gaveta do criado-mudo** (`wde_181`). Nada aponta pra ela: não tem dica, não
aparece no celular nem na máquina do corredor, e as quatro balas continuam
exatamente iguais. Quem abre a gaveta, pega o saquinho e leva à boca come a
Pitizinha pelo mesmo caminho das balas (`EAT_CANDY`, id `pitizinha`). O date
que vem depois é a viagem, em qualquer cenário.

- `src/candies.mjs`: `secretCandies.pitizinha` (fora de `candies`, então a
  máquina, o celular e os testes das balas não mudam). `candyById` encontra as duas listas.
- `src/bedroom-secret-stash.js`: cria o saquinho e registra como prop
  (`candy-pitizinha`) antes da física do quarto. Ele fica na bandeja e anda junto com a gaveta.
- `src/main.js`: enquanto o saquinho está na mão, ele entra no mesmo
  fluxo de "levar à boca" das balas. Um jogo novo devolve o saquinho para a gaveta.
- `src/date/venue.js`: quando o handoff traz `candy: "pitizinha"`, a viagem
  substitui os efeitos de bala; qualquer outra bala segue igual.

## Linha do tempo (segundos de conversa sentados)

| Fase | Quando | O que acontece |
| --- | --- | --- |
| `sober` | 0–30 s | Date normal. |
| `onset` | 30–33 s | Introdução (10 s no total): o salão "respira", as cores giram, a voz do date começa a distorcer e a música da viagem entra. |
| `table` | 33–36 s | A toalha vira grama; cogumelos que brilham brotam na mesa. A música do salão para. |
| `melting` | 36–40 s | O restaurante queima de fora pra dentro; o céu e a montanha sobem; o date vira cogumelo. |
| `mountain` | 40–70 s | Mundo dos cogumelos: gato voador, estranhezas, objetos citados pelo date aparecem no céu. |
| `scare` | 55–60 s (montanha +15 s) | A tela fica preta; só os olhos e a boca vermelhos do cogumelo aparecem, avançando em cima do jogador. Depois de 5 s volta ao normal de repente. |
| `returning` | 70–80 s | Volta automática aos poucos: primeiro o date e a mesa, depois o chão, depois o salão. A música da viagem some. |
| `back` | 80 s+ | Tudo de volta; o date cobra explicações. |

## Estranhezas (uma por vez, a cada 7–13 s na montanha)
- **Olho no céu**: abre, te segue com sacadas, a pupila dilata, pisca e fecha.
- **Os outros clientes**: três figuras sem rosto, braços compridos demais, na borda do cogumelo (uma atrás de você). Somem quando você olha direto.
- **A mesa te olha**: os cogumelinhos da mesa abrem olhos juntos.
- **O cachorro sorri**: se o date falou de cachorro, ele congela no ar e abre um sorriso com dentes humanos.

## Como funciona
- `src/date/pitizinha-trip.js`: módulo da viagem (funções puras testadas + cena).
- O sumiço do restaurante é um *dissolve* em espaço de mundo injetado nos
  materiais do próprio venue (`onBeforeCompile`), aplicado no primeiro tick,
  depois do batching e antes do warm-up de shaders, e removido no `dispose`.
  Fica de pé só uma elipse ao longo do eixo da mesa (mesa, cadeiras e props).
  Materiais que não dá pra patchear (céus em ShaderMaterial, sprites) são
  escondidos enquanto o restaurante some.
- Os modelos da viagem usam um material "toon" sem luz da cena (iluminação
  hemisférica + sol fake no shader), então entrar na montanha **não adiciona
  luzes** nem força recompilação dos materiais do venue.
- A LLM recebe `world.trip = { phase, sips }` (schema `date-context`) e o
  servidor injeta `candyContext.trip` + `tripHint` por fase: ela nunca vê as
  alucinações, só reage ao jogador estranho.
- Modo de efeitos reduzidos: o susto escurece a tela mas o cogumelo não avança; sem estranhezas.

## Assets
- `public/assets/trip/pitizinha-trip.glb` — modelado no Blender (fonte em
  `assets/source/pitizinha-trip/pitizinha-trip.blend`, script `trip_lib.py`
  dentro do .blend). Otimizado com `scripts/optimize-assets.mjs` (lossless):
  1,27 MB, 32k triângulos. Nós: `MushroomDate` (com `MD_Mouth`, `MD_Teeth`,
  `MD_ExtraEye*`), `TripMountain` (cores por vértice, 1 draw call),
  `TripClouds`, `TableMushroom`, `GrassTuft`, `FlyingCat`, `SkyEye`,
  `FacelessDiner`, `Dog` (com `Dog_Grin`), `Pizza`, `WineGlass`.
- `public/assets/audio/trip/` — a música do protótipo renderizada:
  `trip-pad.ogg` (loop de 50 s: 5 osciladores desafinados num passa-baixa
  ressonante varrido a 0,12 Hz), `trip-scare-drone.ogg` (loop de 20 s com
  batimento), `trip-scare-sting.ogg`, `trip-eerie.ogg`, `trip-meow.ogg`,
  `trip-thud.ogg`, `trip-sip.ogg`.

## Debug
`?venue=bistro&candy=pitizinha&trip=28` pula o relógio da viagem
(`&trip=54` cai logo antes do susto, `&trip=68` logo antes da volta). Com `&perf` (ou em dev),
`window.__wde.date.active().trip.debug` mostra fase, relógio, susto, etc.

## Limitações
- Capturas feitas em Chromium desktop; conforto e frame rate no Quest ainda precisam ser validados no headset.
- A voz do date fica distorcida durante a viagem (mais lenta, um pouco mais grave, com flanger e modulação leve); volta ao normal quando o jogador volta.
