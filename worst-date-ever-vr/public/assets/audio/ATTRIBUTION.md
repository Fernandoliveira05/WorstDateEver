# Créditos de áudio

## Música licenciada

Faixas usadas como música diegética do salão (rádio/caixa de som). Os arquivos
ficam em `public/assets/audio/music/` e são referenciados como `file:` em
`content/shared/audio-design.json` (campo `files` de `music.<ambiente>`).

- **Music by BuGuMi – Today's diary (royalty free, credit required)**
  - arquivo: `music/bistro-bugumi-todays-diary.ogg`
  - uso: rádio do bistrô (`music.bistro`)

- **Royalty free music by Giorgio Di Campo for @FreeSound Music – Locked In My Room (CC-BY)**
  - arquivo: `music/bistro-freesound-locked-in-my-room.ogg`
  - uso: rádio do bistrô (`music.bistro`)

- **Mogo Mogo – Jazz Music #6 and #12 (No Copyright, credit)**
  - arquivos: `music/sushi-mogomogo-jazz-06.ogg`, `music/sushi-mogomogo-jazz-12.ogg`
  - uso: caixa de som do sushi (`music.sushi`)

As faixas tocam em loop alternado (uma após a outra). Mantenha os créditos
acima no repositório e em qualquer build público.

## Ambiência licenciada

- **AMBPark_Spring.Sunny.Walking People.Birds.The Bells.Dist Voices.Dist Traffic.Children's Games 1_EM by newlocknew — https://freesound.org/people/newlocknew/sounds/850770/ — CC BY 4.0**
  - arquivo: `ambience/park-spring-newlocknew.ogg`
  - uso: leito do parque/piquenique (`ambience.picnic` e `ambience.cafe`), loop com crossfade de 2 s

## Ambiência de salão gravada (bar / bistrô / sushi)

Os leitos de multidão, murmúrio, louça e vidro dos três salões — e também os
emissores do bistrô (ventilador, cozinha, porta vaivém, caixa registradora e
relógio) e as vozes curtas de NPCs — vêm de gravações de campo reais do
Wikimedia Commons, sob **CC0 1.0**, **domínio público**, **CC BY 3.0** ou
**CC BY 4.0** (com atribuição).
Cada arquivo foi recortado (os leitos de sala e emissores, em até 24 s; as vozes
de NPC, em 1,5 s), filtrado (passa-alta/passa-baixa), casado de loudness com o
arquivo anterior e convertido para OGG Vorbis mono 48 kHz (64 kbps) com ffmpeg;
a emenda de loop usa crossfade curto. Cada leito fica abaixo das vozes do
encontro e passa pelo mesmo barramento de ducking do catálogo.

As duas camadas de música diegética também são gravações livres: o rádio do
boteco (`bar-radio-01.ogg`) usa um choro de 1913 em domínio público e o koto do
omakase (`sushi-koto-01.ogg`) uma performance de "Sakura" em CC BY 3.0. A rua
(`ambience.street`) já usava gravações CC0 do Freesound e não foi alterada.

### Wikimedia Commons — CC0 1.0

- **360703 eguobyte large-crowd-medium-distance-stereo.wav by eguobyte — https://commons.wikimedia.org/wiki/File:360703_eguobyte_large-crowd-medium-distance-stereo.wav — CC0 1.0**
  - arquivo: `sfx/ambience/bar-crowd-murmur-01.ogg`
  - uso: leito de sala do boteco (`ambience.bar-crowd`), 24 s, trecho de 2–28 s, -34.5 LUFS
  - gravação: multidão de ~1000 pessoas conversando, quase sem diálogo distinto

- **Cafe ambiance by Marble Toast — https://commons.wikimedia.org/wiki/File:Cafe_ambiance.ogg — CC0 1.0**
  - arquivo: `sfx/ambience/sushi-room-tone-01.ogg`
  - uso: leito de sala do omakase (`ambience.sushi-room-tone`), 24 s, trecho de 27–53 s, passa-baixa em 2 kHz, -41.9 LUFS
  - gravação: fundo suave de café com pessoas conversando, reduzido a um tom de sala distante

- **Ambient Kitchen Sounds by Wilfredo Rodríguez (Wilfredor) — https://commons.wikimedia.org/wiki/File:Ambient_Kitchen_Sounds.wav — CC0 1.0**
  - arquivo: `sfx/ambience/bistro-kitchen-01.ogg`
  - uso: cozinha da cantina (`bistro-kitchen`), 20 s, trecho de 169,5–190 s, passa-baixa duplo em 1 kHz e leve eco, -30.0 LUFS
  - gravação: cozinha em atividade com panelas, louça e água; edição (loop/equalização/normalização) por Worst Date Ever

### Wikimedia Commons — CC BY 3.0

- **Restaurant in Leeuwarden at grachten leeuwarden - SoundCloud - lottebelice by lottebelice — https://commons.wikimedia.org/wiki/File:Restaurant_in_Leeuwarden_at_grachten_leeuwarden_-_SoundCloud_-_lottebelice.ogg — CC BY 3.0**
  - arquivo: `sfx/ambience/bar-clinks-01.ogg`
  - uso: balcão do boteco (`ambience.bar-clinks`), 20 s, trecho de 44–64 s, passa-alta em 900 Hz, -26.2 LUFS
  - gravação: fundo de restaurante com pessoas conversando e louça/talheres tilintando; a passa-alta realça o clatter do balcão

- **Koto performance by Torsodog — https://commons.wikimedia.org/wiki/File:Koto_performance.ogg — CC BY 3.0**
  - arquivo: `sfx/ambience/sushi-koto-01.ogg`
  - uso: cozinha do omakase (`ambience.sushi-koto`), 30 s, "Sakura Sakura" em koto de 13 cordas, esticado em 3% e com crossfade de 0,6 s, passa-baixa em 9 kHz, -33.9 LUFS
  - gravação: mulher tocando koto de 13 cordas; edição (loop/equalização/normalização) por Worst Date Ever

### Wikimedia Commons — CC BY 4.0

- **Fan (Gravity Sound) by Gravity Sound — https://commons.wikimedia.org/wiki/File:Fan_(Gravity_Sound).wav — CC BY 4.0**
  - arquivo: `sfx/ambience/bistro-fan-01.ogg`
  - uso: ventiladores de teto da cantina (`bistro-fan`), 20 s, trecho de 1–21,5 s, passa-baixa em 1,1 kHz, -41.2 LUFS
  - gravação: ventilador em funcionamento (motor e ar das pás); edição (loop/equalização/normalização) por Worst Date Ever

- **Cash register by Work With Sounds / Sami Laaksonen — https://commons.wikimedia.org/wiki/File:WWS_Cashregister.ogg — CC BY 4.0**
  - arquivo: `sfx/ambience/bistro-register-01.ogg`
  - uso: caixa registradora do balcão (`bistro-register`), 24 s em três eventos com intervalos; teclas e gaveta; sino de `Cash register` (SoundBible, domínio público, abaixo); -28.2 LUFS
  - gravação: caixa registradora em uso numa floricultura, gravada por Sami Laaksonen; edição (loop/equalização/normalização) por Worst Date Ever

- **Kyoto women conversation in 1964 by National Institute for Japanese Language (Yukio Uemura, Munemasa Tokugawa) — https://commons.wikimedia.org/wiki/File:Kyoto_women_conversation_in_1964.ogg — CC BY 4.0**
  - arquivo: `sfx/ambience/diner-murmur-01.ogg`
  - uso: cliente falando alto na mesa ao lado (`events.loud_guest`), 1,5 s, trecho de ~9,5 s, passa-baixa em 5,5 kHz, -28.9 LUFS
  - gravação: conversa de duas mulheres jovens de Kyoto, dialeto de Kyoto, junho de 1964 (série de materiais de gravação dialetal 11)

### Wikimedia Commons — domínio público

- **Restaurant ambience by stephan — https://commons.wikimedia.org/wiki/File:Restaurant_ambience.ogg — domínio público**
  - arquivo: `sfx/ambience/bistro-murmur-01.ogg`
  - uso: leito de sala da cantina (`ambience.bistro-murmur`), 24 s, trecho de 15–41 s, -35.9 LUFS
  - gravação: restaurante chinês alemão movimentado; walla/murmúrio de refeitório (PDSounds 274)

- **Kitchen tidy up by starlite — https://commons.wikimedia.org/wiki/File:Kitchen_tidy_up.ogg — domínio público**
  - arquivo: `sfx/ambience/bistro-cutlery-01.ogg`
  - uso: passa-pratos da cantina (`ambience.bistro-cutlery`), 20 s, trecho de 10–32 s, -24.7 LUFS
  - gravação: louça e panelas sendo guardadas (PDSounds 545)

- **Chopping leeks by hugh — https://commons.wikimedia.org/wiki/File:Chopping_leeks.ogg — domínio público**
  - arquivo: `sfx/ambience/sushi-knife-board-01.ogg`
  - uso: balcão do omakase (`ambience.sushi-knife-board`), 20 s, trecho de 10–32 s, -28.8 LUFS
  - gravação: faca cortando em tábua de madeira (PDSounds 572)

- **Odeon by Ernesto Nazareth / Pedro de Alcântara — https://commons.wikimedia.org/wiki/File:Odeon.ogg — domínio público**
  - arquivo: `sfx/ambience/bar-radio-01.ogg`
  - uso: rádio atrás da jukebox do boteco (`ambience.bar-radio`), 44 s, choro de 1913 (Odeon R 108791), passa-banda em 300 Hz–4 kHz com leve saturação, -28.9 LUFS
  - gravação: Ernesto Nazareth ao piano e Pedro de Alcântara ao flautim; gravadora Odeon, 1913

- **Squeaky door by leonmire — https://commons.wikimedia.org/wiki/File:Squeaky_door.ogg — domínio público**
  - arquivo: `sfx/ambience/bistro-kitchen-door-01.ogg`
  - uso: porta vaivém da cozinha (`bistro-kitchen-door`), 20 s com dois ciclos e intervalos, trecho de 3,7 s a partir de 4,28 s, passa-baixa duplo em 900 Hz, -26.8 LUFS
  - gravação: abertura e fechamento de uma porta com dobradiça rangendo (PDSounds 505); edição (loop/compressão/equalização/normalização) por Worst Date Ever

- **LA2 kitchen clock by LA2 — https://commons.wikimedia.org/wiki/File:LA2_kitchen_clock.ogg — domínio público**
  - arquivo: `sfx/ambience/bistro-clock-01.ogg`
  - uso: relógio de parede da cantina (`bistro-clock`), 20 s, trecho de 0,3–20,3 s com emenda de 0,2 s, passa-alta em 300 Hz e passa-baixa em 6,5 kHz, -36.3 LUFS
  - gravação: tique-taque de um relógio de parede de plástico barato

- **Cash register by SoundBible — https://commons.wikimedia.org/wiki/File:Cash_register.ogg — domínio público**
  - arquivo: `sfx/ambience/bistro-register-01.ogg`
  - uso: camada de sino da caixa registradora (`bistro-register`), 0,95 s a partir de 1,30 s, -28.2 LUFS no arquivo final
  - gravação: efeito "cha-ching" de caixa registradora do SoundBible

- **American English Dialect Recordings - Smith Island - 18 year old male - selection by Library of Congress, Archive of Folk Culture — https://commons.wikimedia.org/wiki/File:American_English_Dialect_Recordings_-_Smith_Island_-_18_year_old_male_-_selection.ogg — domínio público**
  - arquivo: `sfx/ambience/waiter-murmur-01.ogg`
  - uso: garçom falando (`events.wrong_order`), 1,5 s, trecho de ~4,72 s, passa-baixa em 3,5 kHz e redução de ruído, -26.1 LUFS
  - gravação: entrevista com um jovem de 18 anos em Rhodes Point, Maryland (American Folklife Center, Library of Congress)

## Efeitos sonoros gravados (novos)

Todos os arquivos abaixo ficam em `public/assets/audio/sfx/` e foram cortados,
normalizados e convertidos para OGG Vorbis mono 48 kHz (64 kbps) com ffmpeg.
A licença de cada arquivo está registrada na tabela e no JSON do catálogo
(`content/shared/audio-design.json`, seção `samples.files`).

### Freesound — 14FPanskaVesecka_Karolina — Creative Commons 0 1.0
- fonte: https://freesound.org/people/14FPanskaVesecka_Karolina/sounds/419952/
  - `sfx/mechanism/laptop-lid-close-01.ogg` — “Closing the lid of laptop.WAV”

### Freesound — 231372 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/231372/sounds/708905/
  - `sfx/scrape/ceramic-01.ogg` — “Tile scraping”

### Freesound — AVstudent — Creative Commons 0 1.0
- fonte: https://freesound.org/people/AVstudent/sounds/732783/

### Freesound — Aiyumi — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Aiyumi/sounds/244425/
  - `sfx/mechanism/door-creak-01.ogg` — “creaking-door-open01.flac”

### Freesound — AlexMiller2000 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/AlexMiller2000/sounds/620041/
  - `sfx/horror/whisper-02.ogg` — “Whisper.wav”

### Freesound — AlexanderChe — Creative Commons 0 1.0
- fonte: https://freesound.org/people/AlexanderChe/sounds/362948/
  - `sfx/ambience/street-traffic-02.ogg` — “ambience, street, traffic, city, Moscow”

### Freesound — AlexanderChe — Creative Commons 0 1.0
- fonte: https://freesound.org/people/AlexanderChe/sounds/362949/
  - `sfx/ambience/street-traffic-01.ogg` — “ambience, street, traffic, city, Moscow”

### Freesound — AndersHolm — Creative Commons 0 1.0
- fonte: https://freesound.org/people/AndersHolm/sounds/411219/
  - `sfx/liquid/swallow-02.ogg` — “Drink and gulp”

### Freesound — Anthousai — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Anthousai/sounds/398898/

### Freesound — Aquafeniz — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Aquafeniz/sounds/468150/
  - `sfx/mechanism/door-knob-01.ogg` — “knob.wav”

### Freesound — BehanSean — Creative Commons 0 1.0
- fonte: https://freesound.org/people/BehanSean/sounds/422437/
  - `sfx/scrape/metal-02.ogg` — “metal scrape 2.wav”

### Freesound — BenjaminNelan — Creative Commons 0 1.0
- fonte: https://freesound.org/people/BenjaminNelan/sounds/353125/
  - `sfx/paper-rustle-02.ogg` — “Paper Rustle”

### Freesound — Brsjak — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Brsjak/sounds/623130/
  - `sfx/break/ceramic-01.ogg` — “Ceramic_Break.wav”

### Freesound — CAT-FOX_ALEX — Creative Commons 0 1.0
- fonte: https://freesound.org/people/CAT-FOX_ALEX/sounds/883620/
  - `sfx/ui/click-03.ogg` — “UI Click 1”

### Freesound — ChristopherJngs — Creative Commons 0 1.0
- fonte: https://freesound.org/people/ChristopherJngs/sounds/868278/
  - `sfx/break/plastic-01.ogg` — “Breaking Plastic Hollow Crunching Crackling Break Snap - Slow &amp; Soft”

### Freesound — Crovic — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Crovic/sounds/661722/

### Freesound — EdEddnEddie — Creative Commons 0 1.0
- fonte: https://freesound.org/people/EdEddnEddie/sounds/844623/
  - `sfx/horror/knock-03.ogg` — “Door Knock”

### Freesound — Erbsland-Music — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Erbsland-Music/sounds/432821/
  - `sfx/scrape/ceramic-03.ogg` — “Drag/Scrape Ceramic Mug over Metal Grating on Coffee Machine (Sword Sound) #4”

### Freesound — Ev-Dawg — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Ev-Dawg/sounds/342941/
  - `sfx/scrape/wood-02.ogg` — “Wood Chip Scraping On Wood Floor”

### Freesound — Ferguido — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Ferguido/sounds/272486/

### Freesound — Fission9 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Fission9/sounds/567220/
  - `sfx/horror/drone-03.ogg` — “Drone Loop (Fixed)”

### Freesound — Flem0527 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Flem0527/sounds/629977/

### Freesound — Foxfire- — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Foxfire-/sounds/844254/
  - `sfx/impact/plastic-medium-01.ogg` — “Plastic Container Tap”

### Freesound — FunWithSound — Creative Commons 0 1.0
- fonte: https://freesound.org/people/FunWithSound/sounds/367682/

### Freesound — Garuda1982 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Garuda1982/sounds/425833/
  - `sfx/rolling/wood-01.ogg` — “rolling wood ball field recording with tascam dr-70d &amp; Rode NTG4+”

### Freesound — Garuda1982 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Garuda1982/sounds/575645/
  - `sfx/ambience/wind-leaves-02.ogg` — “large leaves rustle in the wind sound effect”

### Freesound — Gerent — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Gerent/sounds/558728/
  - `sfx/scrape/ceramic-02.ogg` — “ceramic-grinding-sharp-180515_0120 026-063.wav”

### Freesound — Glitchedtones — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Glitchedtones/sounds/322397/
  - `sfx/mechanism/drawer-close-02.ogg` — “Kitchen Drawer Close.wav”

### Freesound — Godowan — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Godowan/sounds/240465/
  - `sfx/liquid/pour-01.ogg` — “pour_water.wav”

### Freesound — Hashdemboii — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Hashdemboii/sounds/493244/
  - `sfx/rolling/plastic-01.ogg` — “Plastic ball rolling on a wooden floor.wav”

### Freesound — HonorHunter — Creative Commons 0 1.0
- fonte: https://freesound.org/people/HonorHunter/sounds/271659/
  - `sfx/mechanism/drawer-open-01.ogg` — “Drawer open Mid.wav”

### Freesound — IENBA — Creative Commons 0 1.0
- fonte: https://freesound.org/people/IENBA/sounds/850704/
  - `sfx/cloth-rustle-02.ogg` — “Soft Fabric Rustle 2”

### Freesound — IENBA — Creative Commons 0 1.0
- fonte: https://freesound.org/people/IENBA/sounds/850705/
  - `sfx/cloth-rustle-01.ogg` — “Soft Fabric Rustle”

### Freesound — JelloApocalypse — Creative Commons 0 1.0
- fonte: https://freesound.org/people/JelloApocalypse/sounds/802605/
  - `sfx/impact/plastic-medium-03.ogg` — “Plastic Bottle - Bonks and Donks”

### Freesound — Jofae — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Jofae/sounds/371897/

### Freesound — JonasTisell — Creative Commons 0 1.0
- fonte: https://freesound.org/people/JonasTisell/sounds/442261/
  - `sfx/impact/plastic-medium-02.ogg` — “Plastic Bottle Drop”

### Freesound — JonasTisell — Creative Commons 0 1.0
- fonte: https://freesound.org/people/JonasTisell/sounds/496188/

### Freesound — JonasTisell — Creative Commons 0 1.0
- fonte: https://freesound.org/people/JonasTisell/sounds/496189/

### Freesound — JuanCMartinez96 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/JuanCMartinez96/sounds/686547/
  - `sfx/ambience/wind-leaves-03.ogg` — “Geo phonia: Between wind and leaves”

### Freesound — KVV_Audio — Creative Commons 0 1.0
- fonte: https://freesound.org/people/KVV_Audio/sounds/723209/
  - `sfx/liquid/pour-02.ogg` — “WATRPour_Pouring Water Into A Small Cup Mono 04_KVV AUDIO_FREE”

### Freesound — Keegan_Miner — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Keegan_Miner/sounds/459241/
  - `sfx/mechanism/laptop-lid-open-01.ogg` — “LaptopOpen.mp3”

### Freesound — Ligidium — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Ligidium/sounds/193873/
  - `sfx/horror/knock-01.ogg` — “Door Knock - 42.wav”

### Freesound — LisadiKaprio — Creative Commons 0 1.0
- fonte: https://freesound.org/people/LisadiKaprio/sounds/584650/
  - `sfx/horror/whisper-03.ogg` — “Short Whisper”

### Freesound — LukaCafuka — Creative Commons 0 1.0
- fonte: https://freesound.org/people/LukaCafuka/sounds/758207/
  - `sfx/break/glass-03.ogg` — “Glass panel shattering”

### Freesound — Mateusz_Chenc — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Mateusz_Chenc/sounds/512215/
  - `sfx/rolling/metal-02.ogg` — “Rolling Metal Barrel”

### Freesound — MindlessTrails — Creative Commons 0 1.0
- fonte: https://freesound.org/people/MindlessTrails/sounds/509540/
  - `sfx/paper-rustle-03.ogg` — “PaperWrinkle.wav”

### Freesound — NachtmahrTV — Creative Commons 0 1.0
- fonte: https://freesound.org/people/NachtmahrTV/sounds/571671/
  - `sfx/horror/knock-02.ogg` — “Knock on Door 2”

### Freesound — Nicolas4677 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Nicolas4677/sounds/446580/
  - `sfx/horror/whisper-01.ogg` — “Whispers”

### Freesound — NoisyRedFox — Creative Commons 0 1.0
- fonte: https://freesound.org/people/NoisyRedFox/sounds/760570/
  - `sfx/liquid/sip-03.ogg` — “SipSound3”

### Freesound — Nox_Sound — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Nox_Sound/sounds/546759/
  - `sfx/ambience/wind-leaves-01.ogg` — “Ambiance_Wind_Trees_Leaves_Moderate_Loop_Stereo.wav”

### Freesound — Nox_Sound — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Nox_Sound/sounds/554367/
  - `sfx/break/ceramic-03.ogg` — “Foley_Impact_Smash_Tiles_Stereo.wav”

### Freesound — Oldome — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Oldome/sounds/854005/
  - `sfx/rolling/wood-03.ogg` — “Wood, movement, ball, wood_ball, single, wood_marble, small, roll, rolling, impact”

### Freesound — OwlStorm — Creative Commons 0 1.0
- fonte: https://freesound.org/people/OwlStorm/sounds/320139/
  - `sfx/liquid/swallow-01.ogg` — “Drink Sip and Swallow”

### Freesound — Pól — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Pól/sounds/385939/
  - `sfx/scrape/metal-01.ogg` — “S023_Metal_Rail_Scrape_Mono.wav”

### Freesound — Pól — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Pól/sounds/385940/
  - `sfx/impact/plastic-soft-03.ogg` — “S022_Plastic_Impact_Mono.wav”

### Freesound — Qvantor — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Qvantor/sounds/879279/
  - `sfx/horror/stinger-03.ogg` — “Horror Sting”

### Freesound — Ranner — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Ranner/sounds/488534/
  - `sfx/ui/click-02.ogg` — “UI click”

### Freesound — Robo9418 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Robo9418/sounds/867257/
  - `sfx/rolling/metal-03.ogg` — “Rolling Metal Loop”

### Freesound — Rudmer_Rotteveel — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Rudmer_Rotteveel/sounds/506665/
  - `sfx/horror/creak-01.ogg` — “Wood Creak Single V10”
  - `sfx/mechanism/wardrobe-hinge-02.ogg` — “Wood Creak Single V10”

### Freesound — RutgerMuller — Creative Commons 0 1.0
- fonte: https://freesound.org/people/RutgerMuller/sounds/50735/
  - `sfx/mechanism/drawer-close-01.ogg` — “Kitchen Drawer Close 3.wav”

### Freesound — SaintOche — Creative Commons 0 1.0
- fonte: https://freesound.org/people/SaintOche/sounds/706298/
  - `sfx/scrape/plastic-03.ogg` — “PLASMvmt_Plastic Box Slide Swoosh Whoosh_ECh_MyLibrary.wav”

### Freesound — SamuelGremaud — Creative Commons 0 1.0
- fonte: https://freesound.org/people/SamuelGremaud/sounds/460438/
  - `sfx/ambience/street-traffic-03.ogg` — “CITY - 1”

### Freesound — Sclolex — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Sclolex/sounds/210533/
  - `sfx/ui/tinnitus-01.ogg` — “tinnitus.wav”

### Freesound — SeanPorio — Creative Commons 0 1.0
- fonte: https://freesound.org/people/SeanPorio/sounds/519268/
  - `sfx/liquid/sip-01.ogg` — “Water Sip”

### Freesound — Sockerfar — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Sockerfar/sounds/567364/
  - `sfx/horror/drone-01.ogg` — “Horror Bass Drone”

### Freesound — Spaghetto87 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Spaghetto87/sounds/731484/
  - `sfx/paper-rustle-01.ogg` — “paper_rustling_03”

### Freesound — StavSounds — Creative Commons 0 1.0
- fonte: https://freesound.org/people/StavSounds/sounds/766639/
  - `sfx/mechanism/key-05.ogg` — “Keyboard_Tactile_8”

### Freesound — TRP — Creative Commons 0 1.0
- fonte: https://freesound.org/people/TRP/sounds/574431/
  - `sfx/ambience/night-crickets-01.ogg` — “Tree crickets insects talking night summer 77mel 190901.flac”

### Freesound — Taykiraro — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Taykiraro/sounds/638490/
  - `sfx/mechanism/door-creak-02.ogg` — “Door_creak.wav”

### Freesound — TheIronGod — Creative Commons 0 1.0
- fonte: https://freesound.org/people/TheIronGod/sounds/668118/
  - `sfx/mechanism/laptop-click-01.ogg` — “button_sound.wav”

### Freesound — UberBosser — Creative Commons 0 1.0
- fonte: https://freesound.org/people/UberBosser/sounds/421582/
  - `sfx/mechanism/key-04.ogg` — “spacebarKey.wav”

### Freesound — Unaxete — Creative Commons 0 1.0
- fonte: https://freesound.org/people/Unaxete/sounds/366168/
  - `sfx/horror/jumpscare-03.ogg` — “Intense Jumpscare”

### Freesound — VincentBikeRider — Creative Commons 0 1.0
- fonte: https://freesound.org/people/VincentBikeRider/sounds/362452/
  - `sfx/rolling/metal-01.ogg` — “Rolling Metal”

### Freesound — WasabiWielder — Creative Commons 0 1.0
- fonte: https://freesound.org/people/WasabiWielder/sounds/334201/

### Freesound — WhiteFire43 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/WhiteFire43/sounds/641383/
  - `sfx/cloth-rustle-03.ogg` — “Clothing Ruffle 01.wav”

### Freesound — alegemaate — Creative Commons 0 1.0
- fonte: https://freesound.org/people/alegemaate/sounds/667272/
  - `sfx/liquid/slosh-01.ogg` — “Bottle Slosh”

### Freesound — alegemaate — Creative Commons 0 1.0
- fonte: https://freesound.org/people/alegemaate/sounds/667273/
  - `sfx/liquid/slosh-02.ogg` — “Bottle Slosh 2”

### Freesound — augustclaire2211 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/augustclaire2211/sounds/624776/
  - `sfx/liquid/pour-03.ogg` — “Pouring water into a mug”

### Freesound — bangcorrupt — Creative Commons 0 1.0
- fonte: https://freesound.org/people/bangcorrupt/sounds/832998/
  - `sfx/scrape/wood-03.ogg` — “Chair Scrape”

### Freesound — bigmonmulgrew — Creative Commons 0 1.0
- fonte: https://freesound.org/people/bigmonmulgrew/sounds/378085/
  - `sfx/mechanism/key-03.ogg` — “mechanical key hard.wav”

### Freesound — cMilan — Creative Commons 0 1.0
- fonte: https://freesound.org/people/cMilan/sounds/426770/
  - `sfx/mechanism/drawer-close-03.ogg` — “Drawer CLOSE.wav”

### Freesound — cazadordoblekatana — Creative Commons 0 1.0
- fonte: https://freesound.org/people/cazadordoblekatana/sounds/429143/
  - `sfx/mechanism/drawer-open-02.ogg` — “22-OpeningDrawer.wav”

### Freesound — cb9382 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/cb9382/sounds/867745/
  - `sfx/mechanism/key-01.ogg` — “Keyboard Key”

### Freesound — chewiesmissus — Creative Commons 0 1.0
- fonte: https://freesound.org/people/chewiesmissus/sounds/213404/
  - `sfx/mechanism/door-latch-01.ogg` — “WoodDoorCloseLatch.wav”

### Freesound — chromakei — Creative Commons 0 1.0
- fonte: https://freesound.org/people/chromakei/sounds/400389/
  - `sfx/mechanism/door-knob-03.ogg` — “sfx: doorknob release”

### Freesound — decadylan — Creative Commons 0 1.0
- fonte: https://freesound.org/people/decadylan/sounds/825802/
  - `sfx/rolling/ceramic-01.ogg` — “Glass Bottle Rolling”

### Freesound — decadylan — Creative Commons 0 1.0
- fonte: https://freesound.org/people/decadylan/sounds/825803/
  - `sfx/break/glass-01.ogg` — “Glass Bottle Shatter”

### Freesound — drewkelly — Creative Commons 0 1.0
- fonte: https://freesound.org/people/drewkelly/sounds/171993/
  - `sfx/break/electronics-02.ogg` — “big smash no 2 .wav”

### Freesound — drewkelly — Creative Commons 0 1.0
- fonte: https://freesound.org/people/drewkelly/sounds/171996/
  - `sfx/break/electronics-01.ogg` — “big smash with glass break.wav”

### Freesound — dster777 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/dster777/sounds/344551/
  - `sfx/mechanism/door-latch-03.ogg` — “Door Lock.wav”

### Freesound — dwswords — Creative Commons 0 1.0
- fonte: https://freesound.org/people/dwswords/sounds/848312/
  - `sfx/break/glass-04.ogg` — “Glass Smash”

### Freesound — esperri — Creative Commons 0 1.0
- fonte: https://freesound.org/people/esperri/sounds/119134/
  - `sfx/mechanism/key-02.ogg` — “Keyboard Key.wav”

### Freesound — finix473 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/finix473/sounds/546974/
  - `sfx/ui/click-01.ogg` — “UI_Click.wav”

### Freesound — franciscopcoutinho — Creative Commons 0 1.0
- fonte: https://freesound.org/people/franciscopcoutinho/sounds/466123/
  - `sfx/ambience/bedroom-room-tone-03.ogg` — “Interior bedroom apartment night room tone roomtone.wav”

### Freesound — gerainsan — Creative Commons 0 1.0
- fonte: https://freesound.org/people/gerainsan/sounds/457046/
  - `sfx/horror/drone-02.ogg` — “Horror Pulsating Drone Loop”

### Freesound — geraldfiebig — Creative Commons 0 1.0
- fonte: https://freesound.org/people/geraldfiebig/sounds/524999/
  - `sfx/break/ceramic-02.ogg` — “ceramic cup shatters on tile floor”

### Freesound — gobbe57 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/gobbe57/sounds/746679/

### Freesound — gokalp_gonen — Creative Commons 0 1.0
- fonte: https://freesound.org/people/gokalp_gonen/sounds/640592/
  - `sfx/scrape/plastic-01.ogg` — “Plastic_Parts_Friction_Slide_v2.wav”

### Freesound — hotpin7 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/hotpin7/sounds/846789/
  - `sfx/horror/jumpscare-04.ogg` — “Sting/jumpscare”

### Freesound — imnotdubMass — Creative Commons 0 1.0
- fonte: https://freesound.org/people/imnotdubMass/sounds/679985/
  - `sfx/rolling/plastic-02.ogg` — “Sliding on Bumpy Plastic”

### Freesound — insaind — Creative Commons 0 1.0
- fonte: https://freesound.org/people/insaind/sounds/595050/
  - `sfx/ui/heartbeat-01.ogg` — “Clean Deep Heartbeat.wav”

### Freesound — jakobhandersen — Creative Commons 0 1.0
- fonte: https://freesound.org/people/jakobhandersen/sounds/482207/
  - `sfx/impact/plastic-hard-03.ogg` — “Slamming lid to plastic garbage container.wav”

### Freesound — jamesdrake89 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/jamesdrake89/sounds/671455/
  - `sfx/ambience/bedroom-room-tone-02.ogg` — “Bedroom Room Tone Electric Lamp Hum”

### Freesound — jamieorpen — Creative Commons 0 1.0
- fonte: https://freesound.org/people/jamieorpen/sounds/447966/
  - `sfx/mechanism/drawer-open-03.ogg` — “Opening Drawer”

### Freesound — jashngooyen — Creative Commons 0 1.0
- fonte: https://freesound.org/people/jashngooyen/sounds/556762/
  - `sfx/mechanism/laptop-lid-open-02.ogg` — “Laptop Opening and Closing”

### Freesound — jcdecha — Creative Commons 0 1.0
- fonte: https://freesound.org/people/jcdecha/sounds/235451/

### Freesound — jomse — Creative Commons 0 1.0
- fonte: https://freesound.org/people/jomse/sounds/525099/
  - `sfx/impact/plastic-soft-01.ogg` — “PlasticImpactA9.wav”

### Freesound — jomse — Creative Commons 0 1.0
- fonte: https://freesound.org/people/jomse/sounds/525105/
  - `sfx/impact/plastic-soft-02.ogg` — “PlasticImpactB5.wav”

### Freesound — joseserrano555 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/joseserrano555/sounds/539716/

### Freesound — kyles — Creative Commons 0 1.0
- fonte: https://freesound.org/people/kyles/sounds/452622/
  - `sfx/impact/plastic-hard-01.ogg` — “flashlight big chunky plastic emergency light fall on gritty concrete cellar floor and bounce and rock close nice impact.wav”

### Freesound — kyles — Creative Commons 0 1.0
- fonte: https://freesound.org/people/kyles/sounds/455673/
  - `sfx/scrape/wood-01.ogg` — “chair wood old push slide across concrete floor scrape.flac”

### Freesound — kyles — Creative Commons 0 1.0
- fonte: https://freesound.org/people/kyles/sounds/455685/
  - `sfx/ambience/night-crickets-03.ogg` — “crickets night short nice some skyline Montreal, Canada.flac”

### Freesound — leonelmail — Creative Commons 0 1.0
- fonte: https://freesound.org/people/leonelmail/sounds/579571/
  - `sfx/ambience/bedroom-room-tone-01.ogg` — “A quiet bedroom room tone with an ambient background”

### Freesound — lolamadeus — Creative Commons 0 1.0
- fonte: https://freesound.org/people/lolamadeus/sounds/181111/
  - `sfx/break/plastic-02.ogg` — “Polystyrene Snaps.wav”

### Freesound — lori.mortimer — Creative Commons 0 1.0
- fonte: https://freesound.org/people/lori.mortimer/sounds/723824/
  - `sfx/break/electronics-03.ogg` — “Malfunction”

### Freesound — magnuswaker — Creative Commons 0 1.0
- fonte: https://freesound.org/people/magnuswaker/sounds/641048/
  - `sfx/scrape/metal-03.ogg` — “Metallic Scrape 2 (sharp, slight clipping)”

### Freesound — musicboy9000 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/musicboy9000/sounds/232823/
  - `sfx/mechanism/door-knob-02.ogg` — “sound 13 - door knob.mp3”

### Freesound — nildktn — Creative Commons 0 1.0
- fonte: https://freesound.org/people/nildktn/sounds/506953/
  - `sfx/mechanism/door-creak-03.ogg` — “Door Creak Sound”

### Freesound — not_yr — Creative Commons 0 1.0
- fonte: https://freesound.org/people/not_yr/sounds/669657/
  - `sfx/break/plastic-03.ogg` — “Breaking plastic”

### Freesound — peritel — Creative Commons 0 1.0
- fonte: https://freesound.org/people/peritel/sounds/547627/
  - `sfx/scrape/plastic-02.ogg` — “plastic box slide 1.wav”

### Freesound — qubodup — Creative Commons 0 1.0
- fonte: https://freesound.org/people/qubodup/sounds/74488/

### Freesound — qubodup — Creative Commons 0 1.0
- fonte: https://freesound.org/people/qubodup/sounds/814048/
  - `sfx/horror/stinger-04.ogg` — “Horror Surprise”

### Freesound — qubodup — Creative Commons 0 1.0
- fonte: https://freesound.org/people/qubodup/sounds/814050/
  - `sfx/horror/jumpscare-01.ogg` — “Jumpscare”

### Freesound — ralph.whitehead — Creative Commons 0 1.0
- fonte: https://freesound.org/people/ralph.whitehead/sounds/565728/
  - `sfx/break/plastic-04.ogg` — “Plate Plastic Ceramic Dropped On Floor Pack.wav”
  - `sfx/impact/plastic-hard-02.ogg` — “Plate Plastic Ceramic Dropped On Floor Pack.wav”

### Freesound — roisin.gleeson — Creative Commons 0 1.0
- fonte: https://freesound.org/people/roisin.gleeson/sounds/699142/
  - `sfx/ambience/night-crickets-02.ogg` — “Night_Crickets_Wind suburban adelaide.wav”

### Freesound — rsellick — Creative Commons 0 1.0
- fonte: https://freesound.org/people/rsellick/sounds/545525/

### Freesound — rsellick — Creative Commons 0 1.0
- fonte: https://freesound.org/people/rsellick/sounds/545532/

### Freesound — samuelcable — Creative Commons 0 1.0
- fonte: https://freesound.org/people/samuelcable/sounds/393494/
  - `sfx/liquid/slosh-03.ogg` — “Slosh A.wav”

### Freesound — scottc6115 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/scottc6115/sounds/204202/
  - `sfx/liquid/sip-02.ogg` — “drinking from a cup (sipping)”

### Freesound — simosco — Creative Commons 0 1.0
- fonte: https://freesound.org/people/simosco/sounds/235556/

### Freesound — sit_walk — Creative Commons 0 1.0
- fonte: https://freesound.org/people/sit_walk/sounds/618083/
  - `sfx/horror/creak-02.ogg` — “2022-02-06 wood creak 3.wav”
  - `sfx/mechanism/wardrobe-hinge-01.ogg` — “2022-02-06 wood creak 3.wav”

### Freesound — slamsal — Creative Commons 0 1.0
- fonte: https://freesound.org/people/slamsal/sounds/697979/
  - `sfx/rolling/wood-02.ogg` — “Ball Rolling.wav”

### Freesound — sthran — Creative Commons 0 1.0
- fonte: https://freesound.org/people/sthran/sounds/572645/
  - `sfx/horror/creak-03.ogg` — “Wood Floor Creak”
  - `sfx/mechanism/wardrobe-hinge-03.ogg` — “Wood Floor Creak”

### Freesound — tbsounddesigns — Creative Commons 0 1.0
- fonte: https://freesound.org/people/tbsounddesigns/sounds/405320/

### Freesound — tcrocker68 — Creative Commons 0 1.0
- fonte: https://freesound.org/people/tcrocker68/sounds/235605/
  - `sfx/rolling/ceramic-02.ogg` — “Small_GlassBottle_Roll_WoodFloor.wav”

### Freesound — tec_studio — Creative Commons 0 1.0
- fonte: https://freesound.org/people/tec_studio/sounds/223981/
  - `sfx/mechanism/door-latch-02.ogg` — “Latch.wav”

### Freesound — unfa — Creative Commons 0 1.0
- fonte: https://freesound.org/people/unfa/sounds/221528/
  - `sfx/break/glass-02.ogg` — “Glass Break”

### Freesound — waffle.guy — Creative Commons 0 1.0
- fonte: https://freesound.org/people/waffle.guy/sounds/867757/
  - `sfx/horror/stinger-02.ogg` — “Horror Stinger/Impacts”

### Freesound — zombieallen — Creative Commons 0 1.0
- fonte: https://freesound.org/people/zombieallen/sounds/725225/
  - `sfx/horror/stinger-01.ogg` — “Plucked Horror Stinger”

### Freesound — zombyKlr — Creative Commons 0 1.0
- fonte: https://freesound.org/people/zombyKlr/sounds/712416/
  - `sfx/horror/jumpscare-02.ogg` — “Jumpscare 1”

### Kenney — Impact Sounds — Kenney — CC0 1.0
- fonte: https://kenney.nl/assets/impact-sounds
  - `sfx/horror/step-carpet-01.ogg` — “footstep_carpet_000.ogg”
  - `sfx/horror/step-carpet-02.ogg` — “footstep_carpet_001.ogg”
  - `sfx/horror/step-wood-01.ogg` — “footstep_wood_000.ogg”
  - `sfx/horror/step-wood-02.ogg` — “footstep_wood_001.ogg”
  - `sfx/horror/step-wood-03.ogg` — “footstep_wood_002.ogg”
  - `sfx/impact/ceramic-hard-01.ogg` — “impactPlate_heavy_000.ogg”
  - `sfx/impact/ceramic-hard-02.ogg` — “impactPlate_heavy_001.ogg”
  - `sfx/impact/ceramic-hard-03.ogg` — “impactPlate_heavy_002.ogg”
  - `sfx/impact/ceramic-medium-01.ogg` — “impactPlate_medium_000.ogg”
  - `sfx/impact/ceramic-medium-02.ogg` — “impactPlate_medium_001.ogg”
  - `sfx/impact/ceramic-medium-03.ogg` — “impactPlate_medium_002.ogg”
  - `sfx/impact/ceramic-soft-01.ogg` — “impactPlate_light_000.ogg”
  - `sfx/impact/ceramic-soft-02.ogg` — “impactPlate_light_001.ogg”
  - `sfx/impact/ceramic-soft-03.ogg` — “impactPlate_light_002.ogg”
  - `sfx/impact/glass-hard-01.ogg` — “impactGlass_heavy_000.ogg”
  - `sfx/impact/glass-hard-02.ogg` — “impactGlass_heavy_001.ogg”
  - `sfx/impact/glass-hard-03.ogg` — “impactGlass_heavy_002.ogg”
  - `sfx/impact/glass-medium-01.ogg` — “impactGlass_medium_000.ogg”
  - `sfx/impact/glass-medium-02.ogg` — “impactGlass_medium_001.ogg”
  - `sfx/impact/glass-medium-03.ogg` — “impactGlass_medium_002.ogg”
  - `sfx/impact/glass-soft-01.ogg` — “impactGlass_light_000.ogg”
  - `sfx/impact/glass-soft-02.ogg` — “impactGlass_light_001.ogg”
  - `sfx/impact/glass-soft-03.ogg` — “impactGlass_light_002.ogg”
  - `sfx/impact/metal-hard-01.ogg` — “impactMetal_heavy_000.ogg”
  - `sfx/impact/metal-hard-02.ogg` — “impactMetal_heavy_001.ogg”
  - `sfx/impact/metal-hard-03.ogg` — “impactMetal_heavy_002.ogg”
  - `sfx/impact/metal-medium-01.ogg` — “impactMetal_medium_000.ogg”
  - `sfx/impact/metal-medium-02.ogg` — “impactMetal_medium_001.ogg”
  - `sfx/impact/metal-medium-03.ogg` — “impactMetal_medium_002.ogg”
  - `sfx/impact/metal-soft-01.ogg` — “impactMetal_light_000.ogg”
  - `sfx/impact/metal-soft-02.ogg` — “impactMetal_light_001.ogg”
  - `sfx/impact/metal-soft-03.ogg` — “impactMetal_light_002.ogg”
  - `sfx/impact/tile-hard-01.ogg` — “impactPlate_heavy_003.ogg”
  - `sfx/impact/tile-hard-02.ogg` — “impactPlate_heavy_004.ogg”
  - `sfx/impact/tile-hard-03.ogg` — “impactMining_002.ogg”
  - `sfx/impact/tile-medium-01.ogg` — “impactPlate_medium_003.ogg”
  - `sfx/impact/tile-medium-02.ogg` — “impactPlate_medium_004.ogg”
  - `sfx/impact/tile-medium-03.ogg` — “impactMining_001.ogg”
  - `sfx/impact/tile-soft-01.ogg` — “impactPlate_light_003.ogg”
  - `sfx/impact/tile-soft-02.ogg` — “impactPlate_light_004.ogg”
  - `sfx/impact/tile-soft-03.ogg` — “impactMining_000.ogg”
  - `sfx/impact/wood-hard-01.ogg` — “impactWood_heavy_000.ogg”
  - `sfx/impact/wood-hard-02.ogg` — “impactWood_heavy_001.ogg”
  - `sfx/impact/wood-hard-03.ogg` — “impactWood_heavy_002.ogg”
  - `sfx/impact/wood-medium-01.ogg` — “impactWood_medium_000.ogg”
  - `sfx/impact/wood-medium-02.ogg` — “impactWood_medium_001.ogg”
  - `sfx/impact/wood-medium-03.ogg` — “impactWood_medium_002.ogg”
  - `sfx/impact/wood-soft-01.ogg` — “impactWood_light_000.ogg”
  - `sfx/impact/wood-soft-02.ogg` — “impactWood_light_001.ogg”
  - `sfx/impact/wood-soft-03.ogg` — “impactWood_light_002.ogg”

### Kenney — RPG Audio — Kenney — CC0 1.0
- fonte: https://kenney.nl/assets/rpg-audio
  - `sfx/mechanism/door-close-01.ogg` — “doorClose_1.ogg”
  - `sfx/mechanism/door-close-02.ogg` — “doorClose_2.ogg”
  - `sfx/mechanism/door-close-03.ogg` — “doorClose_3.ogg”

## Sons procedurais (gerados no repositório)
Originais, sintetizados por script (numpy + ffmpeg), sem amostras de terceiros. Licença CC0 1.0.
- fonte: https://creativecommons.org/publicdomain/zero/1.0/
  - `sfx/ambience/park-birds-01.ogg` — procedural (WDE T7a)
  - `sfx/ambience/park-birds-02.ogg` — procedural (WDE T7a)
  - `sfx/ambience/park-birds-03.ogg` — procedural (WDE T7a)
  - `sfx/ambience/park-joggers-01.ogg` — procedural (WDE T7a)
  - `sfx/ambience/park-traffic-01.ogg` — procedural (WDE T7a)
  - `sfx/ambience/park-visitors-01.ogg` — procedural (WDE T7a)
  - `sfx/footsteps/grass-departure-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-hard-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-hard-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-hard-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-medium-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-medium-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-medium-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-soft-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-soft-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/cloth-soft-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-hard-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-hard-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-hard-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-medium-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-medium-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-medium-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-soft-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-soft-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/paper-soft-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-hard-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-hard-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-hard-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-medium-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-medium-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-medium-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-soft-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-soft-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/produce-soft-03.ogg` — procedural (WDE T7a)
  - `sfx/impact/wood-prop-hard-01.ogg` — procedural (WDE T7a)
  - `sfx/impact/wood-prop-hard-02.ogg` — procedural (WDE T7a)
  - `sfx/impact/wood-prop-hard-03.ogg` — procedural (WDE T7a)
  - `sfx/throw/whoosh-01.ogg` — procedural (WDE T7a)
  - `sfx/throw/whoosh-02.ogg` — procedural (WDE T7a)
  - `sfx/character/head-light-01.ogg` — procedural (WDE T7b)
  - `sfx/character/head-light-02.ogg` — procedural (WDE T7b)
  - `sfx/character/head-light-03.ogg` — procedural (WDE T7b)
  - `sfx/character/head-medium-01.ogg` — procedural (WDE T7b)
  - `sfx/character/head-medium-02.ogg` — procedural (WDE T7b)
  - `sfx/character/head-medium-03.ogg` — procedural (WDE T7b)
  - `sfx/character/head-hard-01.ogg` — procedural (WDE T7b)
  - `sfx/character/head-hard-02.ogg` — procedural (WDE T7b)
  - `sfx/character/head-hard-03.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-light-01.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-light-02.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-light-03.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-medium-01.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-medium-02.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-medium-03.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-hard-01.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-hard-02.ogg` — procedural (WDE T7b)
  - `sfx/character/torso-hard-03.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-light-01.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-light-02.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-light-03.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-medium-01.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-medium-02.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-medium-03.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-hard-01.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-hard-02.ogg` — procedural (WDE T7b)
  - `sfx/character/arm-hard-03.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-light-01.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-light-02.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-light-03.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-medium-01.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-medium-02.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-medium-03.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-hard-01.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-hard-02.ogg` — procedural (WDE T7b)
  - `sfx/character/leg-hard-03.ogg` — procedural (WDE T7b)
  - `sfx/character/fall-01.ogg` — procedural (WDE T7b)
  - `sfx/character/fall-02.ogg` — procedural (WDE T7b)
  - `sfx/character/fall-03.ogg` — procedural (WDE T7b)
  - `sfx/character/recovery-01.ogg` — procedural (WDE T7b)
  - `sfx/character/recovery-02.ogg` — procedural (WDE T7b)
  - `sfx/character/recovery-03.ogg` — procedural (WDE T7b)

## Efeitos existentes do projeto

- `sfx/events/guest-laugh.ogg` — derivado do asset existente
  `assets/date/effects/guest-laugh.mp3` (risada do convidado), convertido para
  OGG Vorbis mono 48 kHz para tocar pelo panner HRTF.
