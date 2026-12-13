# Architecture — Starter Kit Racing (`Racing-Game`)

## Overview

A browser-based 3D racing game built with Three.js (`0.184.0`), `crashcat` rigid-body physics, procedural Web Audio engine synthesis, 3 AI opponents, and a grid-based track editor (`editor.html`).

## Modules (`js/`)

- `js/main.js` — Scene setup, GLB model loader with progress/retry overlay, race state machine (`MENU`, `COUNTDOWN`, `PLAYING`, `FINISHED`), live standings, minimap renderer, and menu bindings.
- `js/Storage.js` — Unified `localStorage` persistence for custom tracks (`racing_custom_tracks_v1` + `racing-editor-cells`), track validation (`validateTrackCells`), and player preferences (`racing_player_settings_v1`).
- `js/Track.js` — Grid track builder, base64url cell codec (`encodeCells` / `decodeCells`), bounding-box calculator, and loop-safe `CatmullRomCurve3` path generator (`computeTrackPath`).
- `js/Vehicle.js` — Unified drivetrain/gearbox/RPM/mileage physics for keyboard, gamepad, and touch controls, `dt`-scaled wheel rotation, and track-aware out-of-bounds respawns.
- `js/AIController.js` — Allocation-free PID steering controller normalized against `MAX_SPEED` with corner lookahead, unstuck reverse recovery, and car-to-car avoidance.
- `js/Audio.js` — Multi-engine Web Audio synthesizer (`i4`, `i6`, `V8`, `V10`, `V12`, `EV`) with mute, master volume, pause silencing, and load error handling.
- `js/Controls.js` — Keyboard, Gamepad, and `PointerEvent`/`maxTouchPoints` touch joystick input manager.
- `js/Camera.js`, `js/Particles.js`, `js/DriftMarks.js`, `js/LapTimer.js`, `js/Physics.js`, `js/Loader.js` — Supporting camera, visual effects, timing, physics colliders, and GLTF loader modules.
