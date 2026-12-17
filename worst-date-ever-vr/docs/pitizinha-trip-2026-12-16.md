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
| `sober` | 0–25 s | Nada. O date começa sóbrio. A taça já está na mesa. |
| `onset` | 25–35 s | O salão "respira", as cores giram de matiz, a voz do date começa a distorcer e a música da viagem entra. |
| `table` | 35–45 s | A toalha vira grama; cogumelos que brilham brotam na mesa. A música do salão para e entra o pad da viagem. |
| `melting` | 45–55 s | O restaurante queima de fora pra dentro (borda arco-íris); o céu e a montanha sobem; a Bia vira cogumelo. |
| `mountain` | 55 s+ | Gato voador, estranhezas, objetos citados pelo date aparecem no céu. |
| `scare` | montanha +25 s e +60 s, 10 s | O cogumelo vira pesadelo: chapéu escuro, dentes, olhos extras, céu de sangue, vinheta vermelha, drone + batimento, e volta de repente. |
| `returning` | após o 1º gole | A taça brilha a partir de montanha +45 s. Cada gole devolve um pedaço do restaurante. |
| `back` | 3 goles | Tudo de volta. |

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
- Modo de efeitos reduzidos: um susto só, mais curto e mais fraco; sem estranhezas.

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
`?venue=bistro&candy=pitizinha&trip=60` pula o relógio da viagem
(`&trip=82` cai no primeiro susto). Com `&perf` (ou em dev),
`window.__wde.date.active().trip.debug` mostra fase, relógio, susto, etc.

## Limitações
- Capturas feitas em Chromium desktop; conforto e frame rate no Quest ainda precisam ser validados no headset.
- A voz do date fica distorcida durante a viagem (mais lenta, um pouco mais grave, com flanger e modulação leve); volta ao normal quando o jogador volta.
