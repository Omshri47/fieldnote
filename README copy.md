# Fieldnote weed identification

A small Flask web app for creating an account, reviewing a field journal, and identifying weeds in uploaded photos with the YOLO model from the project notebook.

Crop seasons can be recorded from planting through harvest, including crop/variety, plot and area, dates, photos, growth observations, irrigation and input activities, costs, harvest amount, and weed scans when the model is installed.

After sign-in, open **Crop journal** to start a season, upload a planting photo, add dated field entries, attach weed scans to active crops, and complete the season with its harvest amount, date, notes, and optional photo. Season records are private to their owner; closing a season preserves its timeline as read-only history.

## Run locally

1. Use Python 3.10, matching the notebook's training environment.
2. Create and activate a virtual environment, then install dependencies:

   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```

3. Create the trained model from [major-project-phase-1-weed-detection.ipynb](./major-project-phase-1-weed-detection.ipynb):
   - Run the notebook cells in order with the Kaggle weed-detection dataset available at the paths used in the notebook.
   - The training cell runs 30 epochs. The following export cell copies the best checkpoint to `models\best.pt` in the notebook's working directory.
   - Download that `models\best.pt` output from the notebook environment and place it at `models\best.pt` in this web-app project. Alternatively, set `WEED_MODEL_PATH` to the full path of a checkpoint. The app also checks the notebook's default training output path under `runs\detect\weed_project\swin_se_run\weights\best.pt`.
4. Set a unique Flask secret key before running in a non-local environment:

   ```powershell
   $env:SECRET_KEY = "replace-with-a-long-random-value"
   python app.py
   ```

5. Open `http://127.0.0.1:5000`.

The app uses the notebook's custom `SEBlock` and `SwinTransformer` implementation when loading its YOLO checkpoint. The notebook contains completed training and inference outputs, but the checkpoint binary is not included in this project; training/export must be run in the notebook environment and the resulting weights copied into the app project before real image recognition is available.

Uploaded images are limited to 12 MB. Accounts and observation metadata are stored in `instance\weedwatch.sqlite3`; images are stored in `instance\uploads`. Do not expose this development server directly to the internet. For production, configure HTTPS, a strong secret key, and an appropriate WSGI server.
