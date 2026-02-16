Original prompt: basics seem to be there but when loading the example or building anything parts starts spinning wildly. we probably need viscosity or friction and to make it ok for parts to overlap. focus on 2d and impose constraints as necessary. make them editable/togglable

we need undo/redo anand shortcuts for editor/perform/map

## Work Log
- Initialized continuation pass to finish requested stability + UX controls end-to-end.
- Loaded napkin and existing source state.
- Identified remaining gaps: missing undo/redo stack, missing mode shortcuts, and missing user-facing runtime damping/overlap constraints.

## TODO
- Add runtime controls for overlap/collision, viscosity (air drag), angular damping, and speed clamps.
- Wire runtime controls through UI controller and puppet settings.
- Implement undo/redo history stack with keyboard shortcuts.
- Add mode keyboard shortcuts for editor/map/perform.
- Verify in browser (Playwright loop + screenshot + console) and update docs.
- Implemented runtime stabilization controls in UI/model/physics: overlap toggle, viscosity (air drag), angular damping, max linear speed, max angular speed.
- Added overlap-safe collision grouping and per-step velocity constraints in physics engine.
- Added undo/redo UI buttons and keyboard handling (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y).
- Added mode shortcuts (1 editor, 2 map, 3 perform).
- Added snapshot-based history stack with state restore and button enable/disable handling.
- Added `window.render_game_to_text` debug hook for deterministic smoke checks.
- Ran Playwright web-game client against local server (3 iterations). Screenshots and state output generated; no console error files emitted.
- Ran targeted Playwright validation for requested features:
  - Load example -> switch to perform (`3`) -> no runaway rotation observed in sampled frames.
  - Switch back to editor (`1`) -> simulation reset restored pre-perform pose.
  - Drew a part, verified undo (`Meta/Ctrl+Z`) decremented part count, redo (`Meta/Ctrl+Shift+Z`) restored it.
  - Verified mode shortcuts (`1`/`2`/`3`) update mode state.
  - Console errors: none.

## Remaining TODOs
- Tune default damping/speed values with real puppets after more user trials.
- Consider grouping rapid text-color/name edits into coalesced history transactions.
- Fixed keyboard handling so global undo/redo is ignored while typing in input/select fields (native field undo remains intact).
- Re-ran web-game Playwright smoke loop after shortcut fix; build still stable.
- Implemented anchor world-pinning semantics: anchors now behave as background pins in perform mode by default.
- Added anchor mapping target type (`anchor`) with properties `world.x`, `world.y`, `pinned`.
- Updated mapping application to resolve anchor targets and create explicit anchor pin world coordinates when mapped.
- Added `Puppet.getAnchorTarget` and `Puppet.removeAnchor`; updated mapping cleanup when removing parts/anchors.
- Updated map tool targeting to include anchors, plus anchor target item listing in Mapping Studio.
- Added anchor defaults for newly created anchors (`pinned: true`, `pin: null`) and migration/normalization for loaded docs.
- Updated physics pin behavior to keep model anchor points fixed to world targets each simulation step.
- Updated starter example joint length to initial anchor distance to avoid contradictory constraints with pinned anchors.
- Validation: default example anchor drift in perform mode measured as 0; mapped anchor world.x responds to control input (large x delta when pointer moves).
- Resolved anchor/frame mismatch in runtime by enforcing anchor pin targets against model anchor world coordinates during physics step.
- Final validation (Playwright): default example anchor drift in perform mode = 0; mapped anchor control delta with pointer movement ≈ 134.7 px.
- Final re-validation after source-first map-target UX alignment:
  - anchor drift in default example perform run = 0
  - mapped anchor world.x responds to control input with ~134.7 px delta
- Addressed physics regression from anchor pinning:
  - implicit background pinning now excludes anchors already participating in part-to-part joint/spring constraints
  - explicit pinned anchors (mapped `world.x/y` targets) remain active
- Added perform-mode grab mechanics using `V/select`:
  - pointer-down on part in perform creates temporary physics grab constraint
  - pointer move updates grab target
  - pointer-up/mode switch/tool switch releases grab
- Added localStorage persistence:
  - autosave loop writes current puppet state periodically
  - beforeunload forces save
  - app restores last saved puppet on startup
- Validation:
  - with gravity enabled, connected parts now fall normally (large +Y deltas)
  - perform grab moves part strongly when dragging over actual part position (~220px x delta in test)
  - localStorage restore after reload returns expected part count/state
- Final checks: `node --check` clean across core modules and Playwright web-game smoke loop passes after physics/grab/autosave changes.
- Implemented shortcut conflict fix:
  - Tool/mode shortcuts now require `Alt` modifier (`Alt+V`, `Alt+P`, `Alt+1/2/3`, etc.) to avoid interfering with text/number field editing.
- Implemented selection/transform UX pass:
  - Select-mode hit priority now: transform handles -> anchors -> connections -> parts.
  - Anchors and joints are selectable in select mode.
  - Added `selectedPartIds` multi-selection model with shift-click toggle.
  - Added box-select drag (empty space) and lasso select (`Alt+drag`).
  - Added transform frame with rotate handle + corner scale handles for selected parts.
- Implemented simulation controls and stabilization pass:
  - Added runtime `Pause Sim` and `Relax Now` controls (+ iterations input).
  - Relax recalculates connection lengths from current pose and runs iterative solver settling.
  - Pin correction now applies damped averaged correction per body (instead of sequential per-anchor shifts) to reduce oscillation.
  - Joint limit correction softened to reduce angular jitter.
  - Pin defaults adjusted to softer stiffness/damping for stability.
- Updated visual defaults:
  - Anchors now render in red/orange family by default.
  - Joints retain distinct blue styling for better contrast.
- Validation run:
  - `node --check` clean for `src/app.js`, `src/physics.js`, `src/ui.js`, `src/model.js`.
  - Web-game Playwright smoke client rerun after final edits (`output/web-game-postfix`), no console error files.
  - Targeted Playwright checks (custom script):
    - typing in fields no longer triggers tool switch (`toolAfterTyping: select`)
    - anchor selection works (`selectedAnchor` populated)
    - joint/connection selection works (`selectedConnectionId` populated)
    - shift multi-select works (`selectedCountShift: 2`)
    - box select works (`selectedCountBox: 2`)
    - rotate/scale handles mutate transforms (`rotationDelta` and `scaleDelta` > 0)
    - with gravity enabled in perform mode, parts fall (`yDelta` positive)
    - pause + relax controls toggle/hold paused state as expected
  - Lasso selection check (custom script) selects a single part as expected.

## Remaining TODOs
- Tune default pin/joint damping constants further on larger user-authored puppets.
- Decide whether lasso should use modifier in select tool or be a dedicated tool in palette.
- Consider per-anchor inspector controls (pin toggle + explicit pin target editing) in side panel.

## Follow-up Pass (Property Editors + Runtime Editability)
- Added in-panel part physics controls under Selected Part:
  - density, mass, friction, restitution, part air drag override, static toggle
- Added in-panel selected connection controls:
  - stiffness, damping, rest/length, minAngle, maxAngle (angles disabled for springs)
- Runtime controls are now editable from panel in all modes:
  - removed editor lock from runtime handlers
  - removed disabled state for runtime numeric/toggle inputs
  - kept pause/relax/reset disabled when physics is off
- Added robust numeric parsing guards so partial/invalid input does not corrupt settings.
- Added density support to physics body sync:
  - if density is set and > 0, use `Matter.Body.setDensity`
  - otherwise fallback to mass-based behavior
- Validation (Playwright targeted run):
  - editor-mode runtime values (`airDrag`, `angularDrag`, speed limits) update successfully
  - selected part physics edits persist into model
  - selected connection quick edits persist into model
  - perform-mode runtime edits still update successfully
  - console/page errors: none

## Follow-up Pass (Connection Recalc + Presets)
- Added Selected Connection actions in panel:
  - `Recalc Length` button (recomputes length/rest length from current anchor distance)
  - preset selector + `Apply Preset` button (`string`, `spring`, `stick`)
- Presets now apply stiffness+damping and set length/rest length to current distance while preserving joint angle limits.
- Added app callbacks:
  - `onConnectionPreset`
  - `onConnectionRecalcLength`
- Added helper logic:
  - `getConnectionDistanceFromCurrentPose(connection)`
  - `getConnectionPresetValues(kind, presetKey, distance)`
- Validation (Playwright targeted run):
  - select connection, apply `stick` preset -> stiffness/damping updated
  - manually edit length
  - press `Recalc Length` -> length restored to actual anchor distance
  - selected connection remained active; no console/page errors
