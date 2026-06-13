import * as ort from 'onnxruntime-web';

let session = null;

async function loadModel() {
  session = await ort.InferenceSession.create('./models/model.onnx');
}

function preprocessImage(imageData, width, height) {
  const floatData = new Float32Array(width * height * 3);

  for (let i = 0; i < width * height; i++) {
    floatData[i] = imageData[i * 4] / 255.0;
    floatData[i + width * height] = imageData[i * 4 + 1] / 255.0;
    floatData[i + 2 * width * height] = imageData[i * 4 + 2] / 255.0;
  }

  return new ort.Tensor('float32', floatData, [1, 3, height, width]);
}

async function runInference(inputTensor) {
  const feeds = { images: inputTensor };
  const results = await session.run(feeds);
  return results;
}

function getTopPrediction(outputData, labels) {
  let maxIndex = 0;
  let maxValue = outputData[0];

  for (let i = 1; i < outputData.length; i++) {
    if (outputData[i] > maxValue) {
      maxValue = outputData[i];
      maxIndex = i;
    }
  }

  return {
    label: labels[maxIndex],
    confidence: maxValue
  };
}

function getTopPrediction(outputData, labels) {
  let maxIndex = 0;
  let maxValue = outputData[0];

  for (let i = 1; i < outputData.length; i++) {
    if (outputData[i] > maxValue) {
      maxValue = outputData[i];
      maxIndex = i;
    }
  }

  return {
    label: labels[maxIndex],
    confidence: maxValue
  };
}

function getActiveSourceElement() {
  if (cameraVideo?.style.display !== 'none' && cameraVideo?.videoWidth > 0) {
    return cameraVideo;
  }

  if (previewImage?.style.display !== 'none' && previewImage?.src) {
    return previewImage;
  }

  return null;
}

async function runAnalysis() {
  if (!session) {
    throw new Error('Bitte zuerst das Modell laden.');
  }

  const source = getActiveSourceElement();
  if (!source) {
    throw new Error('Keine Eingabequelle verfügbar.');
  }

  await runSingleImageInference();
}

 function formatDetectionsList(detections) {
  return JSON.stringify(
    detections.map((det, index) => ({
      nr: index + 1,
      klasse: det.className,
      confidence: Number(det.score.toFixed(4))
    })),
    null,
    2
  );
}

drawDetections(detections);
renderSummaryCards(detections);

if (detectionsListEl) {
  detectionsListEl.textContent = formatDetectionsList(detections);
}

if (detections.length > 0) {
  await saveDetectionsToDatabase(
    detections,
    'image',
    currentImageName,
    'demo-device-1'
  );
}