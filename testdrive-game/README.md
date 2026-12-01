# Canyon Run

A retro, cockpit-view canyon driving game built with Three.js and served by Express.

```bash
npm install
npm start        # http://localhost:3000  (PORT env var to change)
npm test
```

Pick a car and a route on the title screen.

- **Canyon** - drive up the canyon to the gas station checkpoint. Pass slow traffic, dodge
  oncoming cars, stay off the rocks and the drop-off, and watch the radar detector: pass a
  parked cruiser above 100 km/h (the limit is 90) and it will come after you.
- **Open Road: Flatlands / Mountains** - a huge world generated fresh every game: highways, farm
  roads and towns in the flatlands, twisting passes with guard rails in the mountains. Drive to
  the gas station under the green beacon (the LCD arrow points the way, N opens the map). Obey
  the posted limits (110 / 90 / 70 km/h) and the stop signs: speed traps hide beside the road and
  some junctions are watched. Traffic follows the roads, stops at stop signs and overtakes on highways.

Police cruisers top out at 140 km/h, so a fast car on an open road can outrun them (they give up
700 m back). If they catch you they ram your back bumper - you lose speed and get knocked off
line - and the third hit forces you to a stop. Slow down for them yourself and you just get the ticket.

**Weather** - rain storms form ahead of you and drift on the wind: you see the dark cloud and grey rain
curtain on the horizon, the sky darkens as you close in, then you drive into the downpour - rain streaks past,
drops bead and run on the windscreen, lightning flashes and thunder rolls. The wet road has about a fifth less
cornering grip. R cycles PASSING STORMS / NON-STOP RAIN / CLEAR SKIES; V cycles the wipers AUTO (rain sensor) /
OFF / INTERMITTENT / SLOW / FAST. Code: `weather.js` (storms, rain, sky, lightning), `glass.js` (windscreen drops and wipers).

Controls: arrows/WASD drive (hold brake when stopped to reverse), E/Shift shift up, Q/Ctrl shift down,
T toggle automatic, N map (open road), P pause, Esc main menu, M mute, G toggle HD / retro pixel mode, R weather, V wipers,
Enter start/continue. Up/down on the title screen picks the route.

Code: `public/js/physics.js` (engine and gearbox), `track.js` (procedural road),
`world.js` (Three.js scenery and car models), `dashboard.js` (2D cockpit overlay),
`audio.js` (WebAudio synth), `main.js` (game loop, canyon traffic and police).
Open road: `roads.js` (seeded terrain and road network, height queries; pure JS), `terrain.js` +
`terrainworker.js` (terrain chunk meshes, built in a Web Worker), `openworld.js` (streaming Three.js
view: roads, signs, towns, trees) and `openroad.js` (driving, traffic, police, navigation).
New cars go in the `CARS` array in `physics.js` (handling, gearing, cockpit theme) plus a model builder in `world.js` registered in `MODELS` in `main.js`.
