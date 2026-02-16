# Architecture Notes

This project keeps a flat `src/` structure while preserving explicit boundaries:

- `src/model.js`: Serializable document schema (`Part`, `Connection`, `Mapping`, `Puppet`) + migration.
- `src/stage.js`: Geometry and hit-testing helpers for canvas interactions.
- `src/adapters.js`: Input stream adapters and feature registries (MediaPipe + MIDI/OSC scaffolds).
- `src/mapping.js`: Operator extraction and mapping transform/evaluation engine.
- `src/physics.js`: Matter.js bridge (bodies, constraints, sync loop, joint limits).
- `src/ui.js`: DOM bindings, panel controls, list rendering, template visualization, and dialogs.
- `src/app.js`: Runtime orchestration and mode/tool behavior.

## Pedagogical Breakdown

1. **Model-first**: All runtime behavior manipulates explicit document objects, not hidden canvas state.
2. **Tool-first UX**: `editor`, `map`, and `perform` modes share one stage with minimal context switching.
3. **Composable mapping**: `source -> operator -> transform -> target`.
4. **Swap-ready runtime**: Input adapters and physics bridge are isolated so implementations can be replaced.

## Starter Example

- `examples/starter-puppet.json` demonstrates:
  - torso + arm
  - one joint connection
  - one angle-based MediaPipe mapping to arm rotation
