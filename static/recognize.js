(() => {
  const form = document.querySelector("#recognition-form");
  if (!form) return;

  const input = document.querySelector("#image-input");
  const dropzone = document.querySelector("#dropzone");
  const previewWrap = document.querySelector("#preview-wrap");
  const preview = document.querySelector("#image-preview");
  const previewName = document.querySelector("#preview-name");
  const batchQueueNote = document.querySelector("#batch-queue-note");
  const analyzeButton = document.querySelector("#analyze-button");
  const dropTitle = document.querySelector("#drop-title");
  const dropSubtitle = document.querySelector("#drop-subtitle");
  const resultTitle = document.querySelector("#result-title");
  const resultContent = document.querySelector("#result-content");
  const resultFooter = document.querySelector("#result-footer");
  const confidence = document.querySelector("#confidence");
  const confidenceValue = document.querySelector("#confidence-value");

  // Optional Precision Ag controls (present on /recognize; gracefully absent on /dashboard quick-scan)
  const sourceTabs = document.querySelectorAll("[data-input-source]");
  const panelImage = document.querySelector("#source-panel-image");
  const panelVideo = document.querySelector("#source-panel-video");
  const panelCamera = document.querySelector("#source-panel-camera");
  const videoInput = document.querySelector("#video-input");
  const videoDropzone = document.querySelector("#video-dropzone");
  const videoPreviewWrap = document.querySelector("#video-preview-wrap");
  const videoPreview = document.querySelector("#video-preview");
  const videoFileName = document.querySelector("#video-file-name");
  const videoFrameCount = document.querySelector("#video-frame-count");
  const removeVideoBtn = document.querySelector("#remove-video");

  const cameraVideo = document.querySelector("#camera-video");
  const cameraPlaceholder = document.querySelector("#camera-placeholder");
  const cameraStartBtn = document.querySelector("#camera-start-btn");
  const cameraFlipBtn = document.querySelector("#camera-flip-btn");
  const cameraCaptureBtn = document.querySelector("#camera-capture-btn");
  const cameraStopBtn = document.querySelector("#camera-stop-btn");
  const cameraStatusMsg = document.querySelector("#camera-status-msg");

  const modeButtons = document.querySelectorAll("[data-detect-mode]");
  const modeInput = document.querySelector("#detection-mode-input");
  const customLabelsInput = document.querySelector("#custom-labels-input");
  const manualLatInput = document.querySelector("#manual-lat");
  const manualLngInput = document.querySelector("#manual-lng");
  const manualLocLabelInput = document.querySelector("#manual-loc-label");
  const deviceGpsBtn = document.querySelector("#use-device-gps-btn");

  let activeSource = "image";
  let selectedFiles = [];
  let selectedVideoFile = null;
  let objectUrl = null;
  let videoObjectUrl = null;
  let cameraStream = null;
  let cameraFacingMode = "environment";

  // Interactive viewer state
  let viewerState = null;

  async function safeParseJson(response) {
    if (window.FieldnoteHttp && typeof window.FieldnoteHttp.parseJsonResponse === "function") {
      return window.FieldnoteHttp.parseJsonResponse(response);
    }
    const rawText = await response.text();
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("text/html") || /^\s*</.test(rawText)) {
      const isCookieCheck =
        (response.url && response.url.includes("__cookie_check")) ||
        rawText.includes("__SECURE-aistudio_auth_flow_may_set_cookies");
      if (isCookieCheck) {
        const err = new Error(
          "Your preview browser session needs a quick cookie refresh before analyzing images. Refresh the page and try again."
        );
        err.isCookieCheck = true;
        throw err;
      }
      if (response.redirected && response.url && response.url.includes("/login")) {
        const err = new Error("Your session expired. Please sign in again.");
        err.isAuthError = true;
        throw err;
      }
      const err = new Error(
        `Unexpected HTML response (HTTP ${response.status}). Please refresh or sign in again.`
      );
      err.isHtmlResponse = true;
      throw err;
    }
    if (!rawText) {
      if (!response.ok) throw new Error(`Request failed (HTTP ${response.status}).`);
      return {};
    }
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(`Could not read server response (HTTP ${response.status}). Please try again.`);
    }
  }

  function isSupportedImage(file) {
    const allowedTypes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
    if (file.type && allowedTypes.has(file.type.toLowerCase())) return true;
    if (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name || "")) return true;
    return false;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read selected file."));
      reader.readAsDataURL(file);
    });
  }

  async function compressImageToDataUrl(file, maxDim = 1280) {
    const rawDataUrl = await readFileAsDataUrl(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = rawDataUrl;
      });
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const targetW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const targetH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return { dataUrl: rawDataUrl, mimeType: file.type || "image/jpeg" };
      ctx.drawImage(img, 0, 0, targetW, targetH);
      return { dataUrl: canvas.toDataURL("image/jpeg", 0.88), mimeType: "image/jpeg" };
    } catch {
      return { dataUrl: rawDataUrl, mimeType: file.type || "image/jpeg" };
    }
  }

  function updateAnalyzeButtonState() {
    if (!analyzeButton) return;
    if (activeSource === "image") {
      analyzeButton.disabled = selectedFiles.length === 0;
    } else if (activeSource === "video") {
      analyzeButton.disabled = !selectedVideoFile;
    } else {
      analyzeButton.disabled = !cameraStream;
    }
  }

  function fileList(files) {
    const transfer = new DataTransfer();
    files.forEach((f) => transfer.items.add(f));
    return transfer.files;
  }

  function selectFiles(rawFileList) {
    const list = Array.from(rawFileList || []).filter((f) => f && isSupportedImage(f));
    if (list.length === 0) {
      resultTitle.textContent = "Unsupported image format.";
      resultContent.innerHTML =
        '<div class="result-error"><span>✳</span><p>Please choose JPG, PNG, or WebP field photos.</p></div>';
      return;
    }
    const oversized = list.find((f) => f.size > 12 * 1024 * 1024);
    if (oversized) {
      resultTitle.textContent = "Image is too large.";
      resultContent.innerHTML =
        '<div class="result-error"><span>✳</span><p>Each photo must be smaller than 12 MB.</p></div>';
      return;
    }
    selectedFiles = list.slice(0, 12);
    const primary = selectedFiles[0];
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(primary);
    preview.src = objectUrl;
    preview.alt = `Preview of ${primary.name}`;
    previewName.textContent =
      selectedFiles.length > 1
        ? `${primary.name} (+${selectedFiles.length - 1} more in batch)`
        : primary.name;
    previewWrap.hidden = false;
    dropzone.classList.add("has-image");
    dropTitle.textContent =
      selectedFiles.length > 1
        ? `${selectedFiles.length} photos queued for batch scan`
        : "Photo ready to analyze";
    dropSubtitle.textContent = "Choose different images";
    if (batchQueueNote) {
      if (selectedFiles.length > 1) {
        batchQueueNote.hidden = false;
        batchQueueNote.textContent = `Batch mode active: ${selectedFiles.length} images will process asynchronously so the interface stays responsive.`;
      } else {
        batchQueueNote.hidden = true;
      }
    }
    try {
      input.files = fileList(selectedFiles);
    } catch {
      // Ignore synthetic DataTransfer restrictions
    }
    updateAnalyzeButtonState();
  }

  // Input source tabs
  sourceTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-input-source") || "image";
      activeSource = target;
      sourceTabs.forEach((btn) => {
        const isCurrent = btn === tab;
        btn.classList.toggle("is-active", isCurrent);
        btn.setAttribute("aria-selected", isCurrent ? "true" : "false");
      });
      if (panelImage) panelImage.hidden = target !== "image";
      if (panelVideo) panelVideo.hidden = target !== "video";
      if (panelCamera) panelCamera.hidden = target !== "camera";
      if (target !== "camera") stopCamera();
      updateAnalyzeButtonState();
    });
  });

  // Detection mode switch (binary vs multi_species)
  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.getAttribute("data-detect-mode") || "multi_species";
      if (modeInput) modeInput.value = m;
      modeButtons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
    });
  });

  // Device GPS button
  if (deviceGpsBtn) {
    deviceGpsBtn.addEventListener("click", () => {
      if (!navigator.geolocation) {
        deviceGpsBtn.textContent = "GPS unavailable";
        return;
      }
      const prev = deviceGpsBtn.textContent;
      deviceGpsBtn.disabled = true;
      deviceGpsBtn.textContent = "Locating…";
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (manualLatInput) manualLatInput.value = pos.coords.latitude.toFixed(6);
          if (manualLngInput) manualLngInput.value = pos.coords.longitude.toFixed(6);
          deviceGpsBtn.disabled = false;
          deviceGpsBtn.textContent = "GPS Captured ✓";
          setTimeout(() => {
            deviceGpsBtn.textContent = prev;
          }, 2200);
        },
        () => {
          deviceGpsBtn.disabled = false;
          deviceGpsBtn.textContent = "Location blocked";
          setTimeout(() => {
            deviceGpsBtn.textContent = prev;
          }, 2200);
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });
  }

  // Photo input & drag-drop
  input.addEventListener("change", () => {
    if (input.files && input.files.length) selectFiles(input.files);
  });
  confidence.addEventListener("input", () => {
    confidenceValue.textContent = confidence.value;
  });

  const removeImgBtn = document.querySelector("#remove-image");
  if (removeImgBtn) {
    removeImgBtn.addEventListener("click", () => {
      input.value = "";
      selectedFiles = [];
      previewWrap.hidden = true;
      if (batchQueueNote) batchQueueNote.hidden = true;
      dropzone.classList.remove("has-image");
      dropTitle.textContent = "Drop a field photo here";
      dropSubtitle.innerHTML = "or <u>browse your files</u>";
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      updateAnalyzeButtonState();
    });
  }

  ["dragenter", "dragover"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("is-dragging");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("is-dragging");
    });
  });
  dropzone.addEventListener("drop", (event) => {
    if (event.dataTransfer && event.dataTransfer.files.length) {
      selectFiles(event.dataTransfer.files);
    }
  });

  // MP4 Video Upload & Frame Extraction
  function selectVideoFile(file) {
    if (!file) return;
    if (!file.type.startsWith("video/") && !/\.(mp4|webm|mov)$/i.test(file.name || "")) {
      resultTitle.textContent = "Unsupported video format.";
      resultContent.innerHTML =
        '<div class="result-error"><span>✳</span><p>Please choose an MP4 or WebM drone/phone field clip.</p></div>';
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      resultTitle.textContent = "Video clip is too large.";
      resultContent.innerHTML =
        '<div class="result-error"><span>✳</span><p>Please upload a short clip under 60 MB.</p></div>';
      return;
    }
    selectedVideoFile = file;
    if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    videoObjectUrl = URL.createObjectURL(file);
    if (videoPreview) videoPreview.src = videoObjectUrl;
    if (videoFileName) videoFileName.textContent = file.name;
    if (videoDropzone) videoDropzone.hidden = true;
    if (videoPreviewWrap) videoPreviewWrap.hidden = false;
    updateAnalyzeButtonState();
  }

  if (videoInput) {
    videoInput.addEventListener("change", () => {
      if (videoInput.files && videoInput.files[0]) selectVideoFile(videoInput.files[0]);
    });
  }
  if (videoDropzone) {
    ["dragenter", "dragover"].forEach((ev) => {
      videoDropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        videoDropzone.classList.add("is-dragging");
      });
    });
    ["dragleave", "drop"].forEach((ev) => {
      videoDropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        videoDropzone.classList.remove("is-dragging");
      });
    });
    videoDropzone.addEventListener("drop", (e) => {
      if (e.dataTransfer && e.dataTransfer.files[0]) selectVideoFile(e.dataTransfer.files[0]);
    });
  }
  if (removeVideoBtn) {
    removeVideoBtn.addEventListener("click", () => {
      selectedVideoFile = null;
      if (videoInput) videoInput.value = "";
      if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
      if (videoPreview) videoPreview.removeAttribute("src");
      if (videoDropzone) videoDropzone.hidden = false;
      if (videoPreviewWrap) videoPreviewWrap.hidden = true;
      updateAnalyzeButtonState();
    });
  }

  async function extractVideoFrames(file, frameCount) {
    const url = URL.createObjectURL(file);
    const vid = document.createElement("video");
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = "auto";
    vid.src = url;

    await new Promise((resolve, reject) => {
      vid.onloadedmetadata = () => resolve();
      vid.onerror = () => reject(new Error("Could not decode video file. Try an H.264 MP4 clip."));
    });

    const duration = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 1;
    const count = Math.max(2, Math.min(8, frameCount));
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(vid.videoWidth || 640, vid.videoHeight || 360));
    const w = Math.max(160, Math.round((vid.videoWidth || 640) * scale));
    const h = Math.max(120, Math.round((vid.videoHeight || 360) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    const frames = [];
    for (let i = 0; i < count; i++) {
      const ts = Math.min(Math.max(0.05, ((i + 0.5) / count) * duration), Math.max(0.05, duration - 0.05));
      await new Promise((resolve) => {
        const onSeeked = () => {
          vid.removeEventListener("seeked", onSeeked);
          resolve();
        };
        vid.addEventListener("seeked", onSeeked);
        vid.currentTime = ts;
      });
      if (ctx) {
        ctx.drawImage(vid, 0, 0, w, h);
        frames.push({
          fileName: `${(file.name || "clip").replace(/\.[^.]+$/, "")}_t${ts.toFixed(1)}s.jpg`,
          timestampSec: Number(ts.toFixed(2)),
          imageBase64: canvas.toDataURL("image/jpeg", 0.85),
        });
      }
    }
    URL.revokeObjectURL(url);
    return frames;
  }

  // Live Camera Mode
  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (cameraStatusMsg) {
        cameraStatusMsg.textContent = "Live camera access is not available in this browser environment.";
      }
      return;
    }
    stopCamera();
    if (cameraStatusMsg) cameraStatusMsg.textContent = "Starting camera…";
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: cameraFacingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (cameraVideo) {
        cameraVideo.srcObject = cameraStream;
        cameraVideo.hidden = false;
      }
      if (cameraPlaceholder) cameraPlaceholder.hidden = true;
      if (cameraStartBtn) cameraStartBtn.hidden = true;
      if (cameraFlipBtn) cameraFlipBtn.hidden = false;
      if (cameraCaptureBtn) cameraCaptureBtn.hidden = false;
      if (cameraStopBtn) cameraStopBtn.hidden = false;
      if (cameraStatusMsg) cameraStatusMsg.textContent = "Camera live — frame the field canopy and tap Capture & Detect.";
      updateAnalyzeButtonState();
    } catch {
      if (cameraStatusMsg) {
        cameraStatusMsg.textContent =
          "Camera permission was blocked or no camera was found. You can still upload photos or MP4 clips.";
      }
      updateAnalyzeButtonState();
    }
  }

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    if (cameraVideo) {
      cameraVideo.srcObject = null;
      cameraVideo.hidden = true;
    }
    if (cameraPlaceholder) cameraPlaceholder.hidden = false;
    if (cameraStartBtn) cameraStartBtn.hidden = false;
    if (cameraFlipBtn) cameraFlipBtn.hidden = true;
    if (cameraCaptureBtn) cameraCaptureBtn.hidden = true;
    if (cameraStopBtn) cameraStopBtn.hidden = true;
    updateAnalyzeButtonState();
  }

  function captureCameraDataUrl() {
    if (!cameraVideo || !cameraVideo.videoWidth) return null;
    const canvas = document.createElement("canvas");
    canvas.width = cameraVideo.videoWidth;
    canvas.height = cameraVideo.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(cameraVideo, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  }

  if (cameraStartBtn) cameraStartBtn.addEventListener("click", startCamera);
  if (cameraStopBtn) cameraStopBtn.addEventListener("click", stopCamera);
  if (cameraFlipBtn) {
    cameraFlipBtn.addEventListener("click", () => {
      cameraFacingMode = cameraFacingMode === "environment" ? "user" : "environment";
      startCamera();
    });
  }
  if (cameraCaptureBtn) {
    cameraCaptureBtn.addEventListener("click", () => {
      form.requestSubmit();
    });
  }
  window.addEventListener("beforeunload", stopCamera);

  // Sample photo button
  const sampleButton = document.querySelector("#use-sample-photo");
  if (sampleButton) {
    sampleButton.addEventListener("click", async () => {
      sampleButton.disabled = true;
      try {
        if (activeSource !== "image" && sourceTabs.length > 0) {
          sourceTabs[0].click();
        }
        const res = await fetch("/static/notebook-weed-example.jpg", { credentials: "include" });
        if (!res.ok) throw new Error("Could not load sample photo.");
        const blob = await res.blob();
        const file = new File([blob], "sample-field-photo.jpg", { type: "image/jpeg" });
        selectFiles([file]);
        form.requestSubmit();
      } catch {
        resultTitle.textContent = "Could not load sample photo.";
        resultContent.innerHTML =
          '<div class="result-error"><span>✳</span><p>Please drop or select a photo from your device.</p></div>';
      } finally {
        sampleButton.disabled = false;
      }
    });
  }

  // =========================================================================
  // Interactive Canvas Bounding-Box Viewer (Live Threshold + Class Toggles)
  // =========================================================================
  function computeLiveSeverity(weedCount, cropCount) {
    if (weedCount === 0) return "Low";
    const ratio = cropCount > 0 ? weedCount / cropCount : weedCount;
    if (weedCount >= 12 || (weedCount >= 8 && ratio >= 2.5)) return "Severe";
    if (weedCount >= 7 || (weedCount >= 5 && ratio >= 1.5)) return "High";
    if (weedCount >= 3 || ratio >= 0.75) return "Moderate";
    return "Low";
  }

  function redrawInteractiveCanvas() {
    if (!viewerState || !viewerState.imgEl || !viewerState.canvasEl) return;
    const { imgEl, canvasEl, allBoxes, threshold, enabledClasses, mode } = viewerState;
    const w = viewerState.imageWidth || imgEl.naturalWidth || 800;
    const h = viewerState.imageHeight || imgEl.naturalHeight || 600;
    canvasEl.width = w;
    canvasEl.height = h;
    const ctx = canvasEl.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(imgEl, 0, 0, w, h);

    const visibleBoxes = allBoxes.filter((det) => {
      if (det.confidence < threshold) return false;
      const classKey = det.class_name;
      const speciesKey = `species:${det.identity}`;
      if (enabledClasses.has(classKey) && !enabledClasses.get(classKey)) return false;
      if (enabledClasses.has(speciesKey) && !enabledClasses.get(speciesKey)) return false;
      return true;
    });

    const lineW = Math.max(2, Math.round(w / 280));
    const fontSize = Math.max(12, Math.round(w / 58));
    const padX = Math.round(fontSize * 0.5);
    const labelH = Math.round(fontSize * 1.55);
    ctx.font = `700 ${fontSize}px "DM Sans", Arial, sans-serif`;

    visibleBoxes.forEach((det, idx) => {
      const [x1, y1, x2, y2] = det.box;
      const bw = Math.max(4, x2 - x1);
      const bh = Math.max(4, y2 - y1);
      const isWeed = det.class_name === "Weed";
      const stroke = isWeed ? "#ef4444" : "#22c55e";
      const fill = isWeed ? "rgba(239, 68, 68, 0.16)" : "rgba(34, 197, 94, 0.14)";
      const badgeBg = isWeed ? "#991b1b" : "#166534";

      ctx.fillStyle = fill;
      ctx.fillRect(x1, y1, bw, bh);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineW;
      ctx.strokeRect(x1, y1, bw, bh);

      const num = String(idx + 1).padStart(2, "0");
      const rawName = mode === "binary" ? det.class_name : det.identity;
      const shortName = rawName.length > 24 ? `${rawName.slice(0, 23)}…` : rawName;
      const label = `${num} · ${shortName} ${Math.round(det.confidence * 100)}%`;
      const textW = ctx.measureText(label).width;
      const boxW = Math.min(w - 4, Math.round(textW + padX * 2));
      const lx = Math.max(2, Math.min(x1, w - boxW - 2));
      const ly = y1 - labelH >= 0 ? y1 - labelH : y1;

      ctx.fillStyle = badgeBg;
      ctx.fillRect(lx, ly, boxW, labelH);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, lx + padX, ly + Math.round(labelH * 0.72));
    });

    // Update live KPI counters in the viewer bar
    const weedCount = visibleBoxes.filter((d) => d.class_name === "Weed").length;
    const cropCount = visibleBoxes.filter((d) => d.class_name === "Crop").length;
    const ratio = weedCount <= 0 ? 0 : cropCount > 0 ? Number((weedCount / cropCount).toFixed(2)) : weedCount;
    const severity = computeLiveSeverity(weedCount, cropCount);

    const liveWeedEl = document.querySelector("#live-kpi-weeds");
    const liveCropEl = document.querySelector("#live-kpi-crops");
    const liveRatioEl = document.querySelector("#live-kpi-ratio");
    const liveSevEl = document.querySelector("#live-kpi-severity");
    if (liveWeedEl) liveWeedEl.textContent = String(weedCount);
    if (liveCropEl) liveCropEl.textContent = String(cropCount);
    if (liveRatioEl) liveRatioEl.textContent = `${ratio}:1`;
    if (liveSevEl) {
      liveSevEl.textContent = `${severity} Infestation`;
      liveSevEl.className = `report-severity-tag report-severity-${severity.toLowerCase()}`;
    }

    const weedText = weedCount ? `${weedCount} ${weedCount === 1 ? "weed" : "weeds"} shown` : "No weeds above threshold";
    resultTitle.textContent = cropCount ? `${weedText} · ${cropCount} ${cropCount === 1 ? "crop" : "crops"}` : weedText;
  }

  function mountInteractiveViewer(result) {
    const canvasEl = document.querySelector("#interactive-result-canvas");
    if (!canvasEl) return;

    const allBoxes = Array.isArray(result.all_raw_detections) && result.all_raw_detections.length
      ? result.all_raw_detections
      : Array.isArray(result.detections)
        ? result.detections
        : [];
    const initialThresh = Math.min(0.95, Math.max(0.1, Number(confidence.value) / 100 || 0.25));
    const enabledClasses = new Map();
    enabledClasses.set("Weed", true);
    enabledClasses.set("Crop", true);
    allBoxes.forEach((b) => {
      if (b.identity) enabledClasses.set(`species:${b.identity}`, true);
    });

    const imgEl = new Image();
    imgEl.crossOrigin = "anonymous";
    viewerState = {
      imgEl,
      canvasEl,
      allBoxes,
      threshold: initialThresh,
      enabledClasses,
      mode: result.detection_mode || "multi_species",
      imageWidth: result.image_width || 0,
      imageHeight: result.image_height || 0,
    };

    imgEl.onload = () => {
      if (!viewerState.imageWidth) viewerState.imageWidth = imgEl.naturalWidth;
      if (!viewerState.imageHeight) viewerState.imageHeight = imgEl.naturalHeight;
      redrawInteractiveCanvas();
    };
    imgEl.src = result.original_image || result.original_url || result.annotated_image;

    const liveSlider = document.querySelector("#live-confidence-slider");
    const liveSliderVal = document.querySelector("#live-confidence-val");
    if (liveSlider) {
      liveSlider.value = String(Math.round(initialThresh * 100));
      if (liveSliderVal) liveSliderVal.textContent = `${Math.round(initialThresh * 100)}%`;
      liveSlider.addEventListener("input", () => {
        const pct = Number(liveSlider.value);
        viewerState.threshold = pct / 100;
        if (liveSliderVal) liveSliderVal.textContent = `${pct}%`;
        redrawInteractiveCanvas();
      });
    }

    document.querySelectorAll("[data-toggle-class]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-toggle-class");
        if (!key || !viewerState) return;
        const next = !(viewerState.enabledClasses.get(key) ?? true);
        viewerState.enabledClasses.set(key, next);
        btn.classList.toggle("is-active", next);
        btn.setAttribute("aria-pressed", next ? "true" : "false");
        redrawInteractiveCanvas();
      });
    });

    const downloadCanvasBtn = document.querySelector("#download-canvas-btn");
    if (downloadCanvasBtn) {
      downloadCanvasBtn.addEventListener("click", () => {
        if (!viewerState || !viewerState.canvasEl) return;
        const link = document.createElement("a");
        link.download = `fieldnote-annotated-${result.detection_id || "scan"}.png`;
        link.href = viewerState.canvasEl.toDataURL("image/png");
        link.click();
      });
    }
  }

  function renderAnalysisReportHtml(result) {
    const report = result.report || null;
    const identifiedWeeds = Array.isArray(result.identified_weeds) ? result.identified_weeds : [];
    const detectionsList = Array.isArray(result.detections) ? result.detections : [];
    const allBoxes = Array.isArray(result.all_raw_detections) ? result.all_raw_detections : detectionsList;
    const speciesList = report && Array.isArray(report.species_breakdown) ? report.species_breakdown : [];
    const uniqueSpecies = Array.from(new Set(allBoxes.filter((b) => b.class_name === "Weed").map((b) => b.identity)));
    const gps = result.location || null;

    const viewerHtml = `
      <div class="interactive-viewer-wrap">
        <div class="viewer-canvas-stage">
          <canvas id="interactive-result-canvas" class="interactive-canvas" aria-label="Interactive weed detection overlay"></canvas>
        </div>
        <div class="viewer-controls-bar">
          <div class="viewer-slider-row">
            <label for="live-confidence-slider">Live Confidence Filter</label>
            <input type="range" id="live-confidence-slider" min="10" max="95" value="${Math.round((Number(confidence.value) || 25))}">
            <strong id="live-confidence-val" class="tabular-nums">${Math.round(Number(confidence.value) || 25)}%</strong>
          </div>
          <div class="viewer-class-toggles" role="group" aria-label="Toggle classes">
            <button type="button" class="class-toggle-btn toggle-weed is-active" data-toggle-class="Weed" aria-pressed="true">Weeds (Red)</button>
            <button type="button" class="class-toggle-btn toggle-crop is-active" data-toggle-class="Crop" aria-pressed="true">Crops (Green)</button>
            ${uniqueSpecies
              .slice(0, 6)
              .map(
                (sp) =>
                  `<button type="button" class="class-toggle-btn is-active" data-toggle-class="${escapeHtml(
                    `species:${sp}`
                  )}" aria-pressed="true">${escapeHtml(sp.length > 22 ? `${sp.slice(0, 21)}…` : sp)}</button>`
              )
              .join("")}
          </div>
          <div class="viewer-export-row">
            <button type="button" class="button button-dark button-small" id="download-canvas-btn">Download Annotated Image ↓</button>
            <a class="button button-outline button-small" href="/api/export" download>Export CSV ↓</a>
            ${
              result.report_url
                ? `<a class="button button-outline button-small" href="${escapeHtml(result.report_url)}">Full Report ↗</a>`
                : ""
            }
          </div>
        </div>
      </div>
    `;

    const gpsLineHtml = gps
      ? `<div class="gps-meta-bar"><strong>GPS (${escapeHtml(String(gps.source || "manual").toUpperCase())}):</strong> <span class="tabular-nums">${escapeHtml(
          gps.latitude
        )}, ${escapeHtml(gps.longitude)}</span>${gps.label ? ` · ${escapeHtml(gps.label)}` : ""} · <a href="/dashboard#field-map-section">View on Field Map ↗</a></div>`
      : `<div class="gps-meta-bar">No EXIF GPS found in photo · <a href="/dashboard#field-map-section">Drop a manual pin on the Field Map ↗</a></div>`;

    const ratioVal = result.weed_to_crop_ratio ?? (report && report.weed_to_crop_ratio) ?? 0;
    const sevVal = (report && report.infestation_level) || result.infestation_level || "Low";

    const reportHeaderHtml = report
      ? `<div class="inline-report-card">
          <div class="inline-report-top">
            <div>
              <div class="eyebrow">ANALYSIS REPORT · ${escapeHtml(report.report_code || "")} · ${escapeHtml(
          result.engine || report.engine || "Local CV"
        )}</div>
              <h3>Field Diagnosis &amp; Management Summary</h3>
            </div>
            <span id="live-kpi-severity" class="report-severity-tag report-severity-${escapeHtml(
              String(sevVal).toLowerCase()
            )}">${escapeHtml(sevVal)} Infestation</span>
          </div>
          <div class="inline-report-kpis">
            <div><span>Weeds</span><strong id="live-kpi-weeds" class="tabular-nums">${report.weed_count}</strong></div>
            <div><span>Crops</span><strong id="live-kpi-crops" class="tabular-nums">${report.crop_count}</strong></div>
            <div><span>Weed:Crop Ratio</span><strong id="live-kpi-ratio" class="tabular-nums">${ratioVal}:1</strong></div>
            <div><span>Weed Pressure</span><strong class="tabular-nums">${report.weed_pressure_percent}%</strong></div>
          </div>
          ${gpsLineHtml}
          ${
            identifiedWeeds.length
              ? `<div class="detection-species-line"><strong>Identified classes:</strong> ${escapeHtml(
                  identifiedWeeds.join(" · ")
                )}</div>`
              : ""
          }
          <p class="inline-report-summary">${escapeHtml(report.field_summary || result.field_summary || "")}</p>
          <div class="inline-report-details">
            <div><strong>Crop condition:</strong> ${escapeHtml(report.crop_condition || "")}</div>
            <div><strong>Action window:</strong> ${escapeHtml(report.action_window || "")}</div>
            <div><strong>Mechanical control:</strong> ${escapeHtml(report.mechanical_control || "")}</div>
            <div><strong>Organic / mulching:</strong> ${escapeHtml(report.organic_control || "")}</div>
            <div><strong>Chemical caution:</strong> ${escapeHtml(report.chemical_caution || "")}</div>
            <div><strong>Prevention:</strong> ${escapeHtml(report.preventive_measures || "")}</div>
          </div>
          ${
            speciesList.length
              ? `<div class="inline-species-table-wrap">
                  <div class="eyebrow">SPECIES BREAKDOWN</div>
                  <table class="inline-species-table">
                    <thead><tr><th>Identity</th><th>Type</th><th>Qty</th><th>Conf.</th></tr></thead>
                    <tbody>${speciesList
                      .map(
                        (sp) =>
                          `<tr><td><strong>${escapeHtml(sp.identity)}</strong></td><td>${escapeHtml(
                            sp.class_name
                          )} · ${escapeHtml(String(sp.category || "").toUpperCase())}</td><td class="tabular-nums">${
                            sp.count
                          }</td><td class="tabular-nums">${Math.round(sp.avg_confidence * 100)}%</td></tr>`
                      )
                      .join("")}</tbody>
                  </table>
                </div>`
              : ""
          }
          <div class="inline-report-actions">
            ${
              result.report_url
                ? `<a class="button button-dark button-small" href="${escapeHtml(result.report_url)}">Open full printable report ↗</a>`
                : ""
            }
            ${
              result.report_download_url
                ? `<a class="button button-outline button-small" href="${escapeHtml(result.report_download_url)}" download>Download report (.txt) ↓</a>`
                : ""
            }
          </div>
        </div>`
      : "";

    const identityCardsHtml = detectionsList.length
      ? `<div class="detection-identity-list">${detectionsList
          .map((item, index) => {
            const isWeed = item.class_name === "Weed";
            const num = String(index + 1).padStart(2, "0");
            const identity = item.identity || item.class_name;
            const categoryLabel = item.category ? item.category.toUpperCase() : item.class_name.toUpperCase();
            return `<article class="det-identity-card ${isWeed ? "det-weed" : "det-crop"}">
              <div class="det-identity-head">
                <span class="det-num tabular-nums">${num}</span>
                <strong>${escapeHtml(identity)}</strong>
                <span class="det-meta-badge tabular-nums">${escapeHtml(item.class_name)} · ${escapeHtml(
              categoryLabel
            )} · ${Math.round(item.confidence * 100)}%</span>
              </div>
              ${item.identifying_features ? `<p class="det-identity-feature">${escapeHtml(item.identifying_features)}</p>` : ""}
              ${item.management_tip ? `<p class="det-identity-tip"><b>Control note:</b> ${escapeHtml(item.management_tip)}</p>` : ""}
            </article>`;
          })
          .join("")}</div>`
      : '<div class="detection-list"><span>No detections above this threshold. Lower the live slider above to inspect lower-confidence detections.</span></div>';

    return `${viewerHtml}${reportHeaderHtml}${identityCardsHtml}<div class="recognize-advisory-wrap"><button type="button" class="button button-outline button-small" id="fetch-weed-advisory">Get live ICAR weed control guide ↗</button><div class="advisory-result" id="recognize-advisory-result" hidden></div></div>`;
  }

  function renderAsyncJobView(job) {
    const isDone = job.status === "completed";
    const isFailed = job.status === "failed";
    const pct = job.progress_percent || 0;
    resultTitle.textContent = isDone
      ? `${job.total_weeds} weeds across ${job.total_frames} frames`
      : isFailed
        ? "Batch job failed."
        : `Processing frame ${job.processed_frames} of ${job.total_frames}…`;

    const framesHtml =
      Array.isArray(job.frames) && job.frames.length > 0
        ? `<div class="batch-frames-grid">${job.frames
            .map(
              (fr) => `
              <button type="button" class="batch-frame-tile" data-batch-frame-index="${fr.index}">
                <img src="${escapeHtml(fr.result_url)}" alt="${escapeHtml(fr.fileName)}">
                <div class="batch-frame-meta">
                  <strong>${fr.timestampSec !== undefined ? `@ ${fr.timestampSec}s` : escapeHtml(fr.fileName.slice(0, 16))}</strong>
                  <span class="tabular-nums">${fr.weed_count}W / ${fr.crop_count}C · ${escapeHtml(fr.infestation_level)}</span>
                </div>
              </button>`
            )
            .join("")}</div>`
        : "";

    resultContent.innerHTML = `
      <div class="async-job-panel">
        <div class="async-job-head">
          <div>
            <div class="eyebrow">ASYNC QUEUE · ${escapeHtml(job.kind === "video_frames" ? "MP4 VIDEO ANALYSIS" : "BATCH IMAGES")}</div>
            <h3>${isDone ? "All frames analyzed" : isFailed ? "Processing interrupted" : "Non-blocking inference running…"}</h3>
          </div>
          <span class="report-severity-tag report-severity-${escapeHtml(String(job.peak_infestation || "Low").toLowerCase())}">Peak: ${escapeHtml(
            job.peak_infestation || "Low"
          )}</span>
        </div>
        <div class="job-progress-track"><div class="job-progress-fill" style="width:${pct}%"></div></div>
        <div class="inline-report-kpis">
          <div><span>Frames</span><strong class="tabular-nums">${job.processed_frames}/${job.total_frames}</strong></div>
          <div><span>Total Weeds</span><strong class="tabular-nums">${job.total_weeds}</strong></div>
          <div><span>Total Crops</span><strong class="tabular-nums">${job.total_crops}</strong></div>
          <div><span>Avg Ratio</span><strong class="tabular-nums">${job.avg_weed_to_crop_ratio}:1</strong></div>
        </div>
        ${job.error ? `<p class="advisory-error">${escapeHtml(job.error)}</p>` : ""}
        <div id="batch-active-viewer"></div>
        ${framesHtml}
        <div class="inline-report-actions">
          <a class="button button-dark button-small" href="/api/export" download>Export All Results CSV ↓</a>
          <a class="button button-outline button-small" href="/dashboard#field-analytics">Open Analytics Dashboard ↗</a>
        </div>
      </div>
    `;

    // Wire clicking any frame tile to open it in the live interactive viewer
    const tiles = resultContent.querySelectorAll("[data-batch-frame-index]");
    const activeSlot = resultContent.querySelector("#batch-active-viewer");
    function openFrame(fr) {
      if (!activeSlot || !fr) return;
      activeSlot.innerHTML = `
        <div class="interactive-viewer-wrap">
          <div class="viewer-canvas-stage">
            <canvas id="interactive-result-canvas" class="interactive-canvas"></canvas>
          </div>
          <div class="viewer-controls-bar">
            <div class="viewer-slider-row">
              <label for="live-confidence-slider">Live Confidence Filter</label>
              <input type="range" id="live-confidence-slider" min="10" max="95" value="${Math.round((Number(confidence.value) || 25))}">
              <strong id="live-confidence-val" class="tabular-nums">${Math.round(Number(confidence.value) || 25)}%</strong>
            </div>
            <div class="viewer-class-toggles">
              <button type="button" class="class-toggle-btn toggle-weed is-active" data-toggle-class="Weed" aria-pressed="true">Weeds (Red)</button>
              <button type="button" class="class-toggle-btn toggle-crop is-active" data-toggle-class="Crop" aria-pressed="true">Crops (Green)</button>
            </div>
            <div class="viewer-export-row">
              <button type="button" class="button button-dark button-small" id="download-canvas-btn">Download Frame PNG ↓</button>
              <a class="button button-outline button-small" href="${escapeHtml(fr.report_url)}">Frame Report ↗</a>
            </div>
          </div>
        </div>
      `;
      mountInteractiveViewer({
        detection_id: fr.detection_id,
        detection_mode: job.mode,
        detections: fr.detections,
        all_raw_detections: fr.all_raw_detections,
        original_url: fr.original_url,
        annotated_image: fr.result_url,
        image_width: fr.image_width,
        image_height: fr.image_height,
      });
    }

    tiles.forEach((tile) => {
      tile.addEventListener("click", () => {
        const idx = Number(tile.getAttribute("data-batch-frame-index"));
        const frame = job.frames.find((f) => f.index === idx);
        if (frame) openFrame(frame);
      });
    });

    if (isDone && job.frames.length > 0) {
      openFrame(job.frames[0]);
    }
  }

  async function pollBatchJob(jobId) {
    for (let attempt = 0; attempt < 90; attempt++) {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const data = await safeParseJson(res);
      if (!res.ok) throw new Error(data.error || "Could not check batch status.");
      if (data.job) {
        renderAsyncJobView(data.job);
        if (data.job.status === "completed" || data.job.status === "failed") {
          return data.job;
        }
      }
      await new Promise((r) => setTimeout(r, 450));
    }
    throw new Error("Batch detection timed out.");
  }

  function wireAdvisoryButton(identifiedWeeds, weedCount) {
    const advisoryBtn = document.querySelector("#fetch-weed-advisory");
    const advisoryResult = document.querySelector("#recognize-advisory-result");
    if (!advisoryBtn || !advisoryResult) return;

    advisoryBtn.addEventListener("click", async () => {
      advisoryBtn.disabled = true;
      const prevLabel = advisoryBtn.textContent;
      advisoryBtn.textContent = "Searching ICAR & agronomy guides…";
      advisoryResult.hidden = false;
      advisoryResult.innerHTML =
        '<div class="advisory-loading"><span class="spinner spinner-dark"></span><span>Looking up current control advice…</span></div>';
      try {
        const weedQueryTarget = identifiedWeeds.length
          ? `Integrated weed management and safe mechanical, organic, and herbicide control for ${identifiedWeeds.join(", ")} in Indian crops`
          : weedCount > 0
            ? `Integrated weed management and safe mechanical/organic/herbicide control for ${weedCount} detected field weeds in Indian crops`
            : "Preventive weed management best practices for healthy Indian crop rows";

        const res = await fetch("/api/search-advisory", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ query: weedQueryTarget }),
        });
        const data = await safeParseJson(res);
        if (!res.ok) throw new Error(data.error || "Could not load advisory.");
        if (window.FieldnoteAdvisory && window.FieldnoteAdvisory.renderAdvisoryResult) {
          window.FieldnoteAdvisory.renderAdvisoryResult(advisoryResult, data);
        }
      } catch (err) {
        advisoryResult.innerHTML = `<div class="advisory-error">${escapeHtml(
          err instanceof Error ? err.message : "Could not fetch guide."
        )}</div>`;
      } finally {
        advisoryBtn.disabled = false;
        advisoryBtn.textContent = prevLabel;
      }
    });
  }

  // Main form submission handler (Single Image, Multi-Image Batch, MP4 Video, or Live Camera)
  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const modeVal = modeInput ? modeInput.value : "multi_species";
    const customLabelsVal = customLabelsInput ? customLabelsInput.value.trim() : "";
    const latVal = manualLatInput ? manualLatInput.value.trim() : "";
    const lngVal = manualLngInput ? manualLngInput.value.trim() : "";
    const locLabelVal = manualLocLabelInput ? manualLocLabelInput.value.trim() : "";
    const seasonSelector = document.querySelector("#season_id");
    const seasonId = seasonSelector ? seasonSelector.value : "";
    const confDecimal = Number(confidence.value) / 100;

    const buttonText = analyzeButton.innerHTML;
    analyzeButton.disabled = true;
    analyzeButton.innerHTML = '<span class="spinner"></span> Running detection pipeline…';
    resultFooter.hidden = true;

    try {
      // Case A: MP4 Video Clip -> extract frames & enqueue async job
      if (activeSource === "video") {
        if (!selectedVideoFile) return;
        resultTitle.textContent = "Sampling MP4 video frames…";
        resultContent.innerHTML =
          '<div class="result-loading"><span class="spinner spinner-dark"></span><p>Extracting key drone/phone frames and queuing non-blocking detection job…</p></div>';
        const targetCount = videoFrameCount ? Number(videoFrameCount.value) : 6;
        const frames = await extractVideoFrames(selectedVideoFile, targetCount);
        const res = await fetch("/api/jobs/batch", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            kind: "video_frames",
            mode: modeVal,
            confidence: confDecimal,
            custom_labels: customLabelsVal,
            latitude: latVal || undefined,
            longitude: lngVal || undefined,
            location_label: locLabelVal || selectedVideoFile.name,
            frames,
          }),
        });
        const queued = await safeParseJson(res);
        if (!res.ok) throw new Error(queued.error || "Could not queue video job.");
        await pollBatchJob(queued.job_id);
        resultFooter.innerHTML =
          '<span>VIDEO SCAN SAVED</span><div class="result-footer-links"><a href="/api/export" download>Export CSV ↓</a><a href="/dashboard#field-analytics">Analytics ↗</a></div>';
        resultFooter.hidden = false;
        return;
      }

      // Case B: Multi-image batch upload -> enqueue async batch job
      if (activeSource === "image" && selectedFiles.length > 1) {
        resultTitle.textContent = `Queuing ${selectedFiles.length} field photos…`;
        resultContent.innerHTML =
          '<div class="result-loading"><span class="spinner spinner-dark"></span><p>Preparing batch images and launching non-blocking detection queue…</p></div>';
        const frames = [];
        for (const f of selectedFiles) {
          const prepared = await compressImageToDataUrl(f, 1024);
          frames.push({ fileName: f.name, imageBase64: prepared.dataUrl });
        }
        const res = await fetch("/api/jobs/batch", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            kind: "batch_images",
            mode: modeVal,
            confidence: confDecimal,
            custom_labels: customLabelsVal,
            latitude: latVal || undefined,
            longitude: lngVal || undefined,
            location_label: locLabelVal || undefined,
            frames,
          }),
        });
        const queued = await safeParseJson(res);
        if (!res.ok) throw new Error(queued.error || "Could not queue batch upload.");
        await pollBatchJob(queued.job_id);
        resultFooter.innerHTML =
          '<span>BATCH SAVED</span><div class="result-footer-links"><a href="/api/export" download>Export CSV ↓</a><a href="/dashboard#field-analytics">Analytics ↗</a></div>';
        resultFooter.hidden = false;
        return;
      }

      // Case C: Single Image OR Live Camera Snapshot
      resultTitle.textContent = "Analyzing field canopy…";
      resultContent.innerHTML =
        '<div class="result-loading"><span class="spinner spinner-dark"></span><p>Detecting weed &amp; crop bounding boxes, reading EXIF GPS, and compiling your report…</p></div>';

      let response;
      if (activeSource === "camera") {
        const snapshot = captureCameraDataUrl();
        if (!snapshot) throw new Error("Start the camera before capturing a frame.");
        response = await fetch("/api/detect", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            imageBase64: snapshot,
            fileName: `camera_capture_${Date.now()}.jpg`,
            mimeType: "image/jpeg",
            confidence: confDecimal,
            mode: modeVal,
            custom_labels: customLabelsVal,
            season_id: seasonId || "",
            latitude: latVal || undefined,
            longitude: lngVal || undefined,
            location_label: locLabelVal || "Live camera capture",
          }),
        });
      } else {
        const selectedFile = selectedFiles[0] || (input.files && input.files[0]);
        if (!selectedFile) return;

        // Send multipart FormData when file is <= 6MB so raw EXIF GPS bytes stay intact!
        if (selectedFile.size <= 6 * 1024 * 1024) {
          const fd = new FormData();
          fd.append("image", selectedFile);
          fd.append("confidence", String(confDecimal));
          fd.append("mode", modeVal);
          if (customLabelsVal) fd.append("custom_labels", customLabelsVal);
          if (seasonId) fd.append("season_id", seasonId);
          if (latVal) fd.append("latitude", latVal);
          if (lngVal) fd.append("longitude", lngVal);
          if (locLabelVal) fd.append("location_label", locLabelVal);

          response = await fetch("/api/detect", {
            method: "POST",
            credentials: "include",
            headers: { Accept: "application/json" },
            body: fd,
          });
        } else {
          const prepared = await compressImageToDataUrl(selectedFile);
          response = await fetch("/api/detect", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
              imageBase64: prepared.dataUrl,
              fileName: selectedFile.name || "field_photo.jpg",
              mimeType: prepared.mimeType,
              confidence: confDecimal,
              mode: modeVal,
              custom_labels: customLabelsVal,
              season_id: seasonId || "",
              latitude: latVal || undefined,
              longitude: lngVal || undefined,
              location_label: locLabelVal || undefined,
            }),
          });
        }
      }

      const result = await safeParseJson(response);
      if (!response.ok) {
        const err = new Error(result.error || "The image could not be analyzed.");
        if (response.status === 401) err.isAuthError = true;
        throw err;
      }

      const count = result.weed_count || 0;
      const cropCount = result.crop_count || 0;
      const identifiedWeeds = Array.isArray(result.identified_weeds) ? result.identified_weeds : [];
      const weedText = count ? `${count} ${count === 1 ? "weed" : "weeds"} identified` : "No weeds spotted";
      resultTitle.textContent = cropCount
        ? `${weedText} · ${cropCount} ${cropCount === 1 ? "crop" : "crops"}`
        : `${weedText}.`;

      resultContent.innerHTML = renderAnalysisReportHtml(result);
      mountInteractiveViewer(result);
      wireAdvisoryButton(identifiedWeeds, count);

      resultFooter.innerHTML = `<span>REPORT SAVED</span><div class="result-footer-links"><a href="${escapeHtml(
        result.result_url
      )}" target="_blank" rel="noopener">Open image ↗</a><a href="/api/export" download>CSV ↓</a>${
        result.report_url ? `<a href="${escapeHtml(result.report_url)}">Full report ↗</a>` : ""
      }</div>`;
      resultFooter.hidden = false;

      // Refresh dashboard analytics charts & map if we're on /dashboard
      if (window.FieldnoteAnalytics && typeof window.FieldnoteAnalytics.refresh === "function") {
        window.FieldnoteAnalytics.refresh();
      }

      if (window.FieldnoteSync && window.FieldnoteSync.syncDetectionToFirestore) {
        window.FieldnoteSync
          .syncDetectionToFirestore({
            imageName: (selectedFiles[0] && selectedFiles[0].name) || "field_scan.jpg",
            weedCount: count,
            cropCount,
            confidence: confDecimal,
            seasonId: seasonId || null,
          })
          .catch(() => {});
      }
    } catch (error) {
      resultTitle.textContent = "We couldn’t finish that scan.";
      let recoveryActions = "";
      if (error && error.isCookieCheck) {
        recoveryActions =
          '<div class="result-recovery-actions"><button type="button" class="button button-dark button-small" id="refresh-session-btn">Refresh preview session ↻</button><button type="button" class="button button-outline button-small" id="native-upload-fallback-btn">Use standard form upload ↗</button></div>';
      } else if (error && error.isAuthError) {
        recoveryActions = `<div class="result-recovery-actions"><a class="button button-dark button-small" href="/login?next=${encodeURIComponent(
          window.location.pathname
        )}">Sign in again ↗</a></div>`;
      } else if (error && error.isHtmlResponse) {
        recoveryActions =
          '<div class="result-recovery-actions"><button type="button" class="button button-dark button-small" id="refresh-session-btn">Refresh page ↻</button><button type="button" class="button button-outline button-small" id="native-upload-fallback-btn">Use standard form upload ↗</button></div>';
      }

      resultContent.innerHTML = `<div class="result-error"><span>✳</span><p>${escapeHtml(
        error instanceof Error ? error.message : "Analysis failed."
      )}</p>${recoveryActions}</div>`;
      resultFooter.innerHTML = '<span>READY TO TRY AGAIN</span><a href="/dashboard">View dashboard ↗</a>';
      resultFooter.hidden = false;

      const refreshBtn = document.querySelector("#refresh-session-btn");
      if (refreshBtn) refreshBtn.addEventListener("click", () => window.location.reload());
      const fallbackBtn = document.querySelector("#native-upload-fallback-btn");
      if (fallbackBtn) fallbackBtn.addEventListener("click", () => form.submit());
    } finally {
      analyzeButton.innerHTML = buttonText;
      updateAnalyzeButtonState();
    }
  });

  function escapeHtml(value) {
    const element = document.createElement("span");
    element.textContent = String(value ?? "");
    return element.innerHTML;
  }
})();
