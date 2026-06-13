import * as ort from 'onnxruntime-web/wasm';

import {
    CLASS_NAMES,
    CONFIDENCE_THRESHOLD,
    IOU_THRESHOLD,
    MAX_DETECTIONS,
    MODEL_INPUT_HEIGHT,
    MODEL_INPUT_WIDTH,
    MODEL_PATH,
    ORT_WASM_BASE,
} from './config.js';
import { state } from './state.js';
import {
  detectionsListEl,
  loadBtn,
  preprocessInfoEl,
  previewHint,
  previewImage,
  resultEl,
  sessionInfoEl,
  uploadedVideo,
} from './dom.js';
import { refreshStatsPage } from '../pages/statsPage.js';
import { saveDetectionsToDatabase } from '../services/statsService.js';
import {
    clamp,
    drawDetections,
    formatDetectionsList,
    getSourceDimensions,
    renderSummaryCards,
    setStatus,
    updateRunButtonLabel,
} from './ui.js';

async function ensureImageLoaded(imgEl) {
    if (!imgEl) {
        throw new Error('Kein Bild-Element vorhanden.');
    }

    if (imgEl.complete && imgEl.naturalWidth > 0) {
        return;
    }

    await new Promise((resolve, reject) => {
        imgEl.onload = () => resolve();
        imgEl.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
    });
}

function iou(boxA, boxB) {
    const x1 = Math.max(boxA.x1, boxB.x1);
    const y1 = Math.max(boxA.y1, boxB.y1);
    const x2 = Math.min(boxA.x2, boxB.x2);
    const y2 = Math.min(boxA.y2, boxB.y2);

    const interW = Math.max(0, x2 - x1);
    const interH = Math.max(0, y2 - y1);
    const interArea = interW * interH;

    const areaA = Math.max(0, boxA.x2 - boxA.x1) * Math.max(0, boxA.y2 - boxA.y1);
    const areaB = Math.max(0, boxB.x2 - boxB.x1) * Math.max(0, boxB.y2 - boxB.y1);

    const union = areaA + areaB - interArea;

    if (union <= 0) {
        return 0;
    }

    return interArea / union;
}

function nonMaxSuppression(boxes, iouThreshold) {
    const result = [];
    const sorted = [...boxes].sort((a, b) => b.score - a.score);

    while (sorted.length > 0) {
        const current = sorted.shift();
        result.push(current);

        for (let i = sorted.length - 1; i >= 0; i -= 1) {
            const sameClass = sorted[i].classId === current.classId;

            if (sameClass && iou(current, sorted[i]) > iouThreshold) {
                sorted.splice(i, 1);
            }
        }
    }

    return result;
}

export async function loadModel() {
    setStatus('Lade Modell ...');

    const response = await fetch(MODEL_PATH);

    if (!response.ok) {
        throw new Error(`Modell konnte nicht geladen werden: HTTP ${response.status}`);
    }

    state.session = await ort.InferenceSession.create(MODEL_PATH, {
        executionProviders: ['wasm'],
    });

    if (sessionInfoEl) {
        sessionInfoEl.textContent = JSON.stringify(
            {
                modelPath: MODEL_PATH,
                wasmBase: ORT_WASM_BASE,
                inputNames: state.session.inputNames,
                outputNames: state.session.outputNames,
            },
            null,
            2
        );
    }

    setStatus('Modell erfolgreich geladen.');
    updateRunButtonLabel();
}

export async function createInputTensorFromSource(
    sourceEl,
    sourceLabel = 'Aktive Quelle'
) {
    if (!sourceEl) {
        throw new Error('Keine Bildquelle verfügbar.');
    }

    if (sourceEl instanceof HTMLImageElement) {
        await ensureImageLoaded(sourceEl);
    }

    const { width: srcW, height: srcH } = getSourceDimensions(sourceEl);

    if (!srcW || !srcH) {
        throw new Error('Quelle hat keine gültigen Abmessungen.');
    }

    const scale = Math.min(MODEL_INPUT_WIDTH / srcW, MODEL_INPUT_HEIGHT / srcH);
    const newW = Math.round(srcW * scale);
    const newH = Math.round(srcH * scale);

    const padX = (MODEL_INPUT_WIDTH - newW) / 2;
    const padY = (MODEL_INPUT_HEIGHT - newH) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = MODEL_INPUT_WIDTH;
    canvas.height = MODEL_INPUT_HEIGHT;

    const ctx = canvas.getContext('2d');

    if (!ctx) {
        throw new Error('Canvas-Kontext konnte nicht erstellt werden.');
    }

    ctx.fillStyle = 'rgb(114, 114, 114)';
    ctx.fillRect(0, 0, MODEL_INPUT_WIDTH, MODEL_INPUT_HEIGHT);
    ctx.drawImage(sourceEl, padX, padY, newW, newH);

    const imageData = ctx.getImageData(0, 0, MODEL_INPUT_WIDTH, MODEL_INPUT_HEIGHT);
    const { data } = imageData;

    const size = MODEL_INPUT_WIDTH * MODEL_INPUT_HEIGHT;
    const float32Data = new Float32Array(size * 3);

    for (let i = 0; i < size; i += 1) {
        const rgbaIndex = i * 4;
        float32Data[i] = data[rgbaIndex] / 255.0;
        float32Data[size + i] = data[rgbaIndex + 1] / 255.0;
        float32Data[size * 2 + i] = data[rgbaIndex + 2] / 255.0;
    }

    const tensor = new ort.Tensor('float32', float32Data, [
        1,
        3,
        MODEL_INPUT_HEIGHT,
        MODEL_INPUT_WIDTH,
    ]);

    const meta = {
        sourceWidth: srcW,
        sourceHeight: srcH,
        inputWidth: MODEL_INPUT_WIDTH,
        inputHeight: MODEL_INPUT_HEIGHT,
        scale,
        resizedWidth: newW,
        resizedHeight: newH,
        padX,
        padY,
        sourceLabel,
    };

    if (preprocessInfoEl) {
        preprocessInfoEl.textContent = JSON.stringify(
            {
                source: sourceLabel,
                originalSize: {
                    width: srcW,
                    height: srcH,
                },
                modelInputSize: {
                    width: MODEL_INPUT_WIDTH,
                    height: MODEL_INPUT_HEIGHT,
                },
                letterbox: meta,
                tensor: {
                    type: tensor.type,
                    dims: tensor.dims,
                    totalValues: tensor.data.length,
                    sample: Array.from(tensor.data.slice(0, 12)).map((v) =>
                        Number(v).toFixed(4)
                    ),
                },
            },
            null,
            2
        );
    }

    return { tensor, meta };
}

export function decodeYoloOutput(outputTensor, meta) {
    const data = outputTensor.data;
    const dims = outputTensor.dims;

    if (dims.length !== 3) {
        throw new Error(`Unerwartete Output-Dimensionen: ${JSON.stringify(dims)}`);
    }

    const numChannels = dims[1];
    const numPredictions = dims[2];
    const numClasses = numChannels - 4;

    const detections = [];

    for (let i = 0; i < numPredictions; i += 1) {
        const cx = data[0 * numPredictions + i];
        const cy = data[1 * numPredictions + i];
        const w = data[2 * numPredictions + i];
        const h = data[3 * numPredictions + i];

        let bestScore = -Infinity;
        let bestClassId = -1;

        for (let c = 0; c < numClasses; c += 1) {
            const score = data[(4 + c) * numPredictions + i];

            if (score > bestScore) {
                bestScore = score;
                bestClassId = c;
            }
        }

        if (bestScore < CONFIDENCE_THRESHOLD) {
            continue;
        }

        const x1l = cx - w / 2;
        const y1l = cy - h / 2;
        const x2l = cx + w / 2;
        const y2l = cy + h / 2;

        let x1 = (x1l - meta.padX) / meta.scale;
        let y1 = (y1l - meta.padY) / meta.scale;
        let x2 = (x2l - meta.padX) / meta.scale;
        let y2 = (y2l - meta.padY) / meta.scale;

        x1 = clamp(x1, 0, meta.sourceWidth);
        y1 = clamp(y1, 0, meta.sourceHeight);
        x2 = clamp(x2, 0, meta.sourceWidth);
        y2 = clamp(y2, 0, meta.sourceHeight);

        const boxW = x2 - x1;
        const boxH = y2 - y1;

        if (boxW <= 1 || boxH <= 1) {
            continue;
        }

        detections.push({
            classId: bestClassId,
            className: CLASS_NAMES[bestClassId] ?? `Class ${bestClassId}`,
            score: bestScore,
            x1,
            y1,
            x2,
            y2,
        });
    }

    return nonMaxSuppression(detections, IOU_THRESHOLD)
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_DETECTIONS);
}

export async function runSingleImageInference() {
    if (!state.session) {
        throw new Error('Bitte zuerst das Modell laden.');
    }

    if (!previewImage?.src) {
        throw new Error('Bitte zuerst ein Bild hochladen oder aus der Galerie wählen.');
    }

    setStatus('Bereite Bild vor ...');

    if (resultEl) {
        resultEl.textContent = 'Inferenz läuft ...';
    }

    const { tensor: inputTensor, meta } = await createInputTensorFromSource(
        previewImage,
        previewHint?.textContent || 'Upload / Galerie'
    );

    const inputName = state.session.inputNames[0];

    setStatus('Starte Inferenz ...');

    const results = await state.session.run({ [inputName]: inputTensor });
    const outputName = state.session.outputNames[0];
    const outputTensor = results[outputName];
    const detections = decodeYoloOutput(outputTensor, meta);

    drawDetections(detections);
    renderSummaryCards(detections);

    if (detectionsListEl) {
        detectionsListEl.textContent = formatDetectionsList(detections);
    }

    if (detections.length > 0) {
        try {
            if (resultEl) {
                resultEl.textContent = 'Analyse fertig. Speichere jetzt in die Datenbank ...';
            }

            const saveResult = await saveDetectionsToDatabase(
                detections,
                'image',
                state.currentImageName,
                'demo-device-1'
            );

            setStatus(`${saveResult.count} Erkennungen in Datenbank gespeichert.`);

            if (resultEl) {
                resultEl.textContent = JSON.stringify(
                    {
                       
                        outputName,
                        dims: outputTensor.dims,
                        detections: detections.length,
                        classes: detections.map((det) => det.className),
                        savedToDatabase: saveResult.saved,
                        savedRows: saveResult.count ?? 0,
                        saveReason: saveResult.reason ?? null,
                        saveError: saveResult.error ?? null,

                    },
                    null,
                    2
                );
            }

            try {
                await refreshStatsPage();
            } catch {
                // Statistikseite evtl. nicht offen
            }
        } catch (dbError) {
            setStatus(`Speichern fehlgeschlagen: ${dbError.message}`);

            if (resultEl) {
                resultEl.textContent = JSON.stringify(
                    {
                        mode: 'live',
                        outputName,
                        dims: outputTensor.dims,
                        detections: detections.length,
                        classes: detections.map((det) => det.className),
                        savedToDatabase: saveResult.saved,
                        savedRows: saveResult.count ?? 0,
                        saveReason: saveResult.reason ?? null,
                        saveError: saveResult.error ?? null,
                    },
                    null,
                    2
                );
            }

            return;
        }
    } else {
        setStatus('Keine Objekte erkannt. Nichts gespeichert.');

        if (resultEl) {
            resultEl.textContent = JSON.stringify(
                {
                    mode: 'live',
                    outputName,
                    dims: outputTensor.dims,
                    detections: detections.length,
                    classes: detections.map((det) => det.className),
                    savedToDatabase: saveResult.saved,
                    savedRows: saveResult.count ?? 0,
                    saveReason: saveResult.reason ?? null,
                    saveError: saveResult.error ?? null,
                },
                null,
                2
            );
        }
    }
}

export function initModelEvents() {
    loadBtn?.addEventListener('click', async () => {
        try {
            await loadModel();
        } catch (error) {
            state.session = null;
            updateRunButtonLabel();

            if (sessionInfoEl) {
                sessionInfoEl.textContent = 'Kein Modell aktiv.';
            }

            setStatus(`Fehler beim Laden: ${error?.message || error}`);
        }
    });
}

export async function runUploadedVideoFrameInference() {
  if (!state.session) {
    throw new Error('Bitte zuerst das Modell laden.');
  }

  if (!uploadedVideo?.src) {
    throw new Error('Bitte zuerst ein Video hochladen.');
  }

  if (uploadedVideo.readyState < 2) {
    throw new Error('Das Video ist noch nicht bereit.');
  }

  setStatus('Bereite Videoframe vor ...');

  if (resultEl) {
    resultEl.textContent = 'Frame-Analyse läuft ...';
  }

  const { tensor: inputTensor, meta } = await createInputTensorFromSource(
    uploadedVideo,
    previewHint?.textContent || 'Video-Upload'
  );

  const inputName = state.session.inputNames[0];

  setStatus('Starte Inferenz auf aktuellem Videoframe ...');

  const results = await state.session.run({ [inputName]: inputTensor });
  const outputName = state.session.outputNames[0];
  const outputTensor = results[outputName];
  const detections = decodeYoloOutput(outputTensor, meta);

  drawDetections(detections);
  renderSummaryCards(detections);

  if (detectionsListEl) {
    detectionsListEl.textContent = formatDetectionsList(detections);
  }

  if (resultEl) {
    resultEl.textContent = JSON.stringify(
      {
        mode: 'video-frame',
        outputName,
        dims: outputTensor.dims,
        detections: detections.length,
        classes: detections.map((det) => det.className),
        currentTime: Number(uploadedVideo.currentTime.toFixed(2)),
      },
      null,
      2
    );
  }

  if (detections.length > 0) {
    setStatus(`${detections.length} Objekte im aktuellen Videoframe erkannt.`);
  } else {
    setStatus('Keine Objekte im aktuellen Videoframe erkannt.');
  }
}