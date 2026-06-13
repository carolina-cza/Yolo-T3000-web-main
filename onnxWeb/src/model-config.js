export const modelConfig = {
  modelUrl: '/models/best.onnx',
  executionProviders: ['wasm'],
  inputName: 'input',
  outputName: null,
  inputShape: [1, 4],
  inputType: 'float32',
  sampleData: [1, 2, 3, 4]
};