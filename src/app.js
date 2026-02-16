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
  pointInPolygon,
  polygonBounds,
  StageViewport,
  worldToLocal,
} from "./stage.js";
import { UIController } from "./ui.js";

const canvas = document.getElementById("stage");
const stageWrap = document.getElementById("stage-wrap");
const ctx = canvas.getContext("2d");
const LOCAL_STORAGE_KEY = "mediapuppet:autosave:v1";
const ANCHOR_COLOR = "#d05a47";
const ANCHOR_SELECTED_COLOR = "#b23f2e";
const JOINT_COLOR = "rgba(77, 125, 220, 0.9)";
const JOINT_SELECTED_COLOR = "#3d66c8";

const inputManager = new InputManager();
const mappingEngine = new MappingEngine();
const physicsEngine = new PhysicsEngine();

const state = {
  viewport: new StageViewport(),
  puppet: new Puppet(),
  mode: "editor",
  tool: "select",
  selectedPartIds: [],
  selectedPartId: null,
  selectedConnectionId: null,
  selectedAnchor: null,
  pointer: {
    panning: null,
    drawingPart: null,
    draggingParts: null,
    draggingAnchor: null,
    linkingConnection: null,
    selectionGesture: null,
    transforming: null,
    grabbingPart: null,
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
  history: {
    undo: [],
    redo: [],
    maxEntries: 120,
    suspended: false,
  },
  autosave: {
    lastPersistMs: 0,
    lastPayload: "",
  },
};

const ui = new UIController(
  {
    onModeChange: setMode,
    onToolChange: setTool,
    onUndo: undo,
    onRedo: redo,
    onNewPuppet: createNewPuppet,
    onLoadExample: loadExamplePuppet,
    onSavePuppet: savePuppet,
    onLoadFile: loadPuppetFromFile,
    onRuntimeToggle: setRuntimeToggle,
    onPartNameChange: renameSelectedPart,
    onPartFillChange: recolorSelectedPart,
    onPartStrokeChange: restyleSelectedPartStroke,
    onPartPhysicsChange: setSelectedPartPhysics,
    onConnectionPropertyChange: setSelectedConnectionProperty,
    onConnectionPreset: applyConnectionPreset,
    onConnectionRecalcLength: recalcSelectedConnectionLength,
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
    onPauseSimulation: toggleSimulationPause,
    onRelaxSimulation: relaxSimulation,
  },
  {
    mappingOperators: MAPPING_OPERATORS,
    streams: MEDIAPIPE_STREAMS,
    links: MEDIAPIPE_LINKS,
    getFeaturesForStream: getFeatureIdsForStream,
  }
);

const restoredFromLocalStorage = restorePuppetFromLocalStorage();
setMode(
  restoredFromLocalStorage ? state.puppet.settings.mode ?? "editor" : "editor",
  {
    applyDefaults: !restoredFromLocalStorage,
    skipSnapshot: true,
  }
);
setTool("select");
selectPart(null);
selectConnection(null);
refreshPanelData();
onMappingDraftChanged(ui.readMappingDraft());
captureSimulationSnapshot();
resetHistory();
ui.setStatus(
  restoredFromLocalStorage
    ? "Restored last draft from localStorage."
    : "Ready. Use Alt+P for freehand parts, Alt+A for anchors, Alt+J/Alt+S for connections, and Alt+M for mapping."
);

bindKeyboard();
bindCanvas();
bindFileDrop();
bindLifecycle();
requestAnimationFrame(renderFrame);

function bindKeyboard() {
  window.addEventListener("keydown", (event) => {
    if (isTypingElement(event.target)) return;

    if (event.code === "Space") {
      state.key.spaceDown = true;
      event.preventDefault();
      return;
    }

    if (handleHistoryShortcut(event)) return;

    if (handleModeShortcut(event)) return;

    const shortcutTool = getShortcutTool(event);
    if (shortcutTool) {
      event.preventDefault();
      setTool(shortcutTool);
      return;
    }

    if (event.key === "Delete" && state.mode === "editor") {
      if (state.selectedConnectionId) {
        recordHistoryCheckpoint();
        removeConnection(state.selectedConnectionId);
        return;
      }
      if (state.selectedAnchor) {
        recordHistoryCheckpoint();
        state.puppet.removeAnchor(state.selectedAnchor.partId, state.selectedAnchor.anchorId);
        selectAnchor(null);
        physicsEngine.invalidate();
        refreshPanelData();
        updateHistoryButtons();
        ui.setStatus("Deleted selected anchor.");
        return;
      }
      if (state.selectedPartIds.length) {
        recordHistoryCheckpoint();
        const removedCount = state.selectedPartIds.length;
        for (const partId of state.selectedPartIds) {
          state.puppet.removePart(partId);
        }
        setSelectedParts([], { keepConnection: false, preserveAnchor: false });
        physicsEngine.invalidate();
        refreshPanelData();
        updateHistoryButtons();
        ui.setStatus(`Deleted ${removedCount} selected part${removedCount === 1 ? "" : "s"}.`);
      }
    }
  });

  window.addEventListener("keyup", (event) => {
    if (event.code === "Space") {
      state.key.spaceDown = false;
    }
  });
}

function handleHistoryShortcut(event) {
  const hasPrimaryModifier = event.metaKey || event.ctrlKey;
  if (!hasPrimaryModifier || event.altKey) return false;
  const key = String(event.key ?? "").toLowerCase();
  if (key === "z") {
    event.preventDefault();
    if (event.shiftKey) {
      redo();
    } else {
      undo();
    }
    return true;
  }
  if (key === "y") {
    event.preventDefault();
    redo();
    return true;
  }
  return false;
}

function handleModeShortcut(event) {
  if (!event.altKey || event.ctrlKey || event.metaKey) return false;
  const byCode = {
    Digit1: "editor",
    Digit2: "map",
    Digit3: "perform",
  };
  const byKey = {
    "1": "editor",
    "2": "map",
    "3": "perform",
  };
  const mode = byCode[event.code] ?? byKey[event.key];
  if (!mode) return false;
  event.preventDefault();
  setMode(mode);
  return true;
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

    recordHistoryCheckpoint();
    part.visual.imageSrc = URL.createObjectURL(imageFile);
    primeImage(part.visual.imageSrc);
    selectPart(part.id);
    updateHistoryButtons();
    ui.setStatus(`Applied texture to ${part.name}.`);
  });
}

function bindLifecycle() {
  window.addEventListener("beforeunload", () => {
    persistToLocalStorage({ force: true });
  });
}

function restorePuppetFromLocalStorage() {
  try {
    const raw = globalThis.localStorage?.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    state.puppet = Puppet.fromJSON(parsed);
    state.autosave.lastPayload = raw;
    return true;
  } catch {
    globalThis.localStorage?.removeItem(LOCAL_STORAGE_KEY);
    return false;
  }
}

function persistToLocalStorage({ force = false, nowMs = performance.now() } = {}) {
  if (!globalThis.localStorage) return;
  if (!force && nowMs - state.autosave.lastPersistMs < 900) return;

  try {
    const payload = JSON.stringify(state.puppet.toJSON());
    if (!force && payload === state.autosave.lastPayload) {
      state.autosave.lastPersistMs = nowMs;
      return;
    }
    globalThis.localStorage.setItem(LOCAL_STORAGE_KEY, payload);
    state.autosave.lastPersistMs = nowMs;
    state.autosave.lastPayload = payload;
  } catch {
    // Ignore storage quota and serialization errors for non-blocking autosave.
  }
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
    handleSelectPointerDown(world, event);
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

  if (state.pointer.grabbingPart) {
    physicsEngine.updateGrabTarget(world);
    return;
  }

  if (state.pointer.drawingPart) {
    appendDraftPoint(world);
    return;
  }

  if (state.pointer.transforming) {
    updateTransformGesture(world);
    return;
  }

  if (state.pointer.draggingParts) {
    const drag = state.pointer.draggingParts;
    const dx = world.x - drag.startWorld.x;
    const dy = world.y - drag.startWorld.y;
    for (const entry of drag.entries) {
      const part = state.puppet.getPartById(entry.partId);
      if (!part) continue;
      part.transform.x = entry.startTransform.x + dx;
      part.transform.y = entry.startTransform.y + dy;
      clearUnmappedPinsForPart(part);
    }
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
    clearAnchorPinIfUnmapped(anchor);
    physicsEngine.invalidate();
    return;
  }

  if (state.pointer.linkingConnection) {
    state.pointer.linkingConnection.currentWorld = world;
    return;
  }

  if (state.pointer.selectionGesture) {
    updateSelectionGesture(world);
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
  state.pointer.draggingParts = null;
  state.pointer.draggingAnchor = null;
  state.pointer.linkingConnection = null;
  const hadSelectionGesture = Boolean(state.pointer.selectionGesture);
  if (hadSelectionGesture) {
    finalizeSelectionGesture();
  }
  state.pointer.selectionGesture = null;
  state.pointer.transforming = null;
  state.pointer.grabbingPart = null;
  physicsEngine.endGrab();
}

function handleSelectPointerDown(world, event) {
  const shift = Boolean(event?.shiftKey);
  const canEdit = state.mode === "editor";

  if (canEdit) {
    const transformHandle = hitTransformHandle(world);
    if (transformHandle) {
      const selectedParts = getSelectedParts();
      if (selectedParts.length) {
        recordHistoryCheckpoint();
        startTransformGesture(selectedParts, transformHandle, world);
      }
      return;
    }
  }

  const anchorHit = findClosestAnchor(world, 10 / state.viewport.zoom);
  if (anchorHit) {
    const ownerPart = state.puppet.getPartById(anchorHit.partId);
    if (!ownerPart) return;
    setSelectedParts([ownerPart.id], { keepConnection: false, preserveAnchor: false });
    selectAnchor(anchorHit);
    if (canEdit) {
      recordHistoryCheckpoint();
      state.pointer.draggingAnchor = { partId: ownerPart.id, anchorId: anchorHit.anchorId };
    }
    return;
  }

  const connection = findConnectionNearPoint(world, 8 / state.viewport.zoom);
  if (connection) {
    selectConnection(connection.id);
    setSelectedParts([], { keepConnection: true, preserveAnchor: false });
    ui.setStatus(`Selected ${connection.kind} ${connection.id}.`);
    return;
  }

  const part = findTopPart(world);
  if (part) {
    if (shift && canEdit) {
      togglePartSelection(part.id);
      return;
    }

    const partAlreadySelected = state.selectedPartIds.includes(part.id);
    if (!partAlreadySelected) {
      setSelectedParts([part.id], { keepConnection: false, preserveAnchor: false });
    } else {
      selectConnection(null);
      selectAnchor(null);
    }

    if (state.mode === "editor") {
      const dragPartIds = state.selectedPartIds.length ? state.selectedPartIds : [part.id];
      recordHistoryCheckpoint();
      state.pointer.draggingParts = {
        startWorld: { ...world },
        entries: dragPartIds
          .map((partId) => {
            const dragPart = state.puppet.getPartById(partId);
            if (!dragPart) return null;
            return {
              partId,
              startTransform: {
                x: dragPart.transform.x,
                y: dragPart.transform.y,
              },
            };
          })
          .filter(Boolean),
      };
    } else if (state.mode === "perform" && state.puppet.settings.physicsEnabled) {
      if (physicsEngine.startGrab(state.puppet, part.id, world)) {
        state.pointer.grabbingPart = { partId: part.id };
      }
    }
    return;
  }

  if (canEdit) {
    startSelectionGesture(world, {
      kind: event?.altKey ? "lasso" : "box",
      additive: shift,
    });
    return;
  }

  setSelectedParts([], { keepConnection: false, preserveAnchor: false });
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

  recordHistoryCheckpoint();
  const anchorId = ensureAnchorOnPart(part, world);
  selectAnchor({ partId: part.id, anchorId });
  state.pointer.draggingAnchor = { partId: part.id, anchorId };
  physicsEngine.invalidate();
  refreshPanelData();
  updateHistoryButtons();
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
  recordHistoryCheckpoint();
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
  updateHistoryButtons();

  if (openModal) {
    ui.openConnectionDialog(
      connection,
      `${sourcePart.name}.${sourceAnchorId}`,
      `${targetPart.name}.${targetAnchorId}`
    );
  }
}

function handleMapPointerDown(world) {
  const anchorHit = findClosestAnchor(world, 10 / state.viewport.zoom);
  const part = findTopPart(world);
  const connection = findConnectionNearPoint(world, 10 / state.viewport.zoom);
  const draft = ui.readMappingDraft();

  if (anchorHit) {
    const anchorPart = state.puppet.getPartById(anchorHit.partId);
    if (!anchorPart) return;
    selectPart(anchorPart.id);
    selectConnection(null);
    const anchorLabel = `${anchorPart.name}.${anchorHit.anchorId}`;

    if (draft.flow === "target-first") {
      const next = {
        ...draft,
        target: {
          ...draft.target,
          type: "anchor",
          id: anchorHit.anchorId,
          prop: "world.x",
        },
      };
      ui.applyMappingDraft(next);
      refreshMappingTargetItems("anchor", anchorHit.anchorId);
      refreshMappingFeatureOptions();
      ui.openMappingDialog(anchorLabel);
      ui.setStatus(`Target-first mapping: selected anchor ${anchorLabel}.`);
    } else {
      const next = {
        ...draft,
        target: {
          ...draft.target,
          type: "anchor",
          id: anchorHit.anchorId,
          prop: draft.target.type === "anchor" ? draft.target.prop : "world.x",
        },
      };
      ui.applyMappingDraft(next);
      refreshMappingTargetItems("anchor", anchorHit.anchorId);
      ui.setStatus(`Source-first mapping target set to anchor ${anchorLabel}.`);
    }
    return;
  }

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
      const next = {
        ...draft,
        target: {
          ...draft.target,
          type: "part",
          id: part.id,
          prop: draft.target.type === "part" ? draft.target.prop : "transform.rotation",
        },
      };
      ui.applyMappingDraft(next);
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
      const next = {
        ...draft,
        target: {
          ...draft.target,
          type: "connection",
          id: connection.id,
          prop: draft.target.type === "connection" ? draft.target.prop : "config.stiffness",
        },
      };
      ui.applyMappingDraft(next);
      refreshMappingTargetItems("connection", connection.id);
      ui.setStatus(`Source-first mapping target set to ${connection.id}.`);
    }
    return;
  }

  selectPart(null);
  selectConnection(null);
  ui.setStatus("Map tool: click an anchor, part, or connection to target.");
}

function handleErasePointerDown(world) {
  if (state.mode !== "editor") {
    ui.setStatus("Erase is available in Editor mode.");
    return;
  }

  const anchorHit = findClosestAnchor(world, 10 / state.viewport.zoom);
  if (anchorHit) {
    const part = state.puppet.getPartById(anchorHit.partId);
    const hasAnchor = part?.anchors?.some((anchor) => anchor.id === anchorHit.anchorId);
    if (hasAnchor) {
      recordHistoryCheckpoint();
    }
    if (state.puppet.removeAnchor(anchorHit.partId, anchorHit.anchorId)) {
      physicsEngine.invalidate();
      refreshPanelData();
      updateHistoryButtons();
      ui.setStatus(`Erased anchor ${anchorHit.anchorId} and dependent connections.`);
      return;
    }
  }

  const connection = findConnectionNearPoint(world, 10 / state.viewport.zoom);
  if (connection) {
    recordHistoryCheckpoint();
    removeConnection(connection.id);
    ui.setStatus(`Erased connection ${connection.id}.`);
    return;
  }

  const part = findTopPart(world);
  if (part) {
    recordHistoryCheckpoint();
    state.puppet.removePart(part.id);
    if (state.selectedPartIds.includes(part.id)) {
      const remaining = state.selectedPartIds.filter((id) => id !== part.id);
      setSelectedParts(remaining, { keepConnection: false, preserveAnchor: false });
    }
    physicsEngine.invalidate();
    refreshPanelData();
    updateHistoryButtons();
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
    pinned: true,
    pin: null,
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

function setMode(mode, options = {}) {
  const {
    applyDefaults = true,
    suppressStatus = false,
    skipSnapshot = false,
    skipPerformReset = false,
  } = options;
  const previousMode = state.mode;
  if (previousMode !== mode) {
    state.pointer.grabbingPart = null;
    physicsEngine.endGrab();
  }
  if (!skipSnapshot && previousMode !== "perform" && mode === "perform") {
    captureSimulationSnapshot();
    physicsEngine.invalidate();
  }

  state.mode = mode;
  state.puppet.settings.mode = mode;

  if (applyDefaults) {
    if (mode === "editor") {
      state.puppet.settings.physicsEnabled = false;
      state.puppet.settings.simPaused = false;
      state.puppet.settings.gravityEnabled = false;
      state.puppet.settings.mappingsEnabled = false;
    } else if (mode === "map") {
      state.puppet.settings.simPaused = false;
      state.puppet.settings.mappingsEnabled = true;
      if (!state.puppet.settings.physicsEnabled) {
        state.puppet.settings.gravityEnabled = false;
      }
    } else if (mode === "perform") {
      state.puppet.settings.simPaused = false;
      state.puppet.settings.physicsEnabled = true;
      state.puppet.settings.mappingsEnabled = true;
    }
  }

  ui.setMode(mode);
  ui.setRuntime(state.puppet.settings, state.mode);

  if (mode === "perform" && physicsEngine.enabled) {
    physicsEngine.pushTransformsFromPuppet(state.puppet);
  }

  if (!skipPerformReset && previousMode === "perform" && mode === "editor" && applySimulationSnapshot()) {
    if (!suppressStatus) {
      ui.setStatus("Mode switched to editor. Simulation reset to pre-perform pose.");
    }
    return;
  }
  if (!suppressStatus) {
    ui.setStatus(`Mode switched to ${mode}.`);
  }
}

function setTool(tool, options = {}) {
  const { suppressStatus = false } = options;
  if (tool !== "select") {
    state.pointer.grabbingPart = null;
    physicsEngine.endGrab();
  }
  state.tool = tool;
  ui.setTool(tool);
  if (suppressStatus) return;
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
  if (tool === "select") {
    ui.setStatus(
      "Select tool: click to select, Shift+click for multi-select, drag empty space for box select, Alt+drag for lasso."
    );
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
  let normalizedValue = value;
  if (key === "airDrag" || key === "angularDrag") {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      ui.setRuntime(state.puppet.settings, state.mode);
      return;
    }
    normalizedValue = clamp(parsed, 0, 1);
  } else if (key === "maxLinearSpeed" || key === "maxAngularSpeed") {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      ui.setRuntime(state.puppet.settings, state.mode);
      return;
    }
    normalizedValue = Math.max(0, parsed);
  } else if (
    key === "physicsEnabled" ||
    key === "gravityEnabled" ||
    key === "mappingsEnabled" ||
    key === "allowPartOverlap"
  ) {
    normalizedValue = Boolean(value);
  }

  if (state.puppet.settings[key] === normalizedValue) {
    ui.setRuntime(state.puppet.settings, state.mode);
    return;
  }

  recordHistoryCheckpoint();
  state.puppet.settings[key] = normalizedValue;
  if (key === "physicsEnabled" && !normalizedValue) {
    state.puppet.settings.simPaused = false;
    state.puppet.settings.gravityEnabled = false;
  } else if (key === "physicsEnabled" && normalizedValue) {
    captureSimulationSnapshot();
    physicsEngine.invalidate();
    if (physicsEngine.enabled) {
      physicsEngine.pushTransformsFromPuppet(state.puppet);
    }
  } else if (
    key === "allowPartOverlap" ||
    key === "airDrag" ||
    key === "angularDrag" ||
    key === "maxLinearSpeed" ||
    key === "maxAngularSpeed"
  ) {
    physicsEngine.invalidate();
  }
  ui.setRuntime(state.puppet.settings, state.mode);
  updateHistoryButtons();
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

function toggleSimulationPause() {
  if (!state.puppet.settings.physicsEnabled || state.mode === "editor") {
    ui.setStatus("Pause is available when physics is enabled in Map/Perform mode.");
    ui.setRuntime(state.puppet.settings, state.mode);
    return;
  }
  state.puppet.settings.simPaused = !state.puppet.settings.simPaused;
  if (state.puppet.settings.simPaused) {
    physicsEngine.setAllVelocitiesToZero();
  }
  ui.setRuntime(state.puppet.settings, state.mode);
  ui.setStatus(state.puppet.settings.simPaused ? "Simulation paused." : "Simulation resumed.");
}

function relaxSimulation(iterations) {
  if (!state.puppet.settings.physicsEnabled || state.mode === "editor") {
    ui.setStatus("Relax is available when physics is enabled in Map/Perform mode.");
    return;
  }
  const solverIterations = clamp(Math.round(Number(iterations) || 24), 1, 240);
  recordHistoryCheckpoint();
  recalculateConstraintsFromCurrentPose();
  physicsEngine.relax(state.puppet, { iterations: solverIterations });
  state.puppet.settings.simPaused = true;
  ui.setRuntime(state.puppet.settings, state.mode);
  refreshPanelData();
  updateHistoryButtons();
  ui.setStatus(`Relaxed constraints (${solverIterations} iterations). Simulation paused.`);
}

function recalculateConstraintsFromCurrentPose() {
  for (const connection of state.puppet.connections) {
    const endpoints = getConnectionWorldEndpoints(connection);
    if (!endpoints) continue;
    const distance = distanceBetween(endpoints.a, endpoints.b);
    if (connection.kind === "spring") {
      connection.config.restLength = distance;
    } else {
      connection.config.length = distance;
    }
  }

  for (const part of state.puppet.parts) {
    for (const anchor of part.anchors ?? []) {
      if (!anchor.pinned) continue;
      if (isAnchorConnected(part.id, anchor.id)) continue;
      if (isAnchorMappedToWorld(anchor.id)) continue;
      const world = localToWorld(part, anchor);
      anchor.pin = { x: world.x, y: world.y };
    }
  }
  physicsEngine.invalidate();
}

function isAnchorConnected(partId, anchorId) {
  return state.puppet.connections.some(
    (connection) =>
      (connection.a.partId === partId && connection.a.anchorId === anchorId) ||
      (connection.b.partId === partId && connection.b.anchorId === anchorId)
  );
}

function isAnchorMappedToWorld(anchorId) {
  return state.puppet.mappings.some(
    (mapping) =>
      mapping.target.type === "anchor" &&
      mapping.target.id === anchorId &&
      (mapping.target.prop === "world.x" || mapping.target.prop === "world.y")
  );
}

function clearUnmappedPinsForPart(part) {
  for (const anchor of part.anchors ?? []) {
    clearAnchorPinIfUnmapped(anchor);
  }
}

function clearAnchorPinIfUnmapped(anchor) {
  if (!anchor) return;
  if (isAnchorMappedToWorld(anchor.id)) return;
  anchor.pin = null;
}

function captureHistorySnapshot() {
  return {
    puppet: state.puppet.toJSON(),
    selectedPartIds: [...state.selectedPartIds],
    selectedPartId: state.selectedPartId,
    selectedConnectionId: state.selectedConnectionId,
    selectedAnchor: state.selectedAnchor ? { ...state.selectedAnchor } : null,
    tool: state.tool,
    mode: state.mode,
    simulationSnapshot: cloneDeep(state.simulationSnapshot),
  };
}

function snapshotSignature(snapshot) {
  return JSON.stringify(snapshot);
}

function pushHistoryEntry(stack, snapshot) {
  const entry = {
    snapshot,
    signature: snapshotSignature(snapshot),
  };
  const previous = stack[stack.length - 1];
  if (previous?.signature === entry.signature) return;
  stack.push(entry);
  if (stack.length > state.history.maxEntries) {
    stack.shift();
  }
}

function resetHistory() {
  state.history.undo = [];
  state.history.redo = [];
  state.history.suspended = false;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  ui.setHistoryState({
    canUndo: state.history.undo.length > 0,
    canRedo: state.history.redo.length > 0,
  });
}

function recordHistoryCheckpoint() {
  if (state.history.suspended) return;
  const snapshot = captureHistorySnapshot();
  pushHistoryEntry(state.history.undo, snapshot);
  state.history.redo = [];
  updateHistoryButtons();
}

function restoreHistorySnapshot(snapshot) {
  state.history.suspended = true;

  state.puppet = Puppet.fromJSON(snapshot.puppet ?? {});
  state.simulationSnapshot = cloneDeep(snapshot.simulationSnapshot);

  const restoredMode = snapshot.mode ?? state.puppet.settings.mode ?? "editor";
  setMode(restoredMode, {
    applyDefaults: false,
    suppressStatus: true,
    skipSnapshot: true,
    skipPerformReset: true,
  });
  setTool(snapshot.tool ?? "select", { suppressStatus: true });

  const nextPartIds = Array.isArray(snapshot.selectedPartIds)
    ? snapshot.selectedPartIds.filter((partId) => state.puppet.getPartById(partId))
    : snapshot.selectedPartId && state.puppet.getPartById(snapshot.selectedPartId)
      ? [snapshot.selectedPartId]
      : [];
  const nextConnectionId =
    snapshot.selectedConnectionId && state.puppet.getConnectionById(snapshot.selectedConnectionId)
      ? snapshot.selectedConnectionId
      : null;
  const nextAnchor =
    snapshot.selectedAnchor &&
    state.puppet.getPartById(snapshot.selectedAnchor.partId)?.anchors?.some(
      (anchor) => anchor.id === snapshot.selectedAnchor.anchorId
    )
      ? snapshot.selectedAnchor
      : null;
  setSelectedParts(nextPartIds, { keepConnection: true, preserveAnchor: true });
  selectConnection(nextConnectionId);
  if (!nextConnectionId && nextAnchor) {
    selectAnchor(nextAnchor);
  }

  physicsEngine.invalidate();
  if (physicsEngine.enabled && state.puppet.settings.physicsEnabled) {
    physicsEngine.pushTransformsFromPuppet(state.puppet);
  }

  refreshPanelData();
  ui.setRuntime(state.puppet.settings, state.mode);
  state.history.suspended = false;
}

function undo() {
  if (!state.history.undo.length) {
    ui.setStatus("Nothing to undo.");
    return;
  }
  const current = captureHistorySnapshot();
  pushHistoryEntry(state.history.redo, current);
  const previous = state.history.undo.pop();
  restoreHistorySnapshot(previous.snapshot);
  updateHistoryButtons();
  ui.setStatus("Undo applied.");
}

function redo() {
  if (!state.history.redo.length) {
    ui.setStatus("Nothing to redo.");
    return;
  }
  const current = captureHistorySnapshot();
  pushHistoryEntry(state.history.undo, current);
  const next = state.history.redo.pop();
  restoreHistorySnapshot(next.snapshot);
  updateHistoryButtons();
  ui.setStatus("Redo applied.");
}

function selectPart(partId) {
  state.selectedPartId = partId;
  state.selectedPartIds = partId ? [partId] : [];
  if (partId) {
    state.selectedConnectionId = null;
    state.selectedAnchor = null;
  }
  syncSelectionUI();
}

function selectConnection(connectionId) {
  state.selectedConnectionId = connectionId;
  if (connectionId) {
    state.selectedPartId = null;
    state.selectedPartIds = [];
    state.selectedAnchor = null;
  }
  syncSelectionUI();
}

function selectAnchor(anchorRef) {
  if (!anchorRef) {
    state.selectedAnchor = null;
    syncSelectionUI();
    return;
  }
  state.selectedAnchor = { partId: anchorRef.partId, anchorId: anchorRef.anchorId };
  state.selectedConnectionId = null;
  const ownerPart = state.puppet.getPartById(anchorRef.partId);
  state.selectedPartIds = ownerPart ? [ownerPart.id] : [];
  state.selectedPartId = ownerPart?.id ?? null;
  syncSelectionUI();
}

function setSelectedParts(partIds, options = {}) {
  const { keepConnection = false, preserveAnchor = false } = options;
  const deduped = [...new Set(partIds.filter(Boolean))].filter((partId) =>
    Boolean(state.puppet.getPartById(partId))
  );
  state.selectedPartIds = deduped;
  state.selectedPartId = deduped[0] ?? null;
  if (!keepConnection) {
    state.selectedConnectionId = null;
  }
  if (!preserveAnchor) {
    state.selectedAnchor = null;
  }
  syncSelectionUI();
}

function togglePartSelection(partId) {
  const current = new Set(state.selectedPartIds);
  if (current.has(partId)) {
    current.delete(partId);
  } else {
    current.add(partId);
  }
  setSelectedParts([...current], { keepConnection: false, preserveAnchor: false });
}

function getSelectedParts() {
  return state.selectedPartIds
    .map((partId) => state.puppet.getPartById(partId))
    .filter(Boolean);
}

function pruneSelection() {
  state.selectedPartIds = state.selectedPartIds.filter((partId) =>
    Boolean(state.puppet.getPartById(partId))
  );
  state.selectedPartId =
    state.selectedPartIds.find((partId) => Boolean(state.puppet.getPartById(partId))) ?? null;

  if (state.selectedConnectionId && !state.puppet.getConnectionById(state.selectedConnectionId)) {
    state.selectedConnectionId = null;
  }

  if (state.selectedAnchor) {
    const ownerPart = state.puppet.getPartById(state.selectedAnchor.partId);
    const stillExists = ownerPart?.anchors?.some(
      (anchor) => anchor.id === state.selectedAnchor.anchorId
    );
    if (!stillExists) {
      state.selectedAnchor = null;
    }
  }
}

function syncSelectionUI() {
  const selectedPart = state.selectedPartId ? state.puppet.getPartById(state.selectedPartId) : null;
  ui.setSelectedPart(selectedPart);
  ui.setSelectedConnection(state.puppet.getConnectionById(state.selectedConnectionId));

  if (state.selectedConnectionId) {
    const connection = state.puppet.getConnectionById(state.selectedConnectionId);
    if (connection) {
      ui.setSelectedMeta(`${connection.kind} ${connection.id}`);
      return;
    }
  }

  if (state.selectedAnchor) {
    const part = state.puppet.getPartById(state.selectedAnchor.partId);
    if (part) {
      ui.setSelectedMeta(`anchor ${part.name}.${state.selectedAnchor.anchorId}`);
      return;
    }
  }

  if (state.selectedPartIds.length > 1) {
    ui.setSelectedMeta(`${state.selectedPartIds.length} parts selected`);
    return;
  }

  if (selectedPart) {
    ui.setSelectedMeta(`${selectedPart.id} (${selectedPart.shape.type})`);
    return;
  }

  ui.setSelectedMeta("None selected");
}

function renameSelectedPart(name) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  const nextName = name || part.name;
  if (part.name === nextName) return;
  recordHistoryCheckpoint();
  part.name = nextName;
  refreshPanelData();
  updateHistoryButtons();
}

function recolorSelectedPart(fill) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  if (part.visual.fill === fill) return;
  recordHistoryCheckpoint();
  part.visual.fill = fill;
  updateHistoryButtons();
}

function restyleSelectedPartStroke(stroke) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  if (part.visual.stroke === stroke) return;
  recordHistoryCheckpoint();
  part.visual.stroke = stroke;
  updateHistoryButtons();
}

function setSelectedPartPhysics(key, rawValue) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;

  let nextValue = null;
  if (key === "isStatic") {
    nextValue = Boolean(rawValue);
  } else if (key === "density") {
    if (rawValue === "" || rawValue === null || rawValue === undefined) {
      nextValue = null;
    } else {
      const parsed = Number(rawValue);
      if (!Number.isFinite(parsed) || parsed <= 0) return;
      nextValue = parsed;
    }
  } else if (key === "mass") {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    nextValue = parsed;
  } else if (key === "friction" || key === "restitution") {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    nextValue = parsed;
  } else if (key === "airDrag") {
    if (rawValue === "" || rawValue === null || rawValue === undefined) {
      nextValue = null;
    } else {
      const parsed = Number(rawValue);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      nextValue = clamp(parsed, 0, 1);
    }
  } else {
    return;
  }

  if (part.physics[key] === nextValue) return;
  recordHistoryCheckpoint();
  part.physics[key] = nextValue;
  if (key === "isStatic" && nextValue) {
    clearUnmappedPinsForPart(part);
  }
  physicsEngine.invalidate();
  updateHistoryButtons();
  syncSelectionUI();
}

function setSelectedConnectionProperty(key, rawValue) {
  const connection = state.puppet.getConnectionById(state.selectedConnectionId);
  if (!connection) return;

  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return;

  let apply = null;
  if (key === "stiffness" || key === "damping") {
    const next = Math.max(0, parsed);
    if (connection.config[key] !== next) apply = () => { connection.config[key] = next; };
  } else if (key === "length") {
    const next = Math.max(0, parsed);
    if (connection.kind === "spring") {
      if (connection.config.restLength !== next) apply = () => { connection.config.restLength = next; };
    } else if (connection.config.length !== next) {
      apply = () => { connection.config.length = next; };
    }
  } else if (key === "minAngle" && connection.kind !== "spring") {
    if (connection.config.minAngle !== parsed) apply = () => { connection.config.minAngle = parsed; };
  } else if (key === "maxAngle" && connection.kind !== "spring") {
    if (connection.config.maxAngle !== parsed) apply = () => { connection.config.maxAngle = parsed; };
  }

  if (!apply) return;
  recordHistoryCheckpoint();
  apply();
  physicsEngine.invalidate();
  refreshPanelData();
  updateHistoryButtons();
}

function recalcSelectedConnectionLength() {
  const connection = state.puppet.getConnectionById(state.selectedConnectionId);
  if (!connection) return;
  const distance = getConnectionDistanceFromCurrentPose(connection);
  if (!Number.isFinite(distance)) {
    ui.setStatus("Could not recalc length: missing connection anchors.");
    return;
  }

  const targetKey = connection.kind === "spring" ? "restLength" : "length";
  const current = Number(connection.config[targetKey]);
  if (Math.abs(current - distance) < 1e-6) {
    ui.setStatus("Connection length already matches current anchor distance.");
    return;
  }

  recordHistoryCheckpoint();
  connection.config[targetKey] = distance;
  physicsEngine.invalidate();
  refreshPanelData();
  updateHistoryButtons();
  ui.setStatus(
    connection.kind === "spring"
      ? `Recalculated spring rest length to ${distance.toFixed(2)}.`
      : `Recalculated joint length to ${distance.toFixed(2)}.`
  );
}

function applyConnectionPreset(presetKey) {
  const connection = state.puppet.getConnectionById(state.selectedConnectionId);
  if (!connection) return;
  if (!presetKey || presetKey === "custom") {
    ui.setStatus("Preset set to custom (no changes applied).");
    return;
  }

  const distance = getConnectionDistanceFromCurrentPose(connection);
  if (!Number.isFinite(distance)) {
    ui.setStatus("Could not apply preset: missing connection anchors.");
    return;
  }

  const presetValues = getConnectionPresetValues(connection.kind, presetKey, distance);
  if (!presetValues) {
    ui.setStatus(`Unknown preset: ${presetKey}.`);
    return;
  }

  recordHistoryCheckpoint();
  connection.config.stiffness = presetValues.stiffness;
  connection.config.damping = presetValues.damping;
  if (connection.kind === "spring") {
    connection.config.restLength = presetValues.length;
  } else {
    connection.config.length = presetValues.length;
  }
  physicsEngine.invalidate();
  refreshPanelData();
  updateHistoryButtons();
  ui.setStatus(
    `Applied ${presetKey} preset to ${connection.kind} ${connection.id} (${presetValues.length.toFixed(2)} length).`
  );
}

function getConnectionDistanceFromCurrentPose(connection) {
  const endpoints = getConnectionWorldEndpoints(connection);
  if (!endpoints) return null;
  return distanceBetween(endpoints.a, endpoints.b);
}

function getConnectionPresetValues(kind, presetKey, distance) {
  const valuesByPreset = {
    string: {
      spring: { stiffness: 0.08, damping: 0.3 },
      joint: { stiffness: 0.42, damping: 0.26 },
    },
    spring: {
      spring: { stiffness: 0.2, damping: 0.14 },
      joint: { stiffness: 0.78, damping: 0.14 },
    },
    stick: {
      spring: { stiffness: 0.96, damping: 0.24 },
      joint: { stiffness: 0.96, damping: 0.24 },
    },
  };
  const byKind = valuesByPreset[presetKey];
  if (!byKind) return null;
  const preset = byKind[kind === "spring" ? "spring" : "joint"];
  if (!preset) return null;
  return { ...preset, length: Math.max(0, distance) };
}

function refreshPanelData() {
  pruneSelection();
  syncSelectionUI();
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
      : targetType === "anchor"
        ? state.puppet.parts.flatMap((part) =>
            (part.anchors ?? []).map((anchor) => ({
              id: anchor.id,
              label: `${part.name}.${anchor.id}`,
            }))
          )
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

  recordHistoryCheckpoint();
  state.puppet.addMapping(new Mapping(mapping));
  ui.setMappings(state.puppet.mappings);
  updateHistoryButtons();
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
  if (mapping.enabled === enabled) return;
  recordHistoryCheckpoint();
  mapping.enabled = enabled;
  ui.setMappings(state.puppet.mappings);
  updateHistoryButtons();
}

function removeMapping(mappingId) {
  if (!state.puppet.mappings.some((mapping) => mapping.id === mappingId)) return;
  recordHistoryCheckpoint();
  state.puppet.removeMapping(mappingId);
  ui.setMappings(state.puppet.mappings);
  updateHistoryButtons();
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

  recordHistoryCheckpoint();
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
  updateHistoryButtons();
  ui.setStatus(`Updated ${connection.kind} config.`);
}

function removeConnection(connectionId) {
  if (!state.puppet.getConnectionById(connectionId)) return;
  recordHistoryCheckpoint();
  state.puppet.removeConnection(connectionId);
  if (state.selectedConnectionId === connectionId) {
    selectConnection(null);
  }
  physicsEngine.invalidate();
  refreshPanelData();
  updateHistoryButtons();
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
  resetHistory();
  persistToLocalStorage({ force: true });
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
  resetHistory();
  persistToLocalStorage({ force: true });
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
    setMode(state.puppet.settings.mode ?? "editor", { applyDefaults: false, skipSnapshot: true });
    setTool("select");
    physicsEngine.invalidate();
    captureSimulationSnapshot();
    refreshPanelData();
    resetHistory();
    persistToLocalStorage({ force: true });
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
      if (state.puppet.settings.simPaused) {
        physicsEngine.pushTransformsFromPuppet(state.puppet);
        physicsEngine.setAllVelocitiesToZero();
      } else {
        physicsEngine.step(state.puppet, deltaSeconds);
      }
    }
  } else if (physicsEngine.enabled) {
    physicsEngine.pushTransformsFromPuppet(state.puppet);
  }

  updateLearnSession(nowMs);
  drawScene();

  const selectedFeatures = ui.readMappingDraft().source.featureIds ?? [];
  ui.drawTemplate(inputFrame, MEDIAPIPE_STREAMS, selectedFeatures);
  persistToLocalStorage({ nowMs });

  requestAnimationFrame(renderFrame);
}

function drawScene() {
  state.viewport.drawGrid(ctx, canvas.width, canvas.height);
  drawConnections();
  drawParts();
  drawSelectionOverlay();
  drawConnectionDraft();
  drawPartDraft();
  drawSelectionGesture();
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
          ? JOINT_SELECTED_COLOR
          : JOINT_COLOR;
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
      ctx.fillStyle = selected ? JOINT_SELECTED_COLOR : "rgba(77,125,220,0.76)";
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
  const selected = state.selectedPartIds.includes(part.id);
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
    const anchorSelected =
      state.selectedAnchor?.partId === part.id && state.selectedAnchor?.anchorId === anchor.id;
    ctx.beginPath();
    ctx.fillStyle = anchorSelected
      ? ANCHOR_SELECTED_COLOR
      : selected
        ? ANCHOR_COLOR
        : "rgba(208,90,71,0.82)";
    ctx.arc(anchor.x, anchor.y, anchorSelected ? 5 : 4, 0, Math.PI * 2);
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

function drawSelectionOverlay() {
  if (state.tool !== "select") return;
  const selectedParts = getSelectedParts();
  if (!selectedParts.length) return;
  const bounds = getSelectionBoundsForParts(selectedParts);
  if (!bounds) return;

  ctx.save();
  ctx.setTransform(
    state.viewport.zoom,
    0,
    0,
    state.viewport.zoom,
    state.viewport.offsetX,
    state.viewport.offsetY
  );
  ctx.strokeStyle = "rgba(36,125,107,0.85)";
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6 / state.viewport.zoom, 5 / state.viewport.zoom]);
  ctx.strokeRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  ctx.setLineDash([]);

  if (state.mode === "editor") {
    const handles = getTransformHandlesForBounds(bounds);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "rgba(36,125,107,0.95)";
    ctx.lineWidth = 1.4 / state.viewport.zoom;
    for (const handle of handles.scale) {
      ctx.beginPath();
      ctx.arc(handle.x, handle.y, 5 / state.viewport.zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(handles.topCenter.x, bounds.minY);
    ctx.lineTo(handles.rotate.x, handles.rotate.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = "#f7f1e6";
    ctx.arc(handles.rotate.x, handles.rotate.y, 6 / state.viewport.zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawSelectionGesture() {
  const gesture = state.pointer.selectionGesture;
  if (!gesture) return;
  ctx.save();
  ctx.setTransform(
    state.viewport.zoom,
    0,
    0,
    state.viewport.zoom,
    state.viewport.offsetX,
    state.viewport.offsetY
  );

  ctx.strokeStyle = "rgba(61,102,200,0.88)";
  ctx.fillStyle = "rgba(61,102,200,0.12)";
  ctx.lineWidth = 1.5 / state.viewport.zoom;
  ctx.setLineDash([7 / state.viewport.zoom, 5 / state.viewport.zoom]);

  if (gesture.kind === "box") {
    const rect = rectFromPoints(gesture.start, gesture.current);
    ctx.beginPath();
    ctx.rect(rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY);
    ctx.fill();
    ctx.stroke();
  } else {
    const points = gesture.points;
    if (points.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i += 1) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function startSelectionGesture(world, options = {}) {
  state.pointer.selectionGesture = {
    kind: options.kind === "lasso" ? "lasso" : "box",
    additive: Boolean(options.additive),
    start: { ...world },
    current: { ...world },
    points: [{ ...world }],
  };
}

function updateSelectionGesture(world) {
  const gesture = state.pointer.selectionGesture;
  if (!gesture) return;
  gesture.current = { ...world };
  if (gesture.kind !== "lasso") return;
  const last = gesture.points[gesture.points.length - 1];
  if (!last || distanceBetween(last, world) > 5 / state.viewport.zoom) {
    gesture.points.push({ ...world });
  }
}

function finalizeSelectionGesture() {
  const gesture = state.pointer.selectionGesture;
  if (!gesture) return;
  const selectedIds = gesture.kind === "lasso" ? collectLassoSelection(gesture) : collectBoxSelection(gesture);
  const nextIds = gesture.additive
    ? [...new Set([...state.selectedPartIds, ...selectedIds])]
    : selectedIds;
  setSelectedParts(nextIds, { keepConnection: false, preserveAnchor: false });
  if (selectedIds.length) {
    ui.setStatus(
      gesture.kind === "lasso"
        ? `Lasso selected ${selectedIds.length} part${selectedIds.length === 1 ? "" : "s"}.`
        : `Box selected ${selectedIds.length} part${selectedIds.length === 1 ? "" : "s"}.`
    );
  }
}

function collectBoxSelection(gesture) {
  const rect = rectFromPoints(gesture.start, gesture.current);
  const ids = [];
  for (const part of state.puppet.parts) {
    const bounds = getPartWorldBounds(part);
    if (!bounds) continue;
    if (rectIntersectsBounds(rect, bounds)) {
      ids.push(part.id);
    }
  }
  return ids;
}

function collectLassoSelection(gesture) {
  const polygon = gesture.points;
  if (!polygon || polygon.length < 3) return [];
  const ids = [];
  for (const part of state.puppet.parts) {
    const center = { x: part.transform.x, y: part.transform.y };
    if (pointInPolygon(center, polygon)) {
      ids.push(part.id);
      continue;
    }
    const worldPoints = part.shape.points.map((point) => localToWorld(part, point));
    if (worldPoints.some((point) => pointInPolygon(point, polygon))) {
      ids.push(part.id);
    }
  }
  return ids;
}

function getPartWorldBounds(part) {
  const points = part.shape.points.map((point) => localToWorld(part, point));
  return polygonBounds(points);
}

function getSelectionBoundsForParts(parts) {
  if (!parts?.length) return null;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const part of parts) {
    const bounds = getPartWorldBounds(part);
    if (!bounds) continue;
    minX = Math.min(minX, bounds.minX);
    maxX = Math.max(maxX, bounds.maxX);
    minY = Math.min(minY, bounds.minY);
    maxY = Math.max(maxY, bounds.maxY);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { minX, maxX, minY, maxY };
}

function getTransformHandlesForBounds(bounds) {
  const topCenter = { x: (bounds.minX + bounds.maxX) * 0.5, y: bounds.minY };
  const rotateOffset = 28 / state.viewport.zoom;
  return {
    scale: [
      { x: bounds.minX, y: bounds.minY, key: "nw" },
      { x: bounds.maxX, y: bounds.minY, key: "ne" },
      { x: bounds.maxX, y: bounds.maxY, key: "se" },
      { x: bounds.minX, y: bounds.maxY, key: "sw" },
    ],
    topCenter,
    rotate: { x: topCenter.x, y: topCenter.y - rotateOffset, key: "rotate" },
  };
}

function hitTransformHandle(worldPoint) {
  if (state.mode !== "editor" || state.tool !== "select") return null;
  const selectedParts = getSelectedParts();
  if (!selectedParts.length) return null;
  const bounds = getSelectionBoundsForParts(selectedParts);
  if (!bounds) return null;
  const handles = getTransformHandlesForBounds(bounds);
  const hitRadius = 9 / state.viewport.zoom;

  if (distanceBetween(worldPoint, handles.rotate) <= hitRadius) {
    return { type: "rotate", handle: handles.rotate, bounds };
  }
  for (const handle of handles.scale) {
    if (distanceBetween(worldPoint, handle) <= hitRadius) {
      return { type: "scale", handle, bounds };
    }
  }
  return null;
}

function startTransformGesture(selectedParts, transformHandle, worldPoint) {
  const bounds = getSelectionBoundsForParts(selectedParts);
  if (!bounds) return;
  const center = {
    x: (bounds.minX + bounds.maxX) * 0.5,
    y: (bounds.minY + bounds.maxY) * 0.5,
  };
  const startDistance = Math.max(1e-3, distanceBetween(center, worldPoint));
  state.pointer.transforming = {
    type: transformHandle.type,
    center,
    startAngle: Math.atan2(worldPoint.y - center.y, worldPoint.x - center.x),
    startDistance,
    entries: selectedParts.map((part) => ({
      partId: part.id,
      offset: {
        x: part.transform.x - center.x,
        y: part.transform.y - center.y,
      },
      startTransform: {
        x: part.transform.x,
        y: part.transform.y,
        rotation: part.transform.rotation,
        scaleX: part.transform.scaleX,
        scaleY: part.transform.scaleY,
      },
    })),
  };
}

function updateTransformGesture(worldPoint) {
  const gesture = state.pointer.transforming;
  if (!gesture) return;

  if (gesture.type === "rotate") {
    const angle = Math.atan2(worldPoint.y - gesture.center.y, worldPoint.x - gesture.center.x);
    const delta = angle - gesture.startAngle;
    for (const entry of gesture.entries) {
      const part = state.puppet.getPartById(entry.partId);
      if (!part) continue;
      const rotatedOffset = rotatePoint(entry.offset, delta);
      part.transform.x = gesture.center.x + rotatedOffset.x;
      part.transform.y = gesture.center.y + rotatedOffset.y;
      part.transform.rotation = entry.startTransform.rotation + delta;
    }
    physicsEngine.invalidate();
    return;
  }

  const distance = Math.max(1e-3, distanceBetween(gesture.center, worldPoint));
  const scale = clamp(distance / gesture.startDistance, 0.12, 8);
  for (const entry of gesture.entries) {
    const part = state.puppet.getPartById(entry.partId);
    if (!part) continue;
    part.transform.x = gesture.center.x + entry.offset.x * scale;
    part.transform.y = gesture.center.y + entry.offset.y * scale;
    part.transform.scaleX = entry.startTransform.scaleX * scale;
    part.transform.scaleY = entry.startTransform.scaleY * scale;
  }
  physicsEngine.invalidate();
}

function rotatePoint(point, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  };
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

  recordHistoryCheckpoint();
  state.puppet.addPart(part);
  selectPart(part.id);
  physicsEngine.invalidate();
  refreshPanelData();
  updateHistoryButtons();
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
  if (!event.altKey || event.ctrlKey || event.metaKey) return null;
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
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

function cloneDeep(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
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

function rectFromPoints(a, b) {
  return {
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxY: Math.max(a.y, b.y),
  };
}

function rectIntersectsBounds(rect, bounds) {
  return !(
    rect.maxX < bounds.minX ||
    rect.minX > bounds.maxX ||
    rect.maxY < bounds.minY ||
    rect.minY > bounds.maxY
  );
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

  torso.anchors.push({ id: createId("anchor"), x: 45, y: -22, pinned: true, pin: null });
  arm.anchors.push({ id: createId("anchor"), x: -14, y: -35, pinned: true, pin: null });

  puppet.addPart(torso);
  puppet.addPart(arm);

  const torsoAnchorWorld = localToWorld(torso, torso.anchors[0]);
  const armAnchorWorld = localToWorld(arm, arm.anchors[0]);
  const shoulderDistance = distanceBetween(torsoAnchorWorld, armAnchorWorld);

  const joint = new Connection({
    kind: "joint",
    a: { partId: torso.id, anchorId: torso.anchors[0].id },
    b: { partId: arm.id, anchorId: arm.anchors[0].id },
    config: {
      stiffness: 0.9,
      damping: 0.06,
      length: shoulderDistance,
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

window.render_game_to_text = () =>
  JSON.stringify({
    mode: state.mode,
    tool: state.tool,
    selectedPartIds: [...state.selectedPartIds],
    selectedPartId: state.selectedPartId,
    selectedConnectionId: state.selectedConnectionId,
    selectedAnchor: state.selectedAnchor,
    counts: {
      parts: state.puppet.parts.length,
      anchors: state.puppet.parts.reduce((sum, part) => sum + (part.anchors?.length ?? 0), 0),
      connections: state.puppet.connections.length,
      mappings: state.puppet.mappings.length,
    },
    runtime: {
      physicsEnabled: state.puppet.settings.physicsEnabled,
      simPaused: state.puppet.settings.simPaused,
      gravityEnabled: state.puppet.settings.gravityEnabled,
      mappingsEnabled: state.puppet.settings.mappingsEnabled,
      allowPartOverlap: state.puppet.settings.allowPartOverlap,
      airDrag: state.puppet.settings.airDrag,
      angularDrag: state.puppet.settings.angularDrag,
      maxLinearSpeed: state.puppet.settings.maxLinearSpeed,
      maxAngularSpeed: state.puppet.settings.maxAngularSpeed,
    },
  });
