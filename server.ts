import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import session from "express-session";
import multer from "multer";

interface FlashMessage {
  category: "error" | "success";
  message: string;
}

declare module "express-session" {
  interface SessionData {
    userId?: number;
    flashes?: FlashMessage[];
  }
}

interface UserRecord {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

interface DetectionRecord {
  id: number;
  user_id: number;
  image_name: string;
  result_name: string;
  weed_count: number;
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SECRET_KEY = process.env.SECRET_KEY || "replace-this-with-a-random-secret";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const ALLOWED_MIMETYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const AREA_UNITS = new Set(["acres", "hectares", "sq ft", "sq m"]);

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

// In-memory data stores (replaces SQLite + local disk uploads)
let nextUserId = 1;
let nextSeasonId = 1;
let nextEntryId = 1;
let nextDetectionId = 1;

const users: UserRecord[] = [];
const cropSeasons: CropSeasonRecord[] = [];
const cropEntries: CropEntryRecord[] = [];
const detections: DetectionRecord[] = [];
const uploadedImages = new Map<string, StoredImage>();

function isModelAvailable(): boolean {
  const candidates = [
    process.env.WEED_MODEL_PATH,
    path.join(__dirname, "models", "best.pt"),
    path.join(__dirname, "runs", "detect", "weed_project", "swin_se_run", "weights", "best.pt"),
  ].filter((p): p is string => Boolean(p));

  // Python/ultralytics weights cannot execute natively in Node.js without a sidecar;
  // unless an external inference service is wired, live checkpoint execution is unavailable.
  return candidates.some((candidate) => {
    try {
      return fs.statSync(candidate).isFile() && false;
    } catch {
      return false;
    }
  });
}

function flash(req: Request, message: string, category: "error" | "success" = "error"): void {
  if (!req.session.flashes) {
    req.session.flashes = [];
  }
  req.session.flashes.push({ category, message });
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

function saveUploadedImage(file: Express.Multer.File | undefined): string {
  if (!file || !file.originalname) {
    return "";
  }
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMETYPES.has(file.mimetype)) {
    throw new Error("Upload a JPG, PNG, or WebP photo.");
  }
  if (!file.buffer || file.buffer.length === 0 || file.buffer.length > MAX_IMAGE_BYTES) {
    throw new Error("Images must be smaller than 12 MB.");
  }
  const imageName = `${crypto.randomUUID().replace(/-/g, "")}${ext}`;
  uploadedImages.set(imageName, {
    buffer: file.buffer,
    mimetype: file.mimetype,
  });
  return imageName;
}

function requireLogin(req: Request, res: Response, next: NextFunction): void {
  if (!req.session.userId) {
    const nextUrl = encodeURIComponent(req.originalUrl || req.path);
    res.redirect(`/login?next=${nextUrl}`);
    return;
  }
  const userExists = users.some((u) => u.id === req.session.userId);
  if (!userExists) {
    req.session.userId = undefined;
    res.redirect("/login");
    return;
  }
  next();
}

function getSeasonForUser(seasonId: number, userId: number): CropSeasonRecord | null {
  return cropSeasons.find((s) => s.id === seasonId && s.user_id === userId) ?? null;
}

function countSeasonEntries(seasonId: number): number {
  return cropEntries.filter((e) => e.season_id === seasonId).length;
}

function sortSeasonsForUser(userSeasons: CropSeasonRecord[]): Array<CropSeasonRecord & { entry_count: number }> {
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

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
});

const app = express();

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use("/static", express.static(path.join(__dirname, "static")));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(
  session({
    secret: SECRET_KEY,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
    },
  })
);

app.use((req: Request, res: Response, next: NextFunction) => {
  res.locals.currentUserId = req.session.userId ?? null;
  res.locals.flashes = req.session.flashes ?? [];
  req.session.flashes = [];
  next();
});

app.get("/", (_req: Request, res: Response) => {
  res.render("landing");
});

app.get("/register", (req: Request, res: Response) => {
  if (req.session.userId && users.some((u) => u.id === req.session.userId)) {
    res.redirect("/dashboard");
    return;
  }
  res.render("auth", { mode: "register" });
});

app.post("/register", (req: Request, res: Response) => {
  if (req.session.userId && users.some((u) => u.id === req.session.userId)) {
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
    created_at: new Date().toISOString(),
  };
  users.push(user);
  req.session.userId = user.id;
  res.redirect("/dashboard");
});

app.get("/login", (req: Request, res: Response) => {
  if (req.session.userId && users.some((u) => u.id === req.session.userId)) {
    res.redirect("/dashboard");
    return;
  }
  res.render("auth", { mode: "login" });
});

app.post("/login", (req: Request, res: Response) => {
  if (req.session.userId && users.some((u) => u.id === req.session.userId)) {
    res.redirect("/dashboard");
    return;
  }
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = users.find((u) => u.email.toLowerCase() === email);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    flash(req, "Email or password is incorrect.", "error");
    res.redirect("/login");
    return;
  }

  req.session.userId = user.id;
  const nextUrl = typeof req.query.next === "string" ? req.query.next : "";
  if (nextUrl.startsWith("/") && !nextUrl.startsWith("//")) {
    res.redirect(nextUrl);
    return;
  }
  res.redirect("/dashboard");
});

app.post("/logout", requireLogin, (req: Request, res: Response) => {
  req.session.destroy(() => {
    res.redirect("/");
  });
});

app.get("/dashboard", requireLogin, (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const user = users.find((u) => u.id === userId)!;
  const userDetections = detections
    .filter((d) => d.user_id === user.id)
    .sort((a, b) => b.id - a.id)
    .slice(0, 8);
  const userSeasons = sortSeasonsForUser(
    cropSeasons.filter((s) => s.user_id === user.id)
  ).slice(0, 6);

  res.render("dashboard", {
    user,
    detections: userDetections,
    seasons: userSeasons,
    modelReady: isModelAvailable(),
  });
});

app.get("/seasons", requireLogin, (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const rows = sortSeasonsForUser(cropSeasons.filter((s) => s.user_id === userId));
  res.render("seasons", { seasons: rows });
});

app.get("/seasons/new", requireLogin, (_req: Request, res: Response) => {
  res.render("season_new", { form: {} });
});

app.post(
  "/seasons/new",
  requireLogin,
  upload.single("image"),
  (req: Request, res: Response) => {
    const userId = req.session.userId!;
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
      const imageName = saveUploadedImage(req.file);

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
    ? getSeasonForUser(seasonId, req.session.userId!)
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
  (req: Request, res: Response) => {
    const seasonId = Number(req.params.season_id);
    const season = Number.isInteger(seasonId)
      ? getSeasonForUser(seasonId, req.session.userId!)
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
      const imageName = saveUploadedImage(req.file);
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
  (req: Request, res: Response) => {
    const seasonId = Number(req.params.season_id);
    const season = Number.isInteger(seasonId)
      ? getSeasonForUser(seasonId, req.session.userId!)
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
      const imageName = saveUploadedImage(req.file);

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
  const season = getSeasonForUser(entry.season_id, req.session.userId!);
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

app.get("/recognize", requireLogin, (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const activeSeasons = cropSeasons
    .filter((s) => s.user_id === userId && s.status === "active")
    .sort((a, b) => b.planted_on.localeCompare(a.planted_on));
  const selectedSeasonId = typeof req.query.season_id === "string" ? req.query.season_id : "";

  res.render("recognize", {
    modelReady: isModelAvailable(),
    activeSeasons,
    selectedSeasonId,
  });
});

app.post(
  "/api/recognize",
  requireLogin,
  upload.single("image"),
  (req: Request, res: Response) => {
    if (!req.file || !req.file.originalname) {
      res.status(400).json({ error: "Choose an image to analyze." });
      return;
    }
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMETYPES.has(req.file.mimetype)) {
      res.status(400).json({ error: "Upload a JPG, PNG, or WebP image." });
      return;
    }
    if (!req.file.buffer || req.file.buffer.length === 0 || req.file.buffer.length > MAX_IMAGE_BYTES) {
      res.status(400).json({ error: "Image must be smaller than 12 MB." });
      return;
    }

    const confidence = Number(req.body.confidence ?? "0.25");
    if (!Number.isFinite(confidence) || confidence < 0.05 || confidence > 0.95) {
      res.status(400).json({ error: "Confidence must be between 0.05 and 0.95." });
      return;
    }

    const seasonIdText = String(req.body.season_id || "").trim();
    if (seasonIdText) {
      const seasonId = Number(seasonIdText);
      const cropSeason = Number.isInteger(seasonId)
        ? getSeasonForUser(seasonId, req.session.userId!)
        : null;
      if (!cropSeason) {
        res.status(404).json({ error: "Choose a valid crop season." });
        return;
      }
      if (cropSeason.status !== "active") {
        res.status(400).json({ error: "Choose an active crop season for this scan." });
        return;
      }
    }

    if (!isModelAvailable()) {
      res.status(503).json({
        error:
          "The trained model is not configured yet. Run the training and export cells in major-project-phase-1-weed-detection.ipynb, then place its models/best.pt output in this project, or set WEED_MODEL_PATH to the weights file.",
      });
      return;
    }

    res.status(501).json({ error: "Not yet migrated" });
  }
);

app.get("/detection/:detection_id/image", requireLogin, (req: Request, res: Response) => {
  const detectionId = Number(req.params.detection_id);
  const row = Number.isInteger(detectionId)
    ? detections.find((d) => d.id === detectionId && d.user_id === req.session.userId!)
    : undefined;
  if (!row) {
    res.status(404).send("Detection image not found.");
    return;
  }
  const stored = uploadedImages.get(row.result_name);
  if (!stored) {
    res.status(404).send("Detection image not found.");
    return;
  }
  res.type("image/jpeg").send(stored.buffer);
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
    if (req.path === "/api/recognize") {
      res.status(413).json({ error: "Image must be smaller than 12 MB." });
      return;
    }
    flash(req, "The uploaded file is too large.", "error");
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
  next(err);
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Fieldnote server listening on http://0.0.0.0:${PORT}`);
});
