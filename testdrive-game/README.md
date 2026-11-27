# Canyon Run

A retro, cockpit-view canyon driving game built with Three.js and served by Express.

```bash
npm install
npm start        # http://localhost:3000  (PORT env var to change)
npm test
```

Pick a car on the title screen (the forgiving RS Coupe or the brutal, tail-happy TT Berlinetta) and drive it up the canyon to the gas station checkpoint. Pass slow traffic, dodge
oncoming cars, stay off the rocks and the drop-off, and watch the radar detector: pass a
parked cruiser above 100 km/h (the limit is 90) and it will chase you down for a speeding ticket.

Controls: arrows/WASD drive, E/Shift shift up, Q/Ctrl shift down, T toggle automatic,
P pause, Esc main menu, M mute, G toggle HD / retro pixel mode, Enter start/continue.

Code: `public/js/physics.js` (engine and gearbox), `track.js` (procedural road),
`world.js` (Three.js scenery and car models), `dashboard.js` (2D cockpit overlay),
`audio.js` (WebAudio synth), `main.js` (game loop, traffic, police).
New cars go in the `CARS` array in `physics.js` (handling, gearing, cockpit theme) plus a model builder in `world.js` registered in `MODELS` in `main.js`.
