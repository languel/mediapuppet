import { getFeatureIdsForStream, InputManager, MEDIAPIPE_STREAMS } from "./adapters.js";
import { MAPPING_OPERATORS, Mapping, Part, Puppet } from "./model.js";
import {
  getPartWorldPoints,
  hitTestPart,
  localToWorld,
  polygonBounds,
  StageViewport,
} from "./stage.js";
import { UIController } from "./ui.js";

const canvas = document.getElementById("stage");
const stageWrap = document.getElementById("stage-wrap");
const ctx = canvas.getContext("2d");

const inputManager = new InputManager();

const state = {
  viewport: new StageViewport(),
  puppet: new Puppet(),
  mode: "editor",
  tool: "select",
  selectedPartId: null,
  pointer: {
    panning: null,
    drawingPart: null,
    draggingPart: null,
  },
  key: {
    spaceDown: false,
  },
  imageCache: new Map(),
};

const ui = new UIController(
  {
    onModeChange: setMode,
    onToolChange: setTool,
    onNewPuppet: createNewPuppet,
    onSavePuppet: savePuppet,
    onLoadFile: loadPuppetFromFile,
    onRuntimeToggle: setRuntimeToggle,
    onPartNameChange: renameSelectedPart,
    onPartFillChange: recolorSelectedPart,
    onAddMapping: addMappingFromUI,
  },
  MAPPING_OPERATORS,
  MEDIAPIPE_STREAMS,
  getFeatureIdsForStream
);

setMode("editor");
setTool("select");
selectPart(null);
ui.setMappings(state.puppet.mappings);
ui.setPartOptions(state.puppet.parts, null);
ui.setStatus("Ready. Draw a part with P and drag on the stage.");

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

    const key = event.key.toLowerCase();
    if (key === "v") setTool("select");
    if (key === "p") setTool("part");
    if (key === "a") setTool("anchor");
    if (key === "j") setTool("joint");
    if (key === "s") setTool("spring");
    if (key === "m") setTool("map");

    if (event.key === "Delete" && state.selectedPartId && state.mode === "editor") {
      state.puppet.removePart(state.selectedPartId);
      selectPart(null);
      ui.setPartOptions(state.puppet.parts, null);
      ui.setMappings(state.puppet.mappings);
      ui.setStatus("Deleted selected part.");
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

    const screen = getScreenPoint(event);
    const world = state.viewport.screenToWorld(screen);
    const explicitTarget = state.selectedPartId
      ? state.puppet.getPartById(state.selectedPartId)
      : findTopPart(world);
    if (!explicitTarget) {
      ui.setStatus("Select or click a part before dropping an image.");
      return;
    }

    explicitTarget.visual.imageSrc = URL.createObjectURL(imageFile);
    primeImage(explicitTarget.visual.imageSrc);
    selectPart(explicitTarget.id);
    ui.setStatus(`Applied image to ${explicitTarget.name}.`);
  });
}

function onPointerDown(event) {
  const screen = getScreenPoint(event);
  const world = state.viewport.screenToWorld(screen);
  const panGesture = event.button === 1 || state.key.spaceDown;

  if (panGesture) {
    state.pointer.panning = { x: screen.x, y: screen.y };
    return;
  }

  if (state.tool === "part" && state.mode === "editor") {
    state.pointer.drawingPart = { start: world, current: world };
    return;
  }

  const part = findTopPart(world);

  if (state.tool === "select") {
    selectPart(part?.id ?? null);
    if (part && event.button === 0) {
      state.pointer.draggingPart = {
        partId: part.id,
        startWorld: world,
        startTransform: { x: part.transform.x, y: part.transform.y },
      };
    }
    return;
  }

  if (state.tool === "map") {
    selectPart(part?.id ?? null);
    ui.setPartOptions(state.puppet.parts, part?.id ?? null);
    if (part) {
      ui.setStatus(`Target selected for mapping: ${part.name}`);
    } else {
      ui.setStatus("Select a part to map into.");
    }
    return;
  }

  if (state.tool === "anchor" || state.tool === "joint" || state.tool === "spring") {
    ui.setStatus(`${state.tool} tool is scaffolded in UI; implementation lands in M2.`);
  }
}

function onPointerMove(event) {
  const screen = getScreenPoint(event);
  const world = state.viewport.screenToWorld(screen);

  if (state.pointer.panning) {
    const dx = screen.x - state.pointer.panning.x;
    const dy = screen.y - state.pointer.panning.y;
    state.viewport.panBy(dx, dy);
    state.pointer.panning = screen;
    return;
  }

  if (state.pointer.drawingPart) {
    state.pointer.drawingPart.current = world;
    return;
  }

  if (state.pointer.draggingPart) {
    const drag = state.pointer.draggingPart;
    const part = state.puppet.getPartById(drag.partId);
    if (!part) return;
    part.transform.x = drag.startTransform.x + (world.x - drag.startWorld.x);
    part.transform.y = drag.startTransform.y + (world.y - drag.startWorld.y);
  }
}

function onPointerUp() {
  if (state.pointer.drawingPart) {
    finalizePartFromDraft(state.pointer.drawingPart);
  }
  state.pointer.panning = null;
  state.pointer.drawingPart = null;
  state.pointer.draggingPart = null;
}

function finalizePartFromDraft(draft) {
  const minX = Math.min(draft.start.x, draft.current.x);
  const maxX = Math.max(draft.start.x, draft.current.x);
  const minY = Math.min(draft.start.y, draft.current.y);
  const maxY = Math.max(draft.start.y, draft.current.y);

  const width = maxX - minX;
  const height = maxY - minY;
  if (width < 6 || height < 6) {
    ui.setStatus("Part too small. Drag a larger shape.");
    return;
  }

  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const part = new Part({
    name: `Part ${state.puppet.parts.length + 1}`,
    shape: {
      type: "polygon",
      points: [
        { x: -width * 0.5, y: -height * 0.5 },
        { x: width * 0.5, y: -height * 0.5 },
        { x: width * 0.5, y: height * 0.5 },
        { x: -width * 0.5, y: height * 0.5 },
      ],
    },
    transform: { x: centerX, y: centerY, rotation: 0, scaleX: 1, scaleY: 1 },
  });

  state.puppet.addPart(part);
  selectPart(part.id);
  ui.setPartOptions(state.puppet.parts, part.id);
  ui.focusPartName();
  ui.setStatus(`Created ${part.name}. Rename in the panel.`);
}

function findTopPart(worldPoint) {
  for (let i = state.puppet.parts.length - 1; i >= 0; i -= 1) {
    const part = state.puppet.parts[i];
    if (hitTestPart(part, worldPoint)) return part;
  }
  return null;
}

function setMode(mode) {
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

  if (!state.puppet.settings.physicsEnabled) {
    state.puppet.settings.gravityEnabled = false;
  }

  ui.setMode(state.mode);
  ui.setRuntime(state.puppet.settings, state.mode);
  ui.setStatus(`Mode: ${mode}`);
}

function setTool(tool) {
  state.tool = tool;
  ui.setTool(tool);
  ui.setStatus(`Tool: ${tool}`);
}

function setRuntimeToggle(key, value) {
  if (state.mode === "editor") {
    ui.setStatus("Runtime toggles are only active in map or perform mode.");
    ui.setRuntime(state.puppet.settings, state.mode);
    return;
  }

  state.puppet.settings[key] = value;
  if (key === "physicsEnabled" && !value) {
    state.puppet.settings.gravityEnabled = false;
  }
  ui.setRuntime(state.puppet.settings, state.mode);
}

function selectPart(partId) {
  state.selectedPartId = partId;
  const part = state.puppet.getPartById(partId);
  ui.setSelectedPart(part);
}

function renameSelectedPart(name) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  part.name = name || part.name;
  ui.setPartOptions(state.puppet.parts, part.id);
}

function recolorSelectedPart(fill) {
  const part = state.puppet.getPartById(state.selectedPartId);
  if (!part) return;
  part.visual.fill = fill;
}

function addMappingFromUI(form) {
  if (!form.targetPartId) {
    ui.setStatus("Add a part first before creating a mapping.");
    return;
  }

  const mapping = new Mapping({
    source: {
      device: "mediapipe",
      stream: form.stream,
      featureIds: [form.featureId],
      channel: "x",
    },
    operator: { kind: form.operator, options: {} },
    target: {
      type: "part",
      id: form.targetPartId,
      prop: form.targetProp,
    },
    ui: { authoringFlow: form.flow },
  });

  state.puppet.addMapping(mapping);
  ui.setMappings(state.puppet.mappings);
  ui.setStatus(`Mapping added: ${form.featureId} -> ${form.targetPartId}.${form.targetProp}`);
}

function createNewPuppet() {
  state.puppet = new Puppet();
  selectPart(null);
  setMode("editor");
  setTool("select");
  ui.setPartOptions(state.puppet.parts, null);
  ui.setMappings(state.puppet.mappings);
  ui.setStatus("Created new puppet.");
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
    setMode(state.puppet.settings.mode ?? "editor");
    setTool("select");
    ui.setPartOptions(state.puppet.parts, null);
    ui.setMappings(state.puppet.mappings);
    ui.setStatus(`Loaded puppet from ${file.name}.`);
  } catch {
    ui.setStatus("Could not parse JSON file.");
  }
}

function renderFrame() {
  resizeCanvasToContainer();
  state.viewport.drawGrid(ctx, canvas.width, canvas.height);
  drawParts();
  drawPartDraft();
  drawModeWatermark();
  inputManager.update();
  requestAnimationFrame(renderFrame);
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
  if (points.length < 3) {
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();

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

  ctx.strokeStyle = selected ? "#247d6b" : part.visual.stroke ?? "#2a2b2e";
  ctx.lineWidth = selected ? 2.4 : 1.4;
  ctx.stroke();

  drawAnchors(part);
  ctx.restore();
}

function drawAnchors(part) {
  for (const anchor of part.anchors ?? []) {
    ctx.beginPath();
    ctx.fillStyle = "#247d6b";
    ctx.arc(anchor.x, anchor.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPartDraft() {
  if (!state.pointer.drawingPart) return;
  const { start, current } = state.pointer.drawingPart;
  const minX = Math.min(start.x, current.x);
  const maxX = Math.max(start.x, current.x);
  const minY = Math.min(start.y, current.y);
  const maxY = Math.max(start.y, current.y);

  ctx.save();
  ctx.setTransform(
    state.viewport.zoom,
    0,
    0,
    state.viewport.zoom,
    state.viewport.offsetX,
    state.viewport.offsetY
  );
  ctx.fillStyle = "rgba(36, 125, 107, 0.16)";
  ctx.strokeStyle = "rgba(36, 125, 107, 0.8)";
  ctx.lineWidth = 1.2;
  ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
  ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);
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

// Keep these exports handy for quick console debugging in development.
window.__mediapuppet = {
  getState: () => state,
  localToWorld,
  getPartWorldPoints,
};
