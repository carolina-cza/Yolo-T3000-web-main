import * as ort from 'onnxruntime-web/wasm';

const BASE_URL = import.meta.env.BASE_URL;

export const MODEL_PATH = new URL(
  `${BASE_URL}models/best.onnx`,
  window.location.origin
).toString();

export const ORT_WASM_BASE = new URL(
  `${BASE_URL}ort/`,
  window.location.origin
).toString();

export const MODEL_INPUT_WIDTH = 640;
export const MODEL_INPUT_HEIGHT = 640;

export const CLASS_NAMES = ['Bio', 'Cardboard', 'Glass', 'Metal', 'Paper', 'Plastic'];
export const CLASS_COLORS = ['#58a6ff', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#22c55e'];

export const CONFIDENCE_THRESHOLD = 0.25;
export const IOU_THRESHOLD = 0.45;
export const MAX_DETECTIONS = 30;
export const LIVE_INFERENCE_INTERVAL_MS = 250;

export function configureOrt() {
  ort.env.debug = true;
  ort.env.logLevel = 'warning';
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = ORT_WASM_BASE;
}