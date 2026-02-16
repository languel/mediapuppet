# Mediapuppet

A drawing-first puppet editor and performance web app.

Mediapuppet is built around one stage shared by three modes:

- `editor`: draw parts, anchors, joints, springs
- `map`: create and inspect control mappings from MediaPipe-like streams
- `perform`: run mappings and physics in real-time

## Core Direction

- Editor interaction is intentionally Excalidraw-like but scoped to puppetry.
- Rigging supports Algodoo-style overlap joints: click overlap area with `J`.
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

- `V`: select/move
- `P`: draw part (freehand stroke)
- `A`: add/move anchors
- `J`: create joint
- `S`: create spring
- `M`: mapping tool
- `E`: erase part/connection/anchor
- `Space`: pan stage while dragging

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

## Simulation Controls

- `Reset Sim` restores all parts to their pre-perform pose.
- Switching from `perform` back to `editor` also resets to the pre-perform pose.
- In `perform` mode, selection is non-destructive (no direct dragging edits).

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

## Architecture Notes

See `docs/architecture-notes.md` for implementation boundaries and pedagogical framing.
