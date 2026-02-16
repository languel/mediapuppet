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
  face: ["noseTip", "leftEye", "rightEye", "mouthLeft", "mouthRight", "chin"],
};

export const MEDIAPIPE_STREAMS = Object.keys(MEDIAPIPE_FEATURES);

export function getFeatureIdsForStream(stream) {
  const features = MEDIAPIPE_FEATURES[stream] ?? [];
  return features.map((feature) => `${stream}.${feature}`);
}

export class InputManager {
  constructor() {
    this.last = {
      mediapipe: {},
      midi: {},
      osc: {},
      mouse: {},
      keyboard: {},
    };
  }

  update() {
    // Placeholder runtime input manager.
    // The map studio and schema are wired first; real streams come in later milestones.
    return this.last;
  }
}
