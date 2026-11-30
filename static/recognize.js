(() => {
  const form = document.querySelector("#recognition-form");
  if (!form) return;
  const input = document.querySelector("#image-input");
  const dropzone = document.querySelector("#dropzone");
  const previewWrap = document.querySelector("#preview-wrap");
  const preview = document.querySelector("#image-preview");
  const previewName = document.querySelector("#preview-name");
  const analyzeButton = document.querySelector("#analyze-button");
  const dropTitle = document.querySelector("#drop-title");
  const dropSubtitle = document.querySelector("#drop-subtitle");
  const resultTitle = document.querySelector("#result-title");
  const resultContent = document.querySelector("#result-content");
  const resultFooter = document.querySelector("#result-footer");
  const confidence = document.querySelector("#confidence");
  const confidenceValue = document.querySelector("#confidence-value");
  let objectUrl;

  function selectFile(file) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      resultTitle.textContent = "Unsupported image format.";
      resultContent.innerHTML = '<div class="result-error"><span>✳</span><p>Please choose a JPG, PNG, or WebP image.</p></div>';
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      resultTitle.textContent = "Image is too large.";
      resultContent.innerHTML = '<div class="result-error"><span>✳</span><p>Please choose an image smaller than 12 MB.</p></div>';
      return;
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    preview.src = objectUrl;
    preview.alt = `Preview of ${file.name}`;
    previewName.textContent = file.name;
    previewWrap.hidden = false;
    dropzone.classList.add("has-image");
    dropTitle.textContent = "Photo ready to analyze";
    dropSubtitle.textContent = "Choose a different image";
    analyzeButton.disabled = false;
    input.files = fileList(file);
  }

  function fileList(file) {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    return transfer.files;
  }

  input.addEventListener("change", () => selectFile(input.files[0]));
  confidence.addEventListener("input", () => {
    confidenceValue.textContent = confidence.value;
  });
  document.querySelector("#remove-image").addEventListener("click", () => {
    input.value = "";
    previewWrap.hidden = true;
    dropzone.classList.remove("has-image");
    dropTitle.textContent = "Drop a field photo here";
    dropSubtitle.innerHTML = "or <u>browse your files</u>";
    analyzeButton.disabled = true;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  });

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
  dropzone.addEventListener("drop", (event) => selectFile(event.dataTransfer.files[0]));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!input.files[0]) return;
    const buttonText = analyzeButton.innerHTML;
    analyzeButton.disabled = true;
    analyzeButton.innerHTML = '<span class="spinner"></span> Taking a closer look…';
    resultTitle.textContent = "Working on your photo…";
    resultContent.innerHTML = '<div class="result-loading"><span class="spinner spinner-dark"></span><p>Scanning the details in your image.</p></div>';
    resultFooter.hidden = true;
    const body = new FormData();
    body.append("image", input.files[0]);
    body.append("confidence", (Number(confidence.value) / 100).toString());
    const seasonSelector = document.querySelector("#season_id");
    const seasonId = seasonSelector ? seasonSelector.value : "";
    if (seasonId) body.append("season_id", seasonId);
    try {
      const response = await fetch("/api/recognize", { method: "POST", body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The image could not be analyzed.");
      const count = result.weed_count;
      resultTitle.textContent = count ? `${count} ${count === 1 ? "weed" : "weeds"} to review.` : "No weeds spotted.";
      resultContent.innerHTML = `<img class="analyzed-image" src="${result.annotated_image}" alt="Analyzed image with weed detections highlighted"><div class="detection-list">${result.detections.length ? result.detections.map((item, index) => `<span><i>${String(index + 1).padStart(2, "0")}</i> ${item.class_name} <b>${Math.round(item.confidence * 100)}%</b></span>`).join("") : "<span>No detections at this sensitivity.</span>"}</div>`;
      resultFooter.innerHTML = `<span><i class="live-dot"></i> SAVED TO YOUR JOURNAL</span><a href="${result.result_url}" target="_blank" rel="noopener">Open image ↗</a>`;
      resultFooter.hidden = false;
    } catch (error) {
      resultTitle.textContent = "We couldn’t finish that look.";
      resultContent.innerHTML = `<div class="result-error"><span>✳</span><p>${escapeHtml(error.message)}</p></div>`;
      resultFooter.innerHTML = '<span><i class="live-dot"></i> READY TO TRY AGAIN</span><a href="/dashboard">View journal ↗</a>';
      resultFooter.hidden = false;
    } finally {
      analyzeButton.disabled = false;
      analyzeButton.innerHTML = buttonText;
    }
  });

  function escapeHtml(value) {
    const element = document.createElement("span");
    element.textContent = value;
    return element.innerHTML;
  }
})();
