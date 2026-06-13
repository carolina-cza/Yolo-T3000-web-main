export const state = {
  session: null,
  currentImageUrl: null,
  currentImageName: null,
  currentVideoUrl: null,
  
  cameraStream: null,
  liveDetectionActive: false,
  liveInferenceBusy: false,
  lastLiveInferenceAt: 0,
  liveFrameRequestId: null,
  liveFrameScheduler: null, // 'video' | 'raf' | null
};