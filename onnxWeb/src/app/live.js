import { LIVE_INFERENCE_INTERVAL_MS } from './config.js';
import { state } from './state.js';
import {
  cameraVideo,
  detectionsListEl,
  galleryThumbs,
  imageUpload,
  previewHint,
  previewImage,
  refreshCameraListBtn,
  resultEl,
  runBtn,
  startCameraBtn,
  stopCameraBtn,
  videoUpload,
  uploadedVideo,
  cameraSelect,
} from './dom.js';
import {
  resetLiveDetectionSaveState,
  saveLiveDetectionsThrottled,
} from '../services/statsService.js';
import { switchPage } from './navigation.js';
import {
  clearOverlay,
  clearResultsForNewSource,
  drawDetections,
  formatDetectionsList,
  renderSummaryCards,
  resizeOverlayToActiveSource,
  setStatus,
  updateRunButtonLabel,
} from './ui.js';

import {
  createInputTensorFromSource,
  decodeYoloOutput,
  runSingleImageInference,
  runUploadedVideoFrameInference,
} from './model.js';

let currentVideoDeviceId = null;
let deviceChangeListenerRegistered = false;

async function getVideoDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === 'videoinput');
}

async function ensureCameraLabelsAvailable() {
  const devices = await getVideoDevices();
  const hasLabels = devices.some((device) => device.label);

  if (hasLabels) {
    return devices;
  }

  const tempStream = await navigator.mediaDevices.getUserMedia({
    video: true,
    audio: false,
  });

  tempStream.getTracks().forEach((track) => track.stop());

  return await getVideoDevices();
}

function choosePreferredCamera(videoDevices) {
  if (!videoDevices.length) {
    return null;
  }

  const scoredDevices = videoDevices.map((device) => {
    const label = (device.label || '').toLowerCase();
    let score = 0;

    if (
      label.includes('usb') ||
      label.includes('external') ||
      label.includes('iphone') ||
      label.includes('android') ||
      label.includes('droidcam') ||
      label.includes('epoccam') ||
      label.includes('camo')
    ) {
      score += 100;
    }

    if (
      label.includes('back') ||
      label.includes('rear') ||
      label.includes('environment')
    ) {
      score += 20;
    }

    if (
      label.includes('front') ||
      label.includes('facetime') ||
      label.includes('integrated')
    ) {
      score -= 10;
    }

    return { ...device, score };
  });

  scoredDevices.sort((a, b) => b.score - a.score);
  return scoredDevices[0];
}

async function findPreferredCameraDevice() {
  const videoDevices = await ensureCameraLabelsAvailable();
  return choosePreferredCamera(videoDevices);
}

async function getDeviceLabelById(deviceId) {
  if (!deviceId) {
    return null;
  }

  const devices = await getVideoDevices();
  const match = devices.find((device) => device.deviceId === deviceId);
  return match?.label || null;
}

async function populateCameraSelect() {
  if (!cameraSelect) {
    return;
  }

  const videoDevices = await ensureCameraLabelsAvailable();
  const selectedValue = cameraSelect.value;

  cameraSelect.innerHTML = '';

  const autoOption = document.createElement('option');
  autoOption.value = '';
  autoOption.textContent = 'Automatisch auswählen';
  cameraSelect.appendChild(autoOption);

  videoDevices.forEach((device, index) => {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.textContent = device.label || `Kamera ${index + 1}`;
    cameraSelect.appendChild(option);
  });

  if (selectedValue && videoDevices.some((d) => d.deviceId === selectedValue)) {
    cameraSelect.value = selectedValue;
  } else if (
    currentVideoDeviceId &&
    videoDevices.some((d) => d.deviceId === currentVideoDeviceId)
  ) {
    cameraSelect.value = currentVideoDeviceId;
  } else {
    cameraSelect.value = '';
  }
}

async function getSelectedOrPreferredDeviceId() {
  const videoDevices = await ensureCameraLabelsAvailable();

  if (cameraSelect?.value) {
    return cameraSelect.value;
  }

  const preferredCamera = choosePreferredCamera(videoDevices);
  return preferredCamera?.deviceId ?? null;
}

export function resetCameraButtons() {
  if (startCameraBtn) {
    startCameraBtn.disabled = false;
  }

  if (stopCameraBtn) {
    stopCameraBtn.disabled = true;
  }
}

function setPreviewImage(src, label = 'Bild ausgewählt.') {
  stopLiveDetection();
  stopCamera({ silent: true });

  if (!previewImage || !previewHint) {
    return;
  }

  previewImage.onload = () => {
    resizeOverlayToActiveSource();
    clearOverlay();
  };

  previewImage.src = src;
  previewImage.style.display = 'block';

  if (cameraVideo) {
    cameraVideo.style.display = 'none';
  }
  if (uploadedVideo) {
    uploadedVideo.pause?.();
    uploadedVideo.style.display = 'none';
    uploadedVideo.removeAttribute('src');
}

  previewHint.textContent = label;
  clearResultsForNewSource('Bild bereit. Starte jetzt die Analyse.');
  updateRunButtonLabel();
}

function setPreviewVideo(src, label = 'Video ausgewählt.') {
  stopLiveDetection();
  stopCamera({ silent: true });

  if (!uploadedVideo || !previewHint) {
    return;
  }

  uploadedVideo.onloadedmetadata = async () => {
    uploadedVideo.currentTime = 0;
    resizeOverlayToActiveSource();
    clearOverlay();
  };

  uploadedVideo.src = src;
  uploadedVideo.style.display = 'block';
  uploadedVideo.load();

  if (previewImage) {
    previewImage.style.display = 'none';
  }

  if (cameraVideo) {
    cameraVideo.style.display = 'none';
  }

  previewHint.textContent = label;
  clearResultsForNewSource('Video bereit. Starte jetzt die Analyse.');
  updateRunButtonLabel();
}

export function initSourceEvents() {
  imageUpload?.addEventListener('change', (event) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    if (state.currentImageUrl) {
      URL.revokeObjectURL(state.currentImageUrl);
    }

    state.currentImageUrl = URL.createObjectURL(file);
    state.currentImageName = file.name;

    setPreviewImage(state.currentImageUrl, `Upload aktiv: ${file.name}`);
    switchPage('home');
  });

  videoUpload?.addEventListener('change', (event) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    if (state.currentVideoUrl) {
      URL.revokeObjectURL(state.currentVideoUrl);
    }

    state.currentVideoUrl = URL.createObjectURL(file);
    state.currentImageName = file.name;

    setPreviewVideo(state.currentVideoUrl, `Video aktiv: ${file.name}`);
    switchPage('home');
  });

  galleryThumbs.forEach((img, index) => {
    img.addEventListener('click', () => {
      state.currentImageName = `gallery-sample-${index + 1}.jpg`;
      setPreviewImage(img.src, `Galeriebild aktiv: Sample ${index + 1}`);
      switchPage('home');
    });
  });
}

export async function startCamera(deviceId = null) {
  try {
    stopLiveDetection();

    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach((track) => track.stop());
      state.cameraStream = null;
    }

    if (!cameraVideo) {
      throw new Error('cameraVideo Element fehlt im HTML.');
    }

    const selectedDeviceId = deviceId || await getSelectedOrPreferredDeviceId();

    try {
      state.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: selectedDeviceId
          ? {
            deviceId: { exact: selectedDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          }
          : {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        audio: false,
      });
    } catch {
      state.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    }

    state.currentImageName = null;
    cameraVideo.srcObject = state.cameraStream;
    await cameraVideo.play();

    const activeTrack = state.cameraStream.getVideoTracks()?.[0];
    currentVideoDeviceId =
      activeTrack?.getSettings?.().deviceId || selectedDeviceId || null;

    if (previewImage) {
      previewImage.style.display = 'none';
    }

    cameraVideo.style.display = 'block';
    previewHint.textContent = 'Live-Kamera aktiv.';

    if (startCameraBtn) {
      startCameraBtn.disabled = true;
    }

    if (stopCameraBtn) {
      stopCameraBtn.disabled = false;
    }

    await populateCameraSelect();

    clearResultsForNewSource('Live-Kamera bereit. Starte jetzt die Analyse.');
    resizeOverlayToActiveSource();
    clearOverlay();
    updateRunButtonLabel();
    setStatus('Kamera erfolgreich gestartet.');
  } catch (error) {
    setStatus(`Kamera-Fehler: ${error?.message || error}`);
    resetCameraButtons();
  }
}

export function stopCamera({ silent = false } = {}) {
  stopLiveDetection();

  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((track) => track.stop());
    state.cameraStream = null;
  }

  currentVideoDeviceId = null;

  if (cameraVideo) {
    cameraVideo.pause?.();
    cameraVideo.srcObject = null;
    cameraVideo.style.display = 'none';
  }

  resetLiveDetectionSaveState();
  resetCameraButtons();
  updateRunButtonLabel();
  clearOverlay();

  if (!silent) {
    setStatus('Kamera gestoppt.');
  }
}

async function processLiveFrame() {
  if (!state.liveDetectionActive || !state.cameraStream || !state.session || !cameraVideo) {
    return;
  }

  const now = performance.now();

  if (state.liveInferenceBusy || now - state.lastLiveInferenceAt < LIVE_INFERENCE_INTERVAL_MS) {
    return;
  }

  state.liveInferenceBusy = true;

  try {
    const { tensor, meta } = await createInputTensorFromSource(
      cameraVideo,
      'Live-Kamera'
    );

    const inputName = state.session.inputNames[0];
    const results = await state.session.run({ [inputName]: tensor });
    const outputName = state.session.outputNames[0];
    const outputTensor = results[outputName];
    const detections = decodeYoloOutput(outputTensor, meta);

    drawDetections(detections);
    renderSummaryCards(detections);

    let saveResult = {
      saved: false,
      reason: 'not_attempted',
      count: 0,
      error: null,
    };

    try {
      saveResult = await saveLiveDetectionsThrottled(detections, {
        minIntervalMs: 3000,
        saveOnlyOnChange: true,
        source: 'live',
        imageName: null,
        deviceId: 'demo-device-1',
      });
    } catch (dbError) {
      saveResult = {
        saved: false,
        reason: 'error',
        count: 0,
        error: dbError.message,
      };
    }

    if (detectionsListEl) {
      detectionsListEl.textContent = formatDetectionsList(detections);
    }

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

    if (saveResult.saved) {
      setStatus(`${saveResult.count} Live-Erkennungen gespeichert.`);
    } else if (saveResult.reason === 'interval_not_reached') {
      setStatus('Live-Erkennung aktiv ... Speicherintervall noch nicht erreicht.');
    } else if (saveResult.reason === 'unchanged') {
      setStatus('Live-Erkennung aktiv ... keine Änderung seit letztem Speichern.');
    } else if (saveResult.reason === 'no_detections') {
      setStatus('Live-Erkennung aktiv ... nichts zu speichern.');
    } else if (saveResult.reason === 'error') {
      setStatus(`Live-Speichern fehlgeschlagen: ${saveResult.error}`);
    } else {
      setStatus('Live-Erkennung aktiv ...');
    }

    state.lastLiveInferenceAt = performance.now();
  } catch (error) {
    setStatus(`Live-Inferenz Fehler: ${error?.message || error}`);
    stopLiveDetection();
  } finally {
    state.liveInferenceBusy = false;
  }
}

function supportsVideoFrameCallback() {
  return (
    typeof HTMLVideoElement !== 'undefined' &&
    'requestVideoFrameCallback' in HTMLVideoElement.prototype
  );
}

function cancelScheduledLiveFrame() {
  if (!cameraVideo || state.liveFrameRequestId == null) {
    return;
  }

  if (
    state.liveFrameScheduler === 'video' &&
    'cancelVideoFrameCallback' in cameraVideo
  ) {
    cameraVideo.cancelVideoFrameCallback(state.liveFrameRequestId);
  } else if (state.liveFrameScheduler === 'raf') {
    cancelAnimationFrame(state.liveFrameRequestId);
  }

  state.liveFrameRequestId = null;
  state.liveFrameScheduler = null;
}

function scheduleNextLiveFrame() {
  if (!state.liveDetectionActive || !cameraVideo) {
    return;
  }

  if (supportsVideoFrameCallback()) {
    state.liveFrameScheduler = 'video';
    state.liveFrameRequestId = cameraVideo.requestVideoFrameCallback(async () => {
      await processLiveFrame();
      scheduleNextLiveFrame();
    });
  } else {
    state.liveFrameScheduler = 'raf';
    state.liveFrameRequestId = requestAnimationFrame(async () => {
      await processLiveFrame();
      scheduleNextLiveFrame();
    });
  }
}

export function startLiveDetection() {
  if (!state.session) {
    setStatus('Bitte zuerst das Modell laden.');
    return;
  }

  if (!state.cameraStream || !cameraVideo) {
    setStatus('Bitte zuerst die Kamera starten.');
    return;
  }

  resetLiveDetectionSaveState();
  state.liveDetectionActive = true;
  state.lastLiveInferenceAt = 0;
  updateRunButtonLabel();
  setStatus('Live-Erkennung startet ...');
  scheduleNextLiveFrame();
}

export function stopLiveDetection() {
  state.liveDetectionActive = false;
  cancelScheduledLiveFrame();
  resetLiveDetectionSaveState();
  updateRunButtonLabel();
}

export function initControlEvents() {
  startCameraBtn?.addEventListener('click', async () => {
    await startCamera();
  });
  uploadedVideo?.addEventListener('loadedmetadata', () => {
  resizeOverlayToActiveSource();
});

  stopCameraBtn?.addEventListener('click', () => {
    stopCamera();
  });

  refreshCameraListBtn?.addEventListener('click', async () => {
    try {
      await populateCameraSelect();
      setStatus('Kameraliste aktualisiert.');
    } catch (error) {
      setStatus(`Kameraliste konnte nicht geladen werden: ${error?.message || error}`);
    }
  });

  cameraSelect?.addEventListener('change', async () => {
    if (!state.cameraStream) {
      return;
    }

    try {
      await startCamera(cameraSelect.value || null);
      setStatus('Kamera erfolgreich gewechselt.');
    } catch (error) {
      setStatus(`Kamerawechsel fehlgeschlagen: ${error?.message || error}`);
    }
  });

  runBtn?.addEventListener('click', async () => {
    try {
      if (!state.session) {
        throw new Error('Bitte zuerst das Modell laden.');
      }

      if (state.cameraStream) {
        if (state.liveDetectionActive) {
          stopLiveDetection();
          setStatus('Live-Erkennung gestoppt.');
        } else {
          startLiveDetection();
        }

        return;
      }

      if (
        uploadedVideo &&
        uploadedVideo.style.display !== 'none' &&
        uploadedVideo.src
      ) {
        await runUploadedVideoFrameInference();
        return;
      }

      await runSingleImageInference();
    } catch (error) {
      if (resultEl) {
        resultEl.textContent = `Inference-Fehler: ${error?.message || error}`;
      }

      if (detectionsListEl) {
        detectionsListEl.textContent = 'Fehler bei der Detektion.';
      }

      renderSummaryCards([]);
      clearOverlay();
      setStatus('Fehler bei der Inferenz.');
    }
  });

  window.addEventListener('resize', () => {
    resizeOverlayToActiveSource();
  });

  cameraVideo?.addEventListener('loadedmetadata', () => {
    resizeOverlayToActiveSource();
  });

  if (
    navigator.mediaDevices &&
    !deviceChangeListenerRegistered
  ) {
    const handleDeviceChange = async () => {
      if (!state.cameraStream) {
        return;
      }

      try {
        const preferredDevice = await findPreferredCameraDevice();

        if (
          preferredDevice &&
          preferredDevice.deviceId &&
          preferredDevice.deviceId !== currentVideoDeviceId
        ) {
          await startCamera(preferredDevice.deviceId);
          setStatus(
            `Neue Kamera erkannt. Verwende jetzt: ${preferredDevice.label || 'angeschlossene Kamera'
            }.`
          );
        }
      } catch (error) {
        console.warn('Kamerawechsel konnte nicht verarbeitet werden:', error);
      }
    };

    if (typeof navigator.mediaDevices.addEventListener === 'function') {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    } else {
      navigator.mediaDevices.ondevicechange = handleDeviceChange;
    }

    deviceChangeListenerRegistered = true;
  }

  window.addEventListener('beforeunload', () => {
    if (state.currentImageUrl) {
      URL.revokeObjectURL(state.currentImageUrl);
    }

    if (state.currentVideoUrl) {
      URL.revokeObjectURL(state.currentVideoUrl);
    }

    stopCamera({ silent: true });
  });
}
