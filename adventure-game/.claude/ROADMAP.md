# Scenewright: Roadmap

Status key: ✅ done · 🔜 next · 🗓 planned · 💡 idea

## Phase 0: Foundations and MVP (v0.1) ✅
Everything needed to author and play a complete classic adventure.

- ✅ Planning docs: PRD, Architecture, Roadmap (`.claude/`)
- ✅ Express server: game CRUD, atomic writes and history, assets (raw upload), save slots, safe ids
- ✅ Shared isomorphic modules: schema, validation, reference walker/renamer, geometry, renderer
- ✅ Runtime
  - ✅ 320×200 pixel renderer with layers, depth sorting, perspective scaling, blinking shapes
  - ✅ Procedural walking and talking actor sprites (4 directions, hair styles, extras)
  - ✅ Grid A* pathfinding with smoothing, walk polygon and blockers
  - ✅ Verb bar, verb cursors, right-click verb cycling, hover labels, inventory and item combining
  - ✅ Text parser with synonyms, `give X to Y`, `use X on Y`, meta commands
  - ✅ Dialogue trees with conditional and once-only choices
  - ✅ Score with once-only awards, HUD variables, PC-speaker style sound effects
  - ✅ Title, save/restore slots, restart, death screen with Try Again, win screen with ranks
  - ✅ Debug mode: overlays, variables editor, item giver, scene jumper. `?scene=` start
- ✅ Designer
  - ✅ Navigator, hash routing, save (Ctrl+S), undo/redo, dirty guard, toasts
  - ✅ Scene editor: layout tools, walk polygon and blockers, spawn and walk-to markers, zoom and snap
  - ✅ Art mode: rect, ellipse, poly, line, text, perspective grid, image. Layers, colours, gradients, blink
  - ✅ Schema-driven inspector, interaction, condition and action editors with nested if/any
  - ✅ Dialogue, character (live sprite preview), item, variable, settings and asset editors
  - ✅ Live validation drawer with click-to-navigate. Playtest modal from the current scene
  - ✅ Safe ID rename across all references
  - ✅ "Used by" panels for items, characters and dialogues, use counts for variables, score awards list
  - ✅ Overview with live scene thumbnails. Download and import game JSON
- ✅ Sample game *Five Nines* (5 scenes, 5 characters, 2 deaths, rubber-duck hint system)
- ✅ Tests: validation, parser, pathfinding, core rules, full parser walkthrough, server API, Designer store

## Phase 0.5: Graphics upgrade (v0.1.5) ✅
EGA to VGA, at the same 320×200 resolution, so existing games keep working.
- ✅ Surface textures (wood, carpet, brick, tiles, metal, panel, noise, stripes, dither, scanlines) and horizontal and radial gradients
- ✅ Light shapes: radial glows (flicker, pulse) and light beams with screen or add blending, plus soft shadows
- ✅ Stateless particle effects: dust, steam, bubbles, twinkling LEDs, sparks, mist, rain, snow
- ✅ Per-scene ambient lighting and vignette, with lights deferred so they brighten actors too
- ✅ Character sprites rebuilt: outlines, shading ramps, faces, blinking, 6 outfits, 7 hair styles, contact shadows
- ✅ Designer: Light, Beam, Shadow and Particles tools (outlined in Art mode), a Lighting section in the scene panel, a Lighting toggle, and an outfit picker
- ✅ Player: optional CRT display mode (F4)
- ✅ *Five Nines* repainted: sunset beam and dust in the bullpen, alarm glow in the corridor, coffee steam in the break room, a pendant lamp in the dark war room, rack LEDs and floor mist in the data center. The NOC dashboard turns green when you win

## Phase 1: Authoring quality of life (v0.2) 🔜
- 🔜 Dialogue **graph view**: nodes as boxes, choices as arrows, drag to arrange
- 🔜 "Pick on canvas" for x/y fields in actions (walkTo, goto, actorWalk)
- 🔜 Copy and paste objects and shapes between scenes. Multi-select and group move
- 🔜 Object art templates library (desk, monitor, server rack, door, plant, whiteboard)
- 🔜 Puzzle dependency chart, generated from conditions and actions, to spot dead ends
- 🔜 History browser: list and restore server-side snapshots from the Designer
- 🗓 Find usages for objects and variables (items, characters and dialogues already have them)
- 🗓 Searchable command palette (Ctrl+K) for jumping to any entity

## Phase 2: Richer runtime (v0.3) 🗓
- 🗓 Music: a tiny tracker format (square/triangle/noise channels), per-scene themes
- 🗓 Cutscene timeline: parallel actions (`together` block), camera pan for scrolling scenes wider than 320
- 🗓 Timed events and timers (`after N seconds`, countdowns), e.g. "SLA breach in 10:00"
- 🗓 Pixel sprite editor for custom actors and animated props (frame lists)
- 🗓 Priority/occlusion masks (paint "in front of actor" regions instead of using object layers)
- 🗓 Character stats and checks (Quest-for-Glory-style): skills, `check skill ≥ n`, training
- 🗓 Touch-first controls: long-press verb wheel
- 🗓 Localisation tables for all strings
- 💡 Optional palette quantisation (EGA 16 / VGA 256) post-process for crisper retro output
- 💡 Light presets in the Art toolbar (desk lamp, monitor, window, neon sign) and a "night" scene variant toggle
- 💡 Cursor and verb icons as pixel art, to match the upgraded scenes

## Phase 3: Sharing and export (v0.4) 🗓
- 🗓 **Export** a game as one self-contained HTML file (engine, game JSON and assets inlined)
- 🗓 Import and export game bundles (`.zip` of game.json and assets)
- 🗓 Read-only "publish" mode for the server (Designer disabled)
- 🗓 Optional auth for the Designer (single shared token via env)
- 💡 Real-time co-authoring (CRDT over WebSocket)

## Phase 4: *Five Nines* expansions 🗓
Grow the DevOps support-team saga with new chapters. Each one shows off an engine feature.
- 🗓 **Chapter 2: "It's Always DNS"**. A timer-driven outage across the NOC and the network closet. Uses timers.
- 🗓 **Chapter 3: "The Kubernetes Labyrinth"**. A maze of namespaces and pods, rendered as a node map. Uses the scrolling camera.
- 🗓 **Chapter 4: "Change Advisory Board"**. A dialogue-heavy chapter where you persuade the CAB to approve a change freeze exception. Uses the stats/skills system.
- 💡 Achievements: "Blameless", "Didn't Touch Prod", "Read the Runbook"

## Known limitations and tech debt (v0.1)
- Walk areas are rasterised at 2 px. Very thin corridors (< 4 px) may block.
- Object art is not scaled when resizing a hotspot. Art and hotspot are positioned together but sized independently.
- Variable type coercion in the Designer is text-based (`true`, `false`, numbers, otherwise string).
- Saves are tied to a game document. Big structural edits (removing scenes) can make old saves land in a fallback scene.
- No automated browser (DOM) tests in the repo yet. Logic is covered headlessly. The runtime and Designer UI were verified by scripted headless Chrome runs that are not committed. A Playwright-free CDP smoke test would be a good addition.
- The Designer has no server-side lock. Two tabs editing the same game will overwrite each other on save (last write wins). History snapshots make this recoverable.
