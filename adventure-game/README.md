# Scenewright

A web-based point-and-click adventure game engine and **Game Designer**, in the style of the classic
Sierra adventures (verb bar, text parser, score, deaths, save slots). It is built on Express and
vanilla ES modules, with no frontend build step.

It comes with a sample game, **Five Nines: An On-Call Adventure**.
It also includes **Breach at Vesper Ring**, a space station adventure: a hull breach in Sector Four, a flight controller named Iris, and a chance to win her over by fixing the hole. Generate it with `npm run seed:vesper -- --force`. It's 4:59 PM on Friday, checkout is
down, the VP demos at six, and you're the junior DevOps engineer holding the pager.

```bash
npm install
npm start            # http://127.0.0.1:3000
npm run dev          # same, restarting on file changes
npm test             # node --test: rules, parser, pathfinding, validation, walkthrough, API
npm run seed -- --force   # regenerate games/five-nines/game.json from scripts/seed-sample.js
```

`PORT` and `HOST` environment variables override the defaults. `LOG=1` logs requests.

## What's where

| URL | What |
| --- | --- |
| `/` | Games list. Create a new game, blank or copied from another |
| `/play/<id>` | The player. Add `?debug=1` for the debug panel, `&scene=<id>` to start in a scene |
| `/designer/<id>` | The Game Designer |

### Playing

| Input | Action |
| --- | --- |
| Left click | Do the current verb (Walk, Look, Use, Take, Talk) on what's under the cursor |
| Right click / `1`–`5` | Change verb |
| `Tab` | Inventory. Pick an item, then click something to use it there |
| Typing | Text parser: `look at dashboard`, `give ticket to gus`, `use key on rack`, `go to corridor` |
| `F5` / `F7` | Save / restore (8 slots) |
| `F2` | Sound on/off |
| `F4` | CRT display on/off (scanlines and a curved-glass look; remembered) |
| `F3` | (debug) walk areas, hotspots and exits overlay |
| `Esc` | Menu |

### Designing

The Designer edits one JSON document per game (`games/<id>/game.json`):

- **Scenes**, in a WYSIWYG canvas editor.
  - 🧭 **Layout** mode: place props, hotspots, actors and exits, shape the walk area and blockers, and set the spawn and walk-to points.
  - 🎨 **Art** mode: draw the background or an object's art with rectangles, ellipses, polygons, lines, pixel-font text, perspective grids and images. Fills can have gradients and textures (wood, carpet, tiles, metal…).
  - **Lighting**: Light (glows, with flicker or pulse), Beam (window and lamp light), soft Shadow and Particles (dust, steam, bubbles, blinking LEDs, mist, rain, snow) are shapes too. Each scene has an ambient tint and a vignette. Lights brighten the actors who walk through them.
- **Interactions** on objects and items: a verb (Look, Use, Take, Talk, or *Use item on*), optional conditions, and a list of actions (say, set variable, give/remove item, show/hide/move objects, walk, go to scene, start dialogue, award points, if/else, play sound, game over, win). The first match wins.
- **Dialogues**: trees of nodes with lines, actions and conditional or once-only choices.
- **Characters**: procedural pixel sprites (skin, hair and style, outfit, colours, extras) that are shaded, outlined and blink, with a live walking preview.
- **Items**, **Variables**, **Game settings** (intro, ranks, HUD, default responses), **Assets** (image uploads).
- Live **validation** with click-to-fix links, **undo/redo**, safe **ID renames** that rewrite every reference, and **▶ Play**, which saves and playtests from the scene you're editing.

Shortcuts: `Ctrl+S` save · `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo · scene editor: `V` select, `W` walk
area, `M` layout/art, arrows nudge, `Del` delete, `Ctrl+D` duplicate, `Esc` cancel.

## Project layout

```
server.js                 entry point
src/                      Express app, game store (atomic writes, history), save store
public/shared/            isomorphic: schema, validation, reference walker/renamer, renderer, geometry
public/engine/            GameCore (DOM-free rules), parser, pathfinding, audio, runtime (the player)
public/designer/          the Designer: store (undo), forms, scene editor, other editors, shell
public/play/              player page
games/<id>/               game.json and assets/
scripts/seed-sample.js    generator for the sample game
test/                     node --test suites
.application/             runtime data, gitignored: save slots, history snapshots, deleted games
```

Planning documents live in `.claude/`: [PRD](.claude/PRD.md), [Architecture](.claude/ARCHITECTURE.md),
[Roadmap](.claude/ROADMAP.md).

## Security note

The server binds to `127.0.0.1` and has no authentication: anyone who can reach it can edit games.
Keep it on localhost, or put it behind your own auth before exposing it.
