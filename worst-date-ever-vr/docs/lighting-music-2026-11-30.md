# Lighting and soundtrack pass — 2026-11-30

## What was added

### WebXR soundtrack (procedural, no external files)
`src/date/venue-music.js` adds four deterministic venue songs and room-tone beds:

| Venue | Tempo | Harmony / melody | Room tone |
| --- | ---: | --- | --- |
| Picnic | 104 BPM | major pentatonic plucks, soft bass | filtered park wind and chirps |
| Sushi | 72 BPM | minor pentatonic koto-like plucks | low room tone with occasional clinks |
| Bistro | 92 BPM | seventh-chord jazz vamp, brushed percussion | restaurant murmur |
| Bar | 120 BPM | minor dance vamp, kick/brush pulse | bar crowd and bottle clatter |

- Music starts on the first date tick, fades in over ~1.1 s, and stops on venue
  disposal.
- It automatically ducks under dialogue and voice recording.
- No copyrighted audio is bundled; the loop is synthesised in Web Audio.
- `start()` can resume a suspended AudioContext from the first pointer gesture.

### Unity soundtrack
`FirstDateMusic.cs` generates a short looped clip for each venue (`sushi`,
`bistro`, `bar`, otherwise picnic) with venue-specific tempo, scale, chords and
noise pulse. It is non-spatial, low volume, and destroyed with the date scene.

### Lighting
- Picnic: warm daylight kept; hemisphere/key balance retained.
- Sushi: lower flat ambient, warm pendant pools, cool shoji fill from the back
  wall and two table pools.
- Bistro: lower ambient, three pendant pools, cool window fill and warm table
  lamps.
- Bar: much lower ambient/key, reduced neon intensity, warm shelf light and a
  shadowed spotlight pool over the date table.
- The candy-lighting modulation now starts from the venue's base key intensity
  instead of forcing every venue to 2.1.
- WebXR shadow radius is softened.

## Evidence
- [Bistro lighting](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/bistro-lighting-2026-11-30.png)
- [Bar lighting](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/bar-lighting-2026-11-30.png)

## Verification
- `npm test`: 142/142 pass.
- `npm run build`: success.
- Unity Linux build: success.
- Headless Chromium: both bistro and bar reported the music state
  `running: true, context: running` with no console errors.

## Limitations
- The songs are intentionally simple procedural loops, not licensed/composed
  tracks. They are a soundtrack baseline, not a final score.
- No Quest 3 or controller audio test was run.
- Unity and WebXR share the musical identity (tempo/scale/mood) but not the same
  audio implementation.
- The date still waits behind its gesture/voice gate in headless screenshots.
