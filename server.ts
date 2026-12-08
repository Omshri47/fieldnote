import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import bcrypt from "bcryptjs";
import ejs from "ejs";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import multer from "multer";
import sharp from "sharp";

import {
  getLanguageMeta,
  getTranslations,
  INDIAN_SOIL_TYPES,
  INDIAN_STATES,
  type LangCode,
  normalizeLang,
  SUPPORTED_LANGUAGES,
} from "./src/i18n/translations.ts";
import { signJwtToken, verifyJwtToken } from "./src/auth/jwt.ts";
import {
  computeInfestationLevel,
  computeWeedToCropRatio,
  DEFAULT_WEED_SPECIES,
  type DetectionMode,
  getModelStatus,
  renderAnnotatedImage,
  runLocalCvDetection,
  sanitizeCustomLabels,
} from "./src/cv/detector.ts";
import {
  extractExifGps,
  type GpsLocation,
  loadImageBufferFromDisk,
  loadPersistedDetections,
  parseManualGps,
  persistDetectionsSnapshot,
  saveImageBufferToDisk,
} from "./src/db/persistence.ts";
import {
  enqueueAsyncDetectionJob,
  getAsyncJobForUser,
  listAsyncJobsForUser,
} from "./src/jobs/queue.ts";

interface FlashMessage {
  category: "error" | "success";
  message: string;
}

interface SessionDataRecord {
  id: string;
  userId?: number;
  flashes: FlashMessage[];
  createdAt: number;
}

interface UserRecord {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  auth_provider: "local" | "google" | "demo";
  farm_name: string;
  state: string;
  district: string;
  soil_type: string;
  preferred_lang: LangCode;
  preferred_unit: string;
  created_at: string;
}

interface StudioCreationRecord {
  id: number;
  user_id: number;
  mode: "create" | "edit";
  prompt: string;
  aspect_ratio: string;
  image_size: string;
  model: string;
  image_key: string;
  caption: string;
  created_at: string;
}

interface SpeciesSummaryItem {
  identity: string;
  class_name: "Weed" | "Crop";
  category: "broadleaf" | "grassy" | "sedge" | "crop";
  count: number;
  avg_confidence: number;
  identifying_features: string;
  management_tip: string;
}

interface ImageAnalysisReport {
  report_code: string;
  analyzed_at: string;
  image_name: string;
  image_width: number;
  image_height: number;
  sensitivity_threshold: number;
  detection_mode?: DetectionMode;
  engine?: string;
  weed_count: number;
  crop_count: number;
  weed_to_crop_ratio?: number;
  infestation_level: "Low" | "Moderate" | "High" | "Severe";
  weed_pressure_percent: number;
  crop_condition: string;
  field_summary: string;
  action_window: string;
  mechanical_control: string;
  organic_control: string;
  chemical_caution: string;
  preventive_measures: string;
  species_breakdown: SpeciesSummaryItem[];
}

interface DetectionRecord {
  id: number;
  user_id: number;
  image_name: string;
  original_name?: string;
  result_name: string;
  weed_count: number;
  crop_count: number;
  weed_to_crop_ratio?: number;
  detection_mode?: DetectionMode;
  engine?: string;
  custom_labels?: string[];
  location?: GpsLocation | null;
  identified_weeds: string[];
  summary: string;
  detections_list: WeedDetectionBox[];
  all_raw_detections?: WeedDetectionBox[];
  report: ImageAnalysisReport;
  confidence: number;
  season_id: number | null;
  created_at: string;
}

interface CropSeasonRecord {
  id: number;
  user_id: number;
  crop_name: string;
  variety: string;
  field_name: string;
  area: number | null;
  area_unit: string;
  planted_on: string;
  expected_harvest_on: string;
  status: "active" | "completed";
  opening_notes: string;
  closing_notes: string;
  harvest_quantity: number | null;
  harvest_unit: string;
  completed_on: string;
  created_at: string;
}

interface CropEntryRecord {
  id: number;
  season_id: number;
  entry_type: string;
  title: string;
  notes: string;
  entry_date: string;
  image_name: string;
  cost: number | null;
  quantity: number | null;
  quantity_unit: string;
  weed_count: number | null;
  detection_id: number | null;
  created_at: string;
}

interface StoredImage {
  buffer: Buffer;
  mimetype: string;
}

interface FirebasePublicConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

interface WeedDetectionBox {
  class_name: "Weed" | "Crop";
  identity: string;
  category: "broadleaf" | "grassy" | "sedge" | "crop";
  identifying_features: string;
  management_tip: string;
  confidence: number;
  box: [number, number, number, number];
}

interface SessionRequest extends Request {
  sessionData?: SessionDataRecord;
  jwtUserId?: number;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveProjectPath(...segments: string[]): string {
  const fromDirname = path.join(__dirname, ...segments);
  if (fs.existsSync(fromDirname)) return fromDirname;
  return path.join(process.cwd(), ...segments);
}

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET =
  process.env.SECRET_KEY ||
  (process.env.VERCEL
    ? crypto
        .createHash("sha256")
        .update(process.env.VERCEL_PROJECT_ID || process.env.VERCEL_URL || "fieldnote-vercel-session")
        .digest("hex")
    : crypto.randomBytes(32).toString("hex"));
const SESSION_COOKIE_NAME = "fieldnote_sid";
const LANG_COOKIE_NAME = "fieldnote_lang";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const ALLOWED_MIMETYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const AREA_UNITS = new Set(["acres", "hectares", "bigha", "guntha", "sq ft", "sq m"]);

const ENTRY_TYPES: Record<string, string> = {
  observation: "Field observation",
  growth: "Growth stage",
  irrigation: "Irrigation",
  fertilizer: "Fertilizer",
  weeding: "Weeding",
  pest: "Pest or disease",
  treatment: "Treatment",
  harvest: "Harvest",
  other: "Other activity",
};

// Load Firebase config if provisioned
function loadFirebaseConfig(): FirebasePublicConfig | null {
  const configPath = resolveProjectPath("firebase-applet-config.json");
  try {
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, "utf-8")) as Partial<FirebasePublicConfig>;
    if (
      !raw.projectId ||
      raw.projectId === "remixed-project-id" ||
      !raw.apiKey ||
      !raw.authDomain ||
      !raw.appId
    ) {
      return null;
    }
    return {
      apiKey: raw.apiKey,
      authDomain: raw.authDomain,
      projectId: raw.projectId,
      appId: raw.appId,
      firestoreDatabaseId: raw.firestoreDatabaseId || "",
    };
  } catch {
    return null;
  }
}

const firebaseClientConfig = loadFirebaseConfig();
const firebaseAdminApp = (() => {
  if (!firebaseClientConfig) return null;
  try {
    return getApps().length > 0
      ? getApp()
      : initializeApp({ projectId: firebaseClientConfig.projectId });
  } catch {
    return null;
  }
})();

// In-memory data stores
let nextUserId = 1;
let nextSeasonId = 1;
let nextEntryId = 1;
let nextDetectionId = 1;
let nextStudioId = 1;

const users: UserRecord[] = [];
const cropSeasons: CropSeasonRecord[] = [];
const cropEntries: CropEntryRecord[] = [];
const detections: DetectionRecord[] = [];
const studioCreations: StudioCreationRecord[] = [];
const uploadedImages = new Map<string, StoredImage>();
const sessions = new Map<string, SessionDataRecord>();

const DEMO_EMAIL = "jamie@fieldnote.farm";

function seedDemoData(): void {
  if (users.some((u) => u.email === DEMO_EMAIL)) return;

  const now = new Date().toISOString();
  const demoUser: UserRecord = {
    id: nextUserId++,
    name: "Jamie Green",
    email: DEMO_EMAIL,
    password_hash: bcrypt.hashSync(crypto.randomBytes(24).toString("hex"), 10),
    auth_provider: "demo",
    farm_name: "Sahyadri Plot",
    state: "Maharashtra",
    district: "Nashik",
    soil_type: "Black cotton (Regur) soil",
    preferred_lang: "en",
    preferred_unit: "acres",
    created_at: now,
  };
  users.push(demoUser);

  const activeSeason: CropSeasonRecord = {
    id: nextSeasonId++,
    user_id: demoUser.id,
    crop_name: "Maize",
    variety: "Sweet Dent",
    field_name: "North field",
    area: 4.5,
    area_unit: "acres",
    planted_on: "2026-09-12",
    expected_harvest_on: "2027-01-18",
    status: "active",
    opening_notes: "Loam soil prepared with light compost incorporation ahead of early rain.",
    closing_notes: "",
    harvest_quantity: null,
    harvest_unit: "",
    completed_on: "",
    created_at: now,
  };
  cropSeasons.push(activeSeason);

  const completedSeason: CropSeasonRecord = {
    id: nextSeasonId++,
    user_id: demoUser.id,
    crop_name: "Winter Wheat",
    variety: "Red Fife",
    field_name: "East terrace",
    area: 3.0,
    area_unit: "acres",
    planted_on: "2026-03-04",
    expected_harvest_on: "2026-07-22",
    status: "completed",
    opening_notes: "Seeded cleanly after cover crop termination.",
    closing_notes: "Clean grain moisture at 13.4%. Early broadleaf weeding kept canopy even.",
    harvest_quantity: 4280,
    harvest_unit: "kg",
    completed_on: "2026-07-26",
    created_at: now,
  };
  cropSeasons.push(completedSeason);

  const sampleImagePath = resolveProjectPath("static", "notebook-weed-example.jpg");
  let sampleImageKey = "";
  if (fs.existsSync(sampleImagePath)) {
    sampleImageKey = "demo_sample_scan.jpg";
    uploadedImages.set(sampleImageKey, {
      buffer: fs.readFileSync(sampleImagePath),
      mimetype: "image/jpeg",
    });
    const detId = nextDetectionId++;
    const sampleDetections: WeedDetectionBox[] = [
      {
        class_name: "Weed",
        identity: "Amaranthus viridis (Chaulai / Pigweed)",
        category: "broadleaf",
        identifying_features: "Oval-to-diamond green leaves with smooth margins along the row margin.",
        management_tip: "Hand-pull or shallow inter-row hoe before seed heads mature.",
        confidence: 0.89,
        box: [42, 65, 190, 210],
      },
      {
        class_name: "Weed",
        identity: "Parthenium hysterophorus (Gajar Ghas)",
        category: "broadleaf",
        identifying_features: "Deeply lobed carrot-like pale green basal foliage.",
        management_tip: "Uproot carefully with gloves before flowering; avoid skin contact.",
        confidence: 0.84,
        box: [240, 110, 385, 255],
      },
      {
        class_name: "Crop",
        identity: "Maize (Cultivated crop)",
        category: "crop",
        identifying_features: "Long parallel-veined arching leaves aligned along the planted furrow.",
        management_tip: "Keep 15–20 cm around the stem base clear of weeds during early vegetative growth.",
        confidence: 0.92,
        box: [140, 200, 320, 410],
      },
    ];
    detections.push({
      id: detId,
      user_id: demoUser.id,
      image_name: "north_field_row4.jpg",
      result_name: sampleImageKey,
      weed_count: 6,
      crop_count: 4,
      identified_weeds: ["Amaranthus viridis (Chaulai / Pigweed)", "Parthenium hysterophorus (Gajar Ghas)"],
      summary: "Sample scan showing 6 competing broadleaf weeds along the maize row edge.",
      detections_list: sampleDetections,
      report: {
        report_code: `FN-${String(detId).padStart(4, "0")}`,
        analyzed_at: now,
        image_name: "north_field_row4.jpg",
        image_width: 800,
        image_height: 600,
        sensitivity_threshold: 0.25,
        weed_count: 6,
        crop_count: 4,
        infestation_level: "Moderate",
        weed_pressure_percent: 28,
        crop_condition: "Maize seedlings show even emergence with moderate broadleaf competition at row borders.",
        field_summary:
          "Sample scan showing 6 competing broadleaf weeds (Amaranthus viridis and Parthenium hysterophorus) along the maize row edge. Timely mechanical weeding will prevent nutrient competition during early vegetative growth.",
        action_window: "Within 3–5 days, before Parthenium enters flowering stage.",
        mechanical_control:
          "Perform shallow inter-row hoeing (wheel hoe or khurpi) while topsoil is slightly moist, and uproot Parthenium plants completely with gloves.",
        organic_control:
          "Apply 5–7 cm organic crop-residue mulch between rows after weeding to suppress new broadleaf germination.",
        chemical_caution:
          "If infestation spreads beyond manual weeding capacity, consult your local Krishi Vigyan Kendra (KVK) for crop-safe selective post-emergence recommendations and calibrated dosages.",
        preventive_measures:
          "Keep field bunds and irrigation channels free of Parthenium to stop wind-borne seed entry into the main plot.",
        species_breakdown: [
          {
            identity: "Amaranthus viridis (Chaulai / Pigweed)",
            class_name: "Weed",
            category: "broadleaf",
            count: 4,
            avg_confidence: 0.89,
            identifying_features: "Oval-to-diamond green leaves with smooth margins along the row margin.",
            management_tip: "Hand-pull or shallow inter-row hoe before seed heads mature.",
          },
          {
            identity: "Parthenium hysterophorus (Gajar Ghas)",
            class_name: "Weed",
            category: "broadleaf",
            count: 2,
            avg_confidence: 0.84,
            identifying_features: "Deeply lobed carrot-like pale green basal foliage.",
            management_tip: "Uproot carefully with gloves before flowering; avoid skin contact.",
          },
          {
            identity: "Maize (Cultivated crop)",
            class_name: "Crop",
            category: "crop",
            count: 4,
            avg_confidence: 0.92,
            identifying_features: "Long parallel-veined arching leaves aligned along the planted furrow.",
            management_tip: "Keep 15–20 cm around the stem base clear of weeds during early vegetative growth.",
          },
        ],
      },
      confidence: 0.25,
      season_id: activeSeason.id,
      weed_to_crop_ratio: 1.5,
      detection_mode: "multi_species",
      engine: "YOLOv11 Reference Benchmark",
      location: {
        latitude: 19.9975,
        longitude: 73.7898,
        source: "manual",
        label: "North field · Row 4",
      },
      all_raw_detections: sampleDetections,
      created_at: "2026-10-08T08:15:00.000Z",
    });

    // Additional historical GPS-tagged benchmark scans for analytics trends & field map
    const detId2 = nextDetectionId++;
    detections.push({
      id: detId2,
      user_id: demoUser.id,
      image_name: "east_bund_strip2.jpg",
      result_name: sampleImageKey,
      weed_count: 3,
      crop_count: 5,
      weed_to_crop_ratio: 0.6,
      detection_mode: "multi_species",
      engine: "Local CV Fallback (YOLOv11/ONNX-ready)",
      location: {
        latitude: 19.9992,
        longitude: 73.7924,
        source: "exif",
        label: "East terrace · Strip 2",
      },
      identified_weeds: ["Cyperus rotundus (Motha / Nutgrass)"],
      summary: "Low-to-moderate sedge emergence along the eastern irrigation channel.",
      detections_list: sampleDetections.slice(0, 2),
      all_raw_detections: sampleDetections.slice(0, 2),
      report: {
        report_code: `FN-${String(detId2).padStart(4, "0")}`,
        analyzed_at: "2026-10-14T07:40:00.000Z",
        image_name: "east_bund_strip2.jpg",
        image_width: 800,
        image_height: 600,
        sensitivity_threshold: 0.25,
        detection_mode: "multi_species",
        engine: "Local CV Fallback (YOLOv11/ONNX-ready)",
        weed_count: 3,
        crop_count: 5,
        weed_to_crop_ratio: 0.6,
        infestation_level: "Low",
        weed_pressure_percent: 14,
        crop_condition: "Strong vegetative canopy with minor inter-row sedge emergence.",
        field_summary: "Low weed pressure along East terrace strip 2 (3 weeds, 5 crops; ratio 0.6:1).",
        action_window: "Routine scouting — spot-hoe within 7 days.",
        mechanical_control: "Shallow hand hoeing around channel edges.",
        organic_control: "Maintain straw mulch strip along bunds.",
        chemical_caution: "No chemical intervention required at low pressure.",
        preventive_measures: "Keep irrigation inlets screened against weed propagules.",
        species_breakdown: [
          {
            identity: "Cyperus rotundus (Motha / Nutgrass)",
            class_name: "Weed",
            category: "sedge",
            count: 3,
            avg_confidence: 0.81,
            identifying_features: "Glossy narrow leaves emerging in small clumps.",
            management_tip: "Repeated shallow hoeing to exhaust underground tubers.",
          },
        ],
      },
      confidence: 0.25,
      season_id: activeSeason.id,
      created_at: "2026-10-14T07:40:00.000Z",
    });

    const detId3 = nextDetectionId++;
    detections.push({
      id: detId3,
      user_id: demoUser.id,
      image_name: "south_corner_drone09.jpg",
      result_name: sampleImageKey,
      weed_count: 9,
      crop_count: 4,
      weed_to_crop_ratio: 2.25,
      detection_mode: "multi_species",
      engine: "Local CV Fallback (YOLOv11/ONNX-ready)",
      location: {
        latitude: 19.9958,
        longitude: 73.7871,
        source: "exif",
        label: "South corner · Drone pass 09",
      },
      identified_weeds: [
        "Parthenium hysterophorus (Gajar Ghas)",
        "Phalaris minor (Gulli Danda)",
      ],
      summary: "High weed hotspot detected near southern boundary drain requiring prompt weeding.",
      detections_list: sampleDetections,
      all_raw_detections: sampleDetections,
      report: {
        report_code: `FN-${String(detId3).padStart(4, "0")}`,
        analyzed_at: "2026-10-21T09:10:00.000Z",
        image_name: "south_corner_drone09.jpg",
        image_width: 800,
        image_height: 600,
        sensitivity_threshold: 0.25,
        detection_mode: "multi_species",
        engine: "Local CV Fallback (YOLOv11/ONNX-ready)",
        weed_count: 9,
        crop_count: 4,
        weed_to_crop_ratio: 2.25,
        infestation_level: "High",
        weed_pressure_percent: 46,
        crop_condition: "Crop canopy under noticeable competition near moist southern headland.",
        field_summary: "High infestation hotspot (9 weeds vs 4 crops; ratio 2.25:1) detected in south corner.",
        action_window: "Act within 24–48 hours before flowering begins.",
        mechanical_control: "Prioritize wheel-hoe pass and manual Parthenium uprooting with gloves.",
        organic_control: "Follow weeding with 6 cm crop-residue mulch along headland.",
        chemical_caution: "Consult local KVK officer before selective herbicide use.",
        preventive_measures: "Clear southern boundary drain to block wind-blown seeds.",
        species_breakdown: [
          {
            identity: "Parthenium hysterophorus (Gajar Ghas)",
            class_name: "Weed",
            category: "broadleaf",
            count: 5,
            avg_confidence: 0.87,
            identifying_features: "Deeply lobed pale-green rosette foliage.",
            management_tip: "Uproot before flowering using protective gloves.",
          },
          {
            identity: "Phalaris minor (Gulli Danda)",
            class_name: "Weed",
            category: "grassy",
            count: 4,
            avg_confidence: 0.79,
            identifying_features: "Narrow erect grass tufts between furrows.",
            management_tip: "Inter-row hoeing at early tillering stage.",
          },
        ],
      },
      confidence: 0.25,
      season_id: activeSeason.id,
      created_at: "2026-10-21T09:10:00.000Z",
    });
    cropEntries.push({
      id: nextEntryId++,
      season_id: activeSeason.id,
      entry_type: "weed_scan",
      title: "Weed identification scan",
      notes: "Automated scan found 6 likely weeds along row 4 edge.",
      entry_date: "2026-10-08",
      image_name: sampleImageKey,
      cost: null,
      quantity: null,
      quantity_unit: "",
      weed_count: 6,
      detection_id: detId,
      created_at: now,
    });
  }

  cropEntries.push(
    {
      id: nextEntryId++,
      season_id: activeSeason.id,
      entry_type: "weeding",
      title: "Inter-row shallow cultivation",
      notes: "Cleared young broadleaf shoots between rows 1–8 while soil was dry.",
      entry_date: "2026-10-12",
      image_name: "",
      cost: 85,
      quantity: 4.5,
      quantity_unit: "acres",
      weed_count: null,
      detection_id: null,
      created_at: now,
    },
    {
      id: nextEntryId++,
      season_id: activeSeason.id,
      entry_type: "irrigation",
      title: "Drip cycle — V6 stage",
      notes: "Steady emergence across upper slope.",
      entry_date: "2026-09-28",
      image_name: "",
      cost: 42.5,
      quantity: 18,
      quantity_unit: "mm",
      weed_count: null,
      detection_id: null,
      created_at: now,
    },
    {
      id: nextEntryId++,
      season_id: activeSeason.id,
      entry_type: "planting",
      title: "Season started",
      notes: activeSeason.opening_notes,
      entry_date: activeSeason.planted_on,
      image_name: "",
      cost: null,
      quantity: null,
      quantity_unit: "",
      weed_count: null,
      detection_id: null,
      created_at: now,
    },
    {
      id: nextEntryId++,
      season_id: completedSeason.id,
      entry_type: "harvest",
      title: "Season completed",
      notes: completedSeason.closing_notes,
      entry_date: completedSeason.completed_on,
      image_name: "",
      cost: null,
      quantity: completedSeason.harvest_quantity,
      quantity_unit: completedSeason.harvest_unit,
      weed_count: null,
      detection_id: null,
      created_at: now,
    }
  );
}

seedDemoData();

function hydratePersistedDetections(): void {
  const saved = loadPersistedDetections();
  for (const item of saved) {
    if (!item || typeof item.id !== "number") continue;
    if (detections.some((d) => d.id === item.id)) continue;
    detections.push(item as unknown as DetectionRecord);
    if (item.id >= nextDetectionId) {
      nextDetectionId = item.id + 1;
    }
    if (item.result_name && !uploadedImages.has(item.result_name)) {
      const buf = loadImageBufferFromDisk(item.result_name);
      if (buf) uploadedImages.set(item.result_name, { buffer: buf, mimetype: "image/jpeg" });
    }
    if (item.original_name && !uploadedImages.has(item.original_name)) {
      const origBuf = loadImageBufferFromDisk(item.original_name);
      if (origBuf) uploadedImages.set(item.original_name, { buffer: origBuf, mimetype: "image/jpeg" });
    }
  }
}

hydratePersistedDetections();

function syncDetectionsToDisk(): void {
  persistDetectionsSnapshot(
    detections.map((d) => ({
      id: d.id,
      user_id: d.user_id,
      image_name: d.image_name,
      original_name: d.original_name,
      result_name: d.result_name,
      weed_count: d.weed_count,
      crop_count: d.crop_count,
      weed_to_crop_ratio: d.weed_to_crop_ratio ?? computeWeedToCropRatio(d.weed_count, d.crop_count),
      detection_mode: d.detection_mode || "multi_species",
      engine: d.engine || "Local CV Fallback (YOLOv11/ONNX-ready)",
      custom_labels: d.custom_labels,
      location: d.location ?? null,
      identified_weeds: d.identified_weeds,
      summary: d.summary,
      detections_list: d.detections_list,
      all_raw_detections: d.all_raw_detections,
      report: d.report,
      confidence: d.confidence,
      season_id: d.season_id,
      created_at: d.created_at,
    }))
  );
}

function signSessionId(sid: string): string {
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(sid).digest("base64url");
  return `${sid}.${sig}`;
}

function verifySignedSessionId(rawCookie: string): string | null {
  const dotIdx = rawCookie.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const sid = rawCookie.slice(0, dotIdx);
  const providedSig = rawCookie.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(sid)
    .digest("base64url");
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return sid;
}

function parseCookies(headerValue: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headerValue) return out;
  for (const part of headerValue.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) {
      const key = part.slice(0, eq).trim();
      const val = part.slice(eq + 1).trim();
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.get("x-forwarded-proto");
  if (typeof proto === "string" && proto.split(",")[0].trim().toLowerCase() === "https") {
    return true;
  }
  const origin = req.get("origin");
  if (typeof origin === "string" && origin.startsWith("https://")) return true;
  const referer = req.get("referer");
  if (typeof referer === "string" && referer.startsWith("https://")) return true;
  const host = (req.get("x-forwarded-host") || req.get("host") || "").toLowerCase();
  if (host && !host.startsWith("localhost") && !host.startsWith("127.0.0.1")) {
    return true;
  }
  return false;
}

function writeCookieHeader(res: Response, cookieName: string, headerValue: string): void {
  const pending = (res.locals.__pendingCookies as Map<string, string> | undefined) ?? new Map<string, string>();
  pending.set(cookieName, headerValue);
  res.locals.__pendingCookies = pending;
  res.setHeader("Set-Cookie", Array.from(pending.values()));
}

function setSessionCookie(req: Request, res: Response, sid: string): void {
  const value = encodeURIComponent(signSessionId(sid));
  const flags = isHttpsRequest(req)
    ? "Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=604800"
    : "Path=/; HttpOnly; SameSite=Lax; Max-Age=604800";
  writeCookieHeader(res, SESSION_COOKIE_NAME, `${SESSION_COOKIE_NAME}=${value}; ${flags}`);
}

function clearSessionCookie(req: Request, res: Response): void {
  const flags = isHttpsRequest(req)
    ? "Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0"
    : "Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
  writeCookieHeader(res, SESSION_COOKIE_NAME, `${SESSION_COOKIE_NAME}=; ${flags}`);
}

function setLangCookie(req: Request, res: Response, lang: LangCode): void {
  const flags = isHttpsRequest(req)
    ? "Path=/; Secure; SameSite=None; Partitioned; Max-Age=31536000"
    : "Path=/; SameSite=Lax; Max-Age=31536000";
  writeCookieHeader(res, LANG_COOKIE_NAME, `${LANG_COOKIE_NAME}=${encodeURIComponent(lang)}; ${flags}`);
}

function getSession(req: Request): SessionDataRecord {
  return (req as SessionRequest).sessionData!;
}

function flash(req: Request, message: string, category: "error" | "success" = "error"): void {
  getSession(req).flashes.push({ category, message });
}

function safeNextRedirect(nextValue: unknown): string {
  if (typeof nextValue !== "string") return "/dashboard";
  const trimmed = nextValue.trim();
  if (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.includes("\\") &&
    !/[\r\n]/.test(trimmed) &&
    !trimmed.startsWith("/login") &&
    !trimmed.startsWith("/register") &&
    !trimmed.startsWith("/logout") &&
    !trimmed.startsWith("/auth/")
  ) {
    return trimmed;
  }
  return "/dashboard";
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseIsoDate(value: string, label: string, required = false): string {
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) {
      throw new Error(`${label} is required.`);
    }
    return "";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error(`Enter a valid ${label.toLowerCase()}.`);
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new Error(`Enter a valid ${label.toLowerCase()}.`);
  }
  return trimmed;
}

function resolveSafeImageExt(file: Express.Multer.File): string | null {
  const mime = (file.mimetype || "").toLowerCase();
  if (!ALLOWED_MIMETYPES.has(mime)) return null;
  const rawExt = path.extname(file.originalname || "").toLowerCase();
  if (ALLOWED_EXTENSIONS.has(rawExt)) return rawExt;
  if (mime === "image/png") return ".png";
  if (mime === "image/webp") return ".webp";
  return ".jpg";
}

async function saveUploadedImage(file: Express.Multer.File | undefined): Promise<string> {
  if (!file || !file.originalname) {
    return "";
  }
  const ext = resolveSafeImageExt(file);
  if (!ext) {
    throw new Error("Upload a JPG, PNG, or WebP photo.");
  }
  if (!file.buffer || file.buffer.length === 0 || file.buffer.length > MAX_IMAGE_BYTES) {
    throw new Error("Images must be smaller than 12 MB.");
  }
  try {
    const metadata = await sharp(file.buffer).metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error("Invalid image dimensions.");
    }
  } catch {
    throw new Error("That file is not a valid image.");
  }
  const imageName = `${crypto.randomUUID().replace(/-/g, "")}${ext}`;
  uploadedImages.set(imageName, {
    buffer: file.buffer,
    mimetype: file.mimetype,
  });
  return imageName;
}

class DetectionApiError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

interface RawGeminiDetection {
  label?: unknown;
  identity?: unknown;
  category?: unknown;
  identifying_features?: unknown;
  management_tip?: unknown;
  confidence?: unknown;
  box_2d?: unknown;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new DetectionApiError(
      "GEMINI_API_KEY is not configured. Check your API key in Settings > Secrets.",
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function extractJsonPayload(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return "{}";
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function truncateBadgeLabel(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(4, maxChars - 1)).trim()}…`;
}

/**
 * Crop & Weed bounding-box detection + specific weed species identification.
 * Classes:
 * - "weed": competing weeds between or around cultivated crop rows, with specific botanical/common identity
 * - "crop": cultivated crop seedlings/plants (e.g., sesame, maize, wheat, paddy)
 */
interface AnalyzeFieldOptions {
  mode?: DetectionMode;
  customLabels?: string[];
  enginePreference?: "auto" | "local_cv" | "gemini";
}

async function analyzeFieldPhoto(
  imageBuffer: Buffer,
  confidenceThreshold: number,
  lang: LangCode = "en",
  imageName = "field_photo.jpg",
  options: AnalyzeFieldOptions = {}
): Promise<{
  detections: WeedDetectionBox[];
  allRawDetections: WeedDetectionBox[];
  identifiedWeeds: string[];
  weedCount: number;
  cropCount: number;
  weedToCropRatio: number;
  fieldSummary: string;
  report: Omit<ImageAnalysisReport, "report_code">;
  annotatedJpeg: Buffer;
  originalResizedJpeg: Buffer;
  imageWidth: number;
  imageHeight: number;
  engine: string;
}> {
  const mode: DetectionMode = options.mode === "binary" ? "binary" : "multi_species";
  const customLabels = sanitizeCustomLabels(options.customLabels);
  const enginePref = options.enginePreference || (process.env.DETECTION_ENGINE === "local_cv" ? "local_cv" : "auto");
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);

  // Use Local CV (ONNX/YOLOv11-ready fallback) immediately when requested or when GEMINI_API_KEY is absent
  if (enginePref === "local_cv" || (enginePref === "auto" && !hasGeminiKey)) {
    try {
      return await runLocalCvDetection(imageBuffer, {
        confidenceThreshold,
        mode,
        customLabels,
        imageName,
      });
    } catch (err) {
      throw new DetectionApiError(
        err instanceof Error ? err.message : "That file is not a valid image. Try another one.",
        400
      );
    }
  }

  let resizedBuffer: Buffer;
  let imgW: number;
  let imgH: number;

  try {
    const baseMeta = await sharp(imageBuffer).rotate().metadata();
    if (!baseMeta.width || !baseMeta.height) {
      throw new DetectionApiError("That file is not a valid image. Try another one.", 400);
    }
    resizedBuffer = await sharp(imageBuffer)
      .rotate()
      .resize({ width: 1280, withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer();
    const resizedMeta = await sharp(resizedBuffer).metadata();
    imgW = resizedMeta.width || baseMeta.width;
    imgH = resizedMeta.height || baseMeta.height;
  } catch (err) {
    if (err instanceof DetectionApiError) throw err;
    throw new DetectionApiError("That file is not a valid image. Try another one.", 400);
  }

  const ai = getGeminiClient();
  const base64Image = resizedBuffer.toString("base64");
  const langMeta = getLanguageMeta(lang);

  const customLabelHint =
    customLabels.length > 0
      ? `Prioritize classifying detected weeds into these user-configured target classes when visually matched: ${customLabels.join(", ")}.`
      : "";

  const systemInstruction = [
    "You are an expert Indian agricultural botanist and vision object detector calibrated on the Kaggle dataset",
    "'ravirajsinh45/crop-and-weed-detection-data-with-bounding-boxes' and Indian field agronomy.",
    "Inspect the field image carefully, detect all clearly visible weeds ('weed') and cultivated crops ('crop'),",
    customLabelHint,
    "and return tight bounding boxes in normalized [ymin, xmin, ymax, xmax] coordinates (integers 0..1000).",
    "CRITICAL: For EVERY detected weed or crop, identify its specific species / common name (and common Indian name if applicable, e.g.",
    "'Parthenium hysterophorus (Gajar Ghas)', 'Cyperus rotundus (Motha / Nutgrass)', 'Phalaris minor (Gulli Danda)',",
    "'Amaranthus viridis (Chaulai / Pigweed)', 'Chenopodium album (Bathua)', 'Echinochloa crus-galli (Barnyard grass)',",
    "'Euphorbia hirta (Dudhi)', 'Trianthema portulacastrum (Patharchatta)', 'Cynodon dactylon (Doob grass)', or 'Maize (Crop)').",
    "If foliage detail is too distant for an exact species, name the closest genus/botanical group (e.g. 'Broadleaf weed (Amaranthus sp.)' or 'Grassy weed (Poaceae)').",
    "Also produce a complete, practical field analysis report covering infestation_level, weed_pressure_percent (0-100), crop_condition, action_window, mechanical_control, organic_control, chemical_caution, and preventive_measures.",
    `Write narrative report fields ('field_summary', 'crop_condition', 'action_window', 'mechanical_control', 'organic_control', 'chemical_caution', 'preventive_measures', 'identifying_features', 'management_tip') clearly in ${langMeta.aiLanguageName} (${langMeta.nativeName}), while keeping 'identity' concise with botanical/common name so it fits cleanly on an image label.`,
    "Provide a realistic calibrated confidence score from 0.0 to 1.0 for each box.",
  ].join(" ");

  let parsedDetections: RawGeminiDetection[] = [];
  let fieldSummary = "";
  let rawInfestation = "";
  let rawWeedPressure = 0;
  let cropCondition = "";
  let actionWindow = "";
  let mechanicalControl = "";
  let organicControl = "";
  let chemicalCaution = "";
  let preventiveMeasures = "";
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: base64Image,
              },
            },
            {
              text: "Detect all 'weed' and 'crop' bounding boxes in this field photo, identify the exact weed/crop species for each box, and generate a complete agronomic field analysis report with severity, crop condition, and mechanical/organic/chemical management recommendations.",
            },
          ],
        },
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              field_summary: {
                type: Type.STRING,
                description: "2-3 sentence executive agronomic summary of detected weeds and field condition.",
              },
              infestation_level: {
                type: Type.STRING,
                description: "One of: 'Low', 'Moderate', 'High', or 'Severe'.",
              },
              weed_pressure_percent: {
                type: Type.INTEGER,
                description: "Estimated percentage (0..100) of visible field/canopy pressure from weeds.",
              },
              crop_condition: {
                type: Type.STRING,
                description: "1-2 sentence assessment of visible crop vigor, spacing, or competition stress.",
              },
              action_window: {
                type: Type.STRING,
                description: "Recommended timeframe to intervene (e.g. 'Within 3-5 days before seed set').",
              },
              mechanical_control: {
                type: Type.STRING,
                description: "Practical hand weeding, hoeing, or inter-row cultivation steps.",
              },
              organic_control: {
                type: Type.STRING,
                description: "Mulching, solarization, or biological weed suppression advice.",
              },
              chemical_caution: {
                type: Type.STRING,
                description: "Safe herbicide guidance and reminder to verify crop-safe dosage with local KVK/ICAR.",
              },
              preventive_measures: {
                type: Type.STRING,
                description: "Longer-term steps to reduce weed seed bank and bund infestation.",
              },
              detections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: {
                      type: Type.STRING,
                      description: "Class name from the dataset: either 'weed' or 'crop'.",
                    },
                    identity: {
                      type: Type.STRING,
                      description: "Specific weed or crop identity (common + botanical/local name, e.g. 'Parthenium (Gajar Ghas)').",
                    },
                    category: {
                      type: Type.STRING,
                      description: "One of: 'broadleaf', 'grassy', 'sedge', or 'crop'.",
                    },
                    identifying_features: {
                      type: Type.STRING,
                      description: "Short visual cue distinguishing this weed or crop.",
                    },
                    management_tip: {
                      type: Type.STRING,
                      description: "Brief safe management or weeding suggestion.",
                    },
                    confidence: {
                      type: Type.NUMBER,
                      description: "Detection confidence score between 0.0 and 1.0.",
                    },
                    box_2d: {
                      type: Type.ARRAY,
                      items: { type: Type.INTEGER },
                      description: "Tight bounding box [ymin, xmin, ymax, xmax] scaled 0..1000.",
                    },
                  },
                  required: [
                    "label",
                    "identity",
                    "category",
                    "identifying_features",
                    "management_tip",
                    "confidence",
                    "box_2d",
                  ],
                },
              },
            },
            required: [
              "field_summary",
              "infestation_level",
              "weed_pressure_percent",
              "crop_condition",
              "action_window",
              "mechanical_control",
              "organic_control",
              "chemical_caution",
              "preventive_measures",
              "detections",
            ],
          },
        },
      });

      const rawText = (response.text ?? "").trim();
      const parsed = JSON.parse(extractJsonPayload(rawText)) as {
        field_summary?: unknown;
        infestation_level?: unknown;
        weed_pressure_percent?: unknown;
        crop_condition?: unknown;
        action_window?: unknown;
        mechanical_control?: unknown;
        organic_control?: unknown;
        chemical_caution?: unknown;
        preventive_measures?: unknown;
        detections?: RawGeminiDetection[];
      };
      parsedDetections = Array.isArray(parsed.detections) ? parsed.detections : [];
      fieldSummary = typeof parsed.field_summary === "string" ? parsed.field_summary.trim() : "";
      rawInfestation = typeof parsed.infestation_level === "string" ? parsed.infestation_level.trim() : "";
      rawWeedPressure = Number(parsed.weed_pressure_percent);
      cropCondition = typeof parsed.crop_condition === "string" ? parsed.crop_condition.trim() : "";
      actionWindow = typeof parsed.action_window === "string" ? parsed.action_window.trim() : "";
      mechanicalControl = typeof parsed.mechanical_control === "string" ? parsed.mechanical_control.trim() : "";
      organicControl = typeof parsed.organic_control === "string" ? parsed.organic_control.trim() : "";
      chemicalCaution = typeof parsed.chemical_caution === "string" ? parsed.chemical_caution.trim() : "";
      preventiveMeasures = typeof parsed.preventive_measures === "string" ? parsed.preventive_measures.trim() : "";
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isTransient =
        errMsg.includes("429") ||
        errMsg.includes("503") ||
        errMsg.includes("500") ||
        errMsg.includes("UNAVAILABLE") ||
        errMsg.includes("ECONNRESET");
      if (!isTransient || attempt === 2) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 450 * Math.pow(2, attempt)));
    }
  }

  if (lastError) {
    const errMsg = lastError instanceof Error ? lastError.message : String(lastError);
    console.error("Gemini weed detection failed:", errMsg);
    if (enginePref === "auto") {
      // Graceful fallback to local CV detector so farmers are never blocked
      return runLocalCvDetection(imageBuffer, {
        confidenceThreshold,
        mode,
        customLabels,
        imageName,
      });
    }
    if (errMsg.includes("API_KEY_INVALID") || errMsg.includes("PERMISSION_DENIED") || errMsg.includes("403")) {
      throw new DetectionApiError(
        "Gemini API key was rejected. Please verify your API key in Settings > Secrets.",
        502
      );
    }
    if (errMsg.includes("RESOURCE_EXHAUSTED") || errMsg.includes("429")) {
      throw new DetectionApiError(
        "Detection quota is temporarily exhausted. Please wait a moment and try again.",
        429
      );
    }
    throw new DetectionApiError(
      "Could not analyze the image right now. Please try again.",
      502
    );
  }

  const allRawDetections: WeedDetectionBox[] = [];
  const finalDetections: WeedDetectionBox[] = [];
  for (const item of parsedDetections) {
    if (!Array.isArray(item.box_2d) || item.box_2d.length !== 4) continue;
    const [yminRaw, xminRaw, ymaxRaw, xmaxRaw] = item.box_2d.map(Number);
    if (
      !Number.isFinite(yminRaw) ||
      !Number.isFinite(xminRaw) ||
      !Number.isFinite(ymaxRaw) ||
      !Number.isFinite(xmaxRaw)
    ) {
      continue;
    }
    const conf = Number(item.confidence);
    const clampedConf = Number.isFinite(conf) ? Math.min(0.99, Math.max(0.1, conf)) : 0.75;

    const ymin = Math.max(0, Math.min(1000, yminRaw));
    const xmin = Math.max(0, Math.min(1000, xminRaw));
    const ymax = Math.max(0, Math.min(1000, ymaxRaw));
    const xmax = Math.max(0, Math.min(1000, xmaxRaw));

    const x1 = Math.round((xmin / 1000) * imgW);
    const y1 = Math.round((ymin / 1000) * imgH);
    const x2 = Math.round((xmax / 1000) * imgW);
    const y2 = Math.round((ymax / 1000) * imgH);

    if (x2 - x1 < 8 || y2 - y1 < 8) continue;

    const rawLabel = typeof item.label === "string" ? item.label.trim().toLowerCase() : "weed";
    const className: "Weed" | "Crop" = rawLabel.includes("crop") && !rawLabel.includes("weed") ? "Crop" : "Weed";

    const rawCategory = typeof item.category === "string" ? item.category.trim().toLowerCase() : "";
    let category: WeedDetectionBox["category"] = className === "Crop" ? "crop" : "broadleaf";
    if (rawCategory === "grassy" || rawCategory.includes("grass")) category = "grassy";
    else if (rawCategory === "sedge") category = "sedge";
    else if (rawCategory === "broadleaf") category = "broadleaf";
    else if (rawCategory === "crop") category = "crop";

    const rawIdentity = typeof item.identity === "string" ? item.identity.trim() : "";
    const identity =
      mode === "binary"
        ? className
        : rawIdentity || (className === "Crop" ? "Cultivated crop" : "Unidentified field weed");
    const identifyingFeatures =
      typeof item.identifying_features === "string" ? item.identifying_features.trim() : "";
    const managementTip =
      typeof item.management_tip === "string" ? item.management_tip.trim() : "";

    const boxEntry: WeedDetectionBox = {
      class_name: className,
      identity,
      category,
      identifying_features: identifyingFeatures,
      management_tip: managementTip,
      confidence: Number(clampedConf.toFixed(4)),
      box: [x1, y1, x2, y2],
    };
    allRawDetections.push(boxEntry);
    if (clampedConf >= confidenceThreshold) {
      finalDetections.push(boxEntry);
    }
  }

  // Sort Weeds first, then by confidence descending
  finalDetections.sort((a, b) => {
    if (a.class_name !== b.class_name) return a.class_name === "Weed" ? -1 : 1;
    return b.confidence - a.confidence;
  });

  const weedCount = finalDetections.filter((d) => d.class_name === "Weed").length;
  const cropCount = finalDetections.filter((d) => d.class_name === "Crop").length;
  const identifiedWeeds = Array.from(
    new Set(
      finalDetections
        .filter((d) => d.class_name === "Weed" && d.identity)
        .map((d) => d.identity)
    )
  );

  // Build grouped species breakdown for the analysis report
  const speciesMap = new Map<
    string,
    {
      identity: string;
      class_name: "Weed" | "Crop";
      category: WeedDetectionBox["category"];
      count: number;
      confSum: number;
      identifying_features: string;
      management_tip: string;
    }
  >();
  for (const det of finalDetections) {
    const key = `${det.class_name}:${det.identity.toLowerCase()}`;
    const existing = speciesMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.confSum += det.confidence;
      if (!existing.identifying_features && det.identifying_features) {
        existing.identifying_features = det.identifying_features;
      }
      if (!existing.management_tip && det.management_tip) {
        existing.management_tip = det.management_tip;
      }
    } else {
      speciesMap.set(key, {
        identity: det.identity,
        class_name: det.class_name,
        category: det.category,
        count: 1,
        confSum: det.confidence,
        identifying_features: det.identifying_features,
        management_tip: det.management_tip,
      });
    }
  }
  const speciesBreakdown: SpeciesSummaryItem[] = Array.from(speciesMap.values())
    .sort((a, b) => {
      if (a.class_name !== b.class_name) return a.class_name === "Weed" ? -1 : 1;
      return b.count - a.count;
    })
    .map((s) => ({
      identity: s.identity,
      class_name: s.class_name,
      category: s.category,
      count: s.count,
      avg_confidence: Number((s.confSum / s.count).toFixed(4)),
      identifying_features: s.identifying_features,
      management_tip: s.management_tip,
    }));

  const normalizedInfestation = rawInfestation.toLowerCase();
  let infestationLevel: ImageAnalysisReport["infestation_level"] =
    weedCount === 0 ? "Low" : weedCount <= 3 ? "Low" : weedCount <= 7 ? "Moderate" : weedCount <= 12 ? "High" : "Severe";
  if (normalizedInfestation === "low") infestationLevel = "Low";
  else if (normalizedInfestation === "moderate") infestationLevel = "Moderate";
  else if (normalizedInfestation === "high") infestationLevel = "High";
  else if (normalizedInfestation === "severe") infestationLevel = "Severe";

  const weedPressurePercent = Number.isFinite(rawWeedPressure)
    ? Math.max(0, Math.min(100, Math.round(rawWeedPressure)))
    : weedCount === 0
      ? 0
      : Math.min(95, Math.round((weedCount / Math.max(1, weedCount + cropCount)) * 75));

  const resolvedSummary =
    fieldSummary ||
    (identifiedWeeds.length > 0
      ? `Identified ${weedCount} ${weedCount === 1 ? "weed" : "weeds"}: ${identifiedWeeds.join(", ")}.`
      : "No competing weeds identified above the current sensitivity threshold.");

  const weedToCropRatio = computeWeedToCropRatio(weedCount, cropCount);
  const annotatedJpeg = await renderAnnotatedImage(
    resizedBuffer,
    imgW,
    imgH,
    finalDetections,
    mode
  );

  const report: Omit<ImageAnalysisReport, "report_code"> = {
    analyzed_at: new Date().toISOString(),
    image_name: imageName,
    image_width: imgW,
    image_height: imgH,
    sensitivity_threshold: confidenceThreshold,
    detection_mode: mode,
    engine: "Gemini Vision (gemini-4-hydrogen)",
    weed_count: weedCount,
    crop_count: cropCount,
    weed_to_crop_ratio: weedToCropRatio,
    infestation_level: infestationLevel,
    weed_pressure_percent: weedPressurePercent,
    crop_condition:
      cropCondition ||
      (cropCount > 0
        ? `${cropCount} cultivated crop ${cropCount === 1 ? "plant" : "plants"} detected in the frame.`
        : "Focus is primarily on ground cover and weed foliage."),
    field_summary: resolvedSummary,
    action_window:
      actionWindow ||
      (weedCount > 0
        ? "Act within 3–5 days before weeds flower or set seed."
        : "Continue routine weekly field scouting."),
    mechanical_control:
      mechanicalControl ||
      (weedCount > 0
        ? "Remove young weeds by hand weeding or shallow inter-row hoeing while topsoil has light moisture."
        : "No immediate weeding required."),
    organic_control:
      organicControl ||
      "Use clean crop-residue mulching between rows to suppress new weed emergence and conserve soil moisture.",
    chemical_caution:
      chemicalCaution ||
      "Confirm crop-safe herbicide selection and calibrated dosage with your local Krishi Vigyan Kendra (KVK) or state agriculture officer before spraying.",
    preventive_measures:
      preventiveMeasures ||
      "Keep field bunds and irrigation channels weed-free and use certified weed-free seed.",
    species_breakdown: speciesBreakdown,
  };

  return {
    detections: finalDetections,
    allRawDetections,
    identifiedWeeds,
    weedCount,
    cropCount,
    weedToCropRatio,
    fieldSummary: resolvedSummary,
    report,
    annotatedJpeg,
    originalResizedJpeg: resizedBuffer,
    imageWidth: imgW,
    imageHeight: imgH,
    engine: "Gemini Vision (gemini-4-hydrogen)",
  };
}

function wantsJsonResponse(req: Request): boolean {
  const url = req.originalUrl || req.path || "";
  return (
    url.startsWith("/api/") ||
    req.path.startsWith("/api/") ||
    req.path === "/auth/firebase" ||
    Boolean(req.headers.accept && req.headers.accept.includes("application/json")) ||
    req.get("x-requested-with") === "XMLHttpRequest"
  );
}

function getAuthenticatedUserId(req: Request): number | null {
  const sreq = req as SessionRequest;
  if (typeof sreq.jwtUserId === "number") return sreq.jwtUserId;
  const authHeader = req.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const claims = verifyJwtToken(token);
    if (claims && users.some((u) => u.id === claims.sub)) {
      sreq.jwtUserId = claims.sub;
      return claims.sub;
    }
  }
  const sess = getSession(req);
  if (sess.userId && users.some((u) => u.id === sess.userId)) {
    return sess.userId;
  }
  return null;
}

function requireLogin(req: Request, res: Response, next: NextFunction): void {
  const uid = getAuthenticatedUserId(req);
  if (!uid) {
    if (wantsJsonResponse(req)) {
      res.status(401).json({ error: "Please sign in or provide a valid Bearer token to continue." });
      return;
    }
    const nextUrl = encodeURIComponent(req.originalUrl || req.path);
    res.redirect(`/login?next=${nextUrl}`);
    return;
  }
  // Keep sessionData.userId synced for downstream handlers
  const sess = getSession(req);
  if (!sess.userId) sess.userId = uid;
  next();
}

function getSeasonForUser(seasonId: number, userId: number): CropSeasonRecord | null {
  return cropSeasons.find((s) => s.id === seasonId && s.user_id === userId) ?? null;
}

function countSeasonEntries(seasonId: number): number {
  return cropEntries.filter((e) => e.season_id === seasonId).length;
}

function sortSeasonsForUser(
  userSeasons: CropSeasonRecord[]
): Array<CropSeasonRecord & { entry_count: number }> {
  return [...userSeasons]
    .sort((a, b) => {
      const statusA = a.status === "active" ? 0 : 1;
      const statusB = b.status === "active" ? 0 : 1;
      if (statusA !== statusB) return statusA - statusB;
      if (a.planted_on !== b.planted_on) return b.planted_on.localeCompare(a.planted_on);
      return b.id - a.id;
    })
    .map((s) => ({ ...s, entry_count: countSeasonEntries(s.id) }));
}

function csvCell(value: unknown): string {
  let str = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
});

const app = express();
app.set("trust proxy", 1);
app.engine("ejs", ejs.renderFile);
app.set("view engine", "ejs");
app.set("views", resolveProjectPath("views"));

app.use("/static", express.static(resolveProjectPath("static")));
app.use("/assets/aistudio", express.static(resolveProjectPath("public", "assets", "aistudio")));
app.use("/assets", express.static(resolveProjectPath("src", "assets")));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(express.json({ limit: "25mb" }));

// Signed cookie-backed server-side session + Indian multi-language middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  let sid = rawToken ? verifySignedSessionId(rawToken) : null;
  let sessionData = sid ? sessions.get(sid) : undefined;

  if (!sessionData) {
    sid = crypto.randomBytes(24).toString("hex");
    sessionData = { id: sid, flashes: [], createdAt: Date.now() };
    sessions.set(sid, sessionData);
    setSessionCookie(req, res, sid);
  }

  const currentUser = sessionData.userId
    ? users.find((u) => u.id === sessionData!.userId) ?? null
    : null;
  const cookieLang = cookies[LANG_COOKIE_NAME] ? normalizeLang(cookies[LANG_COOKIE_NAME]) : null;
  const activeLang: LangCode = cookieLang ?? currentUser?.preferred_lang ?? "en";

  (req as SessionRequest).sessionData = sessionData;
  res.locals.currentUserId = currentUser ? currentUser.id : null;
  res.locals.currentUser = currentUser;
  res.locals.firebaseClientConfig = firebaseClientConfig;
  res.locals.lang = activeLang;
  res.locals.t = getTranslations(activeLang);
  res.locals.languages = SUPPORTED_LANGUAGES;
  res.locals.currentPath = req.path;
  res.locals.flashes = sessionData.flashes;
  sessionData.flashes = [];
  next();
});

// Same-origin check on state-changing requests
app.use((req: Request, res: Response, next: NextFunction) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    next();
    return;
  }
  const expectedHostRaw = req.get("x-forwarded-host") || req.get("host");
  const expectedHost = expectedHostRaw ? expectedHostRaw.split(",")[0].trim().toLowerCase() : "";
  const originHeader = req.get("origin");
  if (originHeader && expectedHost) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (originHost !== expectedHost) {
        res.status(403).json({ error: "Cross-origin state mutation blocked." });
        return;
      }
    } catch {
      res.status(403).json({ error: "Invalid Origin header." });
      return;
    }
  }
  next();
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    runtime: process.env.VERCEL ? "vercel" : "node",
    viewsReady: fs.existsSync(resolveProjectPath("views", "landing.ejs")),
    staticReady: fs.existsSync(resolveProjectPath("static", "styles.css")),
  });
});

app.get("/", (_req: Request, res: Response) => {
  res.render("landing");
});

app.post("/language", (req: Request, res: Response) => {
  const lang = normalizeLang(req.body?.lang);
  setLangCookie(req, res, lang);
  const sess = getSession(req);
  if (sess.userId) {
    const user = users.find((u) => u.id === sess.userId);
    if (user) {
      user.preferred_lang = lang;
    }
  }
  if (req.headers.accept?.includes("application/json")) {
    res.json({ ok: true, lang });
    return;
  }
  const nextRaw = typeof req.body?.next === "string" ? req.body.next.trim() : "/";
  const safeTarget =
    nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.includes("\\") ? nextRaw : "/";
  res.redirect(safeTarget);
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    googleAuthConfigured: Boolean(firebaseClientConfig && firebaseAdminApp),
    modelReady: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
});

app.get("/register", (req: Request, res: Response) => {
  const sess = getSession(req);
  if (sess.userId && users.some((u) => u.id === sess.userId)) {
    res.redirect("/dashboard");
    return;
  }
  res.render("auth", {
    mode: "register",
    firebaseClientConfig,
    nextParam: typeof req.query.next === "string" ? req.query.next : "",
  });
});

app.post("/register", (req: Request, res: Response) => {
  const sess = getSession(req);
  if (sess.userId && users.some((u) => u.id === sess.userId)) {
    res.redirect("/dashboard");
    return;
  }
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  if (!name || name.length > 80) {
    flash(req, "Enter your name (up to 80 characters).", "error");
    res.redirect("/register");
    return;
  }
  if (!email || email.length > 254 || !email.includes("@")) {
    flash(req, "Enter a valid email address.", "error");
    res.redirect("/register");
    return;
  }
  if (password.length < 8) {
    flash(req, "Your password must be at least 8 characters.", "error");
    res.redirect("/register");
    return;
  }
  if (users.some((u) => u.email.toLowerCase() === email)) {
    flash(req, "An account with that email already exists.", "error");
    res.redirect("/register");
    return;
  }

  const user: UserRecord = {
    id: nextUserId++,
    name,
    email,
    password_hash: bcrypt.hashSync(password, 10),
    auth_provider: "local",
    farm_name: "",
    state: "",
    district: "",
    soil_type: "",
    preferred_lang: (res.locals.lang as LangCode) || "en",
    preferred_unit: "acres",
    created_at: new Date().toISOString(),
  };
  users.push(user);

  const newSid = crypto.randomBytes(24).toString("hex");
  sessions.delete(sess.id);
  sessions.set(newSid, { id: newSid, userId: user.id, flashes: [], createdAt: Date.now() });
  setSessionCookie(req, res, newSid);

  res.redirect("/dashboard");
});

app.get("/login", (req: Request, res: Response) => {
  const sess = getSession(req);
  if (sess.userId && users.some((u) => u.id === sess.userId)) {
    res.redirect("/dashboard");
    return;
  }
  res.render("auth", {
    mode: "login",
    firebaseClientConfig,
    nextParam: typeof req.query.next === "string" ? req.query.next : "",
  });
});

app.post("/login", (req: Request, res: Response) => {
  const sess = getSession(req);
  if (sess.userId && users.some((u) => u.id === sess.userId)) {
    res.redirect("/dashboard");
    return;
  }
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = users.find((u) => u.email.toLowerCase() === email);

  if (!user || user.auth_provider !== "local" || !bcrypt.compareSync(password, user.password_hash)) {
    flash(req, "Email or password is incorrect.", "error");
    res.redirect("/login");
    return;
  }

  const newSid = crypto.randomBytes(24).toString("hex");
  sessions.delete(sess.id);
  sessions.set(newSid, { id: newSid, userId: user.id, flashes: [], createdAt: Date.now() });
  setSessionCookie(req, res, newSid);

  res.redirect(safeNextRedirect(req.query.next));
});

app.post("/auth/quick-login", (req: Request, res: Response) => {
  seedDemoData();
  const demoUser = users.find((u) => u.email === DEMO_EMAIL);
  if (!demoUser) {
    flash(req, "Demo account could not be initialized.", "error");
    res.redirect("/login");
    return;
  }

  const sess = getSession(req);
  const newSid = crypto.randomBytes(24).toString("hex");
  sessions.delete(sess.id);
  sessions.set(newSid, {
    id: newSid,
    userId: demoUser.id,
    flashes: [{ category: "success", message: `Signed in as ${demoUser.name} (Quick demo login).` }],
    createdAt: Date.now(),
  });
  setSessionCookie(req, res, newSid);

  res.redirect(safeNextRedirect(req.query.next));
});

app.post("/auth/firebase", async (req: Request, res: Response) => {
  if (!firebaseAdminApp) {
    res.status(503).json({ error: "Google sign-in is not configured on this server." });
    return;
  }
  const idToken = typeof req.body?.idToken === "string" ? req.body.idToken.trim() : "";
  if (!idToken) {
    res.status(400).json({ error: "Missing Google sign-in token." });
    return;
  }

  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(idToken);
    const email = typeof decoded.email === "string" ? decoded.email.trim().toLowerCase() : "";
    if (!email || decoded.email_verified !== true) {
      res.status(401).json({ error: "A verified Google email address is required." });
      return;
    }

    const displayName =
      typeof decoded.name === "string" && decoded.name.trim()
        ? decoded.name.trim().slice(0, 80)
        : email.split("@")[0].slice(0, 80);

    let user = users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      user = {
        id: nextUserId++,
        name: displayName,
        email,
        password_hash: bcrypt.hashSync(crypto.randomBytes(24).toString("hex"), 10),
        auth_provider: "google",
        farm_name: "",
        state: "",
        district: "",
        soil_type: "",
        preferred_lang: (res.locals.lang as LangCode) || "en",
        preferred_unit: "acres",
        created_at: new Date().toISOString(),
      };
      users.push(user);
    }

    const sess = getSession(req);
    const newSid = crypto.randomBytes(24).toString("hex");
    sessions.delete(sess.id);
    sessions.set(newSid, {
      id: newSid,
      userId: user.id,
      flashes: [{ category: "success", message: `Welcome, ${user.name}.` }],
      createdAt: Date.now(),
    });
    setSessionCookie(req, res, newSid);

    res.json({ ok: true, redirect: safeNextRedirect(req.body?.next) });
  } catch (err) {
    console.error("Firebase ID token verification failed:", err instanceof Error ? err.message : err);
    res.status(401).json({ error: "Could not verify Google sign-in token." });
  }
});

app.post("/logout", requireLogin, (req: Request, res: Response) => {
  const sess = getSession(req);
  sessions.delete(sess.id);
  clearSessionCookie(req, res);
  res.redirect("/");
});

app.get("/dashboard", requireLogin, (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const user = users.find((u) => u.id === userId)!;
  const allUserDetections = detections
    .filter((d) => d.user_id === user.id)
    .sort((a, b) => b.id - a.id);
  const userDetections = allUserDetections.slice(0, 8);
  const allUserSeasons = cropSeasons.filter((s) => s.user_id === user.id);
  const userSeasons = sortSeasonsForUser(allUserSeasons).slice(0, 6);
  const activeSeasons = allUserSeasons
    .filter((s) => s.status === "active")
    .sort((a, b) => b.planted_on.localeCompare(a.planted_on));

  const seasonIds = new Set(allUserSeasons.map((s) => s.id));
  const totalCost = cropEntries
    .filter((e) => seasonIds.has(e.season_id))
    .reduce((sum, e) => sum + (e.cost ?? 0), 0);
  const totalWeeds = allUserDetections.reduce((sum, d) => sum + d.weed_count, 0);
  const totalCrops = allUserDetections.reduce((sum, d) => sum + d.crop_count, 0);
  const overallWeedToCropRatio = computeWeedToCropRatio(totalWeeds, totalCrops);
  const avgWeedsPerScan = allUserDetections.length ? totalWeeds / allUserDetections.length : 0;
  const overallSeverity =
    allUserDetections.length === 0
      ? "Low"
      : computeInfestationLevel(Math.round(avgWeedsPerScan), Math.max(1, Math.round(totalCrops / allUserDetections.length)));
  const studioCount = studioCreations.filter((c) => c.user_id === user.id).length;

  res.render("dashboard", {
    user,
    detections: userDetections,
    allDetectionCount: allUserDetections.length,
    seasons: userSeasons,
    activeSeasons,
    totalCost,
    totalWeeds,
    totalCrops,
    overallWeedToCropRatio,
    overallSeverity,
    studioCount,
    modelReady: true,
    modelStatus: getModelStatus(),
    defaultWeedLabels: DEFAULT_WEED_SPECIES.map((s) => s.identity).join(", "),
  });
});

app.get("/profile", requireLogin, (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const user = users.find((u) => u.id === userId)!;
  const userSeasons = cropSeasons.filter((s) => s.user_id === user.id);
  const seasonIds = new Set(userSeasons.map((s) => s.id));
  const entryCount = cropEntries.filter((e) => seasonIds.has(e.season_id)).length;
  const detectionCount = detections.filter((d) => d.user_id === user.id).length;
  const studioCount = studioCreations.filter((c) => c.user_id === user.id).length;

  res.render("profile", {
    user,
    indianStates: INDIAN_STATES,
    soilTypes: INDIAN_SOIL_TYPES,
    areaUnits: Array.from(AREA_UNITS),
    stats: {
      seasonCount: userSeasons.length,
      entryCount,
      detectionCount,
      studioCount,
    },
  });
});

app.post("/profile", requireLogin, (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const user = users.find((u) => u.id === userId)!;

  const name = String(req.body.name || "").trim();
  const farmName = String(req.body.farm_name || "").trim();
  const state = String(req.body.state || "").trim();
  const district = String(req.body.district || "").trim();
  const soilType = String(req.body.soil_type || "").trim();
  const preferredLang = normalizeLang(req.body.preferred_lang);
  const preferredUnit = String(req.body.preferred_unit || "acres").trim();

  if (!name || name.length > 80) {
    flash(req, "Enter a valid display name (up to 80 characters).", "error");
    res.redirect("/profile");
    return;
  }
  if (farmName.length > 120 || state.length > 80 || district.length > 80 || soilType.length > 60) {
    flash(req, "One of your farm profile fields is too long.", "error");
    res.redirect("/profile");
    return;
  }
  if (!AREA_UNITS.has(preferredUnit)) {
    flash(req, "Choose a supported land area unit.", "error");
    res.redirect("/profile");
    return;
  }

  user.name = name;
  user.farm_name = farmName;
  user.state = state;
  user.district = district;
  user.soil_type = soilType;
  user.preferred_lang = preferredLang;
  user.preferred_unit = preferredUnit;
  setLangCookie(req, res, preferredLang);

  flash(req, "Profile & regional preferences saved.", "success");
  res.redirect("/profile");
});

app.get("/studio", requireLogin, (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const user = users.find((u) => u.id === userId)!;
  const creations = studioCreations
    .filter((c) => c.user_id === userId)
    .sort((a, b) => b.id - a.id)
    .slice(0, 12);
  const recentScans = detections
    .filter((d) => d.user_id === userId)
    .sort((a, b) => b.id - a.id)
    .slice(0, 4);

  res.render("studio", {
    user,
    creations,
    recentScans,
  });
});

app.get("/studio/image/:creation_id", requireLogin, (req: Request, res: Response) => {
  const creationId = Number(req.params.creation_id);
  const row = Number.isInteger(creationId)
    ? studioCreations.find((c) => c.id === creationId && c.user_id === getSession(req).userId!)
    : undefined;
  if (!row) {
    res.status(404).send("Studio visual not found.");
    return;
  }
  const stored = uploadedImages.get(row.image_key);
  if (!stored) {
    res.status(404).send("Studio visual not found.");
    return;
  }
  res.type(stored.mimetype).send(stored.buffer);
});

app.post(
  "/api/studio/image",
  requireLogin,
  upload.single("image"),
  async (req: Request, res: Response) => {
    const userId = getSession(req).userId!;
    const mode = req.body?.mode === "edit" ? "edit" : "create";
    const prompt = String(req.body?.prompt || "").trim();
    const aspectRatioRaw = String(req.body?.aspectRatio || "1:1").trim();
    const imageSizeRaw = String(req.body?.imageSize || "1K").trim();
    const useSearch = req.body?.useSearch === "true";

    const allowedRatios = new Set(["1:1", "3:4", "4:3", "9:16", "16:9", "1:4", "4:1"]);
    const allowedSizes = new Set(["1K", "2K", "4K"]);
    const aspectRatio = allowedRatios.has(aspectRatioRaw) ? aspectRatioRaw : "1:1";
    const imageSize = allowedSizes.has(imageSizeRaw) ? imageSizeRaw : "1K";

    if (!prompt || prompt.length > 1000) {
      res.status(400).json({ error: "Enter a prompt between 1 and 1000 characters." });
      return;
    }

    const parts: Array<
      | { text: string }
      | { inlineData: { data: string; mimeType: string } }
    > = [];

    if (mode === "edit") {
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        res.status(400).json({ error: "Upload a JPG, PNG, or WebP photo to edit." });
        return;
      }
      if (!resolveSafeImageExt(req.file)) {
        res.status(400).json({ error: "Upload a JPG, PNG, or WebP image." });
        return;
      }
      try {
        const normalized = await sharp(req.file.buffer)
          .rotate()
          .resize({ width: 1280, withoutEnlargement: true })
          .jpeg({ quality: 90 })
          .toBuffer();
        parts.push({
          inlineData: {
            data: normalized.toString("base64"),
            mimeType: "image/jpeg",
          },
        });
      } catch {
        res.status(400).json({ error: "That file is not a valid image." });
        return;
      }
    }

    parts.push({ text: prompt });

    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: "gemini-nano-banana-2.1",
        contents: { parts },
        config: {
          imageConfig: {
            aspectRatio,
            imageSize,
          },
          ...(useSearch
            ? {
                tools: [
                  {
                    googleSearch: {
                      searchTypes: {
                        webSearch: {},
                        imageSearch: {},
                      },
                    },
                  },
                ],
              }
            : {}),
        },
      });

      let imageBase64 = "";
      let mimeType = "image/png";
      let caption = "";

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data && !imageBase64) {
          imageBase64 = part.inlineData.data;
          mimeType = part.inlineData.mimeType || "image/png";
        } else if (part.text) {
          caption += (caption ? "\n" : "") + part.text;
        }
      }

      if (!imageBase64) {
        res.status(502).json({
          error: "The model returned text without an image. Try refining your visual prompt.",
        });
        return;
      }

      const buffer = Buffer.from(imageBase64, "base64");
      const ext = mimeType.includes("jpeg") ? ".jpg" : mimeType.includes("webp") ? ".webp" : ".png";
      const imageKey = `studio_${crypto.randomUUID().replace(/-/g, "")}${ext}`;
      uploadedImages.set(imageKey, { buffer, mimetype: mimeType });

      const creationId = nextStudioId++;
      studioCreations.push({
        id: creationId,
        user_id: userId,
        mode,
        prompt,
        aspect_ratio: aspectRatio,
        image_size: imageSize,
        model: "gemini-nano-banana-2.1",
        image_key: imageKey,
        caption: caption.trim(),
        created_at: new Date().toISOString(),
      });

      res.json({
        ok: true,
        id: creationId,
        mode,
        model: "gemini-nano-banana-2.1",
        aspectRatio,
        imageSize,
        caption: caption.trim(),
        imageUrl: `/studio/image/${creationId}`,
        imageDataUrl: `data:${mimeType};base64,${imageBase64}`,
      });
    } catch (err) {
      if (err instanceof DetectionApiError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("Studio image generation failed:", errMsg);
      if (
        errMsg.includes("PERMISSION_DENIED") ||
        errMsg.includes("API_KEY_INVALID") ||
        errMsg.includes("403") ||
        errMsg.includes("400")
      ) {
        res.status(403).json({
          error:
            "Image generation with gemini-nano-banana-2.1 requires a billing-enabled Gemini API key. Check Settings > Secrets to select or update your API key.",
        });
        return;
      }
      if (errMsg.includes("RESOURCE_EXHAUSTED") || errMsg.includes("429")) {
        res.status(429).json({
          error:
            "Quota reached for gemini-nano-banana-2.1. Upgrade or select a paid API key in Settings > Secrets, or try again shortly.",
        });
        return;
      }
      res.status(502).json({ error: "Could not render visual right now. Please try again." });
    }
  }
);

app.post("/api/search-advisory", requireLogin, async (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const user = users.find((u) => u.id === userId)!;
  const queryText = String(req.body?.query || "").trim();
  const lang = (res.locals.lang as LangCode) || user.preferred_lang || "en";
  const langMeta = getLanguageMeta(lang);

  if (!queryText || queryText.length < 3 || queryText.length > 500) {
    res.status(400).json({ error: "Enter an agronomy or farming question (3–500 characters)." });
    return;
  }

  try {
    const ai = getGeminiClient();
    const regionContext = [
      user.state ? `State/Region: ${user.state}, India` : "Region: India",
      user.district ? `District: ${user.district}` : "",
      user.soil_type ? `Soil: ${user.soil_type}` : "",
    ]
      .filter(Boolean)
      .join(". ");

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: queryText,
      config: {
        tools: [{ googleSearch: {} }],
        systemInstruction: [
          "You are a trusted Indian agricultural advisor helping farmers with practical, safe, up-to-date crop, weed, weather, scheme, and mandi guidance.",
          regionContext,
          `Respond clearly and concisely in ${langMeta.aiLanguageName} (${langMeta.nativeName}).`,
          "Include actionable steps, Indian units (acres/hectares, quintals, ₹), and cite current facts from Google Search results.",
        ].join(" "),
      },
    });

    const answer = (response.text ?? "").trim();
    const groundingMeta = response.candidates?.[0]?.groundingMetadata;
    const rawChunks = groundingMeta?.groundingChunks ?? [];
    const sources: Array<{ title: string; uri: string }> = [];
    const seenUris = new Set<string>();

    for (const chunk of rawChunks) {
      const uri = chunk?.web?.uri;
      if (typeof uri === "string" && uri.startsWith("http") && !seenUris.has(uri)) {
        seenUris.add(uri);
        sources.push({
          title: typeof chunk.web?.title === "string" && chunk.web.title ? chunk.web.title : uri,
          uri,
        });
      }
    }

    res.json({
      ok: true,
      answer: answer || "No advisory text returned for this query.",
      sources: sources.slice(0, 8),
      queries: groundingMeta?.webSearchQueries ?? [],
      language: langMeta.nativeName,
    });
  } catch (err) {
    if (err instanceof DetectionApiError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("Search grounding advisory failed:", errMsg);
    if (errMsg.includes("API_KEY_INVALID") || errMsg.includes("PERMISSION_DENIED") || errMsg.includes("403")) {
      res.status(502).json({
        error: "Gemini API key was rejected. Please verify your API key in Settings > Secrets.",
      });
      return;
    }
    if (errMsg.includes("RESOURCE_EXHAUSTED") || errMsg.includes("429")) {
      res.status(429).json({
        error: "Search advisory quota is temporarily busy. Please wait a moment and try again.",
      });
      return;
    }
    res.status(502).json({ error: "Could not complete live search right now. Please try again." });
  }
});

app.get("/seasons", requireLogin, (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const rows = sortSeasonsForUser(cropSeasons.filter((s) => s.user_id === userId));
  res.render("seasons", { seasons: rows });
});

app.get("/seasons/new", requireLogin, (req: Request, res: Response) => {
  const user = users.find((u) => u.id === getSession(req).userId!);
  res.render("season_new", { form: { area_unit: user?.preferred_unit || "acres" } });
});

app.post(
  "/seasons/new",
  requireLogin,
  upload.single("image"),
  async (req: Request, res: Response) => {
    const userId = getSession(req).userId!;
    const cropName = String(req.body.crop_name || "").trim();
    const variety = String(req.body.variety || "").trim();
    const fieldName = String(req.body.field_name || "").trim();
    const areaUnit = String(req.body.area_unit || "acres").trim();
    const openingNotes = String(req.body.opening_notes || "").trim();

    try {
      const plantedOn = parseIsoDate(String(req.body.planted_on || ""), "Planting date", true);
      const expectedHarvest = parseIsoDate(
        String(req.body.expected_harvest_on || ""),
        "Expected harvest date"
      );
      const areaText = String(req.body.area || "").trim();
      const area = areaText ? Number(areaText) : null;
      if (area !== null && (!Number.isFinite(area) || area <= 0 || area > 1_000_000)) {
        throw new Error("Field size must be greater than zero.");
      }
      if (expectedHarvest && expectedHarvest < plantedOn) {
        throw new Error("Expected harvest date cannot be before planting.");
      }
      if (!cropName || cropName.length > 100) {
        throw new Error("Enter a crop name (up to 100 characters).");
      }
      if (variety.length > 100 || fieldName.length > 100 || openingNotes.length > 3000) {
        throw new Error("Please shorten one of the season details.");
      }
      if (!AREA_UNITS.has(areaUnit)) {
        throw new Error("Choose a supported field-size unit.");
      }
      const imageName = await saveUploadedImage(req.file);

      const now = new Date().toISOString();
      const season: CropSeasonRecord = {
        id: nextSeasonId++,
        user_id: userId,
        crop_name: cropName,
        variety,
        field_name: fieldName,
        area,
        area_unit: areaUnit,
        planted_on: plantedOn,
        expected_harvest_on: expectedHarvest,
        status: "active",
        opening_notes: openingNotes,
        closing_notes: "",
        harvest_quantity: null,
        harvest_unit: "",
        completed_on: "",
        created_at: now,
      };
      cropSeasons.push(season);

      cropEntries.push({
        id: nextEntryId++,
        season_id: season.id,
        entry_type: "planting",
        title: "Season started",
        notes: openingNotes,
        entry_date: plantedOn,
        image_name: imageName,
        cost: null,
        quantity: null,
        quantity_unit: "",
        weed_count: null,
        detection_id: null,
        created_at: now,
      });

      flash(req, "Your crop season has started. Add field notes as it grows.", "success");
      res.redirect(`/seasons/${season.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start season.";
      flash(req, message, "error");
      res.status(400).render("season_new", { form: req.body });
    }
  }
);

app.get("/seasons/:season_id", requireLogin, (req: Request, res: Response) => {
  const seasonId = Number(req.params.season_id);
  const season = Number.isInteger(seasonId)
    ? getSeasonForUser(seasonId, getSession(req).userId!)
    : null;
  if (!season) {
    res.status(404).send("Season not found.");
    return;
  }

  const entries = cropEntries
    .filter((e) => e.season_id === season.id)
    .sort((a, b) => {
      if (a.entry_date !== b.entry_date) return b.entry_date.localeCompare(a.entry_date);
      return b.id - a.id;
    });

  const summary = {
    entry_count: entries.length,
    scan_count: entries.filter((e) => e.entry_type === "weed_scan").length,
    weeds_found: entries
      .filter((e) => e.entry_type === "weed_scan")
      .reduce((sum, e) => sum + (e.weed_count ?? 0), 0),
    total_cost: entries.reduce((sum, e) => sum + (e.cost ?? 0), 0),
  };

  res.render("season_detail", {
    season,
    entries,
    summary,
    entryTypes: ENTRY_TYPES,
    today: todayIso(),
  });
});

app.post(
  "/seasons/:season_id/entries",
  requireLogin,
  upload.single("image"),
  async (req: Request, res: Response) => {
    const seasonId = Number(req.params.season_id);
    const season = Number.isInteger(seasonId)
      ? getSeasonForUser(seasonId, getSession(req).userId!)
      : null;
    if (!season) {
      res.status(404).send("Season not found.");
      return;
    }
    if (season.status !== "active") {
      flash(req, "This season is complete; its timeline is read-only.", "error");
      res.redirect(`/seasons/${season.id}`);
      return;
    }

    const entryType = String(req.body.entry_type || "");
    let title = String(req.body.title || "").trim();
    const notes = String(req.body.notes || "").trim();

    try {
      const entryDate = parseIsoDate(String(req.body.entry_date || ""), "Entry date", true);
      if (entryDate < season.planted_on) {
        throw new Error("Entry date cannot be before this crop was planted.");
      }
      if (!Object.prototype.hasOwnProperty.call(ENTRY_TYPES, entryType)) {
        throw new Error("Choose a valid field activity.");
      }
      if (title.length > 120 || notes.length > 3000) {
        throw new Error("Please shorten the title or field note.");
      }
      if (!title) {
        title = ENTRY_TYPES[entryType];
      }
      const costText = String(req.body.cost || "").trim();
      const cost = costText ? Number(costText) : null;
      if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 1_000_000_000)) {
        throw new Error("Cost must be zero or more.");
      }
      const quantityText = String(req.body.quantity || "").trim();
      const quantity = quantityText ? Number(quantityText) : null;
      if (
        quantity !== null &&
        (!Number.isFinite(quantity) || quantity < 0 || quantity > 1_000_000_000)
      ) {
        throw new Error("Quantity must be zero or more.");
      }
      const quantityUnit = String(req.body.quantity_unit || "").trim();
      if (quantityUnit.length > 40) {
        throw new Error("Quantity units must be 40 characters or fewer.");
      }
      const imageName = await saveUploadedImage(req.file);
      if (!notes && !imageName && cost === null && quantity === null) {
        throw new Error("Add a note, photo, cost, or quantity to save this entry.");
      }

      cropEntries.push({
        id: nextEntryId++,
        season_id: season.id,
        entry_type: entryType,
        title,
        notes,
        entry_date: entryDate,
        image_name: imageName,
        cost,
        quantity,
        quantity_unit: quantityUnit,
        weed_count: null,
        detection_id: null,
        created_at: new Date().toISOString(),
      });

      flash(req, "Field note added to your crop timeline.", "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save field note.";
      flash(req, message, "error");
    }
    res.redirect(`/seasons/${season.id}`);
  }
);

app.post(
  "/seasons/:season_id/complete",
  requireLogin,
  upload.single("image"),
  async (req: Request, res: Response) => {
    const seasonId = Number(req.params.season_id);
    const season = Number.isInteger(seasonId)
      ? getSeasonForUser(seasonId, getSession(req).userId!)
      : null;
    if (!season) {
      res.status(404).send("Season not found.");
      return;
    }
    if (season.status !== "active") {
      flash(req, "This crop season is already complete.", "error");
      res.redirect(`/seasons/${season.id}`);
      return;
    }

    const closingNotes = String(req.body.closing_notes || "").trim();
    const harvestUnit = String(req.body.harvest_unit || "").trim();

    try {
      const completedOn = parseIsoDate(
        String(req.body.completed_on || ""),
        "Season end date",
        true
      );
      if (completedOn < season.planted_on) {
        throw new Error("Season end date cannot be before the planting date.");
      }
      const latestEntry = cropEntries
        .filter((e) => e.season_id === season.id)
        .map((e) => e.entry_date)
        .sort()
        .pop();
      if (latestEntry && completedOn < latestEntry) {
        throw new Error("Season end date cannot be before its latest field record.");
      }
      if (closingNotes.length > 3000 || harvestUnit.length > 40) {
        throw new Error("Please shorten the season summary or harvest unit.");
      }
      const quantityText = String(req.body.harvest_quantity || "").trim();
      const harvestQuantity = quantityText ? Number(quantityText) : null;
      if (
        harvestQuantity !== null &&
        (!Number.isFinite(harvestQuantity) ||
          harvestQuantity < 0 ||
          harvestQuantity > 1_000_000_000)
      ) {
        throw new Error("Harvest quantity must be zero or more.");
      }
      const imageName = await saveUploadedImage(req.file);

      season.status = "completed";
      season.closing_notes = closingNotes;
      season.harvest_quantity = harvestQuantity;
      season.harvest_unit = harvestUnit;
      season.completed_on = completedOn;

      cropEntries.push({
        id: nextEntryId++,
        season_id: season.id,
        entry_type: "harvest",
        title: "Season completed",
        notes: closingNotes,
        entry_date: completedOn,
        image_name: imageName,
        cost: null,
        quantity: harvestQuantity,
        quantity_unit: harvestUnit,
        weed_count: null,
        detection_id: null,
        created_at: new Date().toISOString(),
      });

      flash(req, "Crop season completed and saved to your field history.", "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not complete season.";
      flash(req, message, "error");
    }
    res.redirect(`/seasons/${season.id}`);
  }
);

app.get("/crop-entry/:entry_id/image", requireLogin, (req: Request, res: Response) => {
  const entryId = Number(req.params.entry_id);
  const entry = Number.isInteger(entryId)
    ? cropEntries.find((e) => e.id === entryId)
    : undefined;
  if (!entry || !entry.image_name) {
    res.status(404).send("Image not found.");
    return;
  }
  const season = getSeasonForUser(entry.season_id, getSession(req).userId!);
  if (!season) {
    res.status(404).send("Image not found.");
    return;
  }
  const stored = uploadedImages.get(entry.image_name);
  if (!stored) {
    res.status(404).send("Image not found.");
    return;
  }
  res.type(stored.mimetype).send(stored.buffer);
});

app.get("/export/csv", requireLogin, (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const userSeasons = cropSeasons.filter((s) => s.user_id === userId);
  const seasonMap = new Map(userSeasons.map((s) => [s.id, s]));

  const lines: string[] = [
    [
      "Season",
      "Field",
      "Status",
      "Date",
      "Activity",
      "Title",
      "Notes",
      "Cost",
      "Quantity",
      "Unit",
      "Weeds Found",
    ]
      .map(csvCell)
      .join(","),
  ];

  const userEntries = cropEntries
    .filter((e) => seasonMap.has(e.season_id))
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date));

  for (const entry of userEntries) {
    const season = seasonMap.get(entry.season_id)!;
    lines.push(
      [
        season.crop_name,
        season.field_name,
        season.status,
        entry.entry_date,
        ENTRY_TYPES[entry.entry_type] || entry.entry_type,
        entry.title,
        entry.notes,
        entry.cost ?? "",
        entry.quantity ?? "",
        entry.quantity_unit,
        entry.weed_count ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="fieldnote_export.csv"');
  res.send(lines.join("\n"));
});

app.get("/recognize", requireLogin, (req: Request, res: Response) => {
  const userId = getSession(req).userId!;
  const activeSeasons = cropSeasons
    .filter((s) => s.user_id === userId && s.status === "active")
    .sort((a, b) => b.planted_on.localeCompare(a.planted_on));
  const selectedSeasonId = typeof req.query.season_id === "string" ? req.query.season_id : "";

  res.render("recognize", {
    modelReady: true,
    modelStatus: getModelStatus(),
    defaultWeedLabels: DEFAULT_WEED_SPECIES.map((s) => s.identity).join(", "),
    activeSeasons,
    selectedSeasonId,
  });
});

function maybeUploadSingleImage(req: Request, res: Response, next: NextFunction): void {
  const ct = (req.headers["content-type"] || "").toLowerCase();
  if (ct.includes("multipart/form-data")) {
    upload.single("image")(req, res, next);
    return;
  }
  next();
}

function extractIncomingImage(req: Request): {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  ext: string;
} | null {
  if (req.file && req.file.buffer && req.file.buffer.length > 0) {
    const ext = resolveSafeImageExt(req.file);
    if (!ext) {
      throw new DetectionApiError("Upload a JPG, PNG, or WebP image.", 400);
    }
    return {
      buffer: req.file.buffer,
      mimetype: req.file.mimetype,
      originalname: req.file.originalname || `scan${ext}`,
      ext,
    };
  }

  const rawBase64 = typeof req.body?.imageBase64 === "string" ? req.body.imageBase64.trim() : "";
  if (!rawBase64) return null;

  let mime = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim().toLowerCase() : "image/jpeg";
  let payload = rawBase64;
  const dataUrlMatch = rawBase64.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    mime = dataUrlMatch[1].toLowerCase();
    payload = dataUrlMatch[2];
  }
  if (!ALLOWED_MIMETYPES.has(mime)) {
    throw new DetectionApiError("Upload a JPG, PNG, or WebP image.", 400);
  }
  const buffer = Buffer.from(payload, "base64");
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
    throw new DetectionApiError("Image must be smaller than 12 MB.", 400);
  }
  const ext = mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : ".jpg";
  const fileName =
    typeof req.body?.fileName === "string" && req.body.fileName.trim()
      ? path.basename(req.body.fileName.trim()).slice(0, 60)
      : `field_scan${ext}`;
  return { buffer, mimetype: mime, originalname: fileName, ext };
}

function formatPlainTextReport(record: DetectionRecord, season: CropSeasonRecord | null): string {
  const r = record.report;
  const lines: string[] = [
    "================================================================",
    `FIELDNOTE — IMAGE ANALYSIS & WEED IDENTIFICATION REPORT`,
    "================================================================",
    `Report Code      : ${r.report_code}`,
    `Analyzed At      : ${r.analyzed_at}`,
    `Image File       : ${r.image_name} (${r.image_width} x ${r.image_height} px)`,
    `Season / Field   : ${season ? `${season.crop_name}${season.field_name ? ` (${season.field_name})` : ""}` : "Standalone scan"}`,
    `Sensitivity      : ${Math.round(r.sensitivity_threshold * 100)}%`,
    "",
    "--- EXECUTIVE SUMMARY ---",
    `Weeds Detected   : ${r.weed_count}`,
    `Crops Detected   : ${r.crop_count}`,
    `Infestation      : ${r.infestation_level}`,
    `Weed Pressure    : ${r.weed_pressure_percent}%`,
    `Crop Condition   : ${r.crop_condition}`,
    `Overview         : ${r.field_summary}`,
    "",
    "--- IDENTIFIED SPECIES BREAKDOWN ---",
  ];

  if (r.species_breakdown.length === 0) {
    lines.push("No weeds or crops detected above the selected confidence threshold.");
  } else {
    r.species_breakdown.forEach((sp, idx) => {
      lines.push(
        `${idx + 1}. ${sp.identity} [${sp.class_name} · ${sp.category.toUpperCase()}] — Count: ${sp.count}, Avg Confidence: ${Math.round(sp.avg_confidence * 100)}%`
      );
      if (sp.identifying_features) lines.push(`   Features : ${sp.identifying_features}`);
      if (sp.management_tip) lines.push(`   Guidance : ${sp.management_tip}`);
    });
  }

  lines.push(
    "",
    "--- RECOMMENDED ACTION PLAN ---",
    `Action Window       : ${r.action_window}`,
    `Mechanical Control  : ${r.mechanical_control}`,
    `Organic / Cultural  : ${r.organic_control}`,
    `Chemical Caution    : ${r.chemical_caution}`,
    `Preventive Measures : ${r.preventive_measures}`,
    "",
    "--- NUMBERED ANNOTATIONS ON RESULT IMAGE ---"
  );

  record.detections_list.forEach((d, idx) => {
    lines.push(
      `#${String(idx + 1).padStart(2, "0")} ${d.identity} (${d.class_name}, ${Math.round(d.confidence * 100)}%) — Box [${d.box.join(", ")}]`
    );
  });

  lines.push("", "Generated by Fieldnote Agronomic Vision.");
  return lines.join("\n");
}

// Issue JWT Bearer token for REST API clients (supports email+password OR active session)
app.post("/api/auth/token", (req: Request, res: Response) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");

  let targetUser: UserRecord | undefined;
  if (email && password) {
    const candidate = users.find((u) => u.email === email);
    if (!candidate || !bcrypt.compareSync(password, candidate.password_hash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }
    targetUser = candidate;
  } else {
    const sessionUserId = getAuthenticatedUserId(req);
    if (!sessionUserId) {
      res.status(401).json({ error: "Provide valid email/password or an active signed-in session." });
      return;
    }
    targetUser = users.find((u) => u.id === sessionUserId);
  }

  if (!targetUser) {
    res.status(401).json({ error: "Account not found." });
    return;
  }

  const { token, expiresAt } = signJwtToken({
    sub: targetUser.id,
    email: targetUser.email,
    name: targetUser.name,
  });

  res.json({
    ok: true,
    token_type: "Bearer",
    access_token: token,
    expires_at: expiresAt,
    user: {
      id: targetUser.id,
      name: targetUser.name,
      email: targetUser.email,
      farm_name: targetUser.farm_name,
      state: targetUser.state,
    },
  });
});

async function saveSingleDetection(params: {
  userId: number;
  imageBuffer: Buffer;
  mimetype: string;
  ext: string;
  originalname: string;
  confidence: number;
  mode: DetectionMode;
  customLabels: string[];
  enginePreference: "auto" | "local_cv" | "gemini";
  lang: LangCode;
  cropSeason: CropSeasonRecord | null;
  manualLat?: unknown;
  manualLng?: unknown;
  locationLabel?: unknown;
}) {
  const safeOrigName = path.basename(params.originalname).slice(0, 60) || `scan${params.ext}`;
  const exifLocation = await extractExifGps(params.imageBuffer);
  const manualLocation = parseManualGps(params.manualLat, params.manualLng, params.locationLabel);
  const location = exifLocation || manualLocation;

  const {
    detections: foundBoxes,
    allRawDetections,
    identifiedWeeds,
    weedCount,
    cropCount,
    weedToCropRatio,
    fieldSummary,
    report: partialReport,
    annotatedJpeg,
    originalResizedJpeg,
    imageWidth,
    imageHeight,
    engine,
  } = await analyzeFieldPhoto(params.imageBuffer, params.confidence, params.lang, safeOrigName, {
    mode: params.mode,
    customLabels: params.customLabels,
    enginePreference: params.enginePreference,
  });

  const origKey = `orig_${crypto.randomUUID().replace(/-/g, "")}.jpg`;
  const resultKey = `${crypto.randomUUID().replace(/-/g, "")}.jpg`;

  uploadedImages.set(origKey, { buffer: originalResizedJpeg, mimetype: "image/jpeg" });
  uploadedImages.set(resultKey, { buffer: annotatedJpeg, mimetype: "image/jpeg" });
  saveImageBufferToDisk(origKey, originalResizedJpeg);
  saveImageBufferToDisk(resultKey, annotatedJpeg);

  const now = new Date().toISOString();
  const detectionId = nextDetectionId++;
  const fullReport: ImageAnalysisReport = {
    report_code: `FN-${String(detectionId).padStart(4, "0")}`,
    ...partialReport,
  };

  const record: DetectionRecord = {
    id: detectionId,
    user_id: params.userId,
    image_name: safeOrigName,
    original_name: origKey,
    result_name: resultKey,
    weed_count: weedCount,
    crop_count: cropCount,
    weed_to_crop_ratio: weedToCropRatio,
    detection_mode: params.mode,
    engine,
    custom_labels: params.customLabels.length ? params.customLabels : undefined,
    location,
    identified_weeds: identifiedWeeds,
    summary: fieldSummary,
    detections_list: foundBoxes,
    all_raw_detections: allRawDetections,
    report: fullReport,
    confidence: params.confidence,
    season_id: params.cropSeason ? params.cropSeason.id : null,
    created_at: now,
  };
  detections.push(record);

  if (params.cropSeason) {
    const weedNamesText =
      identifiedWeeds.length > 0 ? ` Identified: ${identifiedWeeds.join(", ")}.` : "";
    cropEntries.push({
      id: nextEntryId++,
      season_id: params.cropSeason.id,
      entry_type: "weed_scan",
      title:
        identifiedWeeds.length > 0
          ? `Weed scan: ${identifiedWeeds.slice(0, 2).join(", ")}`
          : "Weed identification scan",
      notes: `Field scan found ${weedCount} likely ${weedCount === 1 ? "weed" : "weeds"} and ${cropCount} ${cropCount === 1 ? "crop" : "crops"} (${fullReport.infestation_level} infestation, ratio ${weedToCropRatio}:1).${weedNamesText}`,
      entry_date: todayIso(),
      image_name: resultKey,
      cost: null,
      quantity: null,
      quantity_unit: "",
      weed_count: weedCount,
      detection_id: detectionId,
      created_at: now,
    });
  }

  syncDetectionsToDisk();

  return {
    record,
    annotatedJpeg,
    originalResizedJpeg,
    imageWidth,
    imageHeight,
  };
}

async function handleSingleDetectionRoute(req: Request, res: Response): Promise<void> {
  const userId = getAuthenticatedUserId(req)!;

  let incomingImage: ReturnType<typeof extractIncomingImage>;
  try {
    incomingImage = extractIncomingImage(req);
  } catch (err) {
    if (err instanceof DetectionApiError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: "Could not read the uploaded image." });
    return;
  }

  if (!incomingImage) {
    res.status(400).json({ error: "Choose an image to analyze." });
    return;
  }
  if (incomingImage.buffer.length === 0 || incomingImage.buffer.length > MAX_IMAGE_BYTES) {
    res.status(400).json({ error: "Image must be smaller than 12 MB." });
    return;
  }

  const rawConf = Number(req.body?.confidence ?? "0.25");
  const confidence =
    Number.isFinite(rawConf) && rawConf > 1 ? rawConf / 100 : rawConf;
  if (!Number.isFinite(confidence) || confidence < 0.05 || confidence > 0.95) {
    res.status(400).json({ error: "Confidence must be between 0.05 and 0.95." });
    return;
  }

  const mode: DetectionMode =
    String(req.body?.mode || "multi_species").toLowerCase() === "binary"
      ? "binary"
      : "multi_species";
  const customLabels = sanitizeCustomLabels(req.body?.custom_labels ?? req.body?.customLabels);
  const rawEngine = String(req.body?.engine || "auto").toLowerCase();
  const enginePreference: "auto" | "local_cv" | "gemini" =
    rawEngine === "local_cv" || rawEngine === "gemini" ? rawEngine : "auto";

  const seasonIdText = String(req.body?.season_id || "").trim();
  let cropSeason: CropSeasonRecord | null = null;
  if (seasonIdText) {
    const seasonId = Number(seasonIdText);
    cropSeason = Number.isInteger(seasonId) ? getSeasonForUser(seasonId, userId) : null;
    if (!cropSeason) {
      res.status(404).json({ error: "Choose a valid crop season." });
      return;
    }
    if (cropSeason.status !== "active") {
      res.status(400).json({ error: "Choose an active crop season for this scan." });
      return;
    }
  }

  const lang = (res.locals.lang as LangCode) || "en";

  try {
    const { record, annotatedJpeg, originalResizedJpeg, imageWidth, imageHeight } =
      await saveSingleDetection({
        userId,
        imageBuffer: incomingImage.buffer,
        mimetype: incomingImage.mimetype,
        ext: incomingImage.ext,
        originalname: incomingImage.originalname,
        confidence,
        mode,
        customLabels,
        enginePreference,
        lang,
        cropSeason,
        manualLat: req.body?.latitude,
        manualLng: req.body?.longitude,
        locationLabel: req.body?.location_label,
      });

    res.json({
      ok: true,
      detection_id: record.id,
      detection_mode: record.detection_mode,
      engine: record.engine,
      detections: record.detections_list,
      all_raw_detections: record.all_raw_detections ?? record.detections_list,
      identified_weeds: record.identified_weeds,
      weed_count: record.weed_count,
      crop_count: record.crop_count,
      weed_to_crop_ratio: record.weed_to_crop_ratio ?? 0,
      infestation_level: record.report.infestation_level,
      location: record.location ?? null,
      image_width: imageWidth,
      image_height: imageHeight,
      field_summary: record.summary,
      report: record.report,
      dataset: "ravirajsinh45/crop-and-weed-detection-data-with-bounding-boxes",
      original_image: `data:image/jpeg;base64,${originalResizedJpeg.toString("base64")}`,
      annotated_image: `data:image/jpeg;base64,${annotatedJpeg.toString("base64")}`,
      original_url: `/detection/${record.id}/original`,
      result_url: `/detection/${record.id}/image`,
      report_url: `/detection/${record.id}/report`,
      report_download_url: `/detection/${record.id}/report.txt`,
      csv_export_url: "/api/export",
    });
  } catch (err) {
    if (err instanceof DetectionApiError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    console.error("Detection route error:", err instanceof Error ? err.message : err);
    res.status(500).json({ error: "Could not analyze this image. Please try again." });
  }
}

app.post("/api/recognize", requireLogin, maybeUploadSingleImage, handleSingleDetectionRoute);
app.post("/api/detect", requireLogin, maybeUploadSingleImage, handleSingleDetectionRoute);

// Async batch / video-frame detection queue
app.post("/api/jobs/batch", requireLogin, async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const rawFrames = Array.isArray(req.body?.frames) ? req.body.frames : [];
  if (rawFrames.length === 0 || rawFrames.length > 20) {
    res.status(400).json({ error: "Submit between 1 and 20 frames or images per batch job." });
    return;
  }

  const kind: "batch_images" | "video_frames" =
    req.body?.kind === "video_frames" ? "video_frames" : "batch_images";
  const mode: DetectionMode =
    String(req.body?.mode || "multi_species").toLowerCase() === "binary"
      ? "binary"
      : "multi_species";
  const rawConf = Number(req.body?.confidence ?? "0.25");
  const confidence = Math.min(0.95, Math.max(0.05, Number.isFinite(rawConf) ? (rawConf > 1 ? rawConf / 100 : rawConf) : 0.25));
  const customLabels = sanitizeCustomLabels(req.body?.custom_labels ?? req.body?.customLabels);
  const lang = (res.locals.lang as LangCode) || "en";
  const manualLat = req.body?.latitude;
  const manualLng = req.body?.longitude;
  const locationLabel = req.body?.location_label;

  const decodedFrames: Array<{
    fileName: string;
    buffer: Buffer;
    mimetype: string;
    timestampSec?: number;
  }> = [];

  for (let i = 0; i < rawFrames.length; i++) {
    const item = rawFrames[i] as {
      imageBase64?: unknown;
      fileName?: unknown;
      timestampSec?: unknown;
    };
    const b64 = typeof item?.imageBase64 === "string" ? item.imageBase64.trim() : "";
    if (!b64) continue;
    let mime = "image/jpeg";
    let payload = b64;
    const match = b64.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (match) {
      mime = match[1].toLowerCase();
      payload = match[2];
    }
    if (!ALLOWED_MIMETYPES.has(mime)) continue;
    const buf = Buffer.from(payload, "base64");
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) continue;
    decodedFrames.push({
      fileName:
        typeof item.fileName === "string" && item.fileName.trim()
          ? path.basename(item.fileName.trim()).slice(0, 60)
          : `frame_${String(i + 1).padStart(2, "0")}.jpg`,
      buffer: buf,
      mimetype: mime,
      timestampSec:
        typeof item.timestampSec === "number" && Number.isFinite(item.timestampSec)
          ? Number(item.timestampSec.toFixed(2))
          : undefined,
    });
  }

  if (decodedFrames.length === 0) {
    res.status(400).json({ error: "No valid JPG, PNG, or WebP frames were provided." });
    return;
  }

  const job = enqueueAsyncDetectionJob({
    userId,
    kind,
    mode,
    confidence,
    frames: decodedFrames,
    processFrame: async (frame, index) => {
      const { record, imageWidth, imageHeight } = await saveSingleDetection({
        userId,
        imageBuffer: frame.buffer,
        mimetype: frame.mimetype,
        ext: ".jpg",
        originalname: frame.fileName,
        confidence,
        mode,
        customLabels,
        enginePreference: "local_cv",
        lang,
        cropSeason: null,
        manualLat,
        manualLng,
        locationLabel: locationLabel || (frame.timestampSec !== undefined ? `Video @ ${frame.timestampSec}s` : undefined),
      });
      return {
        index,
        fileName: record.image_name,
        timestampSec: frame.timestampSec,
        detection_id: record.id,
        weed_count: record.weed_count,
        crop_count: record.crop_count,
        weed_to_crop_ratio: record.weed_to_crop_ratio ?? 0,
        infestation_level: record.report.infestation_level,
        identified_weeds: record.identified_weeds,
        detections: record.detections_list,
        all_raw_detections: record.all_raw_detections ?? record.detections_list,
        result_url: `/detection/${record.id}/image`,
        original_url: `/detection/${record.id}/original`,
        report_url: `/detection/${record.id}/report`,
        image_width: imageWidth,
        image_height: imageHeight,
      };
    },
  });

  res.status(202).json({
    ok: true,
    job_id: job.id,
    status: job.status,
    total_frames: job.total_frames,
    poll_url: `/api/jobs/${job.id}`,
  });
});

app.get("/api/jobs", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  res.json({
    ok: true,
    jobs: listAsyncJobsForUser(userId),
  });
});

app.get("/api/jobs/:jobId", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const jobId = String(req.params.jobId || "");
  const job = getAsyncJobForUser(jobId, userId);
  if (!job) {
    res.status(404).json({ error: "Job not found." });
    return;
  }
  res.json({ ok: true, job });
});

// Field Analytics & History API (powers Chart.js & Leaflet.js)
app.get("/api/history", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const userDetections = detections
    .filter((d) => d.user_id === userId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const totalWeeds = userDetections.reduce((sum, d) => sum + d.weed_count, 0);
  const totalCrops = userDetections.reduce((sum, d) => sum + d.crop_count, 0);
  const overallRatio = computeWeedToCropRatio(totalWeeds, totalCrops);
  const avgWeeds = userDetections.length ? totalWeeds / userDetections.length : 0;
  const overallSeverity =
    userDetections.length === 0
      ? "Low"
      : computeInfestationLevel(
          Math.round(avgWeeds),
          Math.max(1, Math.round(totalCrops / userDetections.length))
        );

  const speciesTotals = new Map<string, number>();
  for (const det of userDetections) {
    const breakdown = det.report?.species_breakdown || [];
    for (const sp of breakdown) {
      if (sp.class_name === "Weed") {
        speciesTotals.set(sp.identity, (speciesTotals.get(sp.identity) || 0) + sp.count);
      }
    }
  }

  const speciesDistribution = Array.from(speciesTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([label, count]) => ({ label, count }));

  const history = userDetections.map((d) => ({
    id: d.id,
    report_code: d.report?.report_code || `FN-${String(d.id).padStart(4, "0")}`,
    image_name: d.image_name,
    weed_count: d.weed_count,
    crop_count: d.crop_count,
    weed_to_crop_ratio: d.weed_to_crop_ratio ?? computeWeedToCropRatio(d.weed_count, d.crop_count),
    infestation_level: d.report?.infestation_level || "Low",
    weed_pressure_percent: d.report?.weed_pressure_percent ?? 0,
    detection_mode: d.detection_mode || "multi_species",
    engine: d.engine || "Local CV Fallback",
    confidence: d.confidence,
    identified_weeds: d.identified_weeds,
    location: d.location ?? null,
    created_at: d.created_at,
    result_url: `/detection/${d.id}/image`,
    report_url: `/detection/${d.id}/report`,
  }));

  res.json({
    ok: true,
    summary: {
      total_scans: userDetections.length,
      total_weeds: totalWeeds,
      total_crops: totalCrops,
      weed_to_crop_ratio: overallRatio,
      infestation_severity: overallSeverity,
      geotagged_scans: history.filter((h) => Boolean(h.location)).length,
    },
    model_status: getModelStatus(),
    species_distribution: speciesDistribution,
    history,
  });
});

// Update or drop manual GPS pin for a detection scan on the Leaflet field map
app.patch("/api/detections/:detection_id/location", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const detectionId = Number(req.params.detection_id);
  const record = Number.isInteger(detectionId)
    ? detections.find((d) => d.id === detectionId && d.user_id === userId)
    : undefined;
  if (!record) {
    res.status(404).json({ error: "Detection scan not found." });
    return;
  }

  const parsed = parseManualGps(req.body?.latitude, req.body?.longitude, req.body?.label);
  if (!parsed) {
    res.status(400).json({ error: "Provide valid latitude (-90..90) and longitude (-180..180)." });
    return;
  }
  record.location = parsed;
  syncDetectionsToDisk();
  res.json({ ok: true, detection_id: record.id, location: record.location });
});

// CSV Export of weed detection summaries & GPS hotspots
app.get("/api/export", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const userDetections = detections
    .filter((d) => d.user_id === userId)
    .sort((a, b) => b.id - a.id);

  const lines: string[] = [
    [
      "Report Code",
      "Timestamp",
      "Image Name",
      "Mode",
      "Engine",
      "Confidence Threshold",
      "Weed Count",
      "Crop Count",
      "Weed-to-Crop Ratio",
      "Infestation Severity",
      "Weed Pressure %",
      "Identified Species",
      "Latitude",
      "Longitude",
      "GPS Source",
      "Field Label",
    ]
      .map(csvCell)
      .join(","),
  ];

  for (const det of userDetections) {
    const ratio = det.weed_to_crop_ratio ?? computeWeedToCropRatio(det.weed_count, det.crop_count);
    lines.push(
      [
        det.report?.report_code || `FN-${String(det.id).padStart(4, "0")}`,
        det.created_at,
        det.image_name,
        det.detection_mode || "multi_species",
        det.engine || "Local CV",
        det.confidence,
        det.weed_count,
        det.crop_count,
        ratio,
        det.report?.infestation_level || "Low",
        det.report?.weed_pressure_percent ?? 0,
        (det.identified_weeds || []).join("; "),
        det.location?.latitude ?? "",
        det.location?.longitude ?? "",
        det.location?.source ?? "",
        det.location?.label ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="fieldnote_weed_detections.csv"');
  res.send(lines.join("\n"));
});

// Native HTML form fallback for weed image analysis (redirects straight to the full report page)
app.post(
  "/recognize",
  requireLogin,
  upload.single("image"),
  async (req: Request, res: Response) => {
    const userId = getAuthenticatedUserId(req)!;
    try {
      const incomingImage = extractIncomingImage(req);
      if (!incomingImage) {
        flash(req, "Choose an image to analyze.", "error");
        res.redirect("/recognize");
        return;
      }
      const rawConf = Number(req.body?.confidence ?? "25");
      const confidence = rawConf > 1 ? Math.min(0.95, Math.max(0.05, rawConf / 100)) : Math.min(0.95, Math.max(0.05, rawConf));
      const mode: DetectionMode =
        String(req.body?.mode || "multi_species").toLowerCase() === "binary"
          ? "binary"
          : "multi_species";
      const customLabels = sanitizeCustomLabels(req.body?.custom_labels);
      const seasonIdText = String(req.body?.season_id || "").trim();
      const seasonId = seasonIdText ? Number(seasonIdText) : NaN;
      const cropSeason = Number.isInteger(seasonId) ? getSeasonForUser(seasonId, userId) : null;
      const lang = (res.locals.lang as LangCode) || "en";

      const { record } = await saveSingleDetection({
        userId,
        imageBuffer: incomingImage.buffer,
        mimetype: incomingImage.mimetype,
        ext: incomingImage.ext,
        originalname: incomingImage.originalname,
        confidence,
        mode,
        customLabels,
        enginePreference: "auto",
        lang,
        cropSeason: cropSeason && cropSeason.status === "active" ? cropSeason : null,
        manualLat: req.body?.latitude,
        manualLng: req.body?.longitude,
        locationLabel: req.body?.location_label,
      });

      res.redirect(`/detection/${record.id}/report`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not analyze this image.";
      flash(req, msg, "error");
      res.redirect("/recognize");
    }
  }
);

app.get("/detection/:detection_id/report", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const detectionId = Number(req.params.detection_id);
  const record = Number.isInteger(detectionId)
    ? detections.find((d) => d.id === detectionId && d.user_id === userId)
    : undefined;
  if (!record) {
    res.status(404).send("Analysis report not found.");
    return;
  }
  const user = users.find((u) => u.id === userId)!;
  const season = record.season_id ? getSeasonForUser(record.season_id, userId) : null;
  res.render("detection_report", {
    user,
    record,
    season,
  });
});

app.get("/detection/:detection_id/report.txt", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const detectionId = Number(req.params.detection_id);
  const record = Number.isInteger(detectionId)
    ? detections.find((d) => d.id === detectionId && d.user_id === userId)
    : undefined;
  if (!record) {
    res.status(404).send("Analysis report not found.");
    return;
  }
  const season = record.season_id ? getSeasonForUser(record.season_id, userId) : null;
  const content = formatPlainTextReport(record, season);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="fieldnote-report-${record.report.report_code.toLowerCase()}.txt"`
  );
  res.send(content);
});

app.get("/detection/:detection_id/image", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const detectionId = Number(req.params.detection_id);
  const row = Number.isInteger(detectionId)
    ? detections.find((d) => d.id === detectionId && d.user_id === userId)
    : undefined;
  if (!row) {
    res.status(404).send("Detection image not found.");
    return;
  }
  const stored = uploadedImages.get(row.result_name);
  if (!stored) {
    const diskBuf = loadImageBufferFromDisk(row.result_name);
    if (!diskBuf) {
      res.status(404).send("Detection image not found.");
      return;
    }
    res.type("image/jpeg").send(diskBuf);
    return;
  }
  res.type("image/jpeg").send(stored.buffer);
});

app.get("/detection/:detection_id/original", requireLogin, (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req)!;
  const detectionId = Number(req.params.detection_id);
  const row = Number.isInteger(detectionId)
    ? detections.find((d) => d.id === detectionId && d.user_id === userId)
    : undefined;
  if (!row) {
    res.status(404).send("Original image not found.");
    return;
  }
  const key = row.original_name || row.result_name;
  const stored = uploadedImages.get(key);
  if (!stored) {
    const diskBuf = loadImageBufferFromDisk(key);
    if (!diskBuf) {
      res.status(404).send("Original image not found.");
      return;
    }
    res.type("image/jpeg").send(diskBuf);
    return;
  }
  res.type(stored.mimetype).send(stored.buffer);
});

app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ error: "API endpoint not found." });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? "Image must be smaller than 12 MB."
        : "Could not read the uploaded photo. Please choose a JPG, PNG, or WebP image.";
    if (wantsJsonResponse(req)) {
      res.status(status).json({ error: message });
      return;
    }
    flash(req, message, "error");
    if (req.path.startsWith("/seasons/") && req.params.season_id) {
      res.redirect(`/seasons/${req.params.season_id}`);
      return;
    }
    if (req.path.startsWith("/seasons/")) {
      res.redirect("/seasons/new");
      return;
    }
    res.redirect("/recognize");
    return;
  }
  if (wantsJsonResponse(req)) {
    const status =
      typeof (err as { status?: unknown })?.status === "number"
        ? ((err as { status: number }).status)
        : 500;
    const message =
      err instanceof SyntaxError
        ? "Invalid JSON request body."
        : err instanceof Error && err.message
          ? err.message
          : "Unexpected server error. Please try again.";
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    return;
  }
  next(err);
});

if (!process.env.VERCEL) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Fieldnote server listening on http://0.0.0.0:${PORT}`);
  });
}

export default app;
