# Disgust face + dog-poop sequence (caio / Roxo, park picnic)

Fixes VISUAL-QA §3 (single line, disgust read as anger) and §4 (disgust face, pain-onset "jazz hands").
Every frame is from the live build at the player's eye, 1.38 m from Roxo's head (player FOV 80; the face crops are a nearest-neighbour 2× of that view, not a zoom).
To reproduce, run `tools/hit-qa/disgust-sequence-live.mjs`; its header lists the commands. `capture.json` holds the state behind each frame (caption, step, clip, face layers, face params, head turn).

| File | What it shows | Verdict |
|---|---|---|
| `face-angry-vs-disgust.png` | Anger (left) next to disgust (right). Anger: symmetric V brows and an even mouth. Disgust: the moustache lifts and bunches on one side (sneer), eyes squint, one brow drops and the other lifts, the mouth narrows and shifts | Distinct |
| `face-sheet.png` | Neutral, angry, disgust and pain | Four separate reads |
| `sequence-face-sheet.png` | Sequence at 0.07 / 0.5 / 1.2 s: startle (brows up, open mouth). From 2.0 s to 11.3 s: the disgust face is held at full weight with the head turned about 37° away | OK |
| `sequence-sheet.png` | The whole sequence from impact to exit (14 frames, 0.05–16.5 s) | OK |
| `pain-onset-sheet.png` | Pain onset at 33, 100, 183, 267, 400 and 800 ms. The elbows fold first and the hands come up close to the body. The straight-arm sideways fling is gone | Improved |

Sequence timing (director clock, `content/shared/date-reactions.json` → `impact_poop.sequences.caio`):

| Time (s) | Line | Gesture |
|---|---|---|
| 0 | "Ai! Que isso?!" | startle (`React`) |
| 1.65 | "Isso é cocô?! Você jogou cocô de cachorro em mim, seu troglodita?!" | disgust hold starts |
| 6.2 | "Que fedor! Tá na minha jaqueta inteira. Que encontro nojento." | disgust hold |
| 11.05 | "Chega. Eu vou embora." | disgust hold |
| 12.25 | He stands and leaves; the date ends in `disaster` | — |

Clips are from ElevenLabs (caio voice, `tools/generate-date-speech.mjs`). Each is mono, 44.1 kHz, about 128 kbps, loudness-normalised (EBU R128) to −20.1 / −20.4 / −20.8 LUFS. The last line reuses the existing clip.

Known, owned elsewhere:
- In this run the throw lands on `legL`. The head sensor height belongs to the hit-sensor worker.
- The stand-up still floats. That is the `Stand_Up_From_Floor` clip.
- The pain end pose has the elbows at shoulder height. That is the `Seated_Pain_Head` clip.
- `Seated_Disgust` hands stay stiff. That is the new clip being authored.
- `Stand_Disgust_Leave` is not used yet: posture stays `seated` until departure.
