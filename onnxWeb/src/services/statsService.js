const API_BASE_URL = 'http://localhost:3001/api';

let lastLiveSaveAt = 0;
let lastLiveSignature = '';

function buildDetectionSignature(detections) {
  if (!detections?.length) {
    return '';
  }

  const grouped = detections.reduce((acc, det) => {
    const className = det.className ?? 'unknown';
    acc[className] = (acc[className] || 0) + 1;
    return acc;
  }, {});

  return Object.entries(grouped)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([className, count]) => `${className}:${count}`)
    .join('|');
}

export function resetLiveDetectionSaveState() {
  lastLiveSaveAt = 0;
  lastLiveSignature = '';
}

export async function saveDetectionsToDatabase(
  detections,
  source = 'image',
  imageName = null,
  deviceId = 'demo-device-1'
) {
  if (!detections?.length) {
    return {
      saved: false,
      count: 0,
      reason: 'no_detections',
    };
  }

  const response = await fetch(`${API_BASE_URL}/detections`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      detections,
      source,
      imageName,
      deviceId,
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Speichern fehlgeschlagen.');
  }

  return {
    saved: data.saved,
    count: data.count ?? 0,
  };
}

export async function saveLiveDetectionsThrottled(
  detections,
  {
    minIntervalMs = 3000,
    saveOnlyOnChange = true,
    source = 'live',
    imageName = null,
    deviceId = 'demo-device-1',
  } = {}
) {
  if (!detections?.length) {
    return {
      saved: false,
      reason: 'no_detections',
      count: 0,
    };
  }

  const now = Date.now();

  if (now - lastLiveSaveAt < minIntervalMs) {
    return {
      saved: false,
      reason: 'interval_not_reached',
      count: 0,
    };
  }

  const signature = buildDetectionSignature(detections);

  if (saveOnlyOnChange && signature === lastLiveSignature) {
    return {
      saved: false,
      reason: 'unchanged',
      count: 0,
    };
  }

  const result = await saveDetectionsToDatabase(
    detections,
    source,
    imageName,
    deviceId
  );

  if (result.saved) {
    lastLiveSaveAt = now;
    lastLiveSignature = signature;
  }

  return {
    ...result,
    reason: result.saved ? null : 'not_saved',
  };
}

export async function loadStatistics(days = 7) {
  const response = await fetch(`${API_BASE_URL}/statistics?days=${days}`);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Statistik konnte nicht geladen werden.');
  }

  return {
    daily: data.daily ?? [],
    classes: data.classes ?? [],
    dateFrom: data.dateFrom,
    dateTo: data.dateTo,
  };
}