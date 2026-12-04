# Arquivos-fonte de arte

Fontes editáveis (Blender) e referências feitas pelo time. O jogo não carrega
nada daqui direto: os scripts em `tools/` convertem para `public/assets/`.

| Pasta | Conteúdo | Autora | Vira no jogo |
|---|---|---|---|
| `characters/` | `cowgirl.blend`, `roxo.blend`, `topete.blend`: personagens riggados com animação de andar | Isadora Gatto | `public/assets/bedroom/Characters/{Cowgirl,Roxo,Topete}.glb` via `tools/build-new-characters.py` |
| `scenarios/` | `parque.blend` (piquenique no parque), `restaurante.blend` (Cantina da Nonna) | Isadora Gatto | cenários dos encontros (parque = Caio, cantina = Bia) |
| `npc-references/almoco/` | conceitos de NPCs do restaurante (garçom, garçonete, famílias, crianças) | Isadora Gatto | referência para modelar NPCs |
| `npc-references/bar/` | conceitos de NPCs do bar | Isadora Gatto | referência |
| `npc-references/japones/` | conceitos de NPCs do japonês (Kenji, Yuki, clientes) | Isadora Gatto | referência |
| `npc-references/parque/` | conceitos de NPCs do parque (crianças, cães, gato) | Isadora Gatto | referência |

Origem: branch `docs/logsisa`, pasta `imagens/Nova pasta/` (nomes
normalizados: sem espaços, acentos ou IDs aleatórios; números indicam a ordem).

Para adicionar algo novo: coloque o `.blend` na pasta certa com nome em
minúsculas-com-hífen e avise no PR qual cena/personagem ele substitui.
