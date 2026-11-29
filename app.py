import base64
import io
import logging
import math
import os
import sqlite3
import uuid
from datetime import date, datetime, timezone
from functools import wraps
from pathlib import Path

from flask import (
    Flask,
    abort,
    flash,
    g,
    jsonify,
    redirect,
    render_template,
    request,
    send_from_directory,
    session,
    url_for,
)
from PIL import Image, UnidentifiedImageError
from werkzeug.security import check_password_hash, generate_password_hash

from detector import WeedDetector


BASE_DIR = Path(__file__).resolve().parent
INSTANCE_DIR = BASE_DIR / "instance"
UPLOAD_DIR = INSTANCE_DIR / "uploads"
DATABASE_PATH = INSTANCE_DIR / "weedwatch.sqlite3"
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_IMAGE_BYTES = 12 * 1024 * 1024

app = Flask(__name__, instance_path=str(INSTANCE_DIR))
app.config.update(
    SECRET_KEY=os.environ.get("SECRET_KEY", "replace-this-with-a-random-secret"),
    MAX_CONTENT_LENGTH=MAX_IMAGE_BYTES,
)
app.logger.setLevel(logging.INFO)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
model_candidates = (
    BASE_DIR / "models" / "best.pt",
    BASE_DIR / "runs" / "detect" / "weed_project" / "swin_se_run" / "weights" / "best.pt",
)
model_path = os.environ.get("WEED_MODEL_PATH")
if model_path is None:
    model_path = str(next((path for path in model_candidates if path.is_file()), model_candidates[0]))
detector = WeedDetector(model_path)


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DATABASE_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


def init_db():
    INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS detections (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id),
                image_name TEXT NOT NULL,
                result_name TEXT NOT NULL,
                weed_count INTEGER NOT NULL,
                confidence REAL NOT NULL,
                season_id INTEGER REFERENCES crop_seasons(id),
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS crop_seasons (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id),
                crop_name TEXT NOT NULL,
                variety TEXT NOT NULL DEFAULT '',
                field_name TEXT NOT NULL DEFAULT '',
                area REAL,
                area_unit TEXT NOT NULL DEFAULT 'acres',
                planted_on TEXT NOT NULL,
                expected_harvest_on TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed')),
                opening_notes TEXT NOT NULL DEFAULT '',
                closing_notes TEXT NOT NULL DEFAULT '',
                harvest_quantity REAL,
                harvest_unit TEXT NOT NULL DEFAULT '',
                completed_on TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS crop_entries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                season_id INTEGER NOT NULL REFERENCES crop_seasons(id) ON DELETE CASCADE,
                entry_type TEXT NOT NULL,
                title TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                entry_date TEXT NOT NULL,
                image_name TEXT NOT NULL DEFAULT '',
                cost REAL,
                quantity REAL,
                quantity_unit TEXT NOT NULL DEFAULT '',
                weed_count INTEGER,
                detection_id INTEGER REFERENCES detections(id),
                created_at TEXT NOT NULL
            );
            """
        )
        detection_columns = {
            row[1]
            for row in connection.execute("PRAGMA table_info(detections)").fetchall()
        }
        if "season_id" not in detection_columns:
            connection.execute(
                "ALTER TABLE detections ADD COLUMN season_id INTEGER REFERENCES crop_seasons(id)"
            )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS crop_seasons_user_status ON crop_seasons(user_id, status)"
        )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS crop_entries_season_date ON crop_entries(season_id, entry_date DESC, id DESC)"
        )


ENTRY_TYPES = {
    "observation": "Field observation",
    "growth": "Growth stage",
    "irrigation": "Irrigation",
    "fertilizer": "Fertilizer",
    "weeding": "Weeding",
    "pest": "Pest or disease",
    "treatment": "Treatment",
    "harvest": "Harvest",
    "other": "Other activity",
}


def parse_iso_date(value, label, required=False):
    if not value:
        if required:
            raise ValueError(f"{label} is required.")
        return ""
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as error:
        raise ValueError(f"Enter a valid {label.lower()}.") from error


def save_uploaded_image(image_file):
    if image_file is None or not image_file.filename:
        return ""
    extension = Path(image_file.filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise ValueError("Upload a JPG, PNG, or WebP photo.")
    image_bytes = image_file.read(MAX_IMAGE_BYTES + 1)
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Images must be smaller than 12 MB.")
    try:
        with Image.open(io.BytesIO(image_bytes)) as image:
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError) as error:
        raise ValueError("That file is not a valid image.") from error
    image_name = f"{uuid.uuid4().hex}{extension}"
    (UPLOAD_DIR / image_name).write_bytes(image_bytes)
    return image_name


def get_season_for_user(season_id, user_id):
    season = get_db().execute(
        "SELECT * FROM crop_seasons WHERE id = ? AND user_id = ?",
        (season_id, user_id),
    ).fetchone()
    if season is None:
        abort(404)
    return season


@app.teardown_appcontext
def close_db(_error=None):
    connection = g.pop("db", None)
    if connection is not None:
        connection.close()


def login_required(view):
    @wraps(view)
    def wrapped_view(**kwargs):
        if session.get("user_id") is None:
            return redirect(url_for("login", next=request.path))
        return view(**kwargs)

    return wrapped_view


@app.get("/")
def home():
    return render_template("landing.html")


@app.route("/register", methods=("GET", "POST"))
def register():
    if session.get("user_id"):
        return redirect(url_for("dashboard"))
    if request.method == "POST":
        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        if not name or len(name) > 80:
            flash("Enter your name (up to 80 characters).", "error")
        elif not email or len(email) > 254 or "@" not in email:
            flash("Enter a valid email address.", "error")
        elif len(password) < 8:
            flash("Your password must be at least 8 characters.", "error")
        else:
            try:
                cursor = get_db().execute(
                    "INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
                    (
                        name,
                        email,
                        generate_password_hash(password),
                        datetime.now(timezone.utc).isoformat(),
                    ),
                )
                get_db().commit()
            except sqlite3.IntegrityError:
                flash("An account with that email already exists.", "error")
            else:
                session.clear()
                session["user_id"] = cursor.lastrowid
                return redirect(url_for("dashboard"))
    return render_template("auth.html", mode="register")


@app.route("/login", methods=("GET", "POST"))
def login():
    if session.get("user_id"):
        return redirect(url_for("dashboard"))
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        user = get_db().execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if user is None or not check_password_hash(user["password_hash"], password):
            flash("Email or password is incorrect.", "error")
        else:
            session.clear()
            session["user_id"] = user["id"]
            next_url = request.args.get("next", "")
            if next_url.startswith("/") and not next_url.startswith("//"):
                return redirect(next_url)
            return redirect(url_for("dashboard"))
    return render_template("auth.html", mode="login")


@app.post("/logout")
@login_required
def logout():
    session.clear()
    return redirect(url_for("home"))


@app.get("/dashboard")
@login_required
def dashboard():
    user = get_db().execute(
        "SELECT id, name, email FROM users WHERE id = ?", (session["user_id"],)
    ).fetchone()
    if user is None:
        session.clear()
        return redirect(url_for("login"))
    detections = get_db().execute(
        """
        SELECT id, image_name, result_name, weed_count, confidence, created_at
        FROM detections WHERE user_id = ? ORDER BY id DESC LIMIT 8
        """,
        (user["id"],),
    ).fetchall()
    seasons = get_db().execute(
        """
        SELECT crop_seasons.*,
               (SELECT COUNT(*) FROM crop_entries
                WHERE crop_entries.season_id = crop_seasons.id) AS entry_count
        FROM crop_seasons
        WHERE user_id = ?
        ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, planted_on DESC, id DESC
        LIMIT 6
        """,
        (user["id"],),
    ).fetchall()
    return render_template(
        "dashboard.html",
        user=user,
        detections=detections,
        seasons=seasons,
        model_ready=detector.is_available,
    )


@app.get("/seasons")
@login_required
def seasons():
    rows = get_db().execute(
        """
        SELECT crop_seasons.*,
               (SELECT COUNT(*) FROM crop_entries
                WHERE crop_entries.season_id = crop_seasons.id) AS entry_count
        FROM crop_seasons
        WHERE user_id = ?
        ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, planted_on DESC, id DESC
        """,
        (session["user_id"],),
    ).fetchall()
    return render_template("seasons.html", seasons=rows)


@app.route("/seasons/new", methods=("GET", "POST"))
@login_required
def new_season():
    if request.method == "POST":
        crop_name = request.form.get("crop_name", "").strip()
        variety = request.form.get("variety", "").strip()
        field_name = request.form.get("field_name", "").strip()
        area_unit = request.form.get("area_unit", "acres").strip()
        opening_notes = request.form.get("opening_notes", "").strip()
        try:
            planted_on = parse_iso_date(request.form.get("planted_on", ""), "Planting date", True)
            expected_harvest = parse_iso_date(
                request.form.get("expected_harvest_on", ""), "Expected harvest date"
            )
            area_text = request.form.get("area", "").strip()
            area = float(area_text) if area_text else None
            if area is not None and (
                not math.isfinite(area) or area <= 0 or area > 1_000_000
            ):
                raise ValueError("Field size must be greater than zero.")
            if expected_harvest and expected_harvest < planted_on:
                raise ValueError("Expected harvest date cannot be before planting.")
            if not crop_name or len(crop_name) > 100:
                raise ValueError("Enter a crop name (up to 100 characters).")
            if len(variety) > 100 or len(field_name) > 100 or len(opening_notes) > 3000:
                raise ValueError("Please shorten one of the season details.")
            if area_unit not in {"acres", "hectares", "sq ft", "sq m"}:
                raise ValueError("Choose a supported field-size unit.")
            image_name = save_uploaded_image(request.files.get("image"))
        except (ValueError, TypeError) as error:
            flash(str(error), "error")
            return render_template("season_new.html", form=request.form), 400

        connection = get_db()
        cursor = connection.execute(
            """
            INSERT INTO crop_seasons
                (user_id, crop_name, variety, field_name, area, area_unit,
                 planted_on, expected_harvest_on, opening_notes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session["user_id"],
                crop_name,
                variety,
                field_name,
                area,
                area_unit,
                planted_on,
                expected_harvest,
                opening_notes,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        season_id = cursor.lastrowid
        connection.execute(
            """
            INSERT INTO crop_entries
                (season_id, entry_type, title, notes, entry_date, image_name, created_at)
            VALUES (?, 'planting', 'Season started', ?, ?, ?, ?)
            """,
            (
                season_id,
                opening_notes,
                planted_on,
                image_name,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        connection.commit()
        flash("Your crop season has started. Add field notes as it grows.", "success")
        return redirect(url_for("season_detail", season_id=season_id))
    return render_template("season_new.html", form={})


@app.get("/seasons/<int:season_id>")
@login_required
def season_detail(season_id):
    season = get_season_for_user(season_id, session["user_id"])
    entries = get_db().execute(
        """
        SELECT * FROM crop_entries
        WHERE season_id = ?
        ORDER BY entry_date DESC, id DESC
        """,
        (season_id,),
    ).fetchall()
    summary = get_db().execute(
        """
        SELECT COUNT(*) AS entry_count,
               SUM(CASE WHEN entry_type = 'weed_scan' THEN 1 ELSE 0 END) AS scan_count,
               SUM(CASE WHEN entry_type = 'weed_scan' THEN COALESCE(weed_count, 0) ELSE 0 END) AS weeds_found,
               SUM(COALESCE(cost, 0)) AS total_cost
        FROM crop_entries WHERE season_id = ?
        """,
        (season_id,),
    ).fetchone()
    return render_template(
        "season_detail.html",
        season=season,
        entries=entries,
        summary=summary,
        entry_types=ENTRY_TYPES,
        today=date.today().isoformat(),
    )


@app.post("/seasons/<int:season_id>/entries")
@login_required
def add_season_entry(season_id):
    season = get_season_for_user(season_id, session["user_id"])
    if season["status"] != "active":
        flash("This season is complete; its timeline is read-only.", "error")
        return redirect(url_for("season_detail", season_id=season_id))

    entry_type = request.form.get("entry_type", "")
    title = request.form.get("title", "").strip()
    notes = request.form.get("notes", "").strip()
    try:
        entry_date = parse_iso_date(
            request.form.get("entry_date", ""), "Entry date", required=True
        )
        if entry_date < season["planted_on"]:
            raise ValueError("Entry date cannot be before this crop was planted.")
        if entry_type not in ENTRY_TYPES:
            raise ValueError("Choose a valid field activity.")
        if len(title) > 120 or len(notes) > 3000:
            raise ValueError("Please shorten the title or field note.")
        if not title:
            title = ENTRY_TYPES[entry_type]
        cost_text = request.form.get("cost", "").strip()
        cost = float(cost_text) if cost_text else None
        if cost is not None and (
            not math.isfinite(cost) or cost < 0 or cost > 1_000_000_000
        ):
            raise ValueError("Cost must be zero or more.")
        quantity_text = request.form.get("quantity", "").strip()
        quantity = float(quantity_text) if quantity_text else None
        if quantity is not None and (
            not math.isfinite(quantity) or quantity < 0 or quantity > 1_000_000_000
        ):
            raise ValueError("Quantity must be zero or more.")
        quantity_unit = request.form.get("quantity_unit", "").strip()
        if len(quantity_unit) > 40:
            raise ValueError("Quantity units must be 40 characters or fewer.")
        image_name = save_uploaded_image(request.files.get("image"))
        if not notes and not image_name and cost is None and quantity is None:
            raise ValueError("Add a note, photo, cost, or quantity to save this entry.")
    except (ValueError, TypeError) as error:
        flash(str(error), "error")
        return redirect(url_for("season_detail", season_id=season_id))

    get_db().execute(
        """
        INSERT INTO crop_entries
            (season_id, entry_type, title, notes, entry_date, image_name,
             cost, quantity, quantity_unit, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            season_id,
            entry_type,
            title,
            notes,
            entry_date,
            image_name,
            cost,
            quantity,
            quantity_unit,
            datetime.now(timezone.utc).isoformat(),
        ),
    )
    get_db().commit()
    flash("Field note added to your crop timeline.", "success")
    return redirect(url_for("season_detail", season_id=season_id))


@app.post("/seasons/<int:season_id>/complete")
@login_required
def complete_season(season_id):
    season = get_season_for_user(season_id, session["user_id"])
    if season["status"] != "active":
        flash("This crop season is already complete.", "error")
        return redirect(url_for("season_detail", season_id=season_id))
    closing_notes = request.form.get("closing_notes", "").strip()
    harvest_unit = request.form.get("harvest_unit", "").strip()
    try:
        completed_on = parse_iso_date(
            request.form.get("completed_on", ""), "Season end date", required=True
        )
        if completed_on < season["planted_on"]:
            raise ValueError("Season end date cannot be before the planting date.")
        latest_entry = get_db().execute(
            "SELECT MAX(entry_date) FROM crop_entries WHERE season_id = ?",
            (season_id,),
        ).fetchone()[0]
        if latest_entry and completed_on < latest_entry:
            raise ValueError("Season end date cannot be before its latest field record.")
        if len(closing_notes) > 3000 or len(harvest_unit) > 40:
            raise ValueError("Please shorten the season summary or harvest unit.")
        quantity_text = request.form.get("harvest_quantity", "").strip()
        harvest_quantity = float(quantity_text) if quantity_text else None
        if harvest_quantity is not None and (
            not math.isfinite(harvest_quantity)
            or harvest_quantity < 0
            or harvest_quantity > 1_000_000_000
        ):
            raise ValueError("Harvest quantity must be zero or more.")
        image_name = save_uploaded_image(request.files.get("image"))
    except (ValueError, TypeError) as error:
        flash(str(error), "error")
        return redirect(url_for("season_detail", season_id=season_id))

    connection = get_db()
    connection.execute(
        """
        UPDATE crop_seasons
        SET status = 'completed', closing_notes = ?, harvest_quantity = ?,
            harvest_unit = ?, completed_on = ?
        WHERE id = ? AND user_id = ? AND status = 'active'
        """,
        (
            closing_notes,
            harvest_quantity,
            harvest_unit,
            completed_on,
            season_id,
            session["user_id"],
        ),
    )
    connection.execute(
        """
        INSERT INTO crop_entries
            (season_id, entry_type, title, notes, entry_date, image_name,
             quantity, quantity_unit, created_at)
        VALUES (?, 'harvest', 'Season completed', ?, ?, ?, ?, ?, ?)
        """,
        (
            season_id,
            closing_notes,
            completed_on,
            image_name,
            harvest_quantity,
            harvest_unit,
            datetime.now(timezone.utc).isoformat(),
        ),
    )
    connection.commit()
    flash("Crop season completed and saved to your field history.", "success")
    return redirect(url_for("season_detail", season_id=season_id))


@app.get("/crop-entry/<int:entry_id>/image")
@login_required
def crop_entry_image(entry_id):
    row = get_db().execute(
        """
        SELECT crop_entries.image_name
        FROM crop_entries JOIN crop_seasons ON crop_seasons.id = crop_entries.season_id
        WHERE crop_entries.id = ? AND crop_seasons.user_id = ?
        """,
        (entry_id, session["user_id"]),
    ).fetchone()
    if row is None or not row["image_name"]:
        abort(404)
    return send_from_directory(UPLOAD_DIR, row["image_name"])


@app.get("/recognize")
@login_required
def recognize():
    active_seasons = get_db().execute(
        "SELECT id, crop_name, field_name FROM crop_seasons WHERE user_id = ? AND status = 'active' ORDER BY planted_on DESC",
        (session["user_id"],),
    ).fetchall()
    return render_template(
        "recognize.html",
        model_ready=detector.is_available,
        active_seasons=active_seasons,
    )


@app.post("/api/recognize")
@login_required
def recognize_api():
    image_file = request.files.get("image")
    if image_file is None or not image_file.filename:
        return jsonify(error="Choose an image to analyze."), 400

    extension = Path(image_file.filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        return jsonify(error="Upload a JPG, PNG, or WebP image."), 400
    try:
        image_bytes = image_file.read(MAX_IMAGE_BYTES + 1)
        if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
            return jsonify(error="Image must be smaller than 12 MB."), 400
        with Image.open(io.BytesIO(image_bytes)) as image:
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError):
        return jsonify(error="That file is not a valid image. Try another one."), 400

    try:
        confidence = float(request.form.get("confidence", "0.25"))
    except (TypeError, ValueError):
        return jsonify(error="Confidence must be a number between 0.05 and 0.95."), 400
    season_id_text = request.form.get("season_id", "").strip()
    crop_season = None
    if season_id_text:
        try:
            season_id = int(season_id_text)
        except ValueError:
            return jsonify(error="Choose a valid crop season."), 400
        crop_season = get_season_for_user(season_id, session["user_id"])
        if crop_season["status"] != "active":
            return jsonify(error="Choose an active crop season for this scan."), 400
    if not 0.05 <= confidence <= 0.95:
        return jsonify(error="Confidence must be between 0.05 and 0.95."), 400

    if not detector.is_available:
        return jsonify(
            error=(
                "The trained model is not configured yet. Run the training and export cells "
                "in major-project-phase-1-weed-detection.ipynb, then place its models/best.pt "
                "output in this project, or set WEED_MODEL_PATH to the weights file."
            )
        ), 503

    image_name = f"{uuid.uuid4().hex}{extension}"
    result_name = f"{uuid.uuid4().hex}.jpg"
    image_path = UPLOAD_DIR / image_name
    result_path = UPLOAD_DIR / result_name
    image_path.write_bytes(image_bytes)
    try:
        detections, annotated_image = detector.predict(image_path, confidence)
        annotated_image.save(result_path, format="JPEG", quality=90)
    except Exception:
        app.logger.exception("Weed inference failed")
        image_path.unlink(missing_ok=True)
        result_path.unlink(missing_ok=True)
        return jsonify(error="The model could not analyze this image. Please try another image."), 500

    connection = get_db()
    cursor = connection.execute(
        """
        INSERT INTO detections
            (user_id, image_name, result_name, weed_count, confidence, season_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            session["user_id"],
            image_name,
            result_name,
            len(detections),
            confidence,
            crop_season["id"] if crop_season else None,
            datetime.now(timezone.utc).isoformat(),
        ),
    )
    detection_id = cursor.lastrowid
    if crop_season:
        connection.execute(
            """
            INSERT INTO crop_entries
                (season_id, entry_type, title, notes, entry_date, image_name,
                 weed_count, detection_id, created_at)
            VALUES (?, 'weed_scan', 'Weed identification scan', ?, ?, ?, ?, ?, ?)
            """,
            (
                crop_season["id"],
                f"Automated scan found {len(detections)} likely weeds.",
                date.today().isoformat(),
                result_name,
                len(detections),
                detection_id,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
    connection.commit()
    image_data = base64.b64encode(result_path.read_bytes()).decode("ascii")
    return jsonify(
        detections=detections,
        weed_count=len(detections),
        annotated_image=f"data:image/jpeg;base64,{image_data}",
        result_url=url_for("detection_image", detection_id=detection_id),
    )


@app.get("/detection/<int:detection_id>/image")
@login_required
def detection_image(detection_id):
    row = get_db().execute(
        "SELECT result_name FROM detections WHERE id = ? AND user_id = ?",
        (detection_id, session["user_id"]),
    ).fetchone()
    if row is None:
        abort(404)
    return send_from_directory(UPLOAD_DIR, row["result_name"], mimetype="image/jpeg")


@app.errorhandler(413)
def file_too_large(_error):
    if request.path == "/api/recognize":
        return jsonify(error="Image must be smaller than 12 MB."), 413
    flash("The uploaded file is too large.", "error")
    if request.path.startswith("/seasons/") and request.view_args:
        season_id = request.view_args.get("season_id")
        if season_id is not None:
            return redirect(url_for("season_detail", season_id=season_id))
        return redirect(url_for("new_season"))
    return redirect(url_for("recognize"))


init_db()


if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG") == "1")
