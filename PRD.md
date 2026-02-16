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
- Defaults should be safe and predictable: no gravity/physics/mapping until enabled.

## Scope (v0)

In scope:

- Infinite canvas stage with pan/zoom
- `Part` drawing and editing (polygon/freeform)
- Anchors, joints, and springs
- Part image drop/assignment
- Modes: `editor`, `map`, `perform`
- Mapping studio in `map` mode (MediaPipe template + mapping modal)
- Bidirectional mapping authoring (source-first and target-first)
- Runtime input adapters: keyboard/mouse baseline, MediaPipe and MIDI/OSC hooks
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
  id, name, parts, connections, mappings, settings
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

- [ ] Visual MediaPipe template rendered in map mode
- [ ] Pose skeleton feature selection
- [ ] Left/right hand feature selection
- [ ] Face feature selection
- [ ] Source-first mapping flow (MediaPipe -> puppet target)
- [ ] Target-first mapping flow (puppet target -> MediaPipe)
- [ ] Operator set: `relativeMotion`, `normalizedMotion`, `speed`, `angle`, `distance`
- [ ] Two-feature operator support (`angle`, `distance`)
- [ ] Live signal preview before confirming mapping
- [ ] Relevant feature list filtering by chosen target/property

## Tooling and UX Checklist

- [x] Tool palette with visible active tool
- [x] Shortcut map (`V`, `P`, `A`, `J`, `S`, `M`, `Space`)
- [x] Draw-part flow with immediate naming
- [x] Drag/drop image onto selected part
- [ ] Joint creation in overlap region (Algodoo-style behavior)
- [ ] Spring creation between anchors/parts
- [ ] Modal system for mapping and connection config
- [x] Settings/config panel for global toggles and defaults

## Physics and Mapping Checklist

- [ ] Matter body creation for each `Part`
- [ ] Constraint creation for `joint` and `spring`
- [ ] Sync loop: model <-> physics engine
- [ ] Mapping evaluation engine (source -> transform -> target)
- [ ] Operator extraction layer (raw landmarks -> derived signals)
- [ ] Smoothing/deadzone/invert options
- [x] Toggle behavior validated across mode switches

## Input Adapter Checklist

- [x] Mouse/keyboard adapter
- [x] MediaPipe adapter scaffold
- [x] MediaPipe feature registry (pose/hands/face landmarks with stable IDs)
- [ ] MIDI adapter scaffold
- [ ] OSC adapter scaffold
- [ ] Input "learn" capture in mapping modal

## Persistence Checklist

- [x] Export puppet JSON
- [x] Import puppet JSON
- [x] Versioned document schema field
- [ ] Minimal migration strategy for future schema changes

## Pedagogy Checklist

- [ ] Docs: explain schema and mode model clearly
- [ ] One tiny starter puppet example (torso + limb + joint)
- [ ] One mapping example (single input to rotation)
- [ ] Notes on architecture boundaries for teaching

## Milestones

### M1: Core authoring skeleton
- [x] Stage + camera controls
- [x] Tool system + shortcuts
- [x] `Part` draw/select/move

### M2: Rigging basics
- [ ] Anchors
- [ ] Joints
- [ ] Springs
- [ ] Overlap-aware joint creation

### M3: Runtime and mapping
- [x] Mode switching
- [ ] Mapping studio (template + feature selectors + modal)
- [ ] Mapping engine (operators + transform + target binding)
- [ ] Source-first and target-first map flows
- [ ] Perform loop (simulation + mappings)

### M4: I/O and polish
- [ ] Save/load
- [ ] Settings panel
- [ ] Example puppet + docs pass

## Acceptance Criteria (v0)

- [ ] User can sketch a torso part and name it.
- [ ] User can drop an image onto a part.
- [ ] User can connect overlapping parts with a joint in one gesture.
- [ ] User can map a selected MediaPipe feature to a part/connection target.
- [ ] User can start from a selected part/connection target and assign a MediaPipe feature.
- [ ] User can use at least one derived operator (`speed`, `angle`, or `distance`) in a mapping.
- [ ] User can switch to perform mode and see mapped/physical motion.
- [ ] User can save and reload the puppet without data loss in v0 fields.

## Progress Log

Use this section as implementation history.

| Date | Item | Status | Notes |
|------|------|--------|-------|
| 2026-02-16 | PRD initialized | done | Baseline scope and checklists created |
| 2026-02-16 | Mapping requirements expanded | done | Added MediaPipe template, operators, and bidirectional mapping flows |
| 2026-02-16 | M1 scaffold implemented | done | Added runnable web app skeleton with flat modules, stage pan/zoom, part draw/select/move, save/load, and mapping schema UI |
