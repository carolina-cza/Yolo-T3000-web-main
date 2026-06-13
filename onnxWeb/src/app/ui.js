import { CLASS_COLORS } from './config.js';
import { state } from './state.js';
import {
  cameraVideo,
  overlayCanvas,
  previewImage,
  uploadedVideo,
  preprocessInfoEl,
  resultEl,
  detectionsListEl,
  runBtn,
  statusEl,
  summaryCardsEl,
} from './dom.js';

export function setStatus(message) {
  if (statusEl) {
    statusEl.textContent = message;
  }
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    const map = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    };

    return map[char];
  });
}

export function getActiveSourceElement() {
  if (
    state.cameraStream &&
    cameraVideo?.style.display !== 'none' &&
    cameraVideo?.videoWidth > 0
  ) {
    return cameraVideo;
  }

  if (
    uploadedVideo?.style.display !== 'none' &&
    uploadedVideo?.src &&
    uploadedVideo?.readyState >= 2 &&
    uploadedVideo?.videoWidth > 0
  ) {
    return uploadedVideo;
  }

  if (previewImage?.style.display !== 'none' && previewImage?.src) {
    return previewImage;
  }

  return null;
}

export function getSourceDimensions(sourceEl) {
  if (!sourceEl) {
    return { width: 0, height: 0 };
  }

  if (sourceEl instanceof HTMLImageElement) {
    return {
      width: sourceEl.naturalWidth || sourceEl.width,
      height: sourceEl.naturalHeight || sourceEl.height,
    };
  }

  if (sourceEl instanceof HTMLVideoElement) {
    return {
      width: sourceEl.videoWidth || sourceEl.clientWidth,
      height: sourceEl.videoHeight || sourceEl.clientHeight,
    };
  }

  return {
    width: sourceEl.width || sourceEl.clientWidth || 0,
    height: sourceEl.height || sourceEl.clientHeight || 0,
  };
}

export function getDisplayedDimensions(sourceEl) {
  if (!sourceEl) {
    return { width: 0, height: 0 };
  }

  return {
    width: sourceEl.clientWidth || 0,
    height: sourceEl.clientHeight || 0,
  };
}

export function clearOverlay() {
  if (!overlayCanvas) {
    return;
  }

  const ctx = overlayCanvas.getContext('2d');

  if (!ctx) {
    return;
  }

  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
}

export function resizeOverlayToActiveSource() {
  if (!overlayCanvas) {
    return;
  }

  const sourceEl = getActiveSourceElement();
  const displayed = getDisplayedDimensions(sourceEl);

  if (!displayed.width || !displayed.height) {
    return;
  }

  overlayCanvas.width = displayed.width;
  overlayCanvas.height = displayed.height;
}

export function clearResultsForNewSource(message = 'Bild bereit. Starte jetzt die Analyse.') {
  clearOverlay();

  if (resultEl) {
    resultEl.textContent = 'Noch keine Inferenz ausgeführt.';
  }

  if (detectionsListEl) {
    detectionsListEl.textContent = 'Noch keine Erkennung ausgeführt.';
  }

  if (preprocessInfoEl) {
    preprocessInfoEl.textContent = 'Noch kein Bild vorbereitet.';
  }

  if (summaryCardsEl) {
    summaryCardsEl.innerHTML = `
      <div class="summary-card empty-card">
        <span>${escapeHtml(message)}</span>
      </div>
    `;
  }
}

export function updateRunButtonLabel() {
  if (!runBtn) {
    return;
  }

  if (!state.session) {
    runBtn.disabled = true;
    runBtn.textContent = 'Modell zuerst laden';
    return;
  }

  runBtn.disabled = false;

  if (state.cameraStream && state.liveDetectionActive) {
    runBtn.textContent = 'Live-Analyse stoppen';
    return;
  }

  if (state.cameraStream) {
    runBtn.textContent = 'Live-Analyse starten';
    return;
  }

  runBtn.textContent = 'Analyse starten';
}

export function renderSummaryCards(detections) {
  if (!summaryCardsEl) {
    return;
  }

  if (!detections.length) {
    summaryCardsEl.innerHTML = `
      <div class="summary-card empty-card">
        <span>Keine Objekte erkannt.</span>
      </div>
    `;
    return;
  }

  const grouped = detections.reduce((acc, det) => {
    if (!acc[det.className]) {
      acc[det.className] = { count: 0, bestScore: 0 };
    }

    acc[det.className].count += 1;
    acc[det.className].bestScore = Math.max(acc[det.className].bestScore, det.score);

    return acc;
  }, {});

  summaryCardsEl.innerHTML = Object.entries(grouped)
    .map(([className, info]) => `
      <div class="summary-card">
        <span>${escapeHtml(className)}</span>
        <strong>${info.count}</strong>
        <span>Max. Confidence ${(info.bestScore * 100).toFixed(1)}%</span>
      </div>
    `)
    .join('');
}

export function formatDetectionsList(detections) {
  if (!detections.length) {
    return 'Keine Treffer über dem Confidence-Threshold gefunden.';
  }

  return JSON.stringify(
    detections.map((det, index) => ({
      nr: index + 1,
      klasse: det.className,
      confidence: Number(det.score.toFixed(4)),
      box: {
        x1: Number(det.x1.toFixed(1)),
        y1: Number(det.y1.toFixed(1)),
        x2: Number(det.x2.toFixed(1)),
        y2: Number(det.y2.toFixed(1)),
      },
    })),
    null,
    2
  );
}

export function drawDetections(detections) {
  const sourceEl = getActiveSourceElement();

  if (!overlayCanvas || !sourceEl) {
    return;
  }

  resizeOverlayToActiveSource();

  const ctx = overlayCanvas.getContext('2d');

  if (!ctx) {
    return;
  }

  const source = getSourceDimensions(sourceEl);

  if (!source.width || !source.height) {
    return;
  }

  const scaleX = overlayCanvas.width / source.width;
  const scaleY = overlayCanvas.height / source.height;

  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  ctx.lineWidth = 2;
  ctx.font = '14px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'top';

  detections.forEach((det) => {
    const x = det.x1 * scaleX;
    const y = det.y1 * scaleY;
    const w = (det.x2 - det.x1) * scaleX;
    const h = (det.y2 - det.y1) * scaleY;

    const color = CLASS_COLORS[det.classId % CLASS_COLORS.length] ?? '#58a6ff';

    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, w, h);

    const label = `${det.className} ${(det.score * 100).toFixed(1)}%`;
    const textWidth = ctx.measureText(label).width;
    const labelX = Math.max(0, x);
    const labelY = Math.max(0, y - 22);

    ctx.fillStyle = color;
    ctx.fillRect(labelX, labelY, textWidth + 12, 20);

    ctx.fillStyle = '#081120';
    ctx.fillText(label, labelX + 6, labelY + 3);
  });
}