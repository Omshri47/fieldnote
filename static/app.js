(() => {
  async function parseJsonResponse(response) {
    const rawText = await response.text();
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const looksHtml =
      contentType.includes("text/html") ||
      /^\s*</.test(rawText);

    if (looksHtml) {
      const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";
      const isCookieCheck =
        (response.url && response.url.includes("__cookie_check")) ||
        /cookie check/i.test(pageTitle) ||
        rawText.includes("__SECURE-aistudio_auth_flow_may_set_cookies");

      if (isCookieCheck) {
        const err = new Error(
          "Your preview browser session needs a quick cookie refresh before analyzing images. Refresh the page and try again."
        );
        err.isCookieCheck = true;
        err.redirectUrl = response.url || "";
        throw err;
      }

      if (response.redirected && response.url && response.url.includes("/login")) {
        const err = new Error("Your session expired. Please sign in again.");
        err.isAuthError = true;
        throw err;
      }

      const detail = pageTitle ? ` (${pageTitle})` : "";
      const err = new Error(
        `Unexpected HTML response${detail} (HTTP ${response.status}). Please refresh or sign in again.`
      );
      err.isHtmlResponse = true;
      throw err;
    }

    if (!rawText) {
      if (!response.ok) {
        throw new Error(`Request failed (HTTP ${response.status}).`);
      }
      return {};
    }

    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(
        `Could not read server response (HTTP ${response.status}). Please try again.`
      );
    }
  }

  window.FieldnoteHttp = { parseJsonResponse };

  // Language selector auto-submit
  const langSelects = document.querySelectorAll("[data-lang-select]");
  langSelects.forEach((sel) => {
    sel.addEventListener("change", () => {
      const form = sel.closest("form");
      if (form) form.submit();
    });
  });

  // Light / Dark theme toggle (Dark Obsidian-Forest default, clean light mode switch)
  const themeBtn = document.querySelector("#theme-toggle-btn");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const currentlyDark = document.documentElement.classList.contains("dark");
      const nextDark = !currentlyDark;
      document.documentElement.classList.toggle("dark", nextDark);
      document.documentElement.classList.toggle("light", !nextDark);
      try {
        localStorage.setItem("fieldnote_theme", nextDark ? "dark" : "light");
      } catch {
        // Ignore storage restrictions
      }
      if (window.FieldnoteAnalytics && typeof window.FieldnoteAnalytics.updateTheme === "function") {
        window.FieldnoteAnalytics.updateTheme();
      }
    });
  }

  // Floating Header Scroll Polish on Landing Page
  const floatingHeader = document.querySelector(".site-header-floating");
  if (floatingHeader) {
    const syncHeaderScroll = () => {
      floatingHeader.classList.toggle("is-scrolled", window.scrollY > 28);
    };
    syncHeaderScroll();
    window.addEventListener("scroll", syncHeaderScroll, { passive: true });
  }

  // Landing Page: Interactive Field Health & Monitoring Pillar Switcher
  const pillarTabs = document.querySelectorAll(".lp-pillar-tab");
  if (pillarTabs.length > 0) {
    const pillarImg = document.querySelector("#lp-pillar-img");
    const pillarKicker = document.querySelector("#lp-pillar-kicker");
    const pillarTitle = document.querySelector("#lp-pillar-title");
    const pillarDesc = document.querySelector("#lp-pillar-desc");

    pillarTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        pillarTabs.forEach((btn) => {
          const active = btn === tab;
          btn.classList.toggle("is-active", active);
          btn.setAttribute("aria-selected", active ? "true" : "false");
        });
        const imgSrc = tab.getAttribute("data-pillar-img");
        const kicker = tab.getAttribute("data-pillar-kicker");
        const title = tab.getAttribute("data-pillar-title");
        const desc = tab.getAttribute("data-pillar-desc");
        if (pillarImg && imgSrc) pillarImg.src = imgSrc;
        if (pillarKicker && kicker) pillarKicker.textContent = kicker;
        if (pillarTitle && title) pillarTitle.textContent = title;
        if (pillarDesc && desc) pillarDesc.textContent = desc;
      });
    });
  }

  // Landing Page: Interactive 4-Slide Innovation Spotlight Carousel
  const techThumbs = Array.from(document.querySelectorAll(".lp-tech-thumb"));
  if (techThumbs.length > 0) {
    const techBg = document.querySelector("#lp-tech-bg");
    const techCardImg = document.querySelector("#lp-tech-card-img");
    const techCardTitle = document.querySelector("#lp-tech-card-title");
    const techCardDesc = document.querySelector("#lp-tech-card-desc");
    const techCounter = document.querySelector("#lp-tech-counter");
    const prevBtn = document.querySelector("#lp-tech-prev");
    const nextBtn = document.querySelector("#lp-tech-next");
    let currentTechIdx = 0;

    const activateTechSlide = (index) => {
      currentTechIdx = ((index % techThumbs.length) + techThumbs.length) % techThumbs.length;
      const activeBtn = techThumbs[currentTechIdx];
      techThumbs.forEach((btn, idx) => {
        btn.classList.toggle("is-active", idx === currentTechIdx);
      });
      const title = activeBtn.getAttribute("data-title") || "";
      const desc = activeBtn.getAttribute("data-desc") || "";
      const img = activeBtn.getAttribute("data-img") || "";
      if (techBg && img) techBg.src = img;
      if (techCardImg && img) {
        techCardImg.src = img;
        techCardImg.alt = title;
      }
      if (techCardTitle) techCardTitle.textContent = title;
      if (techCardDesc) techCardDesc.textContent = desc;
      if (techCounter) techCounter.textContent = `${currentTechIdx + 1}/${techThumbs.length}`;
    };

    techThumbs.forEach((btn, idx) => {
      btn.addEventListener("click", () => activateTechSlide(idx));
    });
    if (prevBtn) prevBtn.addEventListener("click", () => activateTechSlide(currentTechIdx - 1));
    if (nextBtn) nextBtn.addEventListener("click", () => activateTechSlide(currentTechIdx + 1));
  }

  // Landing Page: Pre-Footer Newsletter Validation & Feedback
  const newsletterForm = document.querySelector("#lp-newsletter-form");
  if (newsletterForm) {
    const emailInput = document.querySelector("#lp-newsletter-email");
    const statusEl = document.querySelector("#lp-newsletter-status");
    newsletterForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = emailInput ? emailInput.value.trim() : "";
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        if (statusEl) statusEl.textContent = "Please enter a valid email address.";
        if (emailInput) emailInput.focus();
        return;
      }
      if (statusEl) {
        statusEl.textContent = `Subscribed ${email} — seasonal weed advisories and product updates enabled.`;
      }
      if (emailInput) emailInput.value = "";
    });
  }

  // Google Search Grounding Agronomic Assistant (Dashboard)
  const searchForm = document.querySelector("#search-advisory-form");
  if (searchForm) {
    const queryInput = document.querySelector("#advisory-query");
    const submitBtn = document.querySelector("#advisory-submit");
    const answerBox = document.querySelector("#advisory-result");
    const presetButtons = document.querySelectorAll("[data-search-preset]");

    presetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = btn.getAttribute("data-search-preset") || "";
        if (queryInput && q) {
          queryInput.value = q;
          searchForm.requestSubmit();
        }
      });
    });

    searchForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const queryText = queryInput ? queryInput.value.trim() : "";
      if (!queryText) return;

      const prevBtnHtml = submitBtn ? submitBtn.innerHTML : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="spinner"></span> Searching…';
      }
      if (answerBox) {
        answerBox.hidden = false;
        answerBox.innerHTML =
          '<div class="advisory-loading"><span class="spinner spinner-dark"></span><span>Searching live agricultural sources…</span></div>';
      }

      try {
        const res = await fetch("/api/search-advisory", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ query: queryText }),
        });
        const data = await parseJsonResponse(res);
        if (!res.ok) {
          throw new Error(data.error || "Could not fetch live search results.");
        }
        renderAdvisoryResult(answerBox, data);
      } catch (err) {
        if (answerBox) {
          answerBox.innerHTML = `<div class="advisory-error">${escapeHtml(
            err instanceof Error ? err.message : "Search failed."
          )}</div>`;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = prevBtnHtml;
        }
      }
    });
  }

  // Visual Studio (Create & Edit Images with gemini-nano-banana-2.1)
  const studioForm = document.querySelector("#studio-form");
  if (studioForm) {
    const modeTabs = document.querySelectorAll("[data-studio-mode]");
    const modeInput = document.querySelector("#studio-mode");
    const uploadWrap = document.querySelector("#studio-upload-wrap");
    const fileInput = document.querySelector("#studio-image-input");
    const filePreviewWrap = document.querySelector("#studio-upload-preview-wrap");
    const filePreviewImg = document.querySelector("#studio-upload-preview");
    const promptInput = document.querySelector("#studio-prompt");
    const promptLabel = document.querySelector("#studio-prompt-label");
    const aspectSelect = document.querySelector("#studio-aspect");
    const sizeSelect = document.querySelector("#studio-size");
    const groundingCheckbox = document.querySelector("#studio-grounding");
    const submitBtn = document.querySelector("#studio-submit");
    const outputCard = document.querySelector("#studio-output-content");
    const outputFooter = document.querySelector("#studio-output-footer");
    const historyGrid = document.querySelector("#studio-history-grid");
    const presetButtons = document.querySelectorAll("[data-studio-preset]");
    const existingObservationBtns = document.querySelectorAll("[data-use-observation-url]");

    let activeSourceUrl = "";
    let studioPreviewObjectUrl = null;

    function setMode(mode) {
      if (modeInput) modeInput.value = mode;
      modeTabs.forEach((tab) => {
        const isActive = tab.getAttribute("data-studio-mode") === mode;
        tab.classList.toggle("is-active", isActive);
        tab.setAttribute("aria-pressed", isActive ? "true" : "false");
      });
      if (uploadWrap) {
        uploadWrap.hidden = mode !== "edit";
      }
      if (promptLabel) {
        promptLabel.textContent =
          mode === "edit"
            ? promptLabel.getAttribute("data-edit-label") || "Describe how to edit your photo"
            : promptLabel.getAttribute("data-create-label") || "Describe the image to create";
      }
      if (promptInput) {
        promptInput.placeholder =
          mode === "edit"
            ? promptInput.getAttribute("data-edit-placeholder") || ""
            : promptInput.getAttribute("data-create-placeholder") || "";
      }
      if (submitBtn) {
        const span = submitBtn.querySelector("[data-btn-label]");
        if (span) {
          span.textContent =
            mode === "edit"
              ? submitBtn.getAttribute("data-edit-label") || "Apply visual edit"
              : submitBtn.getAttribute("data-create-label") || "Generate image";
        }
      }
    }

    modeTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        setMode(tab.getAttribute("data-studio-mode") || "create");
      });
    });

    presetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (promptInput) {
          promptInput.value = btn.getAttribute("data-studio-preset") || "";
          promptInput.focus();
        }
      });
    });

    if (fileInput) {
      fileInput.addEventListener("change", () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        activeSourceUrl = "";
        if (studioPreviewObjectUrl) URL.revokeObjectURL(studioPreviewObjectUrl);
        studioPreviewObjectUrl = URL.createObjectURL(file);
        if (filePreviewImg) filePreviewImg.src = studioPreviewObjectUrl;
        if (filePreviewWrap) filePreviewWrap.hidden = false;
      });
    }

    existingObservationBtns.forEach((btn) => {
      btn.addEventListener("click", async () => {
        const url = btn.getAttribute("data-use-observation-url");
        if (!url) return;
        setMode("edit");
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const blob = await res.blob();
          const file = new File([blob], "field-photo.jpg", { type: blob.type || "image/jpeg" });
          const transfer = new DataTransfer();
          transfer.items.add(file);
          if (fileInput) {
            fileInput.files = transfer.files;
          }
          if (studioPreviewObjectUrl) URL.revokeObjectURL(studioPreviewObjectUrl);
          studioPreviewObjectUrl = URL.createObjectURL(file);
          if (filePreviewImg) filePreviewImg.src = studioPreviewObjectUrl;
          if (filePreviewWrap) filePreviewWrap.hidden = false;
          activeSourceUrl = url;
        } catch {
          // Ignore fetch errors
        }
      });
    });

    studioForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const mode = modeInput ? modeInput.value : "create";
      const prompt = promptInput ? promptInput.value.trim() : "";
      if (!prompt) return;

      if (mode === "edit" && (!fileInput || !fileInput.files || !fileInput.files[0]) && !activeSourceUrl) {
        if (outputCard) {
          outputCard.innerHTML =
            '<div class="result-error"><span>✳</span><p>Please upload a photo or select a recent field photo to edit.</p></div>';
        }
        return;
      }

      const prevHtml = submitBtn ? submitBtn.innerHTML : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="spinner"></span> Rendering visual…';
      }
      if (outputCard) {
        outputCard.innerHTML =
          '<div class="result-loading"><span class="spinner spinner-dark"></span><p>Creating your visual with gemini-nano-banana-2.1…</p></div>';
      }
      if (outputFooter) outputFooter.hidden = true;

      const body = new FormData();
      body.append("mode", mode);
      body.append("prompt", prompt);
      body.append("aspectRatio", aspectSelect ? aspectSelect.value : "1:1");
      body.append("imageSize", sizeSelect ? sizeSelect.value : "1K");
      body.append("useSearch", groundingCheckbox && groundingCheckbox.checked ? "true" : "false");
      if (mode === "edit" && fileInput && fileInput.files && fileInput.files[0]) {
        body.append("image", fileInput.files[0]);
      }

      try {
        const res = await fetch("/api/studio/image", {
          method: "POST",
          credentials: "include",
          headers: {
            Accept: "application/json",
          },
          body,
        });
        const data = await parseJsonResponse(res);
        if (!res.ok) {
          throw new Error(data.error || "Could not generate image.");
        }

        if (outputCard) {
          outputCard.innerHTML = `<img class="analyzed-image studio-rendered-img" src="${escapeHtml(
            data.imageDataUrl
          )}" alt="Generated field visual">${
            data.caption ? `<p class="studio-caption">${escapeHtml(data.caption)}</p>` : ""
          }`;
        }
        if (outputFooter) {
          outputFooter.innerHTML = `<span>MODEL: ${escapeHtml(data.model || "gemini-nano-banana-2.1")}</span><a href="${escapeHtml(
            data.imageUrl
          )}" download="fieldnote-visual.png">Download image ↗</a>`;
          outputFooter.hidden = false;
        }

        if (historyGrid) {
          const emptyMsg = historyGrid.querySelector(".studio-history-empty");
          if (emptyMsg) emptyMsg.remove();
          const card = document.createElement("a");
          card.className = "history-card";
          card.href = data.imageUrl;
          card.target = "_blank";
          card.rel = "noopener";
          card.innerHTML = `<img src="${escapeHtml(data.imageUrl)}" alt="Studio visual"><div class="history-card-info"><div><strong>${escapeHtml(
            data.mode === "edit" ? "Edited photo" : "Created visual"
          )}</strong><span>${escapeHtml(prompt.slice(0, 32))}</span></div><time>${escapeHtml(
            data.aspectRatio
          )}</time></div>`;
          historyGrid.prepend(card);
        }

        if (window.FieldnoteSync && window.FieldnoteSync.syncStudioCreationToFirestore) {
          window.FieldnoteSync
            .syncStudioCreationToFirestore({
              mode,
              prompt,
              aspectRatio: aspectSelect ? aspectSelect.value : "1:1",
              imageSize: sizeSelect ? sizeSelect.value : "1K",
              model: data.model || "gemini-nano-banana-2.1",
            })
            .catch(() => {});
        }
      } catch (err) {
        if (outputCard) {
          outputCard.innerHTML = `<div class="result-error"><span>✳</span><p>${escapeHtml(
            err instanceof Error ? err.message : "Visual generation failed."
          )}</p></div>`;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = prevHtml;
        }
      }
    });
  }

  // Profile form Firestore sync helper
  const profileForm = document.querySelector("#profile-form");
  if (profileForm) {
    profileForm.addEventListener("submit", () => {
      if (window.FieldnoteSync && window.FieldnoteSync.syncUserProfileToFirestore) {
        const fd = new FormData(profileForm);
        window.FieldnoteSync
          .syncUserProfileToFirestore({
            name: String(fd.get("name") || ""),
            farmName: String(fd.get("farm_name") || ""),
            state: String(fd.get("state") || ""),
            district: String(fd.get("district") || ""),
            soilType: String(fd.get("soil_type") || ""),
            preferredLang: String(fd.get("preferred_lang") || "en"),
            preferredUnit: String(fd.get("preferred_unit") || "acres"),
          })
          .catch(() => {});
      }
    });
  }

  function renderAdvisoryResult(container, data) {
    if (!container) return;
    const paragraphs = String(data.answer || "")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${formatInlineMarkdown(p)}</p>`)
      .join("");

    const sourcesHtml =
      Array.isArray(data.sources) && data.sources.length > 0
        ? `<div class="advisory-sources"><div class="eyebrow">VERIFIED SOURCES</div><ul>${data.sources
            .map(
              (s) =>
                `<li><a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                  s.title || s.uri
                )} ↗</a></li>`
            )
            .join("")}</ul></div>`
        : "";

    container.innerHTML = `<div class="advisory-answer">${paragraphs}</div>${sourcesHtml}`;
  }

  function formatInlineMarkdown(text) {
    const escaped = escapeHtml(text);
    return escaped
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\n/g, "<br>");
  }

  function escapeHtml(value) {
    const el = document.createElement("span");
    el.textContent = String(value ?? "");
    return el.innerHTML;
  }

  window.FieldnoteAdvisory = { renderAdvisoryResult, escapeHtml };
})();
