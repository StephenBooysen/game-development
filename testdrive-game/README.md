# Canyon Run

A retro, cockpit-view canyon driving game built with Three.js and served by Express.

```bash
npm install
npm start        # http://localhost:3000  (PORT env var to change)
npm test
```

Drive the RS Coupe up the canyon to the gas station checkpoint. Pass slow traffic, dodge
oncoming cars, stay off the rocks and the drop-off, and watch the radar detector: pass a
parked cruiser above 62 mph and it will chase you down for a speeding ticket.

Controls: arrows/WASD drive, E/Shift shift up, Q/Ctrl shift down, T toggle automatic,
P pause, M mute, Enter start/continue.

Code: `public/js/physics.js` (engine and gearbox), `track.js` (procedural road),
`world.js` (Three.js scenery and car models), `dashboard.js` (2D cockpit overlay),
`audio.js` (WebAudio synth), `main.js` (game loop, traffic, police).
New cars can be added to the `CARS` array in `physics.js`.
