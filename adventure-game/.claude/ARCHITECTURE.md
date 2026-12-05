# Scenewright: Architecture

## 1. System overview

```
┌──────────────────────────── Browser ─────────────────────────────┐
│                                                                  │
│  /designer/:id  Designer (vanilla ES modules)                    │
│    app.js ─ store.js (undo/redo) ─ forms.js (schema-driven UI)   │
│    scene-editor.js (canvas tools) ─ editors.js (items, dialogue) │
│            │                    ▲                                │
│            │ PUT game.json      │ shared/render.js (WYSIWYG)     │
│            ▼                    │                                │
│  /play/:id  Runtime                                              │
│    runtime.js (DOM, canvas, input, UI host)                      │
│      └── core.js (DOM-free interpreter) ── parser.js             │
│      └── pathfind.js ── audio.js ── shared/render.js             │
│                                                                  │
│  shared/: schema.js · validate.js · walk.js · geometry.js ·      │
│           render.js (imported by the browser AND by Node)        │
└───────────────────────────────┬──────────────────────────────────┘
                                │ HTTP / JSON
┌───────────────────────────────▼──────────────────────────────────┐
│ Express (server.js → src/app.js)                                 │
│   static public/ · /play/:id · /designer/:id                     │
│   /api/games  (game-store.js)  → games/<id>/game.json, assets/   │
│   /api/saves  (save-store.js)  → .application/saves/<id>/        │
│   history                      → .application/history/<id>/      │
└──────────────────────────────────────────────────────────────────┘
```

The design rests on one idea: **the game is a single JSON document**. The Designer edits it, the
server stores it, and the Runtime interprets it. Every behaviour is expressed as data: interactions,
conditions and actions. Adding a capability means adding an action or condition type to
`shared/schema.js` (which drives the Designer's forms) and one `case` in `engine/core.js`.

## 2. Directory layout

```
adventure-game/
├── server.js                 # entry: createApp().listen()
├── src/
│   ├── app.js                # Express app factory (routes, static, API)
│   ├── game-store.js         # games CRUD, atomic writes, history, assets
│   └── save-store.js         # player save slots
├── public/
│   ├── index.html            # landing page: game list, new game
│   ├── css/base.css          # shared look
│   ├── shared/               # isomorphic ES modules (browser + Node)
│   │   ├── schema.js         # verbs, action/condition/shape specs, blank game
│   │   ├── walk.js           # traverse action/condition lists, rename refs, score keys
│   │   ├── validate.js       # reference and structure validation
│   │   ├── geometry.js       # point-in-polygon, distances, segments
│   │   ├── sprites.js        # procedural 16×40 character sprites (outfits, faces, outline pass)
│   │   └── render.js         # shape renderer, textures, particles, lighting pass, scene compositor
│   ├── engine/
│   │   ├── core.js           # GameCore: state, interpreter, dialogue (no DOM)
│   │   ├── parser.js         # text command parser (no DOM)
│   │   ├── pathfind.js       # grid A* with line-of-sight smoothing (no DOM)
│   │   ├── audio.js          # WebAudio square-wave sound effects
│   │   └── runtime.js        # the player: canvas loop, input, UI, host for core
│   ├── play/                 # index.html, play.css
│   └── designer/             # index.html, designer.css, app.js, store.js, dom.js,
│                             # forms.js, scene-editor.js, editors.js
├── games/<id>/game.json      # game documents (committed)
├── games/<id>/assets/*       # uploaded images
├── scripts/seed-sample.js    # programmatic generator for Five Nines
├── test/*.test.js            # node --test
└── .application/             # runtime data (gitignored): saves, history, trash
```

## 3. Server

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/` | Landing page |
| GET | `/play/:id` | Runtime shell (`public/play/index.html`) |
| GET | `/designer`, `/designer/:id` | Designer shell |
| GET | `/games/:id/assets/:name` | Serve an uploaded asset |
| GET | `/api/health` | Liveness |
| GET | `/api/games` | List `{id, title, subtitle, description, scenes, updatedAt}` |
| POST | `/api/games` | Create `{id, title, from?}` from the blank template, or copy an existing game |
| GET | `/api/games/:id` | Game document |
| PUT | `/api/games/:id` | Save. Structural check (400 on failure), history snapshot, atomic write. Returns validation summary |
| DELETE | `/api/games/:id` | Move to `.application/trash/` |
| GET | `/api/games/:id/validate` | Full validation report |
| GET | `/api/games/:id/history` | List history snapshots |
| GET | `/api/games/:id/assets` | List assets |
| PUT | `/api/games/:id/assets/:name` | Upload raw image body (`express.raw`, `image/*`, 8 MB) |
| DELETE | `/api/games/:id/assets/:name` | Delete an asset |
| GET | `/api/saves/:id` | List save slots |
| GET/PUT/DELETE | `/api/saves/:id/:slot` | Read, write or delete a slot |

**Safety**: ids match `^[a-z0-9][a-z0-9-]{0,63}$`, slots match `^[a-z0-9][a-z0-9-]{0,31}$`, and asset
names match `^[a-z0-9][a-z0-9._-]{0,80}\.(png|jpe?g|gif|webp)$`. SVG is refused because it can carry
script. The JSON body limit is 10 MB. Writes go to a temp file, then `rename()`.

## 4. Game document format (`format: "scenewright/1"`)

```jsonc
{
  "format": "scenewright/1",
  "id": "five-nines",
  "meta": { "title": "Five Nines", "subtitle": "An On-Call Adventure", "author": "…",
            "description": "…", "maxScore": 0,            // 0 = computed from score actions
            "ranks": [{ "min": 0, "title": "Intern" }, …] },
  "settings": {
    "startScene": "bullpen",
    "player": "player",                                   // character id
    "walkSpeed": 64,                                      // px/s at scale 1
    "onStart": [ /* actions run once on New Game */ ],
    "hud": [ { "label": "Checkout", "var": "checkoutStatus", "max": null } ]
  },
  "defaults": { "look": "…{name}…", "take": "…", "use": "…", "useItem": "…", "talk": "…",
                "lookScene": "…", "blocked": "…" },
  "variables":  { "<key>": { "type": "bool|number|text", "initial": false, "description": "" } },
  "characters": { "<id>": { "name": "Dana", "color": "#e0aaff", "appearance": {
                    "skin", "hair", "hairStyle": "short|long|bun|bald|spiky",
                    "shirt", "pants", "shoes", "extras": ["glasses","cap","headset","beard"] } } },
  "items":      { "<id>": { "name", "icon": "☕ | asset.png", "description", "aliases": [],
                    "interactions": [ … ] } },
  "dialogues":  { "<id>": { "name", "start": "root", "nodes": { "<nodeId>": {
                    "lines":   [ { "speaker": "dana", "text": "…" } ],
                    "actions": [ … ],
                    "choices": [ { "id", "text", "if": [ … ], "once": false, "say": true,
                                   "actions": [ … ], "goto": "<nodeId>|''" } ],
                    "next": "<nodeId>" } } } },
  "scenes": { "<id>": {
      "name", "description",                              // description = "look" at the room
      "bgColor": "#000",
      "background": [ /* shapes */ ],
      "lighting": { "ambient": "#1c2f63", "strength": 0.55, "vignette": 0.5 },  // optional
      "walkArea": { "polygon": [[x,y],…], "blockers": [ [[x,y],…], … ] },
      "scale": { "farY": 120, "far": 0.7, "nearY": 196, "near": 1.0 },
      "spawn": { "x": 160, "y": 180, "facing": "down" },  // default entry point
      "onFirstEnter": [ … ], "onEnter": [ … ],
      "objects": [ {
          "id", "name", "kind": "prop|actor|hotspot", "aliases": [],
          "x", "y", "w", "h",                              // prop/hotspot: hotspot rect; actor: feet x,y
          "layer": "back|sort|front", "baseline": null,    // sort uses baseline ?? y+h (actor: y)
          "hidden": false, "approach": true,
          "walkTo": { "x", "y", "facing" },
          "art": [ /* shapes, relative to x,y */ ],
          "character": "dana", "dir": "down",              // actors
          "description": "…",
          "interactions": [ … ] } ],
      "exits": [ { "id", "name", "x", "y", "w", "h", "to": "<sceneId>",
                   "spawn": { "x", "y", "facing" }, "walkTo": { "x", "y" },
                   "arrow": "left|right|up|down|", "description": "…",
                   "if": [ … ], "blocked": [ … ] } ] } }
}
```

### 4.1 Shapes
| type | fields |
| --- | --- |
| `rect` | x, y, w, h, *fill* |
| `ellipse` | x, y, w, h (bounding box), *fill* |
| `poly` | points [[x,y]…], *fill* |
| `line` | points, stroke, lw |
| `text` | x, y, text, size, fill, align, font (`pixel` (default) / `mono` / `sans` / `serif`). `pixel` is a built-in 3×5 bitmap font drawn with integer rects at scale `max(1, round(size/6))`, so labels stay crisp at 320×200 |
| `grid` | x, y, w, h, cols, rows, stroke, lw, vanish (0–1 narrows the top edge for perspective floors) |
| `image` | x, y, w, h, src (asset name) |
| `light` | x, y, w, h, color, intensity (0–1), blend (`screen` / `add` / `multiply`), flicker (0–1), pulse (ms period). A soft radial glow filling the box |
| `beam` | points, color, intensity, blend, fade (`down` / `up` / `left` / `right`). A light shaft (window light, lamp cone) that fades along one direction |
| `shadow` | x, y, w, h, color, intensity. A soft elliptical shadow (under furniture) |
| `particles` | x, y, w, h, kind (`dust` / `steam` / `bubbles` / `twinkle` / `sparks` / `mist` / `rain` / `snow`), count, color, speed, size |
| *fill* | fill, fill2 (gradient end), grad (`vertical` (default) / `horizontal` / `radial`), texture (`noise` / `wood` / `carpet` / `brick` / `tiles` / `metal` / `panel` / `stripes` / `dither` / `scanlines`), texColor (default: fill darkened), texAlpha (default 0.25), stroke, lw |
| *common* | name (layer label), alpha, blink (ms period), phase (0–1) |

Textures are small one-colour tiles generated once per colour, used as canvas patterns anchored to the
shape's owner, so a texture moves with its object. Particles are **stateless**: each particle's position
is a pure function of the clock and a hash of its index, so nothing is stored or simulated, and the
Designer and the runtime show the same motion.

### 4.2 Interactions and resolution
An interaction is `{ verb, item?, if?, actions }`. Verbs: `look`, `use`, `take`, `talk`. Walking to
exits and objects is built in.

Resolution for **verb V on target T with optional held item I**:
1. If T is an object or actor that is not hidden and the verb is not `look`, and `approach !== false`,
   the player walks to `T.walkTo` (or a computed point) first.
2. Scan `T.interactions` **in order**. The first entry where `verb == V`, the item matches
   (`item == I`, or both empty), and every condition passes, wins. Its actions run.
3. With an item and no exact match, an entry with `item: "*"` (any item) wins.
4. Item on item: B's interactions for item A are tried, then A's for item B.
5. Otherwise the default response from `defaults` runs (`look` falls back to `T.description`).
   `{name}` is interpolated.

Exits: `walk`/`use` → approach → `if` conditions → `enterScene(to, spawn)`, otherwise run `blocked`.

### 4.3 Conditions (an `if` array is AND)
| type | fields | true when |
| --- | --- | --- |
| `var` | key, op (`== != > >= < <=`), value | variable compares |
| `has` | item, value (bool) | inventory contains the item (== value) |
| `visited` | scene, value | scene has been entered |
| `hidden` | scene?, object, value | object is hidden |
| `scene` | scene, value | current scene is this one |
| `any` | conditions [] | any nested condition is true (OR group) |

### 4.4 Actions
| type | fields | effect |
| --- | --- | --- |
| `say` | text, speaker? | message box. Speaker is a character id, empty means narrator |
| `setVar` | key, value | set a variable |
| `addVar` | key, amount | add a number to a variable |
| `giveItem` / `removeItem` | item | inventory change (pickup sound on give) |
| `hide` / `show` | scene?, object | object visibility |
| `moveObject` | scene?, object, x, y | instant reposition |
| `actorWalk` | object, x, y | animated NPC walk (current scene) |
| `walkTo` | x, y, facing? | animated player walk |
| `face` | facing | turn the player |
| `score` | points, key | award once per key. Max score is the sum of unique keys |
| `goto` | scene, x?, y?, facing? | change scene (default spawn) |
| `dialogue` | dialogue, node? | run a dialogue tree |
| `wait` | ms | pause |
| `sound` | sound | `beep pickup score door error success alarm death typing` |
| `if` | if [], then [], else [] | branch |
| `gameOver` | title, text | death screen (halts actions) |
| `win` | title, text | win screen (halts actions) |

Text interpolation: `{name}` (target), `{player}`, `{score}`, `{maxScore}`, `{var:key}`.

## 5. Runtime

### 5.1 Core/host split
`GameCore` (`engine/core.js`) holds **all game rules** and has no DOM access. It talks to the outside
world through a **host** interface. Every method is optional and may return a Promise:

```
say({text, speaker, name, color})  choose([texts]) → index   approach(targetRef)
walkTo(x, y)   actorWalk(sceneId, objId, x, y)   wait(ms)   sound(name)
sceneChanged(id)   stateChanged()   gameOver({title,text})   win({title,text})
```

`runtime.js` implements the host with canvas animation and DOM overlays. Tests implement it with a
scripted fake. This makes the full playthrough test possible in plain Node.

Game state (fully JSON-serialisable, and the content of a save file):
```
{ version, scene, player:{x,y,facing}, vars, inventory[], objects:{"scene/obj":{hidden,x,y}},
  visited{}, awarded{key:points}, used{choiceKey:true}, over: null|'dead'|'won', moves }
```

Only one interaction runs at a time (`core.busy`). `gameOver` and `win` throw an internal `Halt` to
stop the action list. The runtime snapshots state before each command, which is what makes
**Try Again** on the death screen work.

### 5.2 Rendering pipeline (shared/render.js)
1. Fill `bgColor`, then draw `background` shapes (blink is evaluated against the clock).
2. Draw `back`-layer objects in array order.
3. Depth-sort the `sort`-layer objects, actors and the player by baseline (y of feet or `y+h`), and draw them. Each actor gets a soft contact shadow.
4. Draw `front`-layer objects.
5. **Lighting pass**. Each step below does nothing when its value is 0 or absent. A caller can pass `lighting: false` to skip the whole pass, deferred lights included; the Designer's Lighting toggle does this so the art underneath can be edited:
   - multiply the whole frame by `ambient` mixed toward white by `1 − strength` (night, dim rooms);
   - draw every `light` and `beam` shape with `screen` or `add` blending. These are collected while drawing steps 1–4 and **deferred** to here, so they brighten actors walking through them and survive the ambient darkening. `multiply` lights draw in place;
   - draw a radial vignette of strength `vignette`.

Actors are **procedural pixel sprites** (`shared/sprites.js`): `paintSprite(appearance, dir, frame, talking, blink)`
paints a 16×40 sprite with integer rects. It uses 4-step colour ramps for shading. The parts are
rounded shoulders, an `outfit` (sweater, tee, shirt, hoodie, jacket with its own `jacket` colour,
uniform), 7 hair styles drawn separately for the front, back and side, a face (brows, eyes that
blink, nose, a mouth that opens when talking) and extras (glasses, cap, headset, beard, tie,
lanyard). A final outline pass darkens every empty pixel next to the figure. `render.js` caches each
sprite and blits it scaled by `scene.scale`, interpolated on y, with smoothing off. Left-facing
sprites are mirrored right-facing ones. Walk cycles have 3 frames. Each character blinks on its own
period, derived from a hash of its appearance.

The runtime canvas is 320×200 internally and scaled by CSS with `image-rendering: pixelated`. An
optional **CRT display mode** (F4 or the menu, remembered in `localStorage`) adds CSS-only scanlines,
a phosphor mask, glass glare and a curved vignette over the stage. It does not touch the canvas. The
Designer renders into a 320×200 offscreen canvas and blits it at zoom, then draws crisp editor
overlays at screen resolution.

### 5.3 Pathfinding (engine/pathfind.js)
The walk polygon minus the blockers is rasterised into a 2 px grid (160×100). A* runs with
8-neighbour moves and an octile heuristic, then the path is smoothed with grid line-of-sight checks.
Targets outside the walkable area snap to the nearest walkable cell. The grid is rebuilt on scene
entry.

### 5.4 Parser (engine/parser.js)
Tokenise, drop articles, and map verb synonyms (examine→look, grab→take, open/press/insert→use,
ask→talk, go/enter→walk, `give X to Y`→use X on Y). Then resolve noun phrases against visible
objects, exits and inventory, scoring by words matched in names and aliases. The output is a command
`{verb, target, item}` or a meta command (`inventory`, `score`, `save`, `restore`, `restart`,
`help`), which goes through the same `core.perform` as clicks.

### 5.5 Audio
WebAudio square and triangle oscillators play note sequences in a PC-speaker style, defined in
`engine/audio.js`. The AudioContext is created lazily, and only once the page has had a user gesture (`navigator.userActivation`). Sounds requested before then are skipped rather than queued. `F2` toggles mute, which is remembered in localStorage.

## 6. Designer

`/designer/:id` loads the game, `/designer` lists games to open. Views are routed by hash:
`#overview`, `#scene/<id>`, `#dialogue/<id>`, `#character/<id>`, `#item/<id>`, `#variables`,
`#settings`, `#assets`. Internal navigation carries extra focus that is not in the hash:
`{view:'scene', id, select:{kind:'object'|'exit', id}}` and `{view:'dialogue', id, node}`. The
validator's issue refs and the "used by" lists use the same shape, so every problem and usage is a
link.

| Module | Responsibility |
| --- | --- |
| `store.js` | Owns the game document. `commit(key)` pushes JSON snapshots for undo, and repeated commits with the same key within 1.2 s coalesce (typing). `undo`/`redo` swap whole snapshots and emit `replace`. Tracks dirty state against the last save. DOM-free and unit tested. |
| `dom.js` | `h(tag, props, …children)` hyperscript helper, `confirmButton` (click twice, no native dialogs), toasts, `debounce`. |
| `forms.js` | Widgets (text, number, colour with alpha, select, typed value, bool, variable with "declare", points) and **schema-driven** editors for action lists, condition lists and interaction lists. Field types like `scene`, `item`, `object`, `dialogue`, `node`, `var` and `sound` become reference dropdowns. Missing references show as `⚠ id (missing)`. Interaction headers summarise their conditions and first line. |
| `scene-editor.js` | Canvas editor with two modes. **Layout**: select/move/resize, walk polygon (drag corners, click an edge to add, right-click to delete), blockers (click points, Enter), add prop/hotspot/actor/exit, draggable spawn and walk-to markers. **Art**: rect, ellipse, poly, line, text, grid, image, drawing into the background or into one object's art (double-click a prop). Also the outline/layers list and the inspector. Fit/1–5× zoom, snap, overlay toggles, a RAF redraw loop, a mouse state machine, arrow-key nudge, Del, Ctrl+D. |
| `editors.js` | Overview (scene thumbnails, stats), dialogues (node cards, lines, choices, "＋ new node" wiring, flow list), characters (animated 4-direction preview, randomise), items (emoji or image icon), variables (table with use counts, undeclared list), settings (title, start, intro actions, ranks, HUD, default responses, score awards list) and assets (drag-and-drop upload). |
| `app.js` | Boot, top bar (undo, redo, save, problems, play, ⋯ menu), navigation tree with error badges, hash routing, problems drawer, playtest modal, entity create/duplicate/delete, JSON download/import, keyboard shortcuts. |

**View contract**: `mountX({main, side, id, nav, store, app})` returns
`{destroy(), focus?(nav), select?(sel), onModelChange?(), onReport?()}`. On undo or redo (`replace`)
the shell remounts the current view and keeps the scene selection. If the entity no longer exists, it
falls back to the overview.

**Re-render policy**: typing into a field mutates the model and commits (coalesced) *without*
re-rendering the form, so focus is never lost. Structural edits (add, remove, reorder, type change)
re-render the panel and keep its scroll position. The scene canvas redraws every animation frame
from the live model, so it is always in sync. Defaults the scene editor fills in (walk area, spawn,
scale) are not committed on mount. Committing there would clear the redo stack every time undo
remounted the editor.

**Renames**: `shared/walk.js#renameRef(game, kind, oldId, newId, scope)` walks every action and
condition list using the schema's field types and rewrites references. Ids are otherwise immutable.

**Validation and playtest**: `validateGame` runs in the browser, debounced 400 ms after each change.
It drives the problems button, the nav error badges and the drawer. ▶ Play saves if needed, then
opens `/play/<id>?debug=1&autostart=1[&scene=<current>]` in an iframe modal (Shift+Esc closes it).

**Shortcuts**: Ctrl+S save · Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo/redo (inside text fields the
browser's own undo applies) · in the scene editor: V select, W walk area, M toggle mode, arrows
nudge (Shift ×10), Del delete, Ctrl+D duplicate, Esc cancel/deselect/leave art mode.

## 7. Validation (shared/validate.js)
This runs in the Designer (live), on the server (on `GET /validate` and after `PUT`), and in tests. It
returns `{errors[], warnings[], stats}`. Each issue has a human path and a navigation ref.
- **Errors**: missing start scene or player character, exit to an unknown scene, unknown action,
  condition or shape type, references to unknown items, scenes, objects, characters, dialogues or
  nodes, a walk polygon with fewer than 3 points, duplicate object ids, invalid verbs.
- **Warnings**: undeclared variables, scenes with no way in, the same score key used with different
  points, dialogues with no reachable end, empty names.

## 8. Testing
`node --test test/`:
- `validate.test.js`: the sample has zero errors, and mutations are detected.
- `parser.test.js`: synonyms, articles, use/give with two nouns, ambiguity, unknown words.
- `pathfind.test.js`: paths stay walkable and route around blockers.
- `core.test.js`: interaction resolution order, wildcard items, conditions, score-once, dialogue once-choices, halt on death.
- `walkthrough.test.js`: plays *Five Nines* end to end through the **parser**, asserting a win at max score, plus each death.
- `server.test.js`: the API on an ephemeral port with a temp games dir: CRUD, assets, saves, traversal rejection, page routes.
- `store.test.js`: Designer undo/redo, coalescing, dirty tracking and events.
- `graphics.test.js`: default shapes validate, beam bounds, deferred-light rules, pick-list and lighting warnings, and the sample's use of lights, textures and outfits.

The browser UI (runtime and Designer) was verified by driving headless Chrome over the DevTools
protocol. That harness is not part of the repo; see the Roadmap's known limitations.

## 9. Key decisions
| Decision | Why |
| --- | --- |
| Single JSON document per game | Trivially diffable, versionable and portable. One fetch to play. |
| Data-driven interactions, not scripts | Authorable in forms, safe (no eval), validatable. `if` actions and `any` conditions cover most needs. |
| Vector shapes rendered at 320×200 | Retro look with no artist required, resolution-independent source, editable in the Designer. |
| Procedural actor sprites | Every character can walk, talk and blink without sprite sheets. Appearance is 10 fields. |
| Lighting as data (light/beam shapes plus scene ambient) | Mood and depth with no new tooling: lights are just shapes, so they are drawn, selected, undone and validated like any other. |
| DOM for text and UI, canvas for the world | Crisp readable text, accessibility, easy styling. |
| Core/host split | Headless tests of the actual game rules, and a future port to another front end. |
| Express only, no frontend build | Matches the rest of this repo, and is instant to run and hack on. |
