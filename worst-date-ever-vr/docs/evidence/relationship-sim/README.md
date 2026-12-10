# Relationship scoring verification

All conversations began at 42 interest, 24 awkwardness, 58 patience, and 65 safety. The simulation sends PCM over the normal voice WebSocket and feeds each validated reply into the date director. Ambient events are disabled for these conversations. The outcome is the director's actual result if the NPC ends the date early. Otherwise it is the outcome the final relationship values would produce when the date ends.

- [mock.json](mock.json) contains deterministic player assessments for every scripted turn. The rude scenarios deliberately use warm NPC replies. The romantic scenarios supply positive mock assessments for the original compliment, the identical repeat, and the near-duplicate repeat.
- [live.json](live.json) contains the run with the configured ElevenLabs and Gemini speech-to-text path and Gemini dialogue. The inputs are synthesized Brazilian Portuguese audio. The transcripts show what the scoring prompt actually received.
- [live-gemini-stt.json](live-gemini-stt.json) contains the first pass with Gemini-only transcription, before the neutral prompt examples were added. Several dates stopped after HTTP 429 transcription errors. These rows preserve partial results.
- [headless-bars.json](headless-bars.json) records the mounted sushi scene in headless Chromium. All four fill widths in the actual canvas texture matched the authoritative session values to within one pixel on the initial frame and after three dialogue choices. The fill track was 470 pixels wide.

Run the deterministic simulation from the game directory.

```sh
node tools/relationship-sim.mjs
node --test tests/relationship-sim.test.mjs
```

Run the live mode against an independently configured voice server. It requires eSpeak NG and FFmpeg on the same machine as the simulation script.

```sh
node tools/relationship-sim.mjs --live http://127.0.0.1:8797 results.json
```
