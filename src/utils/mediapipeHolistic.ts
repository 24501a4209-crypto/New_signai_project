export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface HolisticResults {
  poseLandmarks?: Landmark[];
  faceLandmarks?: Landmark[];
  leftHandLandmarks?: Landmark[];
  rightHandLandmarks?: Landmark[];
  image?: HTMLVideoElement | HTMLCanvasElement;
}

export interface HolisticInstance {
  setOptions: (options: Record<string, unknown>) => void;
  onResults: (callback: (results: HolisticResults) => void) => void;
  send: (input: { image: HTMLVideoElement }) => Promise<void>;
  close: () => Promise<void>;
}

declare global {
  interface Window {
    Holistic?: new (config: { locateFile: (file: string) => string }) => HolisticInstance;
    POSE_CONNECTIONS?: Array<[number, number]>;
    HAND_CONNECTIONS?: Array<[number, number]>;
  }
}

let scriptPromise: Promise<void> | null = null;

export function loadMediaPipeHolisticScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window is unavailable'));
  }
  if (window.Holistic) {
    return Promise.resolve();
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/mediapipe/holistic/holistic.js';
    script.async = true;
    script.onload = () => {
      if (window.Holistic) {
        resolve();
      } else {
        reject(new Error('MediaPipe Holistic loaded but constructor was not registered.'));
      }
    };
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Failed to load MediaPipe Holistic WASM assets from /mediapipe/holistic/.'));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/**
 * Exact 1662-D raw landmark vector matching backend/app.py extract_keypoints():
 * Pose (33 * 4 = 132) + Face (468 * 3 = 1404) + Left Hand (21 * 3 = 63) + Right Hand (21 * 3 = 63) = 1662
 */
export function extract1662Keypoints(results: HolisticResults): number[] {
  const vec = new Array<number>(1662).fill(0);
  let offset = 0;

  if (results.poseLandmarks && results.poseLandmarks.length > 0) {
    const count = Math.min(33, results.poseLandmarks.length);
    for (let i = 0; i < count; i++) {
      const lm = results.poseLandmarks[i];
      vec[offset + i * 4] = lm.x;
      vec[offset + i * 4 + 1] = lm.y;
      vec[offset + i * 4 + 2] = lm.z;
      vec[offset + i * 4 + 3] = lm.visibility ?? 0;
    }
  }
  offset += 33 * 4;

  if (results.faceLandmarks && results.faceLandmarks.length > 0) {
    const count = Math.min(468, results.faceLandmarks.length);
    for (let i = 0; i < count; i++) {
      const lm = results.faceLandmarks[i];
      vec[offset + i * 3] = lm.x;
      vec[offset + i * 3 + 1] = lm.y;
      vec[offset + i * 3 + 2] = lm.z;
    }
  }
  offset += 468 * 3;

  if (results.leftHandLandmarks && results.leftHandLandmarks.length > 0) {
    const count = Math.min(21, results.leftHandLandmarks.length);
    for (let i = 0; i < count; i++) {
      const lm = results.leftHandLandmarks[i];
      vec[offset + i * 3] = lm.x;
      vec[offset + i * 3 + 1] = lm.y;
      vec[offset + i * 3 + 2] = lm.z;
    }
  }
  offset += 21 * 3;

  if (results.rightHandLandmarks && results.rightHandLandmarks.length > 0) {
    const count = Math.min(21, results.rightHandLandmarks.length);
    for (let i = 0; i < count; i++) {
      const lm = results.rightHandLandmarks[i];
      vec[offset + i * 3] = lm.x;
      vec[offset + i * 3 + 1] = lm.y;
      vec[offset + i * 3 + 2] = lm.z;
    }
  }

  return vec;
}

const DEFAULT_HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const DEFAULT_POSE_CONNECTIONS: Array<[number, number]> = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
];

function drawConnections(
  ctx: CanvasRenderingContext2D,
  landmarks: Landmark[],
  connections: Array<[number, number]>,
  width: number,
  height: number,
  strokeStyle: string,
  dotStyle: string
) {
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const [startIdx, endIdx] of connections) {
    const a = landmarks[startIdx];
    const b = landmarks[endIdx];
    if (!a || !b) continue;
    if ((a.visibility !== undefined && a.visibility < 0.3) || (b.visibility !== undefined && b.visibility < 0.3)) {
      continue;
    }
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(b.x * width, b.y * height);
  }
  ctx.stroke();

  ctx.fillStyle = dotStyle;
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    if (lm.visibility !== undefined && lm.visibility < 0.3) continue;
    ctx.beginPath();
    ctx.arc(lm.x * width, lm.y * height, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawHolisticOverlay(
  ctx: CanvasRenderingContext2D,
  results: HolisticResults,
  width: number,
  height: number
) {
  ctx.clearRect(0, 0, width, height);

  if (results.poseLandmarks) {
    drawConnections(
      ctx,
      results.poseLandmarks,
      window.POSE_CONNECTIONS || DEFAULT_POSE_CONNECTIONS,
      width,
      height,
      'rgba(59, 130, 246, 0.55)',
      'rgba(37, 99, 235, 0.85)'
    );
  }

  const handConn = window.HAND_CONNECTIONS || DEFAULT_HAND_CONNECTIONS;
  if (results.leftHandLandmarks) {
    drawConnections(
      ctx,
      results.leftHandLandmarks,
      handConn,
      width,
      height,
      'rgba(16, 185, 129, 0.9)',
      'rgba(5, 150, 105, 1)'
    );
  }
  if (results.rightHandLandmarks) {
    drawConnections(
      ctx,
      results.rightHandLandmarks,
      handConn,
      width,
      height,
      'rgba(14, 165, 233, 0.95)',
      'rgba(2, 132, 199, 1)'
    );
  }
}
