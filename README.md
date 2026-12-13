# Starter Kit Racing (`Racing-Game`)

A 3D browser-based racing game built with **Three.js**, **crashcat** physics, **Web Audio** engine synthesis, **3 AI opponents**, and an interactive **3D Track Editor** (`editor.html`).

## Features

- **Complete 3-Lap Race Loop:** 3-2-1-GO start countdown, live race standings (`POS 1/4`), lap counter, finish summary modal, and track-aware minimap showing road geometry and all racers.
- **Custom Track Editor & Persistence:** Tracks saved in `editor.html` appear directly in the Track Select menu (`#menu-maps`) with play/delete controls and shareable `?map=` URLs with malformed-payload fallback.
- **Persistent Garage & Audio Settings:** Selected vehicle, engine swap (`i4`, `i6`, `V8`, `V10`, `V12`, `EV`), AI difficulty (`easy`–`extreme`), mute toggle, and master volume persist in `localStorage`.
- **Hardened Security & UX:** Strict CSP without `'unsafe-inline'` scripts, loading progress & retry UI, `Escape` pause/back navigation, and unified keyboard/gamepad/touch controls.

## Controls

| Key / Input | Action |
| --- | --- |
| `W / A / S / D` or Arrow Keys | Drive & steer |
| `E` / `Q` | Manual shift up / down |
| `T` | Toggle `AUTO` / `MANUAL` transmission |
| `M` | Cycle drive mode (`ECO`, `SPORT`, `SPORT_PLUS`) |
| `C` | Cycle vehicle model |
| `Escape` | Pause race / go back in menus |

## Running Locally

Because the game uses ES modules and fetches `.glb`/`.ogg` assets, serve it over HTTP:

```bash
npm run dev
# Open http://localhost:3000 (or http://localhost:3000/editor.html)
```

## Verification & Testing

```bash
npm run lint
npm test
npm run e2e
```

## Documentation & License

- Architecture overview: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- License: [MIT](LICENSE)
