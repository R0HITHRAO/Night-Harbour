# Echo Raid

Step 1 is an exploration prototype built with Three.js. The island, materials, avatar, rain, map and interface are generated in code. Three.js is included locally with its MIT license. No sign-in, payment or personal data is required.

## Rendering

- Detailed buildings, lighthouse gallery, vegetation and articulated character.
- Procedural albedo, normal and roughness maps with physically based materials.
- Planar water reflections with animated ripples.
- Emissive bloom, depth-aware height fog and lighthouse scattering.
- Rain, color grading and a roughly 16-minute day–night cycle starting at night.
- Adaptive resolution and reduced reflection updates on touch devices.

The reflection is refreshed periodically for performance. Phone frame rates depend on the device and browser and have not been measured on physical phones.

## Run

With Node.js installed, run `node server.cjs` in this directory and open http://127.0.0.1:4180.

The static files can also be served by any static web host. Keep the `vendor` directory alongside the game files.

## Controls

- Desktop — WASD or arrow keys to move, mouse to look, Space to jump, Shift to sprint, Escape to pause.
- Touch — left joystick to move, drag the scene to look, and tap Jump. Use the pause button to pause.

The mission goal stays visible. Generators, enemies, combat, loops, and win/loss logic are planned for later steps.

## Build sequence

1. Island, movement, camera and controls — current build.
2. Shooting and zombies.
3. Echo squad and generators.
4. Robot zombies.
5. HUD polish, sound and end screens.
