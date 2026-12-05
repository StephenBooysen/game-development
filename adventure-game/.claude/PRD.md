# Scenewright — Product Requirements Document

| | |
| --- | --- |
| **Product** | Scenewright: point-and-click adventure designer and runtime |
| **Launch title** | *Five Nines: An On-Call Adventure* (the sample game) |
| **Stack** | Node.js ≥ 20, Express 4, browser-native ES modules. No build step, no frontend framework |
| **Status** | v0.1, MVP built |
| **Date** | 2026-12-04 |

---

## 1. Vision

Scenewright brings back the classic early-90s **point-and-click adventure**: hand-drawn rooms in
320×200, a little character walking around them, a verb bar (Walk, Look, Use, Take, Talk), an
inventory, a points score, deaths you can undo, and a typed-command parser for people who miss it.
Most of all it makes those games **easy to author**.

The product has two halves that share one data format:

1. **The Designer**, a browser tool for building a game: scenes, background art, objects,
   characters, items, dialogue trees and the interactions that connect them. No code needed.
2. **The Runtime**, a browser player that loads the game document and plays it.

Both are served by one small **Express** application. It stores games as JSON documents on disk,
along with their image assets and the players' save slots.

The first game is *Five Nines*, set in a **technology support team of DevOps engineers**. It is the
genre showcase, the reference content and the regression test for the engine.

## 2. Goals and non-goals

### Goals
- G1. Author a complete, playable adventure **without writing code**. Everything is data edited in
  the Designer.
- G2. Make it feel like the classics: low-res pixel rendering, perspective-scaled walking
  characters, verb cursors, message boxes, score sound, a death screen.
- G3. Keep it **dependency-light and hackable**: Express on the server, vanilla JS in the browser,
  JSON on disk, readable source.
- G4. **WYSIWYG**: the Designer renders scenes with the same renderer the Runtime uses.
- G5. **Fast iteration**: save, then playtest from any scene in one click, with a debug panel for
  variables and inventory.
- G6. **Correctness tooling**: live validation catches broken references (missing scenes, items,
  dialogue nodes and so on) before players hit them.

### Non-goals (v0.1)
- Multi-user collaboration, accounts, permissions. It is a local, single-author tool.
- Recreating any existing commercial game, its characters, art or story. Scenewright makes *original*
  games in the genre.
- A raster pixel-art painting program. Art is vector shapes rendered at low resolution, or uploaded
  images.
- Mobile-first authoring. The Runtime should work with touch, but the Designer targets desktop.

## 3. Users

| Persona | Needs |
| --- | --- |
| **Author / designer** | Lay out rooms, draw simple art, place things, wire puzzles, write dialogue, test quickly, not lose work. |
| **Player** | Understand what they can do, get feedback on every action, save and restore, never get stuck by a bug. |
| **Developer / modder** | Read and extend the engine (new action types, new shapes) without fighting a build system. |

## 4. The genre: what "classic adventure" means here

| Element | Requirement |
| --- | --- |
| Rooms | 320×200 logical resolution, scaled up with nearest-neighbour filtering. |
| Characters | Walk on a walkable polygon with pathfinding around blockers, scale with depth, sort in depth with props, animate walk cycles in 4 directions. |
| Verbs | Walk, Look, Use, Take, Talk. Right-click cycles verbs, keys 1–5 select them. "Use *item* on *thing*" through the inventory. |
| Parser | Optional typed commands: `look at monitor`, `give ticket to gus`, `use badge on reader`, `go to break room`, `inventory`, `save`. |
| Score | "Score: X of Y". Each scoring event awards once, with a jingle. |
| Death | Sierra-style "you have died" box with **Restore**, **Restart** and **Try Again** (undo the fatal action). |
| Dialogue | Branching trees with conditional choices and one-shot choices. The player speaks the chosen line. |
| Stats/HUD | Optional on-screen variables (meters or labels), a nod to RPG-adventure hybrids. |

## 5. Theme: a DevOps support team

### *Five Nines: An On-Call Adventure* (sample game)

> It's 4:59 PM on a Friday at **Quokka Cloud**. Release 2.3 has just shipped. Your pager screams:
> **checkout is down**. The VP's demo is at six. You are Robin, a junior DevOps engineer in your
> first week on the support rota, and the only one awake enough to fix it.

**Cast**
| Character | Role |
| --- | --- |
| Robin (player) | Junior DevOps engineer, first on-call shift |
| Dana | Team lead. Hands out the quest, knows the process |
| Gus | Data-centre security guard. "No ticket, no entry." |
| Morgan | Database administrator, asleep in the war room after a 20-hour shift |
| Sam | Intern. Loves YAML, uses spare hardware as coasters |
| The Rubber Duck | Rubber-duck debugging, as an item. Talk to it for context-sensitive hints |

**Scenes**: Ops Bullpen → Corridor (hub) → Break Room, War Room, Data Centre.

**Puzzle chain (critical path)**
1. Read the NOC dashboard: the database disk is full.
2. Find the password sticky note under the keyboard. Log in, file incident INC-0451, take the printout.
3. Give the ticket to Gus for a visitor badge. Badge the data-centre door open.
4. Find the coffee beans in the break-room cupboard and fill the machine. Brew coffee in your mug.
5. Wake Morgan with the coffee. Morgan explains the failing RAID drive and hands over the rack key.
6. Ask Sam for the spare SSD he's been using as a coaster.
7. Unlock rack B4, hot-swap the failing drive, then purge logs and restart checkout from the crash cart.
8. Win: a blameless post-mortem with your score and rank.

**Deaths (for genre flavour)**: pressing the Emergency Power Off button; eating Dana's labelled lunch.

## 6. Functional requirements

### 6.1 Runtime (player)
| ID | Requirement |
| --- | --- |
| R1 | Load a game document by id from the server and show a title screen (New Game / Restore / Help). |
| R2 | Render scenes at 320×200: background shapes, props by layer and depth, actors with perspective scaling, blinking lights. |
| R3 | Point-and-click verb interface with hover labels ("Use Coffee Mug on Coffee Machine") and verb-specific cursors. |
| R4 | Pathfinding on the scene's walk polygon minus blockers. The player walks to a thing before using, taking or talking to it. |
| R5 | Interpret interactions: first matching interaction (verb + optional item + conditions) runs its actions, otherwise a default response. |
| R6 | Message boxes (speaker-coloured), dialogue choice lists, inventory window, item-on-item combining. |
| R7 | Text parser mapping typed sentences onto the same interaction system. |
| R8 | Score display, HUD variables, synthesized PC-speaker style sound effects with a mute toggle. |
| R9 | Save/restore to named server-side slots. Restart. Death screen with undo. Win screen with rank. |
| R10 | Debug mode (`?debug=1`): hotspot and walk-area overlay, variable editor, item giver, scene jumper. `?scene=<id>` starts in a given scene. |

### 6.2 Designer
| ID | Requirement |
| --- | --- |
| D1 | Open and create games. Navigator listing Settings, Scenes, Items, Characters, Dialogues, Variables, Assets. |
| D2 | **Scene editor** canvas with the shared renderer, zoom and snap. Layout tools: select, move and resize objects, actors and exits. Edit the walk polygon and blockers. Drag the spawn point and walk-to points. |
| D3 | **Art mode**: draw rect, ellipse, polygon, line, text, perspective grid and image shapes into the background or into the selected object. Layers list with reorder, duplicate and delete. Colour pickers, gradients, blink animation. |
| D4 | **Inspector**: schema-driven forms for every property, with dropdowns for references (scenes, items, objects, characters, dialogues, variables, sounds). |
| D5 | **Interaction editor**: ordered list of verb, item, conditions and actions. Nested `if/then/else` actions and `any` condition groups. |
| D6 | **Dialogue editor**: nodes with speaker lines, node actions and choices (conditions, once, actions, goto). |
| D7 | **Character editor** with an appearance picker and a live animated sprite preview in all directions. |
| D8 | **Items**, **Variables** (typed, with initial values) and **Settings** (start scene, player, intro actions, HUD, default responses) editors. |
| D9 | **Assets**: upload, list and delete PNG/JPEG/GIF/WebP images for image shapes and item icons. |
| D10 | Undo/redo (Ctrl+Z / Ctrl+Shift+Z), save (Ctrl+S), unsaved-changes guard. |
| D11 | Live validation panel (errors and warnings) with click-to-navigate. |
| D12 | Playtest in a modal from the current scene (saves first), with debug mode on. |
| D13 | Safe ID renames that update every reference in the game. |

### 6.3 Server (Express)
| ID | Requirement |
| --- | --- |
| S1 | Serve the landing page, `/play/:id`, `/designer/:id` and static modules. |
| S2 | REST API: list, get, create, save and delete games. Validate on read. Structural checks on save. |
| S3 | Atomic writes, plus a rolling history of the last 30 versions of each game. |
| S4 | Asset upload (raw image bodies, no extra middleware) with strict name and type checks. |
| S5 | Save-slot API per game. |
| S6 | Path-traversal-safe identifiers everywhere. Size limits on bodies. |

## 7. Non-functional requirements
- **Zero build**: `npm install && npm start`. Express is the only runtime dependency.
- **Performance**: 60 fps on a modest laptop. Scene switch in under 100 ms. Pathfinding in under 5 ms.
- **Testability**: game logic (core, parser, pathfinding, validation) is DOM-free and covered by
  `node --test`, including a scripted full playthrough of *Five Nines*.
- **Accessibility**: keyboard-operable runtime (verbs, choices, parser, menus). Text is DOM, not
  canvas, so it is readable and scalable.
- **Robustness**: the runtime never crashes on bad data. Unknown actions are skipped with a console
  warning, and broken references show a fallback message.
- **Browsers**: current Chrome, Firefox, Safari and Edge.

## 8. Acceptance criteria (MVP)
1. `npm start` serves the landing page, which lists *Five Nines* with Play and Design links.
2. *Five Nines* can be completed through the UI and through a scripted parser walkthrough in tests,
   reaching the win screen with the maximum score.
3. In the Designer an author can create a new game, add a scene, draw a background, place an object
   with a Look interaction, set a walk area, save and playtest it, without touching JSON.
4. Validation reports zero errors for *Five Nines*, and flags a deliberately broken reference.
5. `npm test` passes.

## 9. Risks
| Risk | Mitigation |
| --- | --- |
| Designer scope creep | Schema-driven forms: adding an action type is one schema entry plus one runtime case. |
| Art quality without artists | Vector shapes at 320×200 with nearest-neighbour scaling look deliberately retro. Image upload is the escape hatch. |
| Unwinnable games | Validator, debug panel, undo on death, and the headless walkthrough pattern. |
