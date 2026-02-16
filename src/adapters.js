export const MEDIAPIPE_FEATURES = {
  pose: [
    "nose",
    "leftShoulder",
    "rightShoulder",
    "leftElbow",
    "rightElbow",
    "leftWrist",
    "rightWrist",
    "leftHip",
    "rightHip",
    "leftKnee",
    "rightKnee",
    "leftAnkle",
    "rightAnkle",
  ],
  leftHand: [
    "wrist",
    "thumbTip",
    "indexTip",
    "middleTip",
    "ringTip",
    "pinkyTip",
  ],
  rightHand: [
    "wrist",
    "thumbTip",
    "indexTip",
    "middleTip",
    "ringTip",
    "pinkyTip",
  ],
  face: [
    "noseTip",
    "leftEye",
    "rightEye",
    "mouthLeft",
    "mouthRight",
    "chin",
  ],
};

export const MEDIAPIPE_STREAMS = Object.keys(MEDIAPIPE_FEATURES);

export const MEDIAPIPE_LINKS = {
  pose: [
    ["nose", "leftShoulder"],
    ["nose", "rightShoulder"],
    ["leftShoulder", "rightShoulder"],
    ["leftShoulder", "leftElbow"],
    ["leftElbow", "leftWrist"],
    ["rightShoulder", "rightElbow"],
    ["rightElbow", "rightWrist"],
    ["leftShoulder", "leftHip"],
    ["rightShoulder", "rightHip"],
    ["leftHip", "rightHip"],
    ["leftHip", "leftKnee"],
    ["leftKnee", "leftAnkle"],
    ["rightHip", "rightKnee"],
    ["rightKnee", "rightAnkle"],
  ],
  leftHand: [
    ["wrist", "thumbTip"],
    ["wrist", "indexTip"],
    ["wrist", "middleTip"],
    ["wrist", "ringTip"],
    ["wrist", "pinkyTip"],
  ],
  rightHand: [
    ["wrist", "thumbTip"],
    ["wrist", "indexTip"],
    ["wrist", "middleTip"],
    ["wrist", "ringTip"],
    ["wrist", "pinkyTip"],
  ],
  face: [
    ["leftEye", "rightEye"],
    ["leftEye", "noseTip"],
    ["rightEye", "noseTip"],
    ["mouthLeft", "mouthRight"],
    ["noseTip", "mouthLeft"],
    ["noseTip", "mouthRight"],
    ["mouthLeft", "chin"],
    ["mouthRight", "chin"],
  ],
};

const STREAM_OFFSETS = {
  pose: { x: 0.5, y: 0.56, scale: 0.78 },
  leftHand: { x: 0.24, y: 0.34, scale: 0.24 },
  rightHand: { x: 0.76, y: 0.34, scale: 0.24 },
  face: { x: 0.5, y: 0.18, scale: 0.23 },
};

const BASE_TEMPLATE_POINTS = {
  "pose.nose": { x: 0, y: -0.38 },
  "pose.leftShoulder": { x: -0.18, y: -0.18 },
  "pose.rightShoulder": { x: 0.18, y: -0.18 },
  "pose.leftElbow": { x: -0.3, y: -0.02 },
  "pose.rightElbow": { x: 0.3, y: -0.02 },
  "pose.leftWrist": { x: -0.34, y: 0.14 },
  "pose.rightWrist": { x: 0.34, y: 0.14 },
  "pose.leftHip": { x: -0.14, y: 0.16 },
  "pose.rightHip": { x: 0.14, y: 0.16 },
  "pose.leftKnee": { x: -0.15, y: 0.42 },
  "pose.rightKnee": { x: 0.15, y: 0.42 },
  "pose.leftAnkle": { x: -0.15, y: 0.68 },
  "pose.rightAnkle": { x: 0.15, y: 0.68 },

  "leftHand.wrist": { x: -0.12, y: 0.15 },
  "leftHand.thumbTip": { x: -0.25, y: 0.06 },
  "leftHand.indexTip": { x: -0.14, y: -0.12 },
  "leftHand.middleTip": { x: -0.05, y: -0.17 },
  "leftHand.ringTip": { x: 0.02, y: -0.1 },
  "leftHand.pinkyTip": { x: 0.08, y: -0.02 },

  "rightHand.wrist": { x: 0.12, y: 0.15 },
  "rightHand.thumbTip": { x: 0.25, y: 0.06 },
  "rightHand.indexTip": { x: 0.14, y: -0.12 },
  "rightHand.middleTip": { x: 0.05, y: -0.17 },
  "rightHand.ringTip": { x: -0.02, y: -0.1 },
  "rightHand.pinkyTip": { x: -0.08, y: -0.02 },

  "face.noseTip": { x: 0, y: 0.02 },
  "face.leftEye": { x: -0.08, y: -0.07 },
  "face.rightEye": { x: 0.08, y: -0.07 },
  "face.mouthLeft": { x: -0.07, y: 0.1 },
  "face.mouthRight": { x: 0.07, y: 0.1 },
  "face.chin": { x: 0, y: 0.22 },
};

export function getFeatureIdsForStream(stream) {
  const features = MEDIAPIPE_FEATURES[stream] ?? [];
  return features.map((feature) => `${stream}.${feature}`);
}

export function getAllFeatureIds() {
  return MEDIAPIPE_STREAMS.flatMap((stream) => getFeatureIdsForStream(stream));
}

export class InputManager {
  constructor() {
    this.pointerNorm = { x: 0.5, y: 0.5 };
    this.previousFrame = null;
    this.lastFrame = {
      timestampMs: 0,
      mediapipe: {},
      midi: {},
      osc: {},
      keyboard: {},
      mouse: {},
    };
  }

  setPointerNorm(point) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
    this.pointerNorm = {
      x: clamp(point.x, 0, 1),
      y: clamp(point.y, 0, 1),
    };
  }

  update(timeMs) {
    const t = timeMs * 0.001;
    const mediapipe = this.generateMediapipeFrame(t);
    const midi = this.generateMIDIFrame(t);
    const osc = this.generateOSCFrame(t);
    const keyboard = this.generateKeyboardFrame(t);
    const mouse = { ...this.pointerNorm };

    const frame = {
      timestampMs: timeMs,
      mediapipe,
      midi,
      osc,
      keyboard,
      mouse,
    };

    this.previousFrame = this.lastFrame;
    this.lastFrame = frame;
    return frame;
  }

  generateMediapipeFrame(t) {
    const points = {};
    const pointerX = this.pointerNorm.x - 0.5;
    const pointerY = this.pointerNorm.y - 0.5;

    for (const featureId of getAllFeatureIds()) {
      const [stream] = featureId.split(".");
      const base = BASE_TEMPLATE_POINTS[featureId];
      const offset = STREAM_OFFSETS[stream];
      const wobbleX = Math.sin(t * 1.1 + featureId.length * 0.24) * 0.02;
      const wobbleY = Math.cos(t * 0.95 + featureId.length * 0.19) * 0.02;

      const x = offset.x + (base.x + wobbleX + pointerX * 0.42) * offset.scale;
      const y = offset.y + (base.y + wobbleY + pointerY * 0.38) * offset.scale;
      points[featureId] = {
        x: clamp(x, 0, 1),
        y: clamp(y, 0, 1),
        z: 0,
        visibility: 1,
        vx: 0,
        vy: 0,
        speed: 0,
      };
    }

    const previous = this.lastFrame?.mediapipe ?? {};
    for (const featureId of Object.keys(points)) {
      const prev = previous[featureId];
      if (!prev) continue;
      const vx = points[featureId].x - prev.x;
      const vy = points[featureId].y - prev.y;
      points[featureId].vx = vx;
      points[featureId].vy = vy;
      points[featureId].speed = Math.hypot(vx, vy);
    }

    return points;
  }

  generateMIDIFrame(t) {
    return {
      "midi.cc1": normalizeToUnit(Math.sin(t * 0.67)),
      "midi.cc2": normalizeToUnit(Math.cos(t * 0.53)),
      "midi.cc3": normalizeToUnit(Math.sin(t * 0.39 + 1.3)),
    };
  }

  generateOSCFrame(t) {
    return {
      "/osc/knobA": normalizeToUnit(Math.sin(t * 0.47 + 0.4)),
      "/osc/knobB": normalizeToUnit(Math.cos(t * 0.74 - 0.2)),
    };
  }

  generateKeyboardFrame(t) {
    return {
      "keyboard.mockPulse": normalizeToUnit(Math.sin(t * 1.7)),
    };
  }
}

function normalizeToUnit(value) {
  return (value + 1) * 0.5;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
