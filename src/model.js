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

export function createId(prefix) {
  const id = `${prefix}_${idCounter++}`;
  return id;
}

export const MAPPING_OPERATORS = [
  "relativeMotion",
  "normalizedMotion",
  "speed",
  "angle",
  "distance",
];

const DEFAULT_PART_SHAPE = {
  type: "polygon",
  points: [
    { x: -40, y: -30 },
    { x: 40, y: -30 },
    { x: 40, y: 30 },
    { x: -40, y: 30 },
  ],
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
  mass: 1,
  friction: 0.08,
  restitution: 0.2,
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
  gravityEnabled: false,
  mappingsEnabled: false,
  gravity: { x: 0, y: 1 },
  snap: false,
};

export class Part {
  constructor(data = {}) {
    this.id = data.id ?? createId("part");
    this.name = data.name ?? `Part ${this.id.split("_").at(-1)}`;
    this.shape = clone(data.shape ?? DEFAULT_PART_SHAPE);
    this.transform = {
      x: data.transform?.x ?? 0,
      y: data.transform?.y ?? 0,
      rotation: data.transform?.rotation ?? 0,
      scaleX: data.transform?.scaleX ?? 1,
      scaleY: data.transform?.scaleY ?? 1,
    };
    this.visual = {
      ...DEFAULT_PART_VISUAL,
      ...(data.visual ?? {}),
    };
    this.physics = {
      ...DEFAULT_PART_PHYSICS,
      ...(data.physics ?? {}),
    };
    this.anchors = clone(data.anchors ?? []);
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
    this.config = clone(
      data.config ??
        (this.kind === "spring"
          ? { stiffness: 0.2, damping: 0.1, restLength: 80 }
          : { minAngle: -Math.PI, maxAngle: Math.PI })
    );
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
    this.enabled = data.enabled ?? true;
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
    this.version = data.version ?? "v0";
    this.id = data.id ?? createId("puppet");
    this.name = data.name ?? "Untitled Puppet";
    this.parts = (data.parts ?? []).map((part) => Part.fromJSON(part));
    this.connections = (data.connections ?? []).map((item) =>
      Connection.fromJSON(item)
    );
    this.mappings = (data.mappings ?? []).map((item) => Mapping.fromJSON(item));
    this.settings = clone({ ...DEFAULT_SETTINGS, ...(data.settings ?? {}) });
    touchIdCounter(this.id);
  }

  addPart(part) {
    this.parts.push(part);
    return part;
  }

  removePart(partId) {
    this.parts = this.parts.filter((part) => part.id !== partId);
    this.connections = this.connections.filter(
      (connection) =>
        connection.a.partId !== partId && connection.b.partId !== partId
    );
    this.mappings = this.mappings.filter(
      (mapping) => mapping.target.type !== "part" || mapping.target.id !== partId
    );
  }

  getPartById(partId) {
    return this.parts.find((part) => part.id === partId) ?? null;
  }

  addMapping(mapping) {
    this.mappings.push(mapping);
    return mapping;
  }

  toJSON() {
    return {
      version: this.version,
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
