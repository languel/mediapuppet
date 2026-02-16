# Mediapuppet PRD

## Purpose

Define and track a minimal, drawing-first web app for creating and performing puppets.

## Product Goals

- Build a useful live puppet tool, not just a prototype.
- Keep implementation clean and modular without deep folder hierarchy.
- Keep interaction immediate: draw parts, draw links, map controls, perform.
- Make architecture teachable and easy to explain.

## Design Principles

- Drawing is the primary metaphor.
- Tool switching is fast (keyboard + palette).
- Editor and perform happen on the same stage with mode toggles.
- Defaults are safe and predictable: no gravity/physics/mapping until enabled.

## Scope (v0)

In scope:

- Infinite canvas stage with pan/zoom
- `Part` drawing/editing via freehand strokes with dynamic simplification
- Anchors, joints, and springs
- Part image drop/assignment
- Modes: `editor`, `map`, `perform`
- Mapping studio in `map` mode (MediaPipe template + modal/panel controls)
- Bidirectional mapping authoring (source-first and target-first)
- Runtime input adapters: keyboard/mouse baseline, MediaPipe + MIDI/OSC scaffolds
- JSON save/load for puppet documents

Out of scope (v0):

- Multi-user collaboration
- Timeline animation editor
- Complex layer/group systems
- Plugin system

## Canonical Data Model (v0)

- [x] `Part`
- [x] `Connection` (`joint` and `spring`)
- [x] `Mapping`
- [x] `Puppet`
- [x] Stable ID generation and serialization format
- [x] Mapping operator schema with support for one-feature and two-feature signals
- [x] Minimal migration strategy for older saved files

Reference:

```js
Part: {
  id, name, shape, transform, visual, physics, anchors
}
Connection: {
  id, kind, a, b, config
}
Mapping: {
  id, source, operator, target, transform, ui, enabled
}
Puppet: {
  version, id, name, parts, connections, mappings, settings
}
```

## Mode Behavior

- [x] `editor`: edit tools active, simulation off, mapping off
- [x] `map`: mapping UI/input-learn active, mapping on, simulation optional
- [x] `perform`: mapping + simulation active, editing mostly locked
- [x] Single source of truth for mode state and runtime toggles

Default runtime settings:

```js
{
  mode: "editor",
  physicsEnabled: false,
  gravityEnabled: false,
  mappingsEnabled: false
}
```

## Mapping System Requirements (v0)

- [x] Visual MediaPipe template rendered in map mode
- [x] Pose skeleton feature selection
- [x] Left/right hand feature selection
- [x] Face feature selection
- [x] Source-first mapping flow (MediaPipe -> puppet target)
- [x] Target-first mapping flow (puppet target -> MediaPipe)
- [x] Anchor target mapping (`world.x`, `world.y`, `pinned`)
- [x] Operator set: `relativeMotion`, `normalizedMotion`, `speed`, `angle`, `distance`
- [x] Two-feature operator support (`angle`, `distance`)
- [x] Live signal preview before confirming mapping
- [x] Relevant feature list filtering by chosen target/property

## Tooling and UX Checklist

- [x] Tool palette with visible active tool
- [x] Shortcut map (`Alt+V`, `Alt+P`, `Alt+A`, `Alt+J`, `Alt+S`, `Alt+M`, `Space`)
- [x] Mode shortcuts (`Alt+1`, `Alt+2`, `Alt+3`) for editor/map/perform
- [x] Undo/redo shortcuts (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`)
- [x] Perform-mode grab mechanics with select tool (`Alt+V`) for live physics testing
- [x] Shortcut map includes erase (`Alt+E`) and non-destructive perform interaction
- [x] Draw-part flow with immediate naming
- [x] Freehand/polyline stroke capture for part creation
- [x] Dynamic curve simplification while drawing
- [x] Closed-loop detection to create filled/maskable polygon parts
- [x] Drag/drop image onto selected part
- [x] Joint creation in overlap region (Algodoo-style behavior)
- [x] Spring creation between anchors/parts
- [x] Modal system for mapping and connection config
- [x] Settings/config panel for global toggles and defaults
- [x] Reset simulation control (restore pre-perform pose)
- [x] Pause simulation control (freeze/resume in map/perform)
- [x] Relax/recalculate control (recompute constraint lengths from current pose + iterative solver settle)
- [x] Runtime numeric controls editable directly from panel
- [x] Select-mode anchor and joint picking (not hidden behind part hit priority)
- [x] Multi-select via shift-click
- [x] Box select drag in select mode
- [x] Lasso select drag in select mode (`Alt+drag`)
- [x] Transform frame with rotate + scale handles
- [x] Selected Part physics editor (density/mass/friction/restitution/airDrag/static)
- [x] Selected Connection quick editor (stiffness/damping/length/angles)
- [x] Selected Connection recalc-length action (from current anchor distance)
- [x] Selected Connection presets (`string`, `spring`, `stick`)

## Physics and Mapping Checklist

- [x] Matter body creation for each `Part`
- [x] Constraint creation for `joint` and `spring`
- [x] Sync loop: model <-> physics engine
- [x] Mapping evaluation engine (source -> transform -> target)
- [x] Operator extraction layer (raw landmarks -> derived signals)
- [x] Smoothing/deadzone/invert options
- [x] Toggle behavior validated across mode switches
- [x] Runtime stabilization controls (overlap toggle, air drag, angular damping, speed limits)

## Input Adapter Checklist

- [x] Mouse/keyboard adapter
- [x] MediaPipe adapter scaffold
- [x] MediaPipe feature registry (pose/hands/face landmarks with stable IDs)
- [x] MIDI adapter scaffold
- [x] OSC adapter scaffold
- [x] Input "learn" capture flow for mapping authoring

## Persistence Checklist

- [x] Export puppet JSON
- [x] Import puppet JSON
- [x] Versioned document schema field
- [x] Minimal migration strategy for future schema changes
- [x] localStorage autosave + restore of current puppet state

## Pedagogy Checklist

- [x] Docs explain schema and mode model clearly (`README.md`)
- [x] One tiny starter puppet example (torso + limb + joint)
- [x] One mapping example (single input to rotation)
- [x] Notes on architecture boundaries for teaching (`docs/architecture-notes.md`)

## Milestones

### M1: Core authoring skeleton
- [x] Stage + camera controls
- [x] Tool system + shortcuts
- [x] `Part` draw/select/move

### M2: Rigging basics
- [x] Anchors
- [x] Anchors pin to background by default in perform mode
- [x] Joints
- [x] Springs
- [x] Overlap-aware joint creation

### M3: Runtime and mapping
- [x] Mode switching
- [x] Mapping studio (template + feature selectors + modal)
- [x] Mapping engine (operators + transform + target binding)
- [x] Source-first and target-first map flows
- [x] Perform loop (simulation + mappings)

### M4: I/O and polish
- [x] Save/load
- [x] Settings panel
- [x] Example puppet + docs pass

## Acceptance Criteria (v0)

- [x] User can sketch a torso part and name it.
- [x] User can draw an open stroke that becomes a selectable polyline part.
- [x] User can draw a closed stroke that becomes a filled/maskable polygon part.
- [x] User can drop an image onto a part.
- [x] User can connect overlapping parts with a joint in one gesture.
- [x] User can map a selected MediaPipe feature to a part/connection target.
- [x] User can start from a selected part/connection target and assign a MediaPipe feature.
- [x] User can use at least one derived operator (`speed`, `angle`, or `distance`) in a mapping.
- [x] User can switch to perform mode and see mapped/physical motion.
- [x] User can reset simulation to pre-perform pose for continued editing.
- [x] User can save and reload the puppet without data loss in v0 fields.

## Progress Log

| Date | Item | Status | Notes |
|------|------|--------|-------|
| 2026-02-16 | PRD initialized | done | Baseline scope and checklists created |
| 2026-02-16 | Mapping requirements expanded | done | Added MediaPipe template, operators, and bidirectional mapping flows |
| 2026-02-16 | M1 scaffold implemented | done | Added runnable web app skeleton with flat modules, stage pan/zoom, part draw/select/move, save/load, and mapping schema UI |
| 2026-02-16 | Stroke-based part drawing implemented | done | Replaced rectangle draft with simplified freehand/polyline capture; closed loops become polygon mask containers |
| 2026-02-16 | Full v0 implementation completed | done | Added rigging tools, modal workflows, mapping engine, input learning, physics integration, adapter scaffolds, migration, and starter example docs/assets |
| 2026-02-16 | Perform stability + reset/erase pass | done | Initialized spring/joint distances from actual anchor spacing, added reset simulation control, and added erase tool flow |
| 2026-02-16 | Runtime stabilization + history shortcuts pass | done | Added overlap-safe runtime controls, damping/speed constraints, undo/redo stack + buttons, and mode shortcuts (`1`/`2`/`3`) |
| 2026-02-16 | Anchor world-pinning + anchor mapping targets | done | Anchors now pin to background by default in perform mode and can be driven via mapping targets (`anchor.world.x/y`) |
| 2026-02-16 | Physics regression fix + perform grab + autosave | done | Disabled implicit pinning for anchors already in part-to-part constraints, added perform grab with `V`, and added localStorage draft restore |
| 2026-02-16 | Select/transform + relax stabilization pass | done | Added Alt-modified shortcuts, anchor/connection selection priority, shift+box+lasso selection, rotate/scale handles, pause/relax controls, and damped pin correction |
