# tools/audio — banco de sons gravados

Este diretório documenta e verifica a biblioteca de efeitos sonoros gravados usada
pelo jogo. Os arquivos finais ficam em `public/assets/audio/sfx/`; o catálogo de
bancos e créditos fica em `content/shared/audio-design.json` (seção `samples`) e
em `public/assets/audio/ATTRIBUTION.md`.

## Comandos

```bash
# valida arquivos, bancos, licenças e créditos (rápido, sem ffmpeg)
node tools/audio/verify-samples.mjs

# além do acima, roda ffprobe em cada arquivo
node tools/audio/verify-samples.mjs --measure

# testes de cobertura/seleção
node --test tests/audio-samples.test.mjs
```

O relatório de loudness/emenda de loops fica em `sample-report.json`, gerado a
partir de `ffmpeg`/`ffprobe` durante a produção dos arquivos. `SOUND_LIBRARY.md`
(docs/interaction-framework) apresenta a tabela legível.

## Fontes e licenças

Quase todas as amostras são **CC0 / domínio público** (sem obrigação de
atribuição; os créditos são mantidos por transparência). A exceção é o leito
`ambience/bar-clinks-01.ogg`, gravado por lottebelice e licenciado em **CC BY
3.0**, com atribuição no `ATTRIBUTION.md`:

| Fonte | Pacote / licença | Uso |
| --- | --- | --- |
| Kenney | [Impact Sounds](https://kenney.nl/assets/impact-sounds) — CC0 1.0 | impactos de cerâmica, vidro, madeira, metal, ladrilho; passos |
| Kenney | [RPG Audio](https://kenney.nl/assets/rpg-audio) — CC0 1.0 | fechamento de porta |
| Freesound | sons individuais CC0 1.0 (autor e URL por arquivo no ATTRIBUTION) | plástico, papel, tecido, quebras, loops, mecanismos, líquidos, ambiência, horror, UI |
| Wikimedia Commons | gravações CC0, domínio público ou CC BY 3.0 (autor e URL por arquivo no ATTRIBUTION) | leitos de salão: multidão, murmúrio, louça e vidro |

Não foram usados packs sem licença clara. O script não baixa bundles grandes:
apenas os arquivos necessários foram extraídos/baixados.

## Pipeline de produção

Para cada arquivo:

1. decodificar a fonte para PCM mono 48 kHz (`ffmpeg -f f32le`);
2. escolher a janela com maior RMS (one-shot: início do transiente + pré-roll;
   loop: janela estável de 2–32 s conforme a classe);
3. normalizar one-shots por RMS (alvo por classe) com teto de pico e `alimiter`;
4. normalizar loops com `loudnorm` EBU R128;
5. fazer a emenda de loop por crossfade head/tail (a saída tem
   `comprimento - fade` e o fim flui no início);
6. codificar `libvorbis` mono 48 kHz, 64 kbps;
7. medir LUFS/RMS/pico e a diferença de RMS na emenda.

Alvos usados: impactos −20 dBFS RMS (transientes curtos), quebras −17 dBFS RMS,
mecanismos −22 dBFS RMS, líquidos −21 dBFS RMS, loops de raspagem/rolagem
−21 LUFS, ambiência −28 LUFS, stingers/jumpscares −17 dBFS RMS, drones −25 LUFS.
Transientes muito curtos não têm LUFS integrado confiável (o medidor EBU aplica
gate); nesses casos o relatório usa RMS.

## Como adicionar um som

1. Adicione o arquivo OGG em `public/assets/audio/sfx/<categoria>/`.
2. Registre-o em `samples.files` (fonte, autor, licença, URL, duração, loudness,
   `loop`) e em `samples.banks` no banco correto.
3. Acrescente o caminho `sfx/<categoria>/...` em `public/assets/audio/ATTRIBUTION.md`.
4. Rode `node tools/audio/verify-samples.mjs` e os testes de áudio.

Nunca use `git add -A`; adicione apenas os arquivos do áudio.
