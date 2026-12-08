# Arquivos-fonte de arte

Fontes editáveis (Blender) e referências feitas pelo time. O jogo não carrega
nada daqui direto: os scripts em `tools/` convertem para `public/assets/`.

| Pasta | Conteúdo | Autora | Vira no jogo |
|---|---|---|---|
| `characters/` | `cowgirl.blend`, `roxo.blend`, `topete.blend`: personagens riggados com animação de andar | Isadora Gatto | `public/assets/bedroom/Characters/{Cowgirl,Roxo,Topete}.glb` via `tools/build-new-characters.py` |
| `scenarios/` | `parque.blend` (piquenique no parque), `restaurante.blend` (Cantina da Nonna), `bar-de-rua.blend` + `texturas_bar/` (Boteco da Esquina) | Isadora Gatto | cenários dos encontros (parque = Caio, cantina = Bia, boteco = Luiza via `tools/build-boteco-scene.py`) |
| `characters/` | `paty-suavizada.blend` | Isadora Gatto | a date Bia (`Bia.glb`) via `tools/build-paty-date.py` |
| `characters/` | `japones-01-kenji-garcom`, `japones-02-yuki-garconete`, `almoco-01-tiago-garcom`, `almoco-02-bia-garconete`, `bar-01-cliente`, `bar-02-cliente-loira`, `parque-01-garota-ruiva`, `parque-02-rapaz-bone` (`.blend`) | Isadora Gatto | NPCs dos salões (`Kenji, Yuki, Tiago, BiaWaitress, BarGuest, BarBlond, ParkRedhead, ParkCap.glb`) via `tools/build-venue-npc.py` |
| `npc-references/almoco/` | conceitos de NPCs do restaurante (garçom, garçonete, famílias, crianças) | Isadora Gatto | referência para modelar NPCs |
| `npc-references/bar/` | conceitos de NPCs do bar | Isadora Gatto | referência |
| `npc-references/japones/` | conceitos de NPCs do japonês (Kenji, Yuki, clientes) | Isadora Gatto | referência |
| `npc-references/parque/` | conceitos de NPCs do parque (crianças, cães, gato) | Isadora Gatto | referência |

Origem: branch `docs/logsisa`, pasta `imagens/Nova pasta/` (nomes
normalizados: sem espaços, acentos ou IDs aleatórios; números indicam a ordem).

Para adicionar algo novo: coloque o `.blend` na pasta certa com nome em
minúsculas-com-hífen e avise no PR qual cena/personagem ele substitui.

O sushi vem de `assets/cenarios/japones.blend` e o dálmata de
`assets/cachorro-parque-npc.blend`. Inventário completo da troca em
`docs/interaction-framework/ASSET_SWAP.md`.
