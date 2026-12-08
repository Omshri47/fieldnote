(() => {
  const trendCanvas = document.querySelector("#weed-trend-chart");
  const speciesCanvas = document.querySelector("#weed-species-chart");
  const mapContainer = document.querySelector("#field-hotspot-map");
  if (!trendCanvas && !speciesCanvas && !mapContainer) return;

  const pinSelect = document.querySelector("#map-pin-scan-select");
  const pinLabelInput = document.querySelector("#map-pin-label-input");
  const pinToggleBtn = document.querySelector("#map-pin-drop-btn");
  const mapStatusEl = document.querySelector("#map-pin-status");

  let trendChart = null;
  let speciesChart = null;
  let leafletMap = null;
  let markersLayer = null;
  let latestPayload = null;
  let pinDropMode = false;

  function isDarkTheme() {
    return document.documentElement.classList.contains("dark");
  }

  function escapeHtml(value) {
    const el = document.createElement("span");
    el.textContent = String(value ?? "");
    return el.innerHTML;
  }

  function severityColor(level) {
    const norm = String(level || "Low").toLowerCase();
    if (norm === "severe") return "#b91c1c";
    if (norm === "high") return "#dc2626";
    if (norm === "moderate") return "#d97706";
    return "#16a34a";
  }

  function updateSummaryKpis(summary) {
    if (!summary) return;
    const weedsEl = document.querySelector("#analytics-kpi-weeds");
    const ratioEl = document.querySelector("#analytics-kpi-ratio");
    const sevEl = document.querySelector("#analytics-kpi-severity");
    const scansEl = document.querySelector("#analytics-kpi-scans");
    if (weedsEl) weedsEl.textContent = String(summary.total_weeds ?? 0);
    if (ratioEl) ratioEl.textContent = `${summary.weed_to_crop_ratio ?? 0}:1`;
    if (scansEl) scansEl.textContent = String(summary.total_scans ?? 0);
    if (sevEl) {
      const sev = summary.infestation_severity || "Low";
      sevEl.textContent = sev;
      sevEl.className = `stat-severity-badge report-severity-${sev.toLowerCase()}`;
    }
  }

  function renderCharts(data) {
    if (typeof window.Chart === "undefined" || !data) return;

    const dark = isDarkTheme();
    const tickColor = dark ? "#8c9c8f" : "#5c685e";
    const gridColor = dark ? "rgba(140, 212, 94, 0.10)" : "rgba(18, 26, 19, 0.08)";
    const legendColor = dark ? "#f3f6f1" : "#121a13";

    const history = Array.isArray(data.history) ? data.history : [];
    const labels = history.map((h) => {
      const dt = (h.created_at || "").slice(5, 10);
      return `${dt} · ${h.report_code}`;
    });
    const weedSeries = history.map((h) => h.weed_count);
    const cropSeries = history.map((h) => h.crop_count);
    const ratioSeries = history.map((h) => h.weed_to_crop_ratio);

    if (trendCanvas) {
      if (trendChart) trendChart.destroy();
      trendChart = new window.Chart(trendCanvas.getContext("2d"), {
        type: "bar",
        data: {
          labels: labels.length ? labels : ["No scans yet"],
          datasets: [
            {
              label: "Weeds",
              data: weedSeries.length ? weedSeries : [0],
              backgroundColor: "rgba(220, 38, 38, 0.78)",
              borderColor: "#dc2626",
              borderWidth: 1,
              borderRadius: 3,
              yAxisID: "y",
            },
            {
              label: "Crops",
              data: cropSeries.length ? cropSeries : [0],
              backgroundColor: "rgba(22, 163, 74, 0.72)",
              borderColor: "#16a34a",
              borderWidth: 1,
              borderRadius: 3,
              yAxisID: "y",
            },
            {
              label: "Weed:Crop Ratio",
              type: "line",
              data: ratioSeries.length ? ratioSeries : [0],
              borderColor: "#d97706",
              backgroundColor: "rgba(217, 119, 6, 0.16)",
              borderWidth: 2,
              tension: 0.3,
              pointRadius: 4,
              yAxisID: "y1",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { labels: { color: legendColor, font: { size: 11, weight: "600" } } },
          },
          scales: {
            x: { ticks: { color: tickColor, font: { size: 10 } }, grid: { display: false } },
            y: {
              beginAtZero: true,
              position: "left",
              title: { display: true, text: "Count", color: tickColor, font: { size: 10 } },
              ticks: { color: tickColor, precision: 0 },
              grid: { color: gridColor },
            },
            y1: {
              beginAtZero: true,
              position: "right",
              title: { display: true, text: "Ratio (:1)", color: tickColor, font: { size: 10 } },
              ticks: { color: tickColor },
              grid: { drawOnChartArea: false },
            },
          },
        },
      });
    }

    if (speciesCanvas) {
      if (speciesChart) speciesChart.destroy();
      const species = Array.isArray(data.species_distribution) ? data.species_distribution : [];
      const spLabels = species.length
        ? species.map((s) => (s.label.length > 26 ? `${s.label.slice(0, 25)}…` : s.label))
        : ["No weeds logged"];
      const spCounts = species.length ? species.map((s) => s.count) : [0];

      speciesChart = new window.Chart(speciesCanvas.getContext("2d"), {
        type: "bar",
        data: {
          labels: spLabels,
          datasets: [
            {
              label: "Detections",
              data: spCounts,
              backgroundColor: [
                "#dc2626",
                "#ea580c",
                "#d97706",
                "#65a30d",
                "#0d9488",
                "#2563eb",
              ],
              borderRadius: 4,
            },
          ],
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
          },
          scales: {
            x: {
              beginAtZero: true,
              ticks: { color: tickColor, precision: 0 },
              grid: { color: gridColor },
            },
            y: {
              ticks: { color: tickColor, font: { size: 11 } },
              grid: { display: false },
            },
          },
        },
      });
    }
  }

  function populatePinSelector(history) {
    if (!pinSelect) return;
    const prevVal = pinSelect.value;
    pinSelect.innerHTML = "";
    if (!history.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Run a weed scan first";
      pinSelect.appendChild(opt);
      return;
    }
    const sorted = [...history].reverse();
    sorted.forEach((h) => {
      const opt = document.createElement("option");
      opt.value = String(h.id);
      const gpsTag = h.location ? " [GPS]" : " [No GPS]";
      opt.textContent = `${h.report_code} · ${h.image_name.slice(0, 20)} (${h.weed_count}W)${gpsTag}`;
      pinSelect.appendChild(opt);
    });
    if (prevVal && sorted.some((h) => String(h.id) === prevVal)) {
      pinSelect.value = prevVal;
    }
  }

  function initOrUpdateMap(data) {
    if (!mapContainer || typeof window.L === "undefined" || !data) return;

    const history = Array.isArray(data.history) ? data.history : [];
    populatePinSelector(history);

    if (!leafletMap) {
      leafletMap = window.L.map(mapContainer, { scrollWheelZoom: false }).setView([19.9975, 73.7898], 15);
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(leafletMap);
      markersLayer = window.L.layerGroup().addTo(leafletMap);

      leafletMap.on("click", async (e) => {
        if (!pinDropMode) return;
        const selectedScanId = pinSelect ? pinSelect.value : "";
        if (!selectedScanId) {
          if (mapStatusEl) mapStatusEl.textContent = "Select a scan first to drop its pin.";
          return;
        }
        const lat = Number(e.latlng.lat.toFixed(6));
        const lng = Number(e.latlng.lng.toFixed(6));
        const label = pinLabelInput ? pinLabelInput.value.trim() : "";

        if (mapStatusEl) mapStatusEl.textContent = `Saving pin at ${lat}, ${lng}…`;
        try {
          const res = await fetch(`/api/detections/${encodeURIComponent(selectedScanId)}/location`, {
            method: "PATCH",
            credentials: "include",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ latitude: lat, longitude: lng, label }),
          });
          const out = await res.json();
          if (!res.ok) throw new Error(out.error || "Failed to save GPS pin.");
          pinDropMode = false;
          if (pinToggleBtn) {
            pinToggleBtn.classList.remove("is-active");
            pinToggleBtn.textContent = "Drop Pin on Map";
          }
          mapContainer.classList.remove("is-pin-drop");
          if (mapStatusEl) mapStatusEl.textContent = `Pinned scan #${selectedScanId} at ${lat}, ${lng}.`;
          await loadAnalytics();
        } catch (err) {
          if (mapStatusEl) {
            mapStatusEl.textContent = err instanceof Error ? err.message : "Could not save pin.";
          }
        }
      });
    }

    markersLayer.clearLayers();
    const geotagged = history.filter(
      (h) => h.location && Number.isFinite(h.location.latitude) && Number.isFinite(h.location.longitude)
    );

    const bounds = [];
    geotagged.forEach((h) => {
      const { latitude, longitude, source, label } = h.location;
      const color = severityColor(h.infestation_level);
      const radius = Math.min(20, Math.max(8, 7 + h.weed_count * 1.1));
      const marker = window.L.circleMarker([latitude, longitude], {
        radius,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.42,
      });

      const speciesText =
        Array.isArray(h.identified_weeds) && h.identified_weeds.length
          ? h.identified_weeds.slice(0, 2).join(", ")
          : "Field scan";

      const popupHtml = `
        <div class="map-popup-card">
          <strong>${escapeHtml(label || h.image_name)}</strong>
          <div class="map-popup-meta">${escapeHtml(h.report_code)} · ${escapeHtml(h.infestation_level)} (${escapeHtml(
        String(source || "gps").toUpperCase()
      )})</div>
          <div class="map-popup-stats">Weeds: <b>${h.weed_count}</b> · Crops: <b>${h.crop_count}</b> · Ratio: <b>${
        h.weed_to_crop_ratio
      }:1</b></div>
          <div class="map-popup-species">${escapeHtml(speciesText)}</div>
          <a href="${escapeHtml(h.report_url)}">Open full report ↗</a>
        </div>
      `;
      marker.bindPopup(popupHtml);
      marker.addTo(markersLayer);
      bounds.push([latitude, longitude]);
    });

    if (bounds.length === 1) {
      leafletMap.setView(bounds[0], 16);
    } else if (bounds.length > 1) {
      leafletMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
    }
  }

  if (pinToggleBtn) {
    pinToggleBtn.addEventListener("click", () => {
      pinDropMode = !pinDropMode;
      pinToggleBtn.classList.toggle("is-active", pinDropMode);
      pinToggleBtn.textContent = pinDropMode ? "Click Map to Place Pin…" : "Drop Pin on Map";
      if (mapContainer) mapContainer.classList.toggle("is-pin-drop", pinDropMode);
      if (mapStatusEl) {
        mapStatusEl.textContent = pinDropMode
          ? "Pin-drop mode active: click any spot on the map to geolocate the selected scan."
          : "";
      }
    });
  }

  async function loadAnalytics() {
    try {
      const res = await fetch("/api/history", {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return;
      const data = await res.json();
      latestPayload = data;
      updateSummaryKpis(data.summary);
      renderCharts(data);
      initOrUpdateMap(data);
    } catch {
      // Non-fatal if offline
    }
  }

  window.FieldnoteAnalytics = {
    refresh: loadAnalytics,
    updateTheme: () => {
      if (latestPayload) renderCharts(latestPayload);
    },
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadAnalytics);
  } else {
    loadAnalytics();
  }
})();
