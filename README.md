# Fieldnote — Precision Agriculture Weed Detection & Field Analytics

A full-stack, farmer-friendly Precision Agriculture web application for crop vs. weed object detection, agronomic diagnosis, geolocated hotspot mapping, field analytics, and multilingual support across 11 Indian languages.

---

## Core Capabilities

- **Multi-Source Field Capture (`/recognize`)**:
  - **Single & Multi-Image Batch Upload**: Drag-and-drop JPG, PNG, or WebP field photos with automatic EXIF GPS extraction.
  - **MP4 Drone & Phone Video Clips**: Samples key frames in-browser and dispatches a non-blocking async detection job with live progress tracking and a frame-by-frame scrubber.
  - **Live Camera Mode**: Captures live crop canopies from mobile rear cameras or desktop webcams (`getUserMedia`).
- **Dual-Mode Weed Detection Pipeline (`src/cv/detector.ts`)**:
  - **Binary Mode**: `Crop` (green bounding box) vs. `Weed` (red bounding box).
  - **Multi-Species Mode**: Classifies weeds into Indian agricultural weed profiles (*Parthenium / Gajar Ghas*, *Amaranthus / Chaulai*, *Cyperus / Motha*, *Phalaris minor / Gulli Danda*, *Chenopodium / Bathua*, *Echinochloa*) or user-configured custom class labels.
  - **Immediate Zero-Config Fallback**: Runs out of the box using a real pixel-level Excess-Green (`ExG = 2G - R - B`) vegetation segmentation & connected-component bounding-box detector (`sharp`), and automatically upgrades to Gemini Vision when `GEMINI_API_KEY` is configured or custom YOLOv11/YOLOv8 ONNX weights via `WEED_MODEL_PATH`.
- **Interactive Visual Results Viewer**:
  - Live **Confidence Threshold Slider (`0.10`–`0.95`)** that filters bounding boxes and recalculates weed count, crop count, weed-to-crop ratio, and infestation severity in real time.
  - **Interactive Class Toggles** to show/hide `Weed`, `Crop`, or individual weed species on the canvas overlay.
  - One-click **Download Annotated PNG**, **Export CSV** (`/api/export`), **Printable Agronomic Report** (`/detection/:id/report`), and `.txt` export.
- **Field Analytics Dashboard & Geolocated Map (`/dashboard`)**:
  - KPI summary: Total Weeds, **Weed-to-Crop Ratio**, **Infestation Severity** (`Low` / `Moderate` / `High` / `Severe`), and Total Scans.
  - **Chart.js** historical trend charts (Weed vs. Crop count + Weed-to-Crop Ratio over time) and top weed species breakdown.
  - **Leaflet.js** interactive weed hotspot map plotting EXIF GPS photos and supporting click-to-drop manual field pins (`PATCH /api/detections/:id/location`).
- **Farmer-Friendly Experience**:
  - 11 Indian languages (English, Hindi, Marathi, Punjabi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Odia).
  - Responsive Light & Dark Mode toggle persisted across sessions.
  - Crop Seasons Journal, Farm Profile, Visual Studio, and Firebase Auth/Firestore sync.

---

## Project Structure

```text
.
├── server.ts                      # Express 5 + TypeScript server, auth, REST APIs, SSR views
├── src/
│   ├── auth/jwt.ts                # HMAC-SHA256 JWT Bearer authentication helper
│   ├── cv/detector.ts             # Local CV vegetation detector (ONNX/YOLOv11-ready fallback) & report builder
│   ├── db/persistence.ts          # Atomic local disk persistence + EXIF GPS parser (exifr)
│   ├── jobs/queue.ts              # Non-blocking async job queue for batch uploads & MP4 video frames
│   └── i18n/translations.ts       # 11 Indian language dictionaries
├── views/
│   ├── partials/header.ejs        # Shared navigation, language switcher, Light/Dark mode toggle
│   ├── dashboard.ejs              # KPI strip, Chart.js analytics, Leaflet.js map, quick scan, seasons
│   ├── recognize.ejs              # Photo/Batch, MP4 Video, Live Camera & interactive viewer workspace
│   ├── detection_report.ejs       # Printable full agronomic image analysis report
│   ├── profile.ejs                # Farmer profile & regional settings
│   ├── studio.ejs                 # Visual Studio
│   └── seasons*.ejs               # Crop season timelines & field journals
├── static/
│   ├── app.js                     # Safe HTTP client, dark-mode toggle, advisory search, studio UI
│   ├── recognize.js               # Video frame sampler, live camera, interactive canvas viewer & slider
│   ├── dashboard-analytics.js     # Chart.js trend/species charts & Leaflet.js hotspot pin map
│   └── styles.css                 # Responsive Light & Dark theme stylesheets
├── data/                          # Auto-created persistent local store & saved images
├── Dockerfile                     # Production container image
├── docker-compose.yml             # App + PostgreSQL + Redis stack for production deployment
└── .env.example                   # Environment variable template
```

---

## Quick Start (Local Development)

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Create `.env`** from `.env.example` (optional — the app runs immediately without any API keys using the Local CV fallback):
   ```bash
   cp .env.example .env
   ```
3. **Start the server** (port `3000`):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`, click **Try Demo Farm** or sign up, and start scanning field photos, MP4 clips, or live camera frames.

---

## Docker Deployment

```bash
# 1. Configure environment variables (set POSTGRES_PASSWORD and optional GEMINI_API_KEY)
cp .env.example .env

# 2. Build and launch web app + PostgreSQL + Redis
docker compose up --build -d
```

Place exported `.onnx` model weights in `./models/` (mounted read-only at `/app/models` inside the container).

---

## REST API Reference

All `/api/*` endpoints accept either a signed session cookie (`fieldnote_sid`) OR a JWT Bearer header (`Authorization: Bearer <access_token>`).

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/token` | Issue an HS256 JWT Bearer token using `{ email, password }` or an active session. |
| `POST` | `/api/detect` | Run single-image weed detection (`multipart/form-data` `image` or JSON `imageBase64`). Supports `mode` (`binary` \| `multi_species`), `confidence` (`0.05`–`0.95`), `custom_labels`, `latitude`, `longitude`. |
| `POST` | `/api/recognize` | Alias for `/api/detect` preserving backwards compatibility. |
| `POST` | `/api/jobs/batch` | Enqueue a non-blocking async job for multi-image batches or sampled MP4 video frames (`HTTP 202`). |
| `GET` | `/api/jobs/:jobId` | Poll async batch/video job progress and retrieve per-frame bounding boxes. |
| `GET` | `/api/history` | Retrieve scan history, aggregate KPIs, species breakdown, and GPS hotspots for Chart.js & Leaflet.js. |
| `PATCH` | `/api/detections/:id/location` | Attach or update manual GPS coordinates (`{ latitude, longitude, label }`) on a scan. |
| `GET` | `/api/export` | Download all detection summaries and GPS coordinates as CSV (`fieldnote_weed_detections.csv`). |

---

## Swapping in Custom YOLOv11 / YOLOv8 ONNX Weights

1. **Export your trained Ultralytics YOLOv11 or YOLOv8 checkpoint to ONNX**:
   ```bash
   pip install ultralytics onnx
   yolo export model=best.pt format=onnx imgsz=640 simplify=True opset=12
   ```
2. **Copy the exported weights** to `./models/yolov11n-weed.onnx`.
3. **Install ONNX Runtime for Node.js**:
   ```bash
   npm install onnxruntime-node
   ```
4. **Configure your environment**:
   ```env
   WEED_MODEL_PATH=./models/yolov11n-weed.onnx
   DETECTION_ENGINE=local_cv
   ```
5. **Wire the ONNX session inside `src/cv/detector.ts`**:
   - Load `ort.InferenceSession.create(process.env.WEED_MODEL_PATH)` once at startup.
   - Resize the incoming image buffer with `sharp` to `640x640` normalized `Float32Array` (`NCHW`, `0..1`), run `session.run({ images: tensor })`, apply Non-Maximum Suppression (NMS), and return the resulting `WeedDetectionBox[]` array.
   - `renderAnnotatedImage`, `buildSpeciesBreakdown`, the live `<canvas>` confidence slider, Chart.js analytics, Leaflet GPS map, and CSV exports will automatically consume your custom ONNX detections with zero frontend changes.