const $ = (id) => document.getElementById(id);

const ui = {
  videoInput: $("videoInput"),
  faceInput: $("faceInput"),
  backgroundInput: $("backgroundInput"),
  videoName: $("videoName"),
  faceName: $("faceName"),
  backgroundName: $("backgroundName"),
  sourceVideo: $("sourceVideo"),
  canvas: $("previewCanvas"),
  emptyPreview: $("emptyPreview"),
  loadModels: $("loadModels"),
  playPreview: $("playPreview"),
  exportVideo: $("exportVideo"),
  statusText: $("statusText"),
  statusDot: $("statusDot"),
  permissionCheck: $("permissionCheck"),
  assetMode: $("assetMode"),
  faceScale: $("faceScale"),
  faceScaleValue: $("faceScaleValue"),
  faceVertical: $("faceVertical"),
  faceVerticalValue: $("faceVerticalValue"),
  backdrop: $("backdrop"),
  look: $("look")
};

const ctx = ui.canvas.getContext("2d", { alpha: false });
const maskCanvas = document.createElement("canvas");
const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
const foregroundCanvas = document.createElement("canvas");
const foregroundCtx = foregroundCanvas.getContext("2d");
const state = {
  videoUrl: null,
  faceUrl: null,
  backgroundUrl: null,
  faceImage: null,
  backgroundImage: null,
  landmarker: null,
  segmenter: null,
  landmarks: null,
  maskReady: false,
  lastFaceInference: 0,
  lastSegmentInference: 0,
  lastTimestamp: 0,
  animationId: 0,
  audioContext: null,
  audioDestination: null,
  audioSource: null,
  isExporting: false,
  exportRecorder: null
};

const FACE_MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const SEGMENTER_MODEL_URL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";
const MEDIAPIPE_MODULE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs";

function setStatus(message, mode) {
  ui.statusText.textContent = message;
  ui.statusDot.className = "status-dot" + (mode ? " " + mode : "");
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => resolve({ image, url });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This image could not be opened."));
    };
    image.src = url;
  });
}

function fitCanvasToVideo() {
  const video = ui.sourceVideo;
  if (!video.videoWidth || !video.videoHeight) return;
  const scale = Math.min(1, 640 / video.videoWidth);
  const width = Math.max(2, Math.round(video.videoWidth * scale));
  const height = Math.max(2, Math.round(video.videoHeight * scale));
  ui.canvas.width = width;
  ui.canvas.height = height;
  foregroundCanvas.width = width;
  foregroundCanvas.height = height;
  renderFrame();
}

ui.videoInput.addEventListener("change", () => {
  const file = ui.videoInput.files && ui.videoInput.files[0];
  if (!file) return;
  if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
  state.videoUrl = URL.createObjectURL(file);
  ui.sourceVideo.pause();
  ui.sourceVideo.src = state.videoUrl;
  ui.videoName.textContent = file.name;
  ui.emptyPreview.style.display = "none";
  ui.loadModels.disabled = false;
  ui.playPreview.disabled = false;
  ui.exportVideo.disabled = false;
  setStatus("Video selected. Load the face engine to begin tracking.", "busy");
});

ui.sourceVideo.addEventListener("loadedmetadata", () => {
  fitCanvasToVideo();
  setStatus("Video ready. Load the face engine, then preview your clip.");
});

ui.faceInput.addEventListener("change", async () => {
  const file = ui.faceInput.files && ui.faceInput.files[0];
  if (!file) return;
  try {
    const result = await loadImageFile(file);
    if (state.faceUrl) URL.revokeObjectURL(state.faceUrl);
    state.faceUrl = result.url;
    state.faceImage = result.image;
    ui.faceName.textContent = file.name;
    renderFrame();
    setStatus("Face image loaded. Use a close-up portrait or transparent head PNG.");
  } catch (error) {
    setStatus(error.message, "error");
  }
});

ui.backgroundInput.addEventListener("change", async () => {
  const file = ui.backgroundInput.files && ui.backgroundInput.files[0];
  if (!file) return;
  try {
    const result = await loadImageFile(file);
    if (state.backgroundUrl) URL.revokeObjectURL(state.backgroundUrl);
    state.backgroundUrl = result.url;
    state.backgroundImage = result.image;
    ui.backgroundName.textContent = file.name;
    ui.backdrop.value = "custom";
    await ensureSegmenter();
    renderFrame();
    setStatus("Background loaded. The person will be separated when the model is ready.");
  } catch (error) {
    setStatus(error.message || "Background could not be loaded.", "error");
  }
});

ui.backdrop.addEventListener("change", async () => {
  if (ui.backdrop.value !== "original") {
    const ok = await ensureSegmenter();
    if (!ok) ui.backdrop.value = "original";
  }
  renderFrame();
});

ui.look.addEventListener("change", renderFrame);
ui.assetMode.addEventListener("change", renderFrame);
ui.faceScale.addEventListener("input", () => {
  ui.faceScaleValue.textContent = ui.faceScale.value + "%";
  renderFrame();
});
ui.faceVertical.addEventListener("input", () => {
  ui.faceVerticalValue.textContent = ui.faceVertical.value;
  renderFrame();
});

ui.loadModels.addEventListener("click", loadFaceEngine);
ui.playPreview.addEventListener("click", async () => {
  if (!ui.sourceVideo.src) return;
  try {
    if (ui.sourceVideo.ended) ui.sourceVideo.currentTime = 0;
    if (ui.sourceVideo.paused) {
      await ui.sourceVideo.play();
      ui.playPreview.textContent = "Ⅱ Pause";
      setStatus("Preview playing. Face tracking updates in Lite mode.");
    } else {
      ui.sourceVideo.pause();
      ui.playPreview.textContent = "▶ Preview";
      setStatus("Preview paused.");
    }
  } catch (error) {
    setStatus("Chrome could not play this video format: " + error.message, "error");
  }
});

ui.sourceVideo.addEventListener("play", () => { ui.playPreview.textContent = "Ⅱ Pause"; });
ui.sourceVideo.addEventListener("pause", () => { if (!state.isExporting) ui.playPreview.textContent = "▶ Preview"; });
ui.sourceVideo.addEventListener("ended", () => {
  if (!state.isExporting) {
    ui.playPreview.textContent = "▶ Preview";
    setStatus("Preview finished.");
  }
});

async function loadVisionModule() {
  return import(MEDIAPIPE_MODULE);
}

async function loadFaceEngine() {
  if (!ui.sourceVideo.src) {
    setStatus("Choose a video first.", "error");
    return false;
  }
  if (state.landmarker) return true;
  ui.loadModels.disabled = true;
  setStatus("Downloading face-tracking engine. First use needs internet…", "busy");
  try {
    const vision = await loadVisionModule();
    const options = {
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false
    };
    try {
      state.landmarker = await vision.FaceLandmarker.createFromOptions(options);
    } catch (gpuError) {
      options.baseOptions.delegate = "CPU";
      state.landmarker = await vision.FaceLandmarker.createFromOptions(options);
    }
    setStatus("Face engine ready. Play the clip to track its face.");
    renderFrame();
    return true;
  } catch (error) {
    setStatus("Face engine could not load. Check internet and try again. " + (error.message || ""), "error");
    return false;
  } finally {
    ui.loadModels.disabled = false;
  }
}

async function ensureSegmenter() {
  if (state.segmenter) return true;
  setStatus("Loading the lightweight person-segmentation model…", "busy");
  try {
    const vision = await loadVisionModule();
    const options = {
      baseOptions: { modelAssetPath: SEGMENTER_MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      outputCategoryMask: true,
      outputConfidenceMasks: false
    };
    try {
      state.segmenter = await vision.ImageSegmenter.createFromOptions(options);
    } catch (gpuError) {
      options.baseOptions.delegate = "CPU";
      state.segmenter = await vision.ImageSegmenter.createFromOptions(options);
    }
    setStatus("Background engine ready. Preview the video to create the cut-out.");
    return true;
  } catch (error) {
    setStatus("Background model did not load. Keep the original background or retry on Wi-Fi.", "error");
    return false;
  }
}

function getFaceBounds(landmarks, width, height) {
  if (!landmarks || landmarks.length < 264) return null;
  const xs = landmarks.map(point => point.x * width);
  const ys = landmarks.map(point => point.y * height);
  const left = Math.max(0, Math.min(...xs));
  const right = Math.min(width, Math.max(...xs));
  const top = Math.max(0, Math.min(...ys));
  const bottom = Math.min(height, Math.max(...ys));
  if (right - left < 24 || bottom - top < 24) return null;
  const average = (indices) => {
    let x = 0, y = 0;
    indices.forEach(index => { x += landmarks[index].x * width; y += landmarks[index].y * height; });
    return { x: x / indices.length, y: y / indices.length };
  };
  const leftEye = average([33, 133]);
  const rightEye = average([362, 263]);
  const angle = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);
  return {
    x: left, y: top, width: right - left, height: bottom - top,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
    angle
  };
}

function drawCover(targetCtx, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  targetCtx.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
}

function drawPresetBackground(targetCtx, width, height) {
  const mode = ui.backdrop.value;
  const look = ui.look.value;
  targetCtx.save();
  targetCtx.filter = look === "warm" ? "sepia(.18) saturate(1.12)" :
    look === "cool" ? "saturate(.88) hue-rotate(9deg)" :
    look === "soft" ? "blur(7px)" :
    look === "mono" ? "grayscale(1)" : "none";
  if (mode === "custom" && state.backgroundImage) {
    drawCover(targetCtx, state.backgroundImage, 0, 0, width, height);
  } else {
    let gradient;
    if (mode === "midnight") {
      gradient = targetCtx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, "#142a49");
      gradient.addColorStop(1, "#090d1b");
    } else if (mode === "sunset") {
      gradient = targetCtx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, "#f0a36f");
      gradient.addColorStop(.55, "#a65e75");
      gradient.addColorStop(1, "#302b50");
    } else if (mode === "forest") {
      gradient = targetCtx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, "#477c68");
      gradient.addColorStop(1, "#172e2b");
    } else {
      gradient = targetCtx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, "#d5dbe2");
      gradient.addColorStop(1, "#78889a");
    }
    targetCtx.fillStyle = gradient;
    targetCtx.fillRect(0, 0, width, height);
  }
  targetCtx.restore();
}

function drawTrackedFace(targetCtx) {
  const image = state.faceImage;
  if (!image || !state.landmarks) return;
  const bounds = getFaceBounds(state.landmarks, ui.canvas.width, ui.canvas.height);
  if (!bounds) return;
  const scale = Number(ui.faceScale.value) / 100;
  const vertical = Number(ui.faceVertical.value) / 100;
  const width = bounds.width * 1.04 * scale;
  const height = bounds.height * 1.08 * scale;
  const centerY = bounds.centerY + vertical * bounds.height;
  targetCtx.save();
  targetCtx.translate(bounds.centerX, centerY);
  targetCtx.rotate(bounds.angle);
  targetCtx.globalAlpha = 0.96;
  targetCtx.filter = "saturate(1.03) contrast(1.02)";
  if (ui.assetMode.value === "head") {
    const headWidth = bounds.width * 1.58 * scale;
    const headHeight = bounds.height * 1.72 * scale;
    targetCtx.drawImage(image, -headWidth / 2, -headHeight * .57, headWidth, headHeight);
  } else {
    targetCtx.beginPath();
    targetCtx.ellipse(0, 0, width * .53, height * .55, 0, 0, Math.PI * 2);
    targetCtx.clip();
    const imageAspect = image.width / image.height;
    const targetAspect = width / height;
    let drawWidth, drawHeight;
    if (imageAspect > targetAspect) {
      drawHeight = height * 1.15;
      drawWidth = drawHeight * imageAspect;
    } else {
      drawWidth = width * 1.15;
      drawHeight = drawWidth / imageAspect;
    }
    targetCtx.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  }
  targetCtx.restore();
}

function renderFrame() {
  const video = ui.sourceVideo;
  const width = ui.canvas.width;
  const height = ui.canvas.height;
  if (!width || !height) return;
  ctx.clearRect(0, 0, width, height);
  const hasVideoFrame = video.readyState >= 2 && video.videoWidth > 0;
  if (!hasVideoFrame) {
    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, width, height);
    return;
  }
  const wantsBackground = ui.backdrop.value !== "original";
  if (wantsBackground && state.maskReady) {
    drawPresetBackground(ctx, width, height);
    foregroundCtx.clearRect(0, 0, width, height);
    foregroundCtx.drawImage(video, 0, 0, width, height);
    foregroundCtx.globalCompositeOperation = "destination-in";
    foregroundCtx.drawImage(maskCanvas, 0, 0, width, height);
    foregroundCtx.globalCompositeOperation = "source-over";
    ctx.drawImage(foregroundCanvas, 0, 0, width, height);
  } else {
    ctx.save();
    const look = ui.look.value;
    ctx.filter = look === "warm" ? "sepia(.12) saturate(1.1)" :
      look === "cool" ? "saturate(.9) hue-rotate(8deg)" :
      look === "soft" ? "blur(1.2px)" :
      look === "mono" ? "grayscale(1)" : "none";
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();
    if (wantsBackground && !state.maskReady) {
      ctx.fillStyle = "rgba(4, 8, 16, .48)";
      ctx.fillRect(0, height - 36, width, 36);
      ctx.fillStyle = "#ffffff";
      ctx.font = "12px system-ui";
      ctx.fillText("Waiting for person cut-out…", 12, height - 14);
    }
  }
  if (ui.permissionCheck.checked && state.faceImage && state.landmarks) drawTrackedFace(ctx);
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,.48)";
  ctx.fillRect(width - 92, height - 22, 82, 15);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 8px system-ui";
  ctx.textAlign = "center";
  ctx.fillText("EDITED MEDIA", width - 51, height - 11);
  ctx.restore();
}

function processInference() {
  if (ui.sourceVideo.readyState < 2 || ui.sourceVideo.paused || ui.sourceVideo.ended) return;
  const now = performance.now();
  if (state.landmarker && now - state.lastFaceInference > 180) {
    state.lastFaceInference = now;
    try {
      const result = state.landmarker.detectForVideo(ui.sourceVideo, now);
      state.landmarks = result.faceLandmarks && result.faceLandmarks.length ? result.faceLandmarks[0] : null;
    } catch (error) {
      console.warn("Face tracking frame skipped:", error);
    }
  }
  if (state.segmenter && ui.backdrop.value !== "original" && now - state.lastSegmentInference > 250) {
    state.lastSegmentInference = now;
    try {
      state.segmenter.segmentForVideo(ui.sourceVideo, now, (result) => {
        const mask = result.categoryMask;
        if (!mask) return;
        const values = mask.getAsUint8Array();
        const maskWidth = mask.width;
        const maskHeight = mask.height;
        if (!maskWidth || !maskHeight || !values) return;
        const labels = state.segmenter.getLabels ? state.segmenter.getLabels() : [];
        let personIndex = labels.findIndex(label => String(label).toLowerCase().includes("person"));
        if (personIndex < 0) personIndex = 1;
        maskCanvas.width = maskWidth;
        maskCanvas.height = maskHeight;
        const imageData = maskCtx.createImageData(maskWidth, maskHeight);
        for (let i = 0; i < values.length; i++) {
          const alpha = values[i] === personIndex ? 255 : 0;
          const p = i * 4;
          imageData.data[p] = 255;
          imageData.data[p + 1] = 255;
          imageData.data[p + 2] = 255;
          imageData.data[p + 3] = alpha;
        }
        maskCtx.putImageData(imageData, 0, 0);
        state.maskReady = true;
      });
    } catch (error) {
      console.warn("Segmentation frame skipped:", error);
    }
  }
}

function renderLoop() {
  processInference();
  renderFrame();
  state.animationId = requestAnimationFrame(renderLoop);
}

function startRenderLoop() {
  if (state.animationId) cancelAnimationFrame(state.animationId);
  state.animationId = requestAnimationFrame(renderLoop);
}

async function ensureAudioGraph() {
  if (state.audioDestination) return state.audioDestination;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("This browser does not support audio capture.");
  state.audioContext = new AudioContextClass();
  state.audioSource = state.audioContext.createMediaElementSource(ui.sourceVideo);
  state.audioDestination = state.audioContext.createMediaStreamDestination();
  state.audioSource.connect(state.audioDestination);
  state.audioSource.connect(state.audioContext.destination);
  return state.audioDestination;
}

function chooseRecordingType() {
  if (!window.MediaRecorder) return "";
  const choices = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm"
  ];
  return choices.find(type => MediaRecorder.isTypeSupported(type)) || "";
}

async function exportVideo() {
  if (state.isExporting) return;
  if (!ui.sourceVideo.src || !ui.sourceVideo.videoWidth) {
    setStatus("Select a video before exporting.", "error");
    return;
  }
  if (!ui.permissionCheck.checked) {
    setStatus("Confirm that you own or have permission to use the footage and image.", "error");
    return;
  }
  if (!state.landmarker) {
    const loaded = await loadFaceEngine();
    if (!loaded) return;
  }
  if (!window.MediaRecorder || !ui.canvas.captureStream) {
    setStatus("This browser cannot record the canvas. Try updating Chrome.", "error");
    return;
  }
  try {
    state.isExporting = true;
    ui.exportVideo.disabled = true;
    ui.playPreview.disabled = true;
    setStatus("Preparing the audio and video recorder…", "busy");
    const audioDestination = await ensureAudioGraph();
    await state.audioContext.resume();
    if (ui.sourceVideo.currentTime > 0.02) {
      await new Promise(resolve => {
        let completed = false;
        const finish = () => {
          if (completed) return;
          completed = true;
          clearTimeout(fallbackTimer);
          resolve();
        };
        const fallbackTimer = setTimeout(finish, 2000);
        ui.sourceVideo.addEventListener("seeked", finish, { once: true });
        ui.sourceVideo.currentTime = 0;
      });
    }
    state.landmarks = null;
    state.maskReady = false;
    const canvasStream = ui.canvas.captureStream(12);
    const tracks = canvasStream.getVideoTracks();
    const audioTrack = audioDestination.stream.getAudioTracks()[0];
    if (audioTrack) tracks.push(audioTrack);
    const outputStream = new MediaStream(tracks);
    const mimeType = chooseRecordingType();
    const recorderOptions = { videoBitsPerSecond: 850000, audioBitsPerSecond: 96000 };
    if (mimeType) recorderOptions.mimeType = mimeType;
    const recorder = new MediaRecorder(outputStream, recorderOptions);
    state.exportRecorder = recorder;
    const chunks = [];
    recorder.addEventListener("dataavailable", event => {
      if (event.data && event.data.size) chunks.push(event.data);
    });
    const finished = new Promise((resolve, reject) => {
      recorder.addEventListener("error", event => reject(event.error || new Error("Video recording failed.")), { once: true });
      recorder.addEventListener("stop", () => resolve(), { once: true });
    });
    recorder.start(1000);
    await ui.sourceVideo.play();
    ui.playPreview.textContent = "Exporting…";
    setStatus("Rendering at low resolution. Keep the app open until export finishes.", "busy");
    await new Promise(resolve => ui.sourceVideo.addEventListener("ended", resolve, { once: true }));
    if (recorder.state !== "inactive") recorder.stop();
    await finished;
    ui.sourceVideo.pause();
    const actualType = recorder.mimeType || mimeType || "video/webm";
    const extension = actualType.includes("mp4") ? "mp4" : "webm";
    const blob = new Blob(chunks, { type: actualType });
    if (!blob.size) throw new Error("The exported video is empty. Try a shorter clip.");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "reality-swap-edited." + extension;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    setStatus("Export complete. Saved " + extension.toUpperCase() + " (" + Math.round(blob.size / 1024 / 1024 * 10) / 10 + " MB).", "success");
  } catch (error) {
    setStatus("Export failed: " + (error.message || "unknown error") + ". Try a shorter clip.", "error");
  } finally {
    state.isExporting = false;
    ui.exportVideo.disabled = false;
    ui.playPreview.disabled = false;
    ui.playPreview.textContent = "▶ Preview";
    if (state.exportRecorder && state.exportRecorder.state !== "inactive") {
      try { state.exportRecorder.stop(); } catch (_) {}
    }
  }
}

ui.exportVideo.addEventListener("click", exportVideo);
ui.permissionCheck.addEventListener("change", () => {
  renderFrame();
  ui.exportVideo.disabled = !ui.sourceVideo.src;
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" })
      .catch(error => console.warn("Offline install support could not be registered:", error));
  });
}
startRenderLoop();