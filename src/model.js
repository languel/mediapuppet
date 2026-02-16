const CURRENT_DOCUMENT_VERSION = "v0.2";
let idCounter = 1;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function touchIdCounter(id) {
  const maybeNumber = Number(String(id).split("_").at(-1));
  if (Number.isFinite(maybeNumber)) {
    idCounter = Math.max(idCounter, maybeNumber + 1);
  }
}

function defaults(value, fallback) {
  return value === undefined ? fallback : value;
}

export function createId(prefix) {
  return `${prefix}_${idCounter++}`;
}

export const MAPPING_OPERATORS = [
  "relativeMotion",
  "normalizedMotion",
  "speed",
  "angle",
  "distance",
];

export const MAPPING_CURVES = ["linear", "easeIn", "easeOut"];

export const TARGET_PROPERTY_OPTIONS = {
  part: [
    "transform.x",
    "transform.y",
    "transform.rotation",
    "physics.mass",
  ],
  anchor: [
    "world.x",
    "world.y",
    "pinned",
  ],
  connection: [
    "config.stiffness",
    "config.damping",
    "config.restLength",
    "config.minAngle",
    "config.maxAngle",
  ],
  global: [
    "settings.gravity.x",
    "settings.gravity.y",
    "settings.physicsEnabled",
    "settings.gravityEnabled",
    "settings.allowPartOverlap",
    "settings.airDrag",
    "settings.angularDrag",
    "settings.maxLinearSpeed",
    "settings.maxAngularSpeed",
  ],
};

const DEFAULT_PART_SHAPE = {
  type: "polygon",
  points: [
    { x: -40, y: -30 },
    { x: 40, y: -30 },
    { x: 40, y: 30 },
    { x: -40, y: 30 },
  ],
  closed: true,
  source: "generated",
};

const DEFAULT_PART_VISUAL = {
  stroke: "#2a2b2e",
  fill: "#f6d08a",
  imageSrc: null,
  imageFit: "cover",
  opacity: 1,
  zIndex: 0,
};

const DEFAULT_PART_PHYSICS = {
  density: null,
  mass: 1,
  friction: 0.08,
  restitution: 0.2,
  airDrag: null,
  isStatic: false,
};

const DEFAULT_MAPPING_SOURCE = {
  device: "mediapipe",
  stream: "pose",
  featureIds: ["pose.nose"],
  channel: "x",
};

const DEFAULT_MAPPING_OPERATOR = {
  kind: "relativeMotion",
  options: {},
};

const DEFAULT_MAPPING_TARGET = {
  type: "part",
  id: null,
  prop: "transform.rotation",
};

const DEFAULT_MAPPING_TRANSFORM = {
  inMin: -1,
  inMax: 1,
  outMin: -1,
  outMax: 1,
  smooth: 0.2,
  deadzone: 0,
  invert: false,
  curve: "linear",
};

const DEFAULT_SETTINGS = {
  mode: "editor",
  physicsEnabled: false,
  simPaused: false,
  gravityEnabled: false,
  mappingsEnabled: false,
  gravity: { x: 0, y: 1 },
  allowPartOverlap: true,
  airDrag: 0.06,
  angularDrag: 0.12,
  maxLinearSpeed: 950,
  maxAngularSpeed: 3.4,
  snap: false,
  mediapipeVisualsEnabled: true,
};

export class Part {
  constructor(data = {}) {
    this.id = data.id ?? createId("part");
    this.name = data.name ?? `Part ${this.id.split("_").at(-1)}`;
    this.shape = clone({ ...DEFAULT_PART_SHAPE, ...(data.shape ?? {}) });
    this.transform = {
      x: defaults(data.transform?.x, 0),
      y: defaults(data.transform?.y, 0),
      rotation: defaults(data.transform?.rotation, 0),
      scaleX: defaults(data.transform?.scaleX, 1),
      scaleY: defaults(data.transform?.scaleY, 1),
    };
    this.visual = {
      ...DEFAULT_PART_VISUAL,
      ...(data.visual ?? {}),
    };
    this.physics = {
      ...DEFAULT_PART_PHYSICS,
      ...(data.physics ?? {}),
    };
    this.anchors = (data.anchors ?? []).map((anchor) => normalizeAnchor(anchor));
    touchIdCounter(this.id);
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      shape: clone(this.shape),
      transform: clone(this.transform),
      visual: clone(this.visual),
      physics: clone(this.physics),
      anchors: clone(this.anchors),
    };
  }

  static fromJSON(data) {
    return new Part(data);
  }
}

export class Connection {
  constructor(data = {}) {
    this.id = data.id ?? createId("connection");
    this.kind = data.kind ?? "joint";
    this.a = clone(data.a ?? { partId: null, anchorId: null });
    this.b = clone(data.b ?? { partId: null, anchorId: null });
    this.config = clone(getDefaultConnectionConfig(this.kind, data.config));
    touchIdCounter(this.id);
  }

  toJSON() {
    return {
      id: this.id,
      kind: this.kind,
      a: clone(this.a),
      b: clone(this.b),
      config: clone(this.config),
    };
  }

  static fromJSON(data) {
    return new Connection(data);
  }
}

export class Mapping {
  constructor(data = {}) {
    this.id = data.id ?? createId("mapping");
    this.source = clone({ ...DEFAULT_MAPPING_SOURCE, ...(data.source ?? {}) });
    this.operator = clone({
      ...DEFAULT_MAPPING_OPERATOR,
      ...(data.operator ?? {}),
    });
    this.target = clone({ ...DEFAULT_MAPPING_TARGET, ...(data.target ?? {}) });
    this.transform = clone({
      ...DEFAULT_MAPPING_TRANSFORM,
      ...(data.transform ?? {}),
    });
    this.ui = clone({
      authoringFlow: "source-first",
      ...(data.ui ?? {}),
    });
    this.enabled = defaults(data.enabled, true);
    touchIdCounter(this.id);
  }

  toJSON() {
    return {
      id: this.id,
      source: clone(this.source),
      operator: clone(this.operator),
      target: clone(this.target),
      transform: clone(this.transform),
      ui: clone(this.ui),
      enabled: this.enabled,
    };
  }

  static fromJSON(data) {
    return new Mapping(data);
  }
}

export class Puppet {
  constructor(data = {}) {
    const migrated = migrateDocument(data);
    this.version = migrated.version ?? CURRENT_DOCUMENT_VERSION;
    this.id = migrated.id ?? createId("puppet");
    this.name = migrated.name ?? "Untitled Puppet";
    this.parts = (migrated.parts ?? []).map((part) => Part.fromJSON(part));
    this.connections = (migrated.connections ?? []).map((connection) =>
      Connection.fromJSON(connection)
    );
    this.mappings = (migrated.mappings ?? []).map((mapping) =>
      Mapping.fromJSON(mapping)
    );
    this.settings = clone({ ...DEFAULT_SETTINGS, ...(migrated.settings ?? {}) });
    touchIdCounter(this.id);
  }

  addPart(part) {
    this.parts.push(part);
    return part;
  }

  addConnection(connection) {
    this.connections.push(connection);
    return connection;
  }

  removeConnection(connectionId) {
    this.connections = this.connections.filter((connection) => connection.id !== connectionId);
    this.mappings = this.mappings.filter(
      (mapping) =>
        mapping.target.type !== "connection" || mapping.target.id !== connectionId
    );
  }

  removePart(partId) {
    const removedPart = this.parts.find((part) => part.id === partId) ?? null;
    const removedAnchorIds = new Set((removedPart?.anchors ?? []).map((anchor) => anchor.id));
    this.parts = this.parts.filter((part) => part.id !== partId);
    this.connections = this.connections.filter(
      (connection) =>
        connection.a.partId !== partId && connection.b.partId !== partId
    );
    this.mappings = this.mappings.filter((mapping) => {
      if (mapping.target.type === "part") {
        return mapping.target.id !== partId;
      }
      if (mapping.target.type === "anchor") {
        return !removedAnchorIds.has(mapping.target.id);
      }
      return true;
    });
  }

  getPartById(partId) {
    return this.parts.find((part) => part.id === partId) ?? null;
  }

  getConnectionById(connectionId) {
    return this.connections.find((connection) => connection.id === connectionId) ?? null;
  }

  getAnchorTarget(anchorId) {
    for (const part of this.parts) {
      const anchor = part.anchors.find((entry) => entry.id === anchorId);
      if (anchor) return { part, anchor };
    }
    return null;
  }

  removeAnchor(partId, anchorId) {
    const part = this.getPartById(partId);
    if (!part) return false;
    const previousLength = part.anchors.length;
    part.anchors = part.anchors.filter((anchor) => anchor.id !== anchorId);
    if (part.anchors.length === previousLength) return false;

    this.connections = this.connections.filter(
      (connection) =>
        !(
          (connection.a.partId === partId && connection.a.anchorId === anchorId) ||
          (connection.b.partId === partId && connection.b.anchorId === anchorId)
        )
    );
    this.mappings = this.mappings.filter(
      (mapping) => !(mapping.target.type === "anchor" && mapping.target.id === anchorId)
    );
    return true;
  }

  addMapping(mapping) {
    this.mappings.push(mapping);
    return mapping;
  }

  removeMapping(mappingId) {
    this.mappings = this.mappings.filter((mapping) => mapping.id !== mappingId);
  }

  toJSON() {
    return {
      version: CURRENT_DOCUMENT_VERSION,
      id: this.id,
      name: this.name,
      parts: this.parts.map((part) => part.toJSON()),
      connections: this.connections.map((connection) => connection.toJSON()),
      mappings: this.mappings.map((mapping) => mapping.toJSON()),
      settings: clone(this.settings),
    };
  }

  static fromJSON(data) {
    return new Puppet(data);
  }
}

function migrateDocument(doc = {}) {
  // Minimal migration strategy:
  // - Accept files without `version`
  // - Backfill shape metadata and mapping defaults
  // - Preserve unknown fields
  const next = clone(doc ?? {});

  if (!next.version) {
    next.version = "v0";
  }

  if (!Array.isArray(next.parts)) {
    next.parts = [];
  }
  if (!Array.isArray(next.connections)) {
    next.connections = [];
  }
  if (!Array.isArray(next.mappings)) {
    next.mappings = [];
  }

  next.parts = next.parts.map((part) => {
    const shape = {
      ...DEFAULT_PART_SHAPE,
      ...(part.shape ?? {}),
    };
    if (shape.closed === undefined) {
      shape.closed = shape.type === "polygon";
    }
    return {
      ...part,
      shape,
      anchors: Array.isArray(part.anchors)
        ? part.anchors.map((anchor) => normalizeAnchor(anchor))
        : [],
    };
  });

  next.connections = next.connections.map((connection) => ({
    ...connection,
    config: getDefaultConnectionConfig(connection.kind ?? "joint", connection.config),
  }));

  next.mappings = next.mappings.map((mapping) => ({
    ...mapping,
    source: { ...DEFAULT_MAPPING_SOURCE, ...(mapping.source ?? {}) },
    operator: { ...DEFAULT_MAPPING_OPERATOR, ...(mapping.operator ?? {}) },
    target: { ...DEFAULT_MAPPING_TARGET, ...(mapping.target ?? {}) },
    transform: { ...DEFAULT_MAPPING_TRANSFORM, ...(mapping.transform ?? {}) },
    ui: { authoringFlow: "source-first", ...(mapping.ui ?? {}) },
    enabled: defaults(mapping.enabled, true),
  }));

  next.settings = {
    ...DEFAULT_SETTINGS,
    ...(next.settings ?? {}),
  };

  next.version = CURRENT_DOCUMENT_VERSION;
  return next;
}

function getDefaultConnectionConfig(kind, config = {}) {
  if (kind === "spring") {
    return {
      stiffness: defaults(config.stiffness, 0.2),
      damping: defaults(config.damping, 0.1),
      restLength: defaults(config.restLength, 90),
    };
  }

  return {
    stiffness: defaults(config.stiffness, 0.95),
    damping: defaults(config.damping, 0.05),
    length: defaults(config.length, 0),
    minAngle: defaults(config.minAngle, -Math.PI),
    maxAngle: defaults(config.maxAngle, Math.PI),
  };
}

function normalizeAnchor(anchor = {}) {
  const id = anchor.id ?? createId("anchor");
  touchIdCounter(id);
  return {
    ...anchor,
    id,
    x: defaults(anchor.x, 0),
    y: defaults(anchor.y, 0),
    pinned: defaults(anchor.pinned, true),
    pin: normalizePin(anchor.pin),
  };
}

function normalizePin(pin) {
  const x = Number(pin?.x);
  const y = Number(pin?.y);
  if (Number.isFinite(x) && Number.isFinite(y)) {
    return { x, y };
  }
  return null;
}
