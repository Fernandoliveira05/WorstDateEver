# Worst Date Ever VR — Prototype

The A-Frame edition runs in a browser. The Unity edition lives in [unity/](unity/) as a separate project. The browser assets come from the furnished Unity bedroom and its surrounding neighborhood.

## Run the browser edition

```sh
npm install --allow-git=all
npm run dev
npm test
npm run build
```

Vite serves the development edition at `http://localhost:5173`. For Quest Browser, serve the generated `dist/` over HTTPS and select **Enter VR**. The browser needs WebXR and hand tracking or compatible controllers. Hand tracking is requested as an optional feature, so the same build works with controllers, with bare hands, or if tracking is briefly lost. The bedroom dating app’s microphone uses the browser’s Portuguese speech recognition when available, with question buttons as a fallback.

### Bare-hand bedroom movement

Point an index finger at the floor until the target ring appears, then pinch. While pinching, the blue arc and floor ring follow the aimed spot; release the pinch to step there. The landing spot is rejected when it is outside the bedroom/corridor, more than 2.8 m away, or blocked by furniture, so the preview disappears instead of moving the player through geometry. Pinching an object, the phone, or the menu still performs that interaction instead of teleporting.

With hand tracking active, the first-person hand is the standard articulated WebXR hand mesh: one bone per tracked joint and separate finger geometry, copied directly from the joint transforms. Controllers still use the avatar’s hand. The full-body avatar hands continue to pose as well, and a held prop still conforms the fingertips. Hand actions use separate enter/exit thresholds in [`src/hand-actions.mjs`](src/hand-actions.mjs):

| Action | Enter threshold |
| --- | --- |
| Pinch | thumb/index tips within 92% of their combined radii |
| Point | index curl ≤ 0.30, other fingers average ≥ 0.48 |
| Open palm | all five finger curls ≤ 0.24 |
| Fist | four fingers ≥ 0.60 and thumb ≥ 0.42 |
| Grab | at least three fingers ≥ 0.52 and thumb ≥ 0.38 |

Curl is normalized per finger from the actual joint bend (0 straight, 1 fully curled), with a wider exit threshold so a gesture does not flicker. A deliberate grab pose is an alternate grab path; a point or pinch is required before the floor teleport ring appears.

| Action | Desktop | Headset |
| --- | --- | --- |
| Look and move | Drag and use WASD | Look around and use the left thumbstick with controllers. With bare hands, pinch while pointing at the floor and release on the blue landing ring |
| Pick up or throw | Hold and release right click | Pinch or use the controller grip |
| Tap or swipe the phone | Left click or drag | Touch with the index finger or use the trigger and ray |
| Read the phone at close range | **Ler celular** or Q | Pick up the phone |
| Change the window time | **Mudar horário** or N | **Janela** on the iClona home screen |
| Find a misplaced phone | R | Phone automatically returns after falling outside the room |

The iClona launcher opens **Deu Ruim**. Matching, the time skip, outfit selection, and the ending use browser-local saves. The original game’s dialogue, props, and scenery are in Portuguese.

When you finish preparing, **Partir** opens the first date. The [relatório de testes de interação](../docs/testes-de-interacao.md) records the checks for grabbing, releasing and colliding with objects. See the [First Date preview guide](specs/002-vr-first-date/implementation.md) for the voice service.

During the date, free pt-BR voice conversation is the primary interaction. The server keeps a bounded summary of facts, topics and contradictions, and the character can initiate a short conversational move after a natural pause. Authored choices remain available for concrete world actions and as an offline microphone fallback. The Event Director checks rare, contextual opportunities after the opening conversation; it validates persona, venue, elapsed time, cooldown, prior events and relationship state before starting any implemented scene event. Manual acceptance coverage is in [testes de conversa livre e eventos](../docs/testes-conversa-livre-eventos.md).

### Local voice setup

```sh
cp .env.example .env
# Edit .env and replace GEMINI_API_KEY with the key from Google AI Studio.
npm run date:voice
```

Keep that terminal open, then run `npm run dev` in a second terminal. Vite proxies `/v1` and its WebSocket upgrade to the date service on port `8787`. Check `http://localhost:5173/health`: `{"ok":true}` means the provider is configured. The first press of **Falar livremente** records consent; press it again to start and once more to send. The key must stay server-side and must never use a `VITE_` prefix.

### Docker Compose (game + voice + ngrok)

Start the production build and the date voice service locally without a tunnel.

```sh
docker compose up -d --build
docker compose ps
```

If port 5173 is busy, set `GAME_PORT=5174` in `.env` and use the fixed URL `http://localhost:4188`. Include the URL in `DATE_ALLOWED_ORIGINS` if you override the defaults.

For the optional public Quest tunnel, set `NGROK_AUTHTOKEN` and `NGROK_DOMAIN` in `.env` and run `docker compose --profile tunnel up -d --build`. The dashboard and public URL below apply only to this profile.

| URL | What |
| --- | --- |
| `http://localhost:5173` | Game (Vite preview of `dist/`) |
| `http://localhost:4188` | Same game, kept for existing bookmarks/cloudflared |
| `http://localhost:8787/health` | Voice service directly |
| `http://localhost:4040` | ngrok dashboard |
| `https://<NGROK_DOMAIN>` | Public HTTPS URL for Quest Browser |

`/v1` and `/health` are proxied from the game container to the `voice` service. Stop the stack with `docker compose down`; rebuild after source changes with `docker compose up -d --build`.

## Browser scene assets

- `public/assets/bedroom/scene.glb.gz` and `scene.json` contain the exported models, materials, colliders, and motion paths. Artwork and character models are included locally beside them.
- `src/` contains the A-Frame entry point, WebXR inputs, Cannon physics, handset UI, scenery shaders, and avatar. The Unity light pools are baked into the scene; live shadows are rendered by Three.js.
- `tools/ExportWebBedroom.cs` is a Unity Pipeline script outside the Unity project. It can regenerate the browser assets from the saved desktop bedroom in Edit Mode. It leaves the saved Unity scenes and source assets intact.
- Model and texture credits are in [public/assets/bedroom](public/assets/bedroom). Feature specs are in [specs](specs/).

Desktop Chromium is used for automated smoke tests. The physical Quest 3 is needed to verify hand input, microphone support, and frame rate in the headset.
