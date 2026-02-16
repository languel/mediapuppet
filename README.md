# Mediapuppet

A puppet editor and performance web app.

Mediapuppet is drawing-first: you sketch puppet parts directly on an infinite stage, connect them with joints/springs, and perform them live with camera/body tracking, MIDI/OSC, or mouse/keyboard input.

## Direction

- Editor UX should feel like a simpler, focused Excalidraw for puppet authoring.
- Rigging should feel immediate, like Algodoo: draw where parts overlap to attach them.
- The same canvas is used for `editor`, `map`, and `perform` modes.
- Physics, gravity, and mappings are off by default until `perform` or explicit `map` mode.
- Mapping should be MediaPipe-first with a visual template for pose, hands, and face.
- Mapping authoring should support both directions: source-first and target-first.

## Technologies

- `p5js` for drawing and stage interaction
- `matterjs` for physics constraints and simulation
- `mediapipe` for motion/control inputs

## Quick Start

This repo now includes a minimal runnable scaffold.

1. Serve the folder with any static server (for example: `python3 -m http.server 8080`).
2. Open `http://localhost:8080` in a browser.
3. Use `P` to draw parts, `V` to select/move, and mode buttons to switch `editor`/`map`/`perform`.

Current implemented baseline:

- Infinite stage with pan (`Space` + drag or middle-mouse drag) and wheel zoom
- Draw/select/move parts
- Part naming and fill editing
- Drag/drop image onto selected part
- Mapping schema panel (MediaPipe stream/feature/operator to target binding records)
- JSON save/load

## Interaction Model (v0)

Primary interaction is tool-based drawing with shortcuts:

- `V`: select/move
- `P`: draw part (polygon/freeform)
- `A`: add/move anchor
- `J`: draw joint
- `S`: draw spring
- `M`: mapping tool (open map modal / input learn)
- `Space`: pan canvas

Authoring flow:

1. Draw a shape to create a `Part` (example: quadrangle named `torso`).
2. Name it immediately; optional style/image assignment.
3. Drop an image onto the part to texture/collage it.
4. Draw joints/springs between parts (especially in overlap regions).
5. Open mapping modal to connect inputs to part/connection properties.
6. In map mode, select a MediaPipe feature/operator and bind it to puppet targets.

## Mode Model

- `editor`: drawing and structural editing only
- `map`: mapping UI active, input-learn enabled
- `perform`: mappings + physics simulation live

Default toggles:

```js
{
  mode: "editor",
  physicsEnabled: false,
  gravityEnabled: false,
  mappingsEnabled: false
}
```

## Mapping Studio (v0)

The map mode uses a visual template and feature lists as the main entry point.

- Visual template panel: pose skeleton, left hand, right hand, face landmarks
- Feature picker: stream-aware lists (`pose`, `leftHand`, `rightHand`, `face`)
- Operator picker: choose how raw landmarks become control signals
- Target picker: choose `Part`, `Connection`, or global puppet property
- Live preview: show current operator output before binding

Supported mapping operators (initial set):

- `relativeMotion`
- `normalizedMotion`
- `speed`
- `angle`
- `distance`

Two equal workflows:

1. Source-first: choose MediaPipe feature(s) and operator, then pick puppet target.
2. Target-first: click part/spring/joint property first, then choose MediaPipe source from relevant list.

## Schema (v0)

```js
class Part {
  id;                 // "part_12"
  name;               // "torso"
  shape;              // { type: "polygon", points: [{x, y}, ...] }
  transform;          // { x, y, rotation, scaleX, scaleY }
  visual;             // { stroke, fill, imageSrc, imageFit, opacity, zIndex }
  physics;            // { mass, friction, restitution, isStatic }
  anchors;            // [{ id, x, y }] local points
}

class Connection {
  id;
  kind;               // "joint" | "spring"
  a;                  // { partId, anchorId }
  b;                  // { partId, anchorId }
  config;             // joint/spring configuration values
}

class Mapping {
  id;
  source;             // { device, stream, featureIds, channel }
                      // e.g. { device: "mediapipe", stream: "pose", featureIds: ["pose.leftWrist"], channel: "x" }
  operator;           // { kind, options }
                      // kinds: "relativeMotion" | "normalizedMotion" | "speed" | "angle" | "distance"
  target;             // { type: "part|connection|global", id, prop }
  transform;          // { inMin, inMax, outMin, outMax, smooth, deadzone, invert, curve }
  ui;                 // { authoringFlow: "source-first|target-first" }
  enabled;
}

class Puppet {
  id;
  name;
  parts;              // Part[]
  connections;        // Connection[]
  mappings;           // Mapping[]
  settings;           // mode + runtime toggles and global options
}
```

## Inspiration

- Animata: https://www.web3.lu/animata/
- Manual Input sessions (Golan Levin)
- Lotte Reiniger silhouette animation

The goal is expressive real-time puppet performance with minimal authoring friction.
