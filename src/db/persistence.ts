import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import exifr from "exifr";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = process.env.VERCEL
  ? path.join("/tmp", "fieldnote-data")
  : path.resolve(__dirname, "..", "..", "data");
const STORE_PATH = path.resolve(DATA_DIR, "fieldnote-store.json");
const IMAGES_DIR = path.resolve(DATA_DIR, "images");

export interface GpsLocation {
  latitude: number;
  longitude: number;
  source: "exif" | "manual";
  label?: string;
}

export interface PersistedDetectionMeta {
  id: number;
  user_id: number;
  image_name: string;
  original_name?: string;
  result_name: string;
  weed_count: number;
  crop_count: number;
  weed_to_crop_ratio: number;
  detection_mode: "binary" | "multi_species";
  engine: string;
  custom_labels?: string[];
  location: GpsLocation | null;
  identified_weeds: string[];
  summary: string;
  detections_list: unknown[];
  all_raw_detections?: unknown[];
  report: unknown;
  confidence: number;
  season_id: number | null;
  created_at: string;
}

export interface PersistedStoreSnapshot {
  version: number;
  saved_at: string;
  detections: PersistedDetectionMeta[];
}

function ensureDataDirs(): boolean {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(IMAGES_DIR)) {
      fs.mkdirSync(IMAGES_DIR, { recursive: true });
    }
    return true;
  } catch {
    return false;
  }
}

export function saveImageBufferToDisk(key: string, buffer: Buffer): void {
  if (!ensureDataDirs()) return;
  const safeKey = path.basename(key).replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safeKey) return;
  const target = path.resolve(IMAGES_DIR, safeKey);
  if (!target.startsWith(IMAGES_DIR + path.sep)) return;
  try {
    fs.writeFileSync(target, buffer);
  } catch {
    // Graceful fallback to memory-only if disk write fails
  }
}

export function loadImageBufferFromDisk(key: string): Buffer | null {
  const safeKey = path.basename(key).replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safeKey) return null;
  const target = path.resolve(IMAGES_DIR, safeKey);
  if (!target.startsWith(IMAGES_DIR + path.sep)) return null;
  try {
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  } catch {
    return null;
  }
}

export function persistDetectionsSnapshot(detections: PersistedDetectionMeta[]): void {
  if (!ensureDataDirs()) return;
  try {
    const snapshot: PersistedStoreSnapshot = {
      version: 1,
      saved_at: new Date().toISOString(),
      detections: detections.slice(-250),
    };
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), "utf-8");
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Graceful fallback if filesystem is read-only
  }
}

export function loadPersistedDetections(): PersistedDetectionMeta[] {
  try {
    if (!fs.existsSync(STORE_PATH)) return [];
    const raw = JSON.parse(fs.readFileSync(STORE_PATH, "utf-8")) as Partial<PersistedStoreSnapshot>;
    if (!Array.isArray(raw.detections)) return [];
    return raw.detections;
  } catch {
    return [];
  }
}

export async function extractExifGps(buffer: Buffer): Promise<GpsLocation | null> {
  try {
    const gps = await exifr.gps(buffer);
    if (
      gps &&
      typeof gps.latitude === "number" &&
      typeof gps.longitude === "number" &&
      Number.isFinite(gps.latitude) &&
      Number.isFinite(gps.longitude) &&
      gps.latitude >= -90 &&
      gps.latitude <= 90 &&
      gps.longitude >= -180 &&
      gps.longitude <= 180
    ) {
      return {
        latitude: Number(gps.latitude.toFixed(6)),
        longitude: Number(gps.longitude.toFixed(6)),
        source: "exif",
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function parseManualGps(latRaw: unknown, lngRaw: unknown, labelRaw?: unknown): GpsLocation | null {
  if (latRaw === undefined || latRaw === null || latRaw === "" || lngRaw === undefined || lngRaw === null || lngRaw === "") {
    return null;
  }
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  const label = typeof labelRaw === "string" ? labelRaw.trim().slice(0, 80) : undefined;
  return {
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
    source: "manual",
    ...(label ? { label } : {}),
  };
}
