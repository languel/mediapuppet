import {
  getAllFeatureIds,
  getFeatureIdsForStream,
  InputManager,
  MEDIAPIPE_LINKS,
  MEDIAPIPE_STREAMS,
} from "./adapters.js";
import {
  createId,
  Connection,
  Mapping,
  MAPPING_OPERATORS,
  Part,
  Puppet,
} from "./model.js";
import {
  getRelevantFeatures,
  MappingEngine,
  shouldUseSecondFeature,
} from "./mapping.js";
import { PhysicsEngine } from "./physics.js";
import {
  hitTestPart,
  localToWorld,
  nearestAnchor,
  polygonBounds,
  StageViewport,
  worldToLocal,
} from "./stage.js";
import { UIController } from "./ui.js";

const canvas = document.getElementById("stage");
const stageWrap = document.getElementById("stage-wrap");
const ctx = canvas.getContext("2d");

const inputManager = new InputManager();
const mappingEngine = new MappingEngine();
const physicsEngine = new PhysicsEngine();

const state = {
  viewport: new StageViewport(),
  puppet: new Puppet(),
  mode: "editor",
  tool: "select",
  selectedPartId: null,
  selectedConnectionId: null,
  pointer: {
    panning: null,
    drawingPart: null,
    draggingPart: null,
    draggingAnchor: null,
    linkingConnection: null,
  },
  key: {
    spaceDown: false,
  },
  imageCache: new Map(),
  latestInputFrame: null,
  latestMappingPreviews: [],
  lastTickMs: performance.now(),
  learnSession: null,
  simulationSnapshot: null,
};

const ui = new UIController(
  {
    onModeChange: setMode,
    onToolChange: setTool,
    onNewPuppet: createNewPuppet,
    onLoadExample: loadExamplePuppet,
    onSavePuppet: savePuppet,
    onLoadFile: loadPuppetFromFile,
    onRuntimeToggle: setRuntimeToggle,
    onPartNameChange: renameSelectedPart,
    onPartFillChange: recolorSelectedPart,
    onPartStrokeChange: restyleSelectedPartStroke,
    onMappingTargetTypeChanged: refreshMappingTargetItems,
    onMappingTargetPropChanged: refreshMappingFeatureOptions,
    onMappingStreamChanged: refreshMappingFeatureOptions,
    onMappingDraftChange: onMappingDraftChanged,
    onAddMapping: addMappingFromDraft,
    onLearnSource: startLearnSource,
    onOpenMappingModal: openMappingModalForCurrentDraft,
    onToggleMapping: toggleMapping,
    onRemoveMapping: removeMapping,
    onEditConnection: openConnectionConfigForId,
    onRemoveConnection: removeConnection,
    onTemplateClick: onTemplateClick,
    onConnectionModalSave: applyConnectionModal,
    onMappingModalApply: applyMappingModal,
    onResetSimulation: resetSimulation,
  },
  {
    mappingOperators: MAPPING_OPERATORS,
    streams: MEDIAPIPE_STREAMS,
    links: MEDIAPIPE_LINKS,
    getFeaturesForStream: getFeatureIdsForStream,
  }
);

setMode("editor");
setTool("select");
selectPart(null);
selectConnection(null);
refreshPanelData();
onMappingDraftChanged(ui.readMappingDraft());
captureSimulationSnapshot();
ui.setStatus("Ready. Use P for freehand parts, A for anchors, J/S for connections, and M for mapping.");

bindKeyboard();
bindCanvas();
bindFileDrop();
requestAnimationFrame(renderFrame);

function bindKeyboard() {
  window.addEventListener("keydown", (event) => {
    if (event.code === "Space") {
      state.key.spaceDown = true;
      return;
    }

    if (isTypingElement(event.target)) return;

    const shortcutTool = getShortcutTool(event);
    if (shortcutTool) {
      setTool(shortcutTool);
    }

    if (event.key === "Delete" && state.mode === "editor") {
      if (state.selectedConnectionId) {
        removeConnection(state.selectedConnectionId);
        return;
      }
      if (state.selectedPartId) {
        state.puppet.removePart(state.selectedPartId);
        selectPart(null);
        physicsEngine.invalidate();
        refreshPanelData();
        ui.setStatus("Deleted selected part.");
      }
    }
  });

  window.addEventListener("keyup", (event) => {
    if (event.code === "Space") {
      state.key.spaceDown = false;
    }
  });
}

function bindCanvas() {
  canvas.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const screen = getScreenPoint(event);
      state.viewport.zoomAt(screen.x, screen.y, event.deltaY);
    },
    { passive: false }
  );
}

function bindFileDrop() {
  canvas.addEventListener("dragover", (event) => {
    event.preventDefault();
  });

  canvas.addEventListener("drop", (event) => {
    event.preventDefault();
    const imageFile = [...(event.dataTransfer?.files ?? [])].find((file) =>
      file.type.startsWith("image/")
    );
    if (!imageFile) return;

    const world = state.viewport.screenToWorld(getScreenPoint(event));
    const part = state.selectedPartId
      ? state.puppet.getPartById(state.selectedPartId)
      : findTopPart(world);

    if (!part) {
      ui.setStatus("Select or click a closed part before dropping an image.");
      return;
    }
    if (part.shape.type !== "polygon") {
      ui.setStatus("Image masking requires a closed part (polygon).");
      return;
    }

    part.visual.imageSrc = URL.createObjectURL(imageFile);
    primeImage(part.visual.imageSrc);
    selectPart(part.id);
    ui.setStatus(`Applied texture to ${part.name}.`);
  });
}

function onPointerDown(event) {
  const screen = getScreenPoint(event);
  const world = state.viewport.screenToWorld(screen);
  updatePointerInput(screen);

  const panGesture = event.button === 1 || state.key.spaceDown;
  if (panGesture) {
    state.pointer.panning = screen;
    return;
  }

  if (state.tool === "part") {
    if (state.mode !== "editor") {
      ui.setStatus("Part drawing is available in Editor mode.");
      return;
    }
    state.pointer.drawingPart = {
      rawPoints: [{ x: world.x, y: world.y }],
      previewPoints: [{ x: world.x, y: world.y }],
      isClosed: false,
    };
    return;
  }

  if (state.tool === "select") {
    handleSelectPointerDown(world);
    return;
  }

  if (state.tool === "anchor") {
    handleAnchorPointerDown(world);
    return;
  }

  if (state.tool === "joint" || state.tool === "spring") {
    handleConnectionPointerDown(state.tool, world);
    return;
  }

  if (state.tool === "map") {
    handleMapPointerDown(world);
    return;
  }

  if (state.tool === "erase") {
    handleErasePointerDown(world);
  }
}

function onPointerMove(event) {
  const screen = getScreenPoint(event);
  const world = state.viewport.screenToWorld(screen);
  updatePointerInput(screen);

  if (state.pointer.panning) {
    const dx = screen.x - state.pointer.panning.x;
    const dy = screen.y - state.pointer.panning.y;
    state.viewport.panBy(dx, dy);
    state.pointer.panning = screen;
    return;
  }

  if (state.pointer.drawingPart) {
    appendDraftPoint(world);
    return;
  }

  if (state.pointer.draggingPart) {
    const drag = state.pointer.draggingPart;
    const part = state.puppet.getPartById(drag.partId);
    if (!part) return;
    part.transform.x = drag.startTransform.x + (world.x - drag.startWorld.x);
    part.transform.y = drag.startTransform.y + (world.y - drag.startWorld.y);
    physicsEngine.invalidate();
    return;
  }

  if (state.pointer.draggingAnchor) {
    const drag = state.pointer.draggingAnchor;
    const part = state.puppet.getPartById(drag.partId);
    if (!part) return;
    const anchor = part.anchors.find((entry) => entry.id === drag.anchorId);
    if (!anchor) return;
    const local = worldToLocal(part, world);
    anchor.x = local.x;
    anchor.y = local.y;
    physicsEngine.invalidate();
    return;
  }

  if (state.pointer.linkingConnection) {
    state.pointer.linkingConnection.currentWorld = world;
  }
}

function onPointerUp(event) {
  const world = state.viewport.screenToWorld(getScreenPoint(event));

  if (state.pointer.drawingPart) {
    appendDraftPoint(world);
    finalizePartFromStroke(state.pointer.drawingPart);
  } else if (state.pointer.linkingConnection) {
    finalizeConnectionGesture(world);
  }

  state.pointer.panning = null;
  state.pointer.drawingPart = null;
  state.pointer.draggingPart = null;
  state.pointer.draggingAnchor = null;
  state.pointer.linkingConnection = null;
}

function handleSelectPointerDown(world) {
  const part = findTopPart(world);
  const connection = findConnectionNearPoint(world, 8 / state.viewport.zoom);

  if (part) {
    selectPart(part.id);
    selectConnection(null);
    if (state.mode === "editor") {
      state.pointer.draggingPart = {
        partId: part.id,
        startWorld: world,
        startTransform: { x: part.transform.x, y: part.transform.y },
      };
    }
    return;
  }

  if (connection) {
    selectConnection(connection.id);
    selectPart(null);
    ui.setStatus(`Selected ${connection.kind} ${connection.id}.`);
    return;
  }

  selectPart(null);
  selectConnection(null);
}

function handleAnchorPointerDown(world) {
  if (state.mode !== "editor") {
    ui.setStatus("Anchor editing is available in Editor mode.");
    return;
  }

  const part = findTopPart(world);
  if (!part) {
    ui.setStatus("Anchor tool: click on a part.");
    return;
  }

  const anchorId = ensureAnchorOnPart(part, world);
  selectPart(part.id);
  state.pointer.draggingAnchor = { partId: part.id, anchorId };
  physicsEngine.invalidate();
  refreshPanelData();
  ui.setStatus(`Anchor ready on ${part.name}. Drag to reposition.`);
}

function handleConnectionPointerDown(kind, world) {
  if (state.mode !== "editor") {
    ui.setStatus(`${kind} tool is available in Editor mode.`);
    return;
  }

  if (kind === "joint") {
    const overlapParts = findPartsAtPoint(world);
    if (overlapParts.length >= 2) {
      const [partA, partB] = overlapParts;
      createConnectionBetweenParts(kind, partA, partB, world, world, true);
      ui.setStatus(`Created overlap joint between ${partA.name} and ${partB.name}.`);
      return;
    }
  }

  const part = findTopPart(world);
  if (!part) {
    ui.setStatus(`${kind} tool: click a source part.`);
    return;
  }
  const anchorId = ensureAnchorOnPart(part, world);
  state.pointer.linkingConnection = {
    kind,
    fromPartId: part.id,
    fromAnchorId: anchorId,
    startWorld: world,
    currentWorld: world,
  };
  selectPart(part.id);
  ui.setStatus(`${kind} link started. Drag/release on another part.`);
}

function finalizeConnectionGesture(world) {
  const gesture = state.pointer.linkingConnection;
  if (!gesture) return;

  const targetPart = findTopPart(world);
  if (!targetPart || targetPart.id === gesture.fromPartId) {
    ui.setStatus("Connection cancelled. Select a different target part.");
    return;
  }

  const sourcePart = state.puppet.getPartById(gesture.fromPartId);
  if (!sourcePart) return;
  createConnectionBetweenParts(
    gesture.kind,
    sourcePart,
    targetPart,
    gesture.startWorld,
    world,
    true
  );
}

function createConnectionBetweenParts(
  kind,
  sourcePart,
  targetPart,
  sourceWorldPoint,
  targetWorldPoint,
  openModal
) {
  const sourceAnchorId = ensureAnchorOnPart(sourcePart, sourceWorldPoint);
  const targetAnchorId = ensureAnchorOnPart(targetPart, targetWorldPoint);
  const sourceAnchor = sourcePart.anchors.find((anchor) => anchor.id === sourceAnchorId);
  const targetAnchor = targetPart.anchors.find((anchor) => anchor.id === targetAnchorId);
  const sourceAnchorWorld = sourceAnchor
    ? localToWorld(sourcePart, sourceAnchor)
    : { ...sourceWorldPoint };
  const targetAnchorWorld = targetAnchor
    ? localToWorld(targetPart, targetAnchor)
    : { ...targetWorldPoint };
  const distance = Math.max(0, distanceBetween(sourceAnchorWorld, targetAnchorWorld));
  const connectionDistance =
    kind === "joint" && distance < 16 / state.viewport.zoom ? 0 : distance;

  const config =
    kind === "spring"
      ? {
          stiffness: 0.18,
          damping: 0.14,
          restLength: connectionDistance,
        }
      : {
          stiffness: 0.92,
          damping: 0.08,
          length: connectionDistance,
          minAngle: -Math.PI,
          maxAngle: Math.PI,
        };

  const connection = new Connection({
    kind,
    a: { partId: sourcePart.id, anchorId: sourceAnchorId },
    b: { partId: targetPart.id, anchorId: targetAnchorId },
    config,
  });

  state.puppet.addConnection(connection);
  selectConnection(connection.id);
  physicsEngine.invalidate();
  refreshPanelData();

  if (openModal) {
    ui.openConnectionDialog(
      connection,
      `${sourcePart.name}.${sourceAnchorId}`,
      `${targetPart.name}.${targetAnchorId}`
    );
  }
}

function handleMapPointerDown(world) {
  const part = findTopPart(world);
  const connection = findConnectionNearPoint(world, 10 / state.viewport.zoom);
  const draft = ui.readMappingDraft();

  if (part) {
    selectPart(part.id);
    if (draft.flow === "target-first") {
      const next = {
        ...draft,
        target: {
          ...draft.target,
          type: "part",
          id: part.id,
          prop: draft.target.prop || "transform.rotation",
        },
      };
      ui.applyMappingDraft(next);
      refreshMappingTargetItems("part", part.id);
      refreshMappingFeatureOptions();
      ui.openMappingDialog(`${part.name} (${part.id})`);
      ui.setStatus(`Target-first mapping: selected ${part.name}. Configure modal and apply.`);
    } else {
      refreshMappingTargetItems("part", part.id);
      ui.setStatus(`Source-first mapping target set to ${part.name}.`);
    }
    return;
  }

  if (connection) {
    selectConnection(connection.id);
    if (draft.flow === "target-first") {
      const next = {
        ...draft,
        target: {
          ...draft.target,
          type: "connection",
          id: connection.id,
          prop: "config.stiffness",
        },
      };
      ui.applyMappingDraft(next);
      refreshMappingTargetItems("connection", connection.id);
      refreshMappingFeatureOptions();
      ui.openMappingDialog(`${connection.kind} ${connection.id}`);
      ui.setStatus(`Target-first mapping: selected ${connection.kind} ${connection.id}.`);
    } else {
      refreshMappingTargetItems("connection", connection.id);
      ui.setStatus(`Source-first mapping target set to ${connection.id}.`);
    }
    return;
  }

  selectPart(null);
  selectConnection(null);
  ui.setStatus("Map tool: click a part/connection to target.");
}

function handleErasePointerDown(world) {
  if (state.mode !== "editor") {
    ui.setStatus("Erase is available in Editor mode.");
    return;
  }

  const anchorHit = findClosestAnchor(world, 10 / state.viewport.zoom);
  if (anchorHit) {
    const part = state.puppet.getPartById(anchorHit.partId);
    if (part) {
      part.anchors = part.anchors.filter((anchor) => anchor.id !== anchorHit.anchorId);
      state.puppet.connections = state.puppet.connections.filter(
        (connection) =>
          !(
            (connection.a.partId === part.id && connection.a.anchorId === anchorHit.anchorId) ||
            (connection.b.partId === part.id && connection.b.anchorId === anchorHit.anchorId)
          )
      );
      physicsEngine.invalidate();
      refreshPanelData();
      ui.setStatus(`Erased anchor ${anchorHit.anchorId} and dependent connections.`);
      return;
    }
  }

  const connection = findConnectionNearPoint(world, 10 / state.viewport.zoom);
  if (connection) {
    removeConnection(connection.id);
    ui.setStatus(`Erased connection ${connection.id}.`);
    return;
  }

  const part = findTopPart(world);
  if (part) {
    state.puppet.removePart(part.id);
    if (state.selectedPartId === part.id) selectPart(null);
    physicsEngine.invalidate();
    refreshPanelData();
    ui.setStatus(`Erased part ${part.name}.`);
    return;
  }

  ui.setStatus("Erase tool: click a part, connection, or anchor.");
}

function ensureAnchorOnPart(part, worldPoint) {
  const threshold = 11 / state.viewport.zoom;
  const nearest = nearestAnchor(part, worldPoint);
  if (nearest.anchor && nearest.distance <= threshold) {
    return nearest.anchor.id;
  }
  const local = worldToLocal(part, worldPoint);
  const anchor = {
    id: createId("anchor"),
    x: local.x,
    y: local.y,
  };
  part.anchors.push(anchor);
  return anchor.id;
}

function findTopPart(worldPoint) {
  for (let i = state.puppet.parts.length - 1; i >= 0; i -= 1) {
    const part = state.puppet.parts[i];
    if (hitTestPart(part, worldPoint, { polylineTolerance: 10 / state.viewport.zoom })) {
      return part;
    }
  }
  return null;
}

function findPartsAtPoint(worldPoint) {
  const hits = [];
  for (let i = state.puppet.parts.length - 1; i >= 0; i -= 1) {
    const part = state.puppet.parts[i];
    if (hitTestPart(part, worldPoint, { polylineTolerance: 10 / state.viewport.zoom })) {
      hits.push(part);
    }
  }
  return hits;
}

function findClosestAnchor(worldPoint, tolerance) {
  let best = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const part of state.puppet.parts) {
    for (const anchor of part.anchors ?? []) {
      const world = localToWorld(part, anchor);
      const distance = distanceBetween(worldPoint, world);
      if (distance < tolerance && distance < bestDistance) {
        best = { partId: part.id, anchorId: anchor.id };
        bestDistance = distance;
      }
    }
  }
  return best;
}

function findConnectionNearPoint(worldPoint, tolerance) {
  let best = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const connection of state.puppet.connections) {
    const ends = getConnectionWorldEndpoints(connection);
    if (!ends) continue;
    const distance = pointToSegmentDistance(worldPoint, ends.a, ends.b);
    if (distance < tolerance && distance < bestDistance) {
      best = connection;
      bestDistance = distance;
    }
  }
  return best;
}

function getConnectionWorldEndpoints(connection) {
  const partA = state.puppet.getPartById(connection.a.partId);
  const partB = state.puppet.getPartById(connection.b.partId);
  if (!partA || !partB) return null;
  const anchorA = partA.anchors.find((anchor) => anchor.id === connection.a.anchorId);
  const anchorB = partB.anchors.find((anchor) => anchor.id === connection.b.anchorId);
  if (!anchorA || !anchorB) return null;
  return {
    a: localToWorld(partA, anchorA),
    b: localToWorld(partB, anchorB),
  };
}

function setMode(mode) {
  const previousMode = state.mode;
  if (previousMode !== "perform" && mode === "perform") {
    captureSimulationSnapshot();
    physicsEngine.invalidate();
  }

  state.mode = mode;
  state.puppet.settings.mode = mode;

  if (mode === "editor") {
    state.puppet.settings.physicsEnabled = false;
    state.puppet.settings.gravityEnabled = false;
    state.puppet.settings.mappingsEnabled = false;
  } else if (mode === "map") {
    state.puppet.settings.mappingsEnabled = true;
    if (!state.puppet.settings.physicsEnabled) {
      state.puppet.settings.gravityEnabled = false;
    }
  } else if (mode === "perform") {
    state.puppet.settings.physicsEnabled = true;
    state.puppet.settings.mappingsEnabled = true;
  }

  ui.setMode(mode);
  ui.setRuntime(state.puppet.settings, state.mode);

  if (mode === "perform" && physicsEngine.enabled) {
    physicsEngine.pushTransformsFromPuppet(state.puppet);
  }

  if (previousMode === "perform" && mode === "editor" && applySimulationSnapshot()) {
    ui.setStatus("Mode switched to editor. Simulation reset to pre-perform pose.");
    return;
  }
  ui.setStatus(`Mode switched to ${mode}.`);
}

function setTool(tool) {
  state.tool = tool;
  ui.setTool(tool);
  if (tool === "part") {
    ui.setStatus(
      "Part tool: draw freehand. Closed loops create polygon mask parts, open strokes create polyline parts."
    );
    return;
  }
  if (tool === "joint") {
    ui.setStatus("Joint tool: click overlap area for auto-joint or drag from one part to another.");
    return;
  }
  if (tool === "spring") {
    ui.setStatus("Spring tool: drag from one part to another.");
    return;
  }
  if (tool === "erase") {
    ui.setStatus("Erase tool: click anchor, connection, or part to remove.");
    return;
  }
  ui.setStatus(`Tool: ${tool}`);
}

function setRuntimeToggle(key, value) {
  if (state.mode === "editor") {
    ui.setStatus("Runtime toggles are available in Map/Perform modes.");
    ui.setRuntime(state.puppet.settings, state.mode);
    return;
  }
  state.puppet.settings[key] = value;
  if (key === "physicsEnabled" && !value) {
    state.puppet.settings.gravityEnabled = false;
  } else if (key === "physicsEnabled" && value) {
    captureSimulationSnapshot();
    physicsEngine.invalidate();
    if (physicsEngine.enabled) {
      physicsEngine.pushTransformsFromPuppet(state.puppet);
    }
  }
  ui.setRuntime(state.puppet.settings, state.mode);
}

function captureSimulationSnapshot() {
  state.simulationSnapshot = {
    parts: state.puppet.parts.map((part) => ({
      id: part.id,
      transform: {
        x: part.transform.x,
        y: part.transform.y,
        rotation: part.transform.rotation,
        scaleX: part.transform.scaleX,
        scaleY: part.transform.scaleY,
      },
    })),
  };
}

function applySimulationSnapshot() {
  if (!state.simulationSnapshot) return false;
  const byId = new Map(state.simulationSnapshot.parts.map((entry) => [entry.id, entry]));
  for (const part of state.puppet.parts) {
    const snapshotPart = byId.get(part.id);
    if (!snapshotPart) continue;
    part.transform.x = snapshotPart.transform.x;
    part.transform.y = snapshotPart.transform.y;
    part.transform.rotation = snapshotPart.transform.rotation;
    part.transform.scaleX = snapshotPart.transform.scaleX;
    part.transform.scaleY = snapshotPart.transform.scaleY;
  }
  physicsEngine.invalidate();
  if (physicsEngine.enabled) {
    physicsEngine.pushTransformsFromPuppet(state.puppet);
  }
  return true;
}

function resetSimulation() {
  if (!state.simulationSnapshot) {
    captureSimulationSnapshot();
  }
  if (applySimulationSnapshot()) {
    ui.setStatus("Simulation reset to pre-perform snapshot.");
  } else {
    ui.setStatus("No simulation snapshot available yet.");
  }
}

function selectPart(partId) {
  state.selectedPartId = partId;
  ui.setSelectedPart(state.puppet.getPartById(partId));
}

function selectConnection(connectionId) {
  state.selectedConnectionId = connectionId;
}

function renameSelectedPart(name) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  part.name = name || part.name;
  refreshPanelData();
}

function recolorSelectedPart(fill) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  part.visual.fill = fill;
}

function restyleSelectedPartStroke(stroke) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  part.visual.stroke = stroke;
}

function refreshPanelData() {
  refreshMappingTargetItems();
  ui.setMappings(state.puppet.mappings);
  ui.setConnections(state.puppet.connections);
}

function refreshMappingTargetItems(forceType, selectedId) {
  const draft = ui.readMappingDraft();
  const targetType = forceType ?? draft.target.type;
  const items =
    targetType === "part"
      ? state.puppet.parts.map((part) => ({ id: part.id, label: `${part.name} (${part.id})` }))
      : targetType === "connection"
        ? state.puppet.connections.map((connection) => ({
            id: connection.id,
            label: `${connection.kind} (${connection.id})`,
          }))
        : [{ id: "settings", label: "Puppet Settings" }];
  ui.setTargetItems(items, selectedId);
}

function refreshMappingFeatureOptions() {
  const draft = ui.readMappingDraft();
  const features = getRelevantFeatures({
    stream: draft.source.stream,
    targetProp: draft.target.prop,
    allFeaturesForStream: getFeatureIdsForStream,
  });
  ui.populateFeatures(features.length ? features : getFeatureIdsForStream(draft.source.stream));
}

function onMappingDraftChanged(draft) {
  refreshMappingTargetItems(draft.target.type);
  refreshMappingFeatureOptions();
  ui.setSecondFeatureEnabled(shouldUseSecondFeature(draft.operator.kind));
}

function addMappingFromDraft(draft) {
  const mapping = normalizeMappingDraft(draft);
  if (!mapping.target.prop) {
    ui.setStatus("Mapping target property is required.");
    return;
  }
  if (mapping.target.type !== "global" && !mapping.target.id) {
    ui.setStatus("Choose a concrete target item for mapping.");
    return;
  }
  if (shouldUseSecondFeature(mapping.operator.kind) && mapping.source.featureIds.length < 2) {
    ui.setStatus("This operator requires two source features.");
    return;
  }

  state.puppet.addMapping(new Mapping(mapping));
  ui.setMappings(state.puppet.mappings);
  ui.closeMappingDialog();
  ui.setStatus(
    `Mapping added: ${mapping.operator.kind} (${mapping.source.featureIds.join(", ")}) -> ${mapping.target.type}.${mapping.target.id ?? "settings"}.${mapping.target.prop}`
  );
}

function normalizeMappingDraft(draft) {
  const needsSecond = shouldUseSecondFeature(draft.operator.kind);
  const featureIds = needsSecond
    ? draft.source.featureIds.slice(0, 2)
    : draft.source.featureIds.slice(0, 1);
  return {
    source: {
      ...draft.source,
      featureIds,
    },
    operator: { ...draft.operator },
    target: { ...draft.target },
    transform: { ...draft.transform },
    ui: { authoringFlow: draft.flow ?? draft.ui?.authoringFlow ?? "source-first" },
    enabled: true,
  };
}

function toggleMapping(mappingId, enabled) {
  const mapping = state.puppet.mappings.find((entry) => entry.id === mappingId);
  if (!mapping) return;
  mapping.enabled = enabled;
  ui.setMappings(state.puppet.mappings);
}

function removeMapping(mappingId) {
  state.puppet.removeMapping(mappingId);
  ui.setMappings(state.puppet.mappings);
}

function openConnectionConfigForId(connectionId) {
  const connection = state.puppet.getConnectionById(connectionId);
  if (!connection) return;
  const fromLabel = `${connection.a.partId}.${connection.a.anchorId}`;
  const toLabel = `${connection.b.partId}.${connection.b.anchorId}`;
  ui.openConnectionDialog(connection, fromLabel, toLabel);
}

function applyConnectionModal(result) {
  const connection = state.puppet.getConnectionById(result.id);
  if (!connection) return;

  connection.config.stiffness = result.config.stiffness;
  connection.config.damping = result.config.damping;
  if (connection.kind === "spring") {
    connection.config.restLength = result.config.restLength;
  } else {
    connection.config.length = result.config.length;
    connection.config.minAngle = result.config.minAngle;
    connection.config.maxAngle = result.config.maxAngle;
  }
  ui.closeConnectionDialog();
  physicsEngine.invalidate();
  refreshPanelData();
  ui.setStatus(`Updated ${connection.kind} config.`);
}

function removeConnection(connectionId) {
  state.puppet.removeConnection(connectionId);
  if (state.selectedConnectionId === connectionId) {
    selectConnection(null);
  }
  physicsEngine.invalidate();
  refreshPanelData();
}

function openMappingModalForCurrentDraft(draft) {
  const label = `${draft.target.type}.${draft.target.id ?? "settings"}.${draft.target.prop ?? ""}`;
  ui.openMappingDialog(label);
}

function applyMappingModal(draft) {
  addMappingFromDraft(draft);
}

function startLearnSource(draft) {
  state.learnSession = {
    startedAtMs: performance.now(),
    durationMs: 1800,
    previousFrame: state.latestInputFrame?.mediapipe ?? {},
    scores: new Map(),
    operatorKind: draft.operator.kind,
  };
  ui.setStatus("Learning source... move the gesture you want to map.");
}

function updateLearnSession(nowMs) {
  if (!state.learnSession || !state.latestInputFrame?.mediapipe) return;
  const session = state.learnSession;
  const current = state.latestInputFrame.mediapipe;
  const previous = session.previousFrame;

  for (const featureId of getAllFeatureIds()) {
    const a = current[featureId];
    const b = previous[featureId];
    if (!a || !b) continue;
    const delta = Math.hypot(a.x - b.x, a.y - b.y);
    session.scores.set(featureId, (session.scores.get(featureId) ?? 0) + delta);
  }
  session.previousFrame = current;

  if (nowMs - session.startedAtMs < session.durationMs) return;

  const ranked = [...session.scores.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) {
    state.learnSession = null;
    ui.setStatus("Learn source failed: no feature movement observed.");
    return;
  }

  const first = ranked[0][0];
  const [firstStream] = first.split(".");
  const second =
    ranked.find(
      ([featureId]) =>
        featureId !== first && featureId.startsWith(`${firstStream}.`)
    )?.[0] ?? first;

  const draft = ui.readMappingDraft();
  const next = {
    ...draft,
    source: {
      ...draft.source,
      stream: firstStream,
      featureIds: shouldUseSecondFeature(session.operatorKind) ? [first, second] : [first],
    },
  };
  ui.applyMappingDraft(next);
  refreshMappingFeatureOptions();
  state.learnSession = null;
  ui.setStatus(`Learned source: ${next.source.featureIds.join(", ")}.`);
}

function onTemplateClick(normalizedPointer, clickedFeatureId) {
  inputManager.setPointerNorm(normalizedPointer);
  if (!clickedFeatureId) return;

  const [stream] = clickedFeatureId.split(".");
  const draft = ui.readMappingDraft();
  const needsSecond = shouldUseSecondFeature(draft.operator.kind);
  let featureIds = [clickedFeatureId];
  if (needsSecond) {
    const existingA = draft.source.featureIds[0];
    if (existingA && existingA !== clickedFeatureId && existingA.startsWith(`${stream}.`)) {
      featureIds = [existingA, clickedFeatureId];
    } else {
      featureIds = [clickedFeatureId, draft.source.featureIds[1] ?? clickedFeatureId];
    }
  }

  ui.applyMappingDraft({
    ...draft,
    source: {
      ...draft.source,
      stream,
      featureIds,
    },
  });
  refreshMappingFeatureOptions();
  ui.setStatus(`Selected mapping source ${clickedFeatureId}.`);
}

function createNewPuppet() {
  state.puppet = new Puppet();
  selectPart(null);
  selectConnection(null);
  setMode("editor");
  setTool("select");
  physicsEngine.invalidate();
  captureSimulationSnapshot();
  refreshPanelData();
  ui.setStatus("Created new puppet.");
}

function loadExamplePuppet() {
  state.puppet = createStarterPuppet();
  selectPart(null);
  selectConnection(null);
  setMode("editor");
  setTool("select");
  physicsEngine.invalidate();
  captureSimulationSnapshot();
  refreshPanelData();
  ui.setStatus("Loaded starter example puppet.");
}

function savePuppet() {
  const payload = JSON.stringify(state.puppet.toJSON(), null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${state.puppet.name.replace(/\s+/g, "_").toLowerCase() || "puppet"}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  ui.setStatus("Saved puppet JSON.");
}

async function loadPuppetFromFile(file) {
  const text = await file.text();
  try {
    const parsed = JSON.parse(text);
    state.puppet = Puppet.fromJSON(parsed);
    selectPart(null);
    selectConnection(null);
    setMode(state.puppet.settings.mode ?? "editor");
    setTool("select");
    physicsEngine.invalidate();
    captureSimulationSnapshot();
    refreshPanelData();
    ui.setStatus(`Loaded puppet from ${file.name}.`);
  } catch {
    ui.setStatus("Could not parse JSON file.");
  }
}

function renderFrame(nowMs) {
  resizeCanvasToContainer();
  const deltaSeconds = Math.max(0.001, (nowMs - state.lastTickMs) / 1000);
  state.lastTickMs = nowMs;

  const inputFrame = inputManager.update(nowMs);
  state.latestInputFrame = inputFrame;

  const draft = ui.readMappingDraft();
  const draftPreview = mappingEngine.previewMappingDraft(draft, inputFrame, deltaSeconds);
  ui.setMappingPreview(draftPreview);

  if (state.puppet.settings.mappingsEnabled) {
    state.latestMappingPreviews = mappingEngine.evaluateAll({
      puppet: state.puppet,
      inputFrame,
      deltaSeconds,
      applyTargets: true,
    });
  } else {
    state.latestMappingPreviews = [];
  }

  if (state.puppet.settings.physicsEnabled) {
    if (physicsEngine.enabled) {
      physicsEngine.ensureSync(state.puppet);
      for (const preview of state.latestMappingPreviews) {
        if (preview.target.type === "part") {
          physicsEngine.applyPartTargetOverride(
            preview.target.id,
            preview.target.prop,
            preview.value
          );
        }
      }
      physicsEngine.step(state.puppet, deltaSeconds);
    }
  } else if (physicsEngine.enabled) {
    physicsEngine.pushTransformsFromPuppet(state.puppet);
  }

  updateLearnSession(nowMs);
  drawScene();

  const selectedFeatures = ui.readMappingDraft().source.featureIds ?? [];
  ui.drawTemplate(inputFrame, MEDIAPIPE_STREAMS, selectedFeatures);

  requestAnimationFrame(renderFrame);
}

function drawScene() {
  state.viewport.drawGrid(ctx, canvas.width, canvas.height);
  drawConnections();
  drawParts();
  drawConnectionDraft();
  drawPartDraft();
  drawModeWatermark();
}

function drawConnections() {
  ctx.save();
  ctx.setTransform(
    state.viewport.zoom,
    0,
    0,
    state.viewport.zoom,
    state.viewport.offsetX,
    state.viewport.offsetY
  );

  for (const connection of state.puppet.connections) {
    const endpoints = getConnectionWorldEndpoints(connection);
    if (!endpoints) continue;
    const selected = connection.id === state.selectedConnectionId;
    ctx.strokeStyle =
      connection.kind === "spring"
        ? selected
          ? "#de7a3d"
          : "rgba(222,122,61,0.85)"
        : selected
          ? "#4a7ad2"
          : "rgba(74,122,210,0.86)";
    ctx.lineWidth = selected ? 2.6 : 1.8;
    ctx.setLineDash(connection.kind === "spring" ? [8, 5] : []);
    ctx.beginPath();
    ctx.moveTo(endpoints.a.x, endpoints.a.y);
    ctx.lineTo(endpoints.b.x, endpoints.b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (connection.kind === "joint") {
      const midX = (endpoints.a.x + endpoints.b.x) * 0.5;
      const midY = (endpoints.a.y + endpoints.b.y) * 0.5;
      ctx.beginPath();
      ctx.fillStyle = selected ? "#4a7ad2" : "rgba(74,122,210,0.75)";
      ctx.arc(midX, midY, selected ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawParts() {
  ctx.save();
  ctx.setTransform(
    state.viewport.zoom,
    0,
    0,
    state.viewport.zoom,
    state.viewport.offsetX,
    state.viewport.offsetY
  );

  const sortedParts = [...state.puppet.parts].sort(
    (a, b) => (a.visual.zIndex ?? 0) - (b.visual.zIndex ?? 0)
  );

  for (const part of sortedParts) {
    drawSinglePart(part);
  }
  ctx.restore();
}

function drawSinglePart(part) {
  const selected = part.id === state.selectedPartId;
  ctx.save();
  ctx.translate(part.transform.x, part.transform.y);
  ctx.rotate(part.transform.rotation);
  ctx.scale(part.transform.scaleX, part.transform.scaleY);

  const points = part.shape.points ?? [];
  const isPolygon = part.shape.type === "polygon";
  if (points.length < (isPolygon ? 3 : 2)) {
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  if (isPolygon) ctx.closePath();

  if (isPolygon) {
    ctx.globalAlpha = part.visual.opacity ?? 1;
    ctx.fillStyle = part.visual.fill ?? "#f6d08a";
    ctx.fill();

    const image = part.visual.imageSrc ? primeImage(part.visual.imageSrc) : null;
    if (image?.complete) {
      const bounds = polygonBounds(points);
      const width = bounds.maxX - bounds.minX;
      const height = bounds.maxY - bounds.minY;
      const coverScale = Math.max(width / image.width, height / image.height);
      const drawWidth = image.width * coverScale;
      const drawHeight = image.height * coverScale;
      const dx = bounds.minX + (width - drawWidth) * 0.5;
      const dy = bounds.minY + (height - drawHeight) * 0.5;
      ctx.save();
      ctx.clip();
      ctx.drawImage(image, dx, dy, drawWidth, drawHeight);
      ctx.restore();
    }
  }

  ctx.strokeStyle = selected ? "#247d6b" : part.visual.stroke ?? "#2a2b2e";
  ctx.lineWidth = selected ? 2.6 : isPolygon ? 1.6 : 2.2;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();

  for (const anchor of part.anchors ?? []) {
    ctx.beginPath();
    ctx.fillStyle = selected ? "#247d6b" : "#5e7d77";
    ctx.arc(anchor.x, anchor.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawConnectionDraft() {
  const link = state.pointer.linkingConnection;
  if (!link) return;
  ctx.save();
  ctx.setTransform(
    state.viewport.zoom,
    0,
    0,
    state.viewport.zoom,
    state.viewport.offsetX,
    state.viewport.offsetY
  );
  ctx.strokeStyle = link.kind === "spring" ? "rgba(222,122,61,0.9)" : "rgba(74,122,210,0.9)";
  ctx.lineWidth = 1.8;
  ctx.setLineDash(link.kind === "spring" ? [8, 5] : []);
  ctx.beginPath();
  ctx.moveTo(link.startWorld.x, link.startWorld.y);
  ctx.lineTo(link.currentWorld.x, link.currentWorld.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawPartDraft() {
  const draft = state.pointer.drawingPart;
  if (!draft?.previewPoints?.length) return;
  const points = draft.previewPoints;

  ctx.save();
  ctx.setTransform(
    state.viewport.zoom,
    0,
    0,
    state.viewport.zoom,
    state.viewport.offsetX,
    state.viewport.offsetY
  );
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  if (draft.isClosed && points.length >= 3) {
    ctx.closePath();
    ctx.fillStyle = "rgba(36,125,107,0.16)";
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(36,125,107,0.88)";
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();
}

function drawModeWatermark() {
  const label = `${state.mode.toUpperCase()} · ${state.tool.toUpperCase()}`;
  ctx.save();
  ctx.font = "12px Avenir Next, sans-serif";
  const metrics = ctx.measureText(label);
  const width = metrics.width + 16;
  ctx.fillStyle = "rgba(253, 249, 242, 0.9)";
  ctx.strokeStyle = "rgba(42, 43, 46, 0.3)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  roundedRectPath(ctx, canvas.width - width - 12, 12, width, 28, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#2a2b2e";
  ctx.fillText(label, canvas.width - width - 4, 30);
  ctx.restore();
}

function appendDraftPoint(worldPoint) {
  const draft = state.pointer.drawingPart;
  if (!draft) return;

  const minStep = 3 / state.viewport.zoom;
  const lastPoint = draft.rawPoints[draft.rawPoints.length - 1];
  if (distanceBetween(lastPoint, worldPoint) < minStep) return;

  draft.rawPoints.push({ x: worldPoint.x, y: worldPoint.y });
  draft.previewPoints = simplifyPolyline(draft.rawPoints, 2 / state.viewport.zoom);
  draft.isClosed = isStrokeClosed(draft.previewPoints, 14 / state.viewport.zoom);
}

function finalizePartFromStroke(draft) {
  let points = simplifyPolyline(draft.rawPoints, 2.2 / state.viewport.zoom);
  if (points.length < 2) {
    ui.setStatus("Stroke too short. Draw a longer stroke.");
    return;
  }

  const closeThreshold = 14 / state.viewport.zoom;
  const isClosed = isStrokeClosed(points, closeThreshold);
  if (isClosed && points.length >= 3) {
    if (distanceBetween(points[0], points[points.length - 1]) <= closeThreshold) {
      points = points.slice(0, -1);
    }
  }

  const bounds = polygonBounds(points);
  if (bounds.maxX - bounds.minX < 4 && bounds.maxY - bounds.minY < 4) {
    ui.setStatus("Part too small. Draw a larger stroke.");
    return;
  }

  if (isClosed) {
    const area = Math.abs(getPolygonArea(points));
    if (area < (26 / state.viewport.zoom) ** 2) {
      ui.setStatus("Closed stroke area is too small.");
      return;
    }
  }

  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerY = (bounds.minY + bounds.maxY) * 0.5;
  const localPoints = points.map((point) => ({
    x: point.x - centerX,
    y: point.y - centerY,
  }));

  const part = new Part({
    name: `Part ${state.puppet.parts.length + 1}`,
    shape: {
      type: isClosed ? "polygon" : "polyline",
      points: localPoints,
      closed: isClosed,
      source: "stroke",
    },
    transform: { x: centerX, y: centerY, rotation: 0, scaleX: 1, scaleY: 1 },
  });
  if (!isClosed) {
    part.visual.fill = "#00000000";
    part.visual.imageSrc = null;
  }

  state.puppet.addPart(part);
  selectPart(part.id);
  physicsEngine.invalidate();
  refreshPanelData();
  ui.setStatus(
    isClosed
      ? `Created closed part ${part.name}.`
      : `Created polyline part ${part.name}. Close loop for fill/mask behavior.`
  );
}

function resizeCanvasToContainer() {
  const rect = stageWrap.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

function updatePointerInput(screen) {
  const rect = canvas.getBoundingClientRect();
  inputManager.setPointerNorm({
    x: (screen.x || 0) / Math.max(1, rect.width),
    y: (screen.y || 0) / Math.max(1, rect.height),
  });
}

function primeImage(src) {
  if (!src) return null;
  let image = state.imageCache.get(src);
  if (!image) {
    image = new Image();
    image.src = src;
    state.imageCache.set(src, image);
  }
  return image;
}

function openMappingModalForTarget(targetType, targetId, prop) {
  const draft = ui.readMappingDraft();
  ui.applyMappingDraft({
    ...draft,
    flow: "target-first",
    target: { ...draft.target, type: targetType, id: targetId, prop },
  });
  refreshMappingTargetItems(targetType, targetId);
  refreshMappingFeatureOptions();
  ui.openMappingDialog(`${targetType}.${targetId}.${prop}`);
}

function getShortcutTool(event) {
  const toolByCode = {
    KeyV: "select",
    KeyP: "part",
    KeyA: "anchor",
    KeyJ: "joint",
    KeyS: "spring",
    KeyM: "map",
    KeyE: "erase",
  };
  if (toolByCode[event.code]) return toolByCode[event.code];
  const key = String(event.key ?? "").toLowerCase();
  const toolByKey = {
    v: "select",
    p: "part",
    a: "anchor",
    j: "joint",
    s: "spring",
    m: "map",
    e: "erase",
  };
  return toolByKey[key] ?? null;
}

function getScreenPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function isTypingElement(target) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

function simplifyPolyline(points, epsilon) {
  if (points.length <= 2) return points.slice();
  const simplified = simplifyPolylineRdp(points, epsilon);
  if (simplified.length < 2) return [points[0], points[points.length - 1]];
  return simplified;
}

function simplifyPolylineRdp(points, epsilon) {
  if (points.length < 3) return points.slice();

  let maxDistance = 0;
  let maxIndex = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = perpendicularDistance(points[i], first, last);
    if (distance > maxDistance) {
      maxDistance = distance;
      maxIndex = i;
    }
  }

  if (maxDistance > epsilon) {
    const left = simplifyPolylineRdp(points.slice(0, maxIndex + 1), epsilon);
    const right = simplifyPolylineRdp(points.slice(maxIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function perpendicularDistance(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) return distanceBetween(point, start);
  const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy);
  return distanceBetween(point, { x: start.x + t * dx, y: start.y + t * dy });
}

function isStrokeClosed(points, threshold) {
  if (!points || points.length < 3) return false;
  return distanceBetween(points[0], points[points.length - 1]) <= threshold;
}

function getPolygonArea(points) {
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += points[j].x * points[i].y - points[i].x * points[j].y;
  }
  return area * 0.5;
}

function pointToSegmentDistance(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return distanceBetween(point, a);
  const t = clamp(
    ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy),
    0,
    1
  );
  return distanceBetween(point, { x: a.x + t * dx, y: a.y + t * dy });
}

function distanceBetween(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundedRectPath(context, x, y, width, height, radius) {
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
}

function createStarterPuppet() {
  const puppet = new Puppet({ name: "Starter Puppet" });

  const torso = new Part({
    name: "Torso",
    shape: {
      type: "polygon",
      points: [
        { x: -48, y: -70 },
        { x: 52, y: -62 },
        { x: 46, y: 72 },
        { x: -56, y: 68 },
      ],
      closed: true,
      source: "example",
    },
    transform: { x: -20, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
  });

  const arm = new Part({
    name: "Arm",
    shape: {
      type: "polygon",
      points: [
        { x: -16, y: -52 },
        { x: 16, y: -52 },
        { x: 22, y: 54 },
        { x: -18, y: 54 },
      ],
      closed: true,
      source: "example",
    },
    transform: { x: 90, y: -12, rotation: 0.15, scaleX: 1, scaleY: 1 },
  });

  torso.anchors.push({ id: createId("anchor"), x: 45, y: -22 });
  arm.anchors.push({ id: createId("anchor"), x: -14, y: -35 });

  puppet.addPart(torso);
  puppet.addPart(arm);

  const joint = new Connection({
    kind: "joint",
    a: { partId: torso.id, anchorId: torso.anchors[0].id },
    b: { partId: arm.id, anchorId: arm.anchors[0].id },
    config: {
      stiffness: 0.9,
      damping: 0.06,
      length: 0,
      minAngle: -1.4,
      maxAngle: 1.2,
    },
  });
  puppet.addConnection(joint);

  const mapping = new Mapping({
    source: {
      device: "mediapipe",
      stream: "pose",
      featureIds: ["pose.rightWrist", "pose.rightElbow"],
      channel: "x",
    },
    operator: { kind: "angle", options: {} },
    target: {
      type: "part",
      id: arm.id,
      prop: "transform.rotation",
    },
    transform: {
      inMin: -1,
      inMax: 1,
      outMin: -1.2,
      outMax: 1.2,
      smooth: 0.12,
      deadzone: 0.03,
      invert: false,
      curve: "linear",
    },
    ui: { authoringFlow: "source-first" },
  });
  puppet.addMapping(mapping);

  return puppet;
}

// Debug hooks.
window.__mediapuppet = {
  getState: () => state,
  openMappingModalForTarget,
};
