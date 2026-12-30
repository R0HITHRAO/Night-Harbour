# Echo Raid — Night Harbour

A browser-based first-person coastal open-world game built with plain JavaScript and WebGL. No build step or external assets are required.

## Coastal region

Explore Freight Harbour, Mariner Town, West Shipworks, East Quay, Highland Station and Outer Light. Roads and causeways connect the districts. Hills, woodland, industrial landmarks and a lighthouse fill out the region.

Press `M` to open the world map. Press `1` through `6` to select a district waypoint or `0` to clear it. The map pauses exploration while open. Progress is saved in the browser when local storage is available. Choose **Continue exploration** on the title screen to resume.

## Run locally

Open `index.html` in a desktop browser with WebGL and hardware acceleration enabled.

Alternatively, serve the directory with any static HTTP server. If Python is installed, run `python -m http.server 8000` from this directory and open http://localhost:8000.

## Controls

| Input | Action |
| --- | --- |
| WASD | Move |
| Shift | Sprint |
| Mouse | Look |
| Click | Stun |
| E | Interact with the core or boat |
| M | World map |
| R | Restart |
| Esc | Release the mouse and pause |

Recover the core at the vault, then continue to the extraction boat and press E to board.

## Graphics

Adaptive quality is the default. It adjusts render resolution when frame rate falls or recovers. High uses a fixed resolution scale and a 1024-pixel shadow map. Ultra uses a higher resolution scale and a 2048-pixel shadow map. The frame-rate readout appears beside the session status. Actual performance depends on the browser, GPU and display.

The renderer includes procedural PBR albedo, roughness, normal and metallic maps, planar deck reflections, emissive bloom, height-based volumetric scattering, color grading and layered rain. It uses spatial culling, distance-based geometry reduction, static shadow maps and interpolated fixed-step movement. Reflections update less frequently in adaptive and high modes. The game is designed for desktop mouse and keyboard.

## Day and night

One in-game day lasts eight real minutes during exploration. The sun, moon, sky, fog, lighting and shadows change with the clock. The clock pauses while the game or world map is paused. Use **Time of day** below the viewport to jump to dawn, noon, dusk or midnight. The cycle continues from the selected time.
