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

  async function safeParseJson(response) {
    if (window.FieldnoteHttp && typeof window.FieldnoteHttp.parseJsonResponse === "function") {
      return window.FieldnoteHttp.parseJsonResponse(response);
    }
    const rawText = await response.text();
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("text/html") || /^\s*</.test(rawText)) {
      if (response.redirected && response.url && response.url.includes("/login")) {
        throw new Error("Your session expired. Please refresh and sign in again.");
      }
      throw new Error(
        `Server returned an unexpected page (HTTP ${response.status}). Please refresh or sign in again.`
      );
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
    if (file.type && allowedTypes.has(file.type.toLowerCase())) {
      return true;
    }
    if (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name || "")) {
      return true;
    }
    return false;
  }

  function selectFile(file) {
    if (!file) return;
    if (!isSupportedImage(file)) {
      resultTitle.textContent = "Unsupported image format.";
      resultContent.innerHTML =
        '<div class="result-error"><span>✳</span><p>Please choose a JPG, PNG, or WebP image.</p></div>';
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      resultTitle.textContent = "Image is too large.";
      resultContent.innerHTML =
        '<div class="result-error"><span>✳</span><p>Please choose an image smaller than 12 MB.</p></div>';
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

  const sampleButton = document.querySelector("#use-sample-photo");
  if (sampleButton) {
    sampleButton.addEventListener("click", async () => {
      sampleButton.disabled = true;
      try {
        const res = await fetch("/static/notebook-weed-example.jpg");
        if (!res.ok) throw new Error("Could not load sample photo.");
        const blob = await res.blob();
        const file = new File([blob], "sample-field-photo.jpg", { type: "image/jpeg" });
        selectFile(file);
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

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!input.files[0]) return;
    const buttonText = analyzeButton.innerHTML;
    analyzeButton.disabled = true;
    analyzeButton.innerHTML = '<span class="spinner"></span> Identifying weeds…';
    resultTitle.textContent = "Working on your photo…";
    resultContent.innerHTML =
      '<div class="result-loading"><span class="spinner spinner-dark"></span><p>Detecting weed species and annotating your field photo.</p></div>';
    resultFooter.hidden = true;

    const body = new FormData();
    body.append("image", input.files[0]);
    body.append("confidence", (Number(confidence.value) / 100).toString());
    const seasonSelector = document.querySelector("#season_id");
    const seasonId = seasonSelector ? seasonSelector.value : "";
    if (seasonId) body.append("season_id", seasonId);

    try {
      const response = await fetch("/api/recognize", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body,
      });
      const result = await safeParseJson(response);
      if (!response.ok) throw new Error(result.error || "The image could not be analyzed.");

      const count = result.weed_count || 0;
      const cropCount = result.crop_count || 0;
      const identifiedWeeds = Array.isArray(result.identified_weeds) ? result.identified_weeds : [];
      const detectionsList = Array.isArray(result.detections) ? result.detections : [];
      const weedText = count ? `${count} ${count === 1 ? "weed" : "weeds"} identified` : "No weeds spotted";
      resultTitle.textContent = cropCount
        ? `${weedText} · ${cropCount} ${cropCount === 1 ? "crop" : "crops"}`
        : `${weedText}.`;

      const summaryHtml =
        result.field_summary || identifiedWeeds.length
          ? `<div class="detection-summary">
              ${
                identifiedWeeds.length
                  ? `<div class="detection-species-line"><strong>Identified weeds:</strong> ${escapeHtml(
                      identifiedWeeds.join(" · ")
                    )}</div>`
                  : ""
              }
              ${result.field_summary ? `<p>${escapeHtml(result.field_summary)}</p>` : ""}
            </div>`
          : "";

      const identityCardsHtml = detectionsList.length
        ? `<div class="detection-identity-list">${detectionsList
            .map((item, index) => {
              const isWeed = item.class_name === "Weed";
              const num = String(index + 1).padStart(2, "0");
              const identity = item.identity || item.class_name;
              const categoryLabel = item.category ? item.category.toUpperCase() : item.class_name.toUpperCase();
              const features = item.identifying_features || "";
              const tip = item.management_tip || "";
              return `<article class="det-identity-card ${isWeed ? "det-weed" : "det-crop"}">
                <div class="det-identity-head">
                  <span class="det-num">${num}</span>
                  <strong>${escapeHtml(identity)}</strong>
                  <span class="det-meta-badge">${escapeHtml(item.class_name)} · ${escapeHtml(categoryLabel)} · ${Math.round(
                    item.confidence * 100
                  )}%</span>
                </div>
                ${features ? `<p class="det-identity-feature">${escapeHtml(features)}</p>` : ""}
                ${tip ? `<p class="det-identity-tip"><b>Control note:</b> ${escapeHtml(tip)}</p>` : ""}
              </article>`;
            })
            .join("")}</div>`
        : '<div class="detection-list"><span>No detections at this sensitivity.</span></div>';

      resultContent.innerHTML = `<img class="analyzed-image" src="${result.annotated_image}" alt="Resultant annotated image with identified weed species">${summaryHtml}${identityCardsHtml}<div class="recognize-advisory-wrap"><button type="button" class="button button-outline button-small" id="fetch-weed-advisory">Get live weed control guide ↗</button><div class="advisory-result" id="recognize-advisory-result" hidden></div></div>`;

      resultFooter.innerHTML = `<span><i class="live-dot"></i> SAVED TO YOUR JOURNAL</span><div class="result-footer-links"><a href="${result.annotated_image}" download="fieldnote-weed-result.jpg">Download image ↓</a><a href="${result.result_url}" target="_blank" rel="noopener">Open image ↗</a></div>`;
      resultFooter.hidden = false;

      if (window.FieldnoteSync && window.FieldnoteSync.syncDetectionToFirestore) {
        window.FieldnoteSync
          .syncDetectionToFirestore({
            imageName: input.files[0]?.name || "field_scan.jpg",
            weedCount: count,
            cropCount,
            confidence: Number(confidence.value) / 100,
            seasonId: seasonId || null,
          })
          .catch(() => {});
      }

      const advisoryBtn = document.querySelector("#fetch-weed-advisory");
      const advisoryResult = document.querySelector("#recognize-advisory-result");
      if (advisoryBtn && advisoryResult) {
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
              : count > 0
                ? `Integrated weed management and safe mechanical/organic/herbicide control for ${count} detected field weeds in Indian crops`
                : "Preventive weed management best practices for healthy Indian crop rows";

            const res = await fetch("/api/search-advisory", {
              method: "POST",
              credentials: "same-origin",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                "X-Requested-With": "XMLHttpRequest",
              },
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
    } catch (error) {
      resultTitle.textContent = "We couldn’t finish that look.";
      resultContent.innerHTML = `<div class="result-error"><span>✳</span><p>${escapeHtml(error.message)}</p></div>`;
      resultFooter.innerHTML =
        '<span><i class="live-dot"></i> READY TO TRY AGAIN</span><a href="/dashboard">View journal ↗</a>';
      resultFooter.hidden = false;
    } finally {
      analyzeButton.disabled = false;
      analyzeButton.innerHTML = buttonText;
    }
  });

  function escapeHtml(value) {
    const element = document.createElement("span");
    element.textContent = String(value ?? "");
    return element.innerHTML;
  }
})();
