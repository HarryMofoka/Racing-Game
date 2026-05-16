# Starter Kit Racing - Advanced Edition

An advanced, feature-rich racing simulation built on top of the original WebGL starter kit, featuring procedural audio, intelligent AI opponents, and a modernized user interface.

## Acknowledgements & Assets
- **Original Repository:** [mrdoob/Starter-Kit-Racing](https://github.com/mrdoob/Starter-Kit-Racing). Huge thanks to mrdoob for the incredible foundation and physics implementation.
- **3D Assets:** The beautiful low-poly cars and trucks were sourced from the Racing Kit by [Kenney](https://kenney.nl/).
- **Engine/Libraries:** Built using [Three.js](https://threejs.org/) and `crashcat`.

---

## What We Added

### 1. Complete UI Overhaul
- **Glassmorphic Menus:** Replaced the basic dropdowns with a stunning, full-screen UI overlay that heavily blurs the live 3D game rendering in the background.
- **Interactive Garage:** Users can now seamlessly cycle through different vehicles while the camera smoothly orbits the selected car in the background.
- **Clean Racing HUD:** All menus hide entirely during the race for an unobstructed view of the track. A BeamNG-inspired digital dashboard tracks Speed, RPM, Gear, Drive Mode, and Mileage.
- **Responsive Controls:** Centered pause buttons, responsive toggles, and gamepad integration.

### 2. Advanced Procedural Audio
- Created a fully dynamic engine sound synthesizer.
- Engine pitch, volume, and low-pass filters scale organically in real-time based on the vehicle's RPM, speed, and active gear.
- Added selectable **Engine Swaps** (Inline-4, Inline-6, V8, V10, V12, EV), each with completely unique audio profiles, harmonic signatures, and corresponding physical torque multipliers.

### 3. Intelligent AI Opponents
- **Dynamic Pathfinding:** The track grid is now automatically parsed and converted into a continuous `CatmullRomCurve3` racing line, allowing bots to navigate any track layout seamlessly.
- **PID-Controlled Bots:** Bots use proportional-integral-derivative logic to look ahead and smoothly steer through corners, braking automatically for sharp hairpins.
- **Auto-Recovery:** If a bot gets bumped off course or pinned against a wall, it will detect the lack of movement, shift into reverse, and execute a 3-point turn to get back in the race.
- **Adjustable Difficulty:** Users can select between Easy, Medium, Hard, and Extreme AI, which alters their throttle aggression and steering precision.

---

## Future Plans

- **Dynamic Overtaking:** Implement raycast-based collision avoidance so AI bots can recognize the player (and each other) and dynamically swerve to overtake instead of sticking strictly to the optimal racing line.
- **Persistent Progression:** Integrate `localStorage` to save your selected car, engine, difficulty preferences, and fastest lap times between sessions.
- **Transmission Polish:** Add distinctive mechanical clunks/sounds during gear shifts, and implement a fully manual clutch system for hardcore players.
- **Multiplayer/Ghost Laps:** Record user inputs to allow players to race against their own ghost laps, or eventually implement WebRTC for real-time multiplayer.
