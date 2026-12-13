# CLAUDE.md — Racing-Game Project Guide

## Project Structure

- `index.html` — Main 3D game entry point (strict CSP without `'unsafe-inline'` scripts, loading overlay, race HUD, countdown, settings, minimap).
- `editor.html` — Interactive 3D grid track editor saving to `racing_custom_tracks_v1` and `racing-editor-cells`.
- `js/main.js` — Core loop, race state machine, menus, minimap, and settings wiring.
- `js/Storage.js` — Custom track persistence, track validation, and player settings storage.
- `js/Track.js` — Track builder, cell codec, bounds, and `computeTrackPath`.
- `js/Vehicle.js` — Drivetrain, gearbox, RPM, unified touch/keyboard physics, and respawn logic.
- `js/AIController.js` — PID path follower with `MAX_SPEED` lookahead and car avoidance.
- `js/Audio.js` — Web Audio engine profiles (`i4`–`EV`), mute/volume controls, and skid/impact SFX.
- `js/Controls.js` — Keyboard, gamepad, and touch input handler.
- `js/Camera.js`, `js/Particles.js`, `js/DriftMarks.js`, `js/LapTimer.js`, `js/Physics.js`, `js/Loader.js`.
- `tests/racing.test.mjs` & `test.js` — Automated unit and static-server smoke tests.

## Commands

```bash
npm run dev   # Serve locally on http://localhost:3000
npm run lint  # Syntax check all ES modules
npm test      # Run unit tests
npm run e2e   # Run HTTP asset smoke test
```
