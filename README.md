# Mediapuppet

A drawing-first puppet editor and performance web app.

Mediapuppet is built around one stage shared by three modes:

- `editor`: draw parts, anchors, joints, springs
- `map`: create and inspect control mappings from MediaPipe-like streams
- `perform`: run mappings and physics in real-time

## Core Direction

- Editor interaction is intentionally Excalidraw-like but scoped to puppetry.
- Rigging supports Algodoo-style overlap joints: click overlap area with `Alt+J`.
- Physics, gravity, and mappings default to off in Editor mode.
- Mapping supports source-first and target-first flows.

## Tech Stack

- `Canvas 2D` for stage rendering and interaction
- `Matter.js` for physics simulation and constraints
- `MediaPipe-style` feature streams (simulated adapter scaffold in v0)

## Quick Start

1. Serve this folder with any static server:
   - `python3 -m http.server 8080`
2. Open `http://localhost:8080`.
3. Use top toolbar mode and tool buttons, or shortcuts.

## Tool Shortcuts

- `Alt+V`: select/move
- `Alt+P`: draw part (freehand stroke)
- `Alt+A`: add/move anchors
- `Alt+J`: create joint
- `Alt+S`: create spring
- `Alt+M`: mapping tool
- `Alt+E`: erase part/connection/anchor
- `Space`: pan stage while dragging

In `perform` mode, `Alt+V` + click/drag supports physics grab testing on dynamic parts.

## Mode + History Shortcuts

- `Alt+1`: editor mode
- `Alt+2`: map mode
- `Alt+3`: perform mode
- `Ctrl/Cmd + Z`: undo
- `Ctrl/Cmd + Shift + Z` or `Ctrl/Cmd + Y`: redo

## Selection + Transform

- Shift-click toggles multi-select for parts.
- Drag on empty stage with select tool for box select.
- Hold `Alt` while dragging on empty stage for lasso select.
- Selected parts show a transform frame with rotate handle (top) and scale handles (corners).
- Anchors and joints are individually selectable in select mode.

## Drawing Model

Part creation is stroke-based with simplification:

- open stroke -> `polyline` part
- closed stroke -> `polygon` part (filled and image-mask capable)

You can drop an image file onto a selected closed part to texture it.

## Rigging Model

`Connection` supports:

- `joint` constraints (with min/max angle and stiffness/damping)
- `spring` constraints (rest length + stiffness/damping)
- defaults are initialized from the current anchor distance to avoid startup explosions in perform mode

Anchors are local points on parts and are used by connections.
By default, anchors are also pinned to the background in perform mode.
If you map an anchor target (`world.x` / `world.y`), that pin target moves with the control signal.
When connecting two pinned anchors, keep joint length near their current distance (the app now defaults this way).
Anchors used by part-to-part joints/springs are not implicitly background-pinned unless they have an explicit pin target.

## Simulation Controls

- `Reset Sim` restores all parts to their pre-perform pose.
- `Pause Sim` freezes/resumes physics while keeping perform/map mode active.
- `Relax Now` recalculates connection rest lengths from current pose and runs iterative solver relaxation.
- Switching from `perform` back to `editor` also resets to the pre-perform pose.
- In `perform` mode, selection is non-destructive (no direct dragging edits).
- Runtime controls include overlap/collision toggle (`Allow part overlap`), viscosity (`air drag`), angular damping, and linear/angular speed limits.
- Runtime numeric controls are editable directly in all modes (not locked behind mode toggles).
- Default runtime stabilization in v0.2: overlap enabled, `airDrag=0.06`, `angularDrag=0.12`, `maxLinearSpeed=950`, `maxAngularSpeed=3.4`.

## Property Editing

- Selected part panel supports per-part physics overrides:
  - `density` (optional; takes priority over mass when set)
  - `mass`
  - `friction`
  - `restitution`
  - `part air drag` (optional override)
  - `static`
- Selected connection panel supports direct edits for:
  - `stiffness`, `damping`
  - `rest/length` (`restLength` for springs, `length` for joints)
  - `minAngle`, `maxAngle` (joints)
  - `Recalc Length` to recompute from current anchor distance after manual edits
  - presets: `string`, `spring`, `stick`

## Mapping Studio

Mapping pipeline:

`source (feature stream) -> operator -> transform -> target`

### Supported operators

- `relativeMotion`
- `normalizedMotion`
- `speed`
- `angle` (two-feature)
- `distance` (two-feature)

### Mapping capabilities

- Source-first and target-first authoring
- Anchor targets (`world.x`, `world.y`, `pinned`) in addition to part/connection/global targets
- Modal and panel workflows
- Live signal preview
- Learn-source helper (movement-based feature discovery)
- Relevant feature filtering by target property

## MediaPipe Template

Map mode includes a visual template with:

- pose skeleton
- left hand
- right hand
- face landmarks

Template landmarks are clickable for source selection.

## Data Schema (v0.2)

```js
Part: {
  id, name,
  shape: { type: "polygon" | "polyline", points, closed, source },
  transform, visual, physics, anchors
}

Connection: {
  id, kind: "joint" | "spring", a, b, config
}

Mapping: {
  id, source, operator, target, transform, ui, enabled
}

Puppet: {
  version, id, name, parts, connections, mappings, settings
}
```

The loader includes a minimal migration strategy for older JSON by backfilling missing fields.

## Starter Example

- Use **Load Example** in the app, or inspect `examples/starter-puppet.json`.
- Includes torso + arm + shoulder joint + angle mapping example.

## Autosave

- Current puppet state is autosaved to `localStorage` and restored on reload.
- File save/load still works for explicit JSON snapshots.

## Architecture Notes

See `docs/architecture-notes.md` for implementation boundaries and pedagogical framing.
