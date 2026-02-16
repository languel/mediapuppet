import { MAPPING_OPERATORS } from "./model.js";

const DEFAULT_TRANSFORM = {
  inMin: -1,
  inMax: 1,
  outMin: -1,
  outMax: 1,
  smooth: 0.2,
  deadzone: 0,
  invert: false,
  curve: "linear",
};

export class MappingEngine {
  constructor() {
    this.runtime = new Map();
  }

  evaluateAll({ puppet, inputFrame, deltaSeconds, applyTargets = true }) {
    const previews = [];

    for (const mapping of puppet.mappings) {
      if (!mapping.enabled) continue;
      const runtimeEntry = this.ensureRuntimeEntry(mapping.id);
      const extracted = extractOperatorSignal(
        mapping.operator,
        mapping.source,
        inputFrame,
        runtimeEntry,
        deltaSeconds
      );
      const transformed = applySignalTransform(
        extracted,
        mapping.transform,
        runtimeEntry
      );

      if (applyTargets) {
        applyMappingTarget(puppet, mapping.target, transformed);
      }

      previews.push({
        mappingId: mapping.id,
        sourceLabel: mapping.source.featureIds?.join(", ") ?? "unknown",
        targetLabel: `${mapping.target.id ?? "global"}.${mapping.target.prop}`,
        target: {
          type: mapping.target.type,
          id: mapping.target.id,
          prop: mapping.target.prop,
        },
        raw: extracted,
        value: transformed,
      });
    }

    return previews;
  }

  previewMappingDraft(draftMappingLike, inputFrame, deltaSeconds = 1 / 60) {
    if (!draftMappingLike?.operator?.kind) return 0;
    const runtimeEntry = this.ensureRuntimeEntry(`draft:${draftMappingLike.operator.kind}`);
    const extracted = extractOperatorSignal(
      draftMappingLike.operator,
      draftMappingLike.source,
      inputFrame,
      runtimeEntry,
      deltaSeconds
    );
    return applySignalTransform(
      extracted,
      draftMappingLike.transform ?? DEFAULT_TRANSFORM,
      runtimeEntry
    );
  }

  ensureRuntimeEntry(id) {
    if (!this.runtime.has(id)) {
      this.runtime.set(id, {
        previousPoints: {},
        smoothedValue: 0,
      });
    }
    return this.runtime.get(id);
  }
}

export function getRelevantFeatures({ stream, targetProp, allFeaturesForStream }) {
  const features = allFeaturesForStream(stream);
  if (!targetProp) return features;

  if (targetProp.includes("rotation")) {
    return features.filter((id) =>
      /(wrist|elbow|shoulder|hip|eye|mouth|nose)/i.test(id)
    );
  }

  if (targetProp.includes("mass")) {
    return features.filter((id) => /(wrist|hand|knee|ankle)/i.test(id));
  }

  return features;
}

export function shouldUseSecondFeature(operatorKind) {
  return operatorKind === "angle" || operatorKind === "distance";
}

function extractOperatorSignal(
  operator = {},
  source = {},
  inputFrame,
  runtimeEntry,
  deltaSeconds
) {
  const kind = operator.kind;
  if (!MAPPING_OPERATORS.includes(kind)) return 0;

  const featureIds = source.featureIds ?? [];
  const p1 = getFeaturePoint(inputFrame, featureIds[0]);
  const p2 = getFeaturePoint(inputFrame, featureIds[1]);
  const channel = source.channel ?? "x";
  const frameDt = Math.max(deltaSeconds || 1 / 60, 1 / 240);

  if (!p1) return 0;

  if (kind === "normalizedMotion") {
    return channelValue(p1, channel);
  }

  if (kind === "relativeMotion") {
    const prev = runtimeEntry.previousPoints[featureIds[0]];
    runtimeEntry.previousPoints[featureIds[0]] = { x: p1.x, y: p1.y };
    if (!prev) return 0;
    const dx = p1.x - prev.x;
    const dy = p1.y - prev.y;
    if (channel === "x") return dx;
    if (channel === "y") return dy;
    return Math.hypot(dx, dy);
  }

  if (kind === "speed") {
    if (p1.speed !== undefined) return p1.speed / frameDt;
    const prev = runtimeEntry.previousPoints[featureIds[0]];
    runtimeEntry.previousPoints[featureIds[0]] = { x: p1.x, y: p1.y };
    if (!prev) return 0;
    return Math.hypot(p1.x - prev.x, p1.y - prev.y) / frameDt;
  }

  if (kind === "angle") {
    if (!p2) return 0;
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    return angle / Math.PI;
  }

  if (kind === "distance") {
    if (!p2) return 0;
    return Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }

  return 0;
}

function channelValue(point, channel) {
  if (channel === "x") return point.x * 2 - 1;
  if (channel === "y") return (1 - point.y) * 2 - 1;
  if (channel === "magnitude") {
    const x = point.x * 2 - 1;
    const y = (1 - point.y) * 2 - 1;
    return Math.hypot(x, y);
  }
  return point.x * 2 - 1;
}

function getFeaturePoint(inputFrame, featureId) {
  if (!featureId) return null;
  if (!inputFrame?.mediapipe) return null;
  return inputFrame.mediapipe[featureId] ?? null;
}

function applySignalTransform(rawValue, transformData, runtimeEntry) {
  const transform = { ...DEFAULT_TRANSFORM, ...(transformData ?? {}) };
  const inRange = transform.inMax - transform.inMin || 1;
  let normalized = (rawValue - transform.inMin) / inRange;
  normalized = clamp(normalized, 0, 1);
  let mapped = transform.outMin + normalized * (transform.outMax - transform.outMin);

  if (transform.invert) {
    mapped = transform.outMin + transform.outMax - mapped;
  }

  if (transform.deadzone > 0) {
    const center = (transform.outMin + transform.outMax) * 0.5;
    if (Math.abs(mapped - center) < transform.deadzone) {
      mapped = center;
    }
  }

  mapped = applyCurve(mapped, transform);

  const alpha = clamp(1 - transform.smooth, 0.04, 1);
  runtimeEntry.smoothedValue += (mapped - runtimeEntry.smoothedValue) * alpha;
  return runtimeEntry.smoothedValue;
}

function applyCurve(value, transform) {
  const min = transform.outMin;
  const max = transform.outMax;
  const range = max - min || 1;
  let unit = (value - min) / range;
  unit = clamp(unit, 0, 1);

  if (transform.curve === "easeIn") {
    unit = unit * unit;
  } else if (transform.curve === "easeOut") {
    unit = 1 - (1 - unit) * (1 - unit);
  }

  return min + unit * range;
}

function applyMappingTarget(puppet, target, value) {
  const propPath = target?.prop;
  if (!propPath) return;

  if (target.type === "part") {
    const part = puppet.getPartById(target.id);
    if (!part) return;
    setByPath(part, propPath, value);
    return;
  }

  if (target.type === "connection") {
    const connection = puppet.getConnectionById(target.id);
    if (!connection) return;
    setByPath(connection, propPath, value);
    return;
  }

  if (target.type === "anchor") {
    const targetAnchor = puppet.getAnchorTarget(target.id);
    if (!targetAnchor) return;

    if (propPath === "world.x" || propPath === "world.y") {
      ensureAnchorPinWorld(targetAnchor.part, targetAnchor.anchor);
      if (propPath === "world.x") {
        targetAnchor.anchor.pin.x = value;
      } else {
        targetAnchor.anchor.pin.y = value;
      }
      return;
    }

    if (propPath === "pinned") {
      targetAnchor.anchor.pinned = Boolean(value);
      return;
    }

    setByPath(targetAnchor.anchor, propPath, value);
    return;
  }

  if (target.type === "global") {
    const normalizedPath = propPath.startsWith("settings.")
      ? propPath.slice("settings.".length)
      : propPath;
    setByPath(puppet.settings, normalizedPath, value);
  }
}

function setByPath(object, path, value) {
  const keys = String(path).split(".");
  if (keys.length === 0) return;
  let current = object;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i];
    if (typeof current[key] !== "object" || current[key] === null) {
      current[key] = {};
    }
    current = current[key];
  }
  current[keys[keys.length - 1]] = value;
}

function ensureAnchorPinWorld(part, anchor) {
  if (Number.isFinite(anchor?.pin?.x) && Number.isFinite(anchor?.pin?.y)) return;
  const world = anchorWorldPoint(part, anchor);
  anchor.pin = { x: world.x, y: world.y };
}

function anchorWorldPoint(part, anchor) {
  const rotation = part.transform.rotation ?? 0;
  const scaleX = part.transform.scaleX ?? 1;
  const scaleY = part.transform.scaleY ?? 1;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const x = (anchor.x ?? 0) * scaleX;
  const y = (anchor.y ?? 0) * scaleY;
  return {
    x: (part.transform.x ?? 0) + x * cos - y * sin,
    y: (part.transform.y ?? 0) + x * sin + y * cos,
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
