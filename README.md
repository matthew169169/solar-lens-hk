# Solar Lens HK

A working, browser-based solar-photo comparison tool. Upload an older and newer aerial photo, run local AI segmentation, review solar areas, compare panel-count estimates and net area, and export WGS84 locations.

## Panel area for drone photos · v2.15

Drone photos now get panel area and estimated counts from an approximate scale: the photo's recorded flight height and camera, plus the **take-off height** above the roofs, which you enter or calibrate from something of known size (a tennis court is 260.8 m²). Checked against climb sequences, tennis courts and the 2026 survey orthophoto: the take-off point was about +75 m above the roofs at Hong Lok Yuen, −18 m at Tai Mei Tuk and −35 m at Tai Po. Batch scan sums panel area and rescales it when the take-off height changes. See the [v2.15 notes](docs/releases/v2.15.md).

## HLY v4 trained on reviewed labels · v2.14

**Drone · HLY v4** is now the drone detector. It learned from the same 160 drone photos as v3, but every candidate region in the 152 untraced photos was reviewed by eye: 7,283 candidates, 3,241 kept as panels, 3,588 rejected and 454 left out as unsure. It scored 65.3% held-out IoU against 64.9% for v1 and 59.3% for v3, and 68.4% on a held-out Tai Po village against 63.1% for v1. It overestimates the field-sheet densities more than v1 (0.99 against 0.67 points). See the [v2.14 notes](docs/releases/v2.14.md).

## HLY v3 trained on all drone photos · v2.13

**Drone · HLY v3** is now the drone detector. It learned from all 160 overhead drone photos of both flights: 8 traced photos plus 152 labelled by the aerial YOLO model. It scored 59.3% held-out IoU against 64.9% for v1, and was closer to the field-sheet densities (0.57 against 0.67 points). See the [v2.13 notes](docs/releases/v2.13.md).

## Field check and village estimate · v2.12

Batch scan now uses the field-sheet method. Enter the roof groups counted on each photo, with the group size and photo ground area, to compare the field solar density with the model's coverage. On six Tai Mei Tuk / Tai Po frames, HLY v1 read 5.30% against the field's 4.80%, a correlation of 0.84. A village estimate scales mean density to an area, then to panels and replacement waste. See the [v2.12 notes](docs/releases/v2.12.md).

## HLY v1 returns as the drone model · v2.11

**Drone · HLY v1** is the drone detector again, with four flipped views per tile. On held-out traced Hong Lok Yuen frames it scored 64.9% mean IoU against 64.2% for v2. On six Tai Mei Tuk / Tai Po frames with field counts, its solar density was 0.67 points from the field estimate against 0.87 for v2. Model region counts matched the field roof groups within 5–8%. v2 stays recorded as an experiment. See the [v2.11 notes](docs/releases/v2.11.md).

## Training audit and flight comparisons · v2.10

[Flight check](https://matthew169169.github.io/solar-lens-hk/#flight) now shows HLY v2 held-out outlines, training examples and the status of all 182 drone photos. The v2 replay reproduced the shipped model byte for byte. An expanded trial used all 160 eligible photos, with 22 excluded for angle or scale. [Read the audit and release decision](docs/releases/v2.10.md) or [inspect the per-photo crop counts](research/hly/training-usage.csv).

The research importer checks identities and review status. Only explicitly reviewed pixels from an app export can affect training. Exporting a file leaves the live detector unchanged. See [training and validation instructions](research/hly/README.md).

## Empty-scan recovery · v2.9

If both dates for Hong Lok Yuen display zero, reload [Solar Lens](https://matthew169169.github.io/solar-lens-hk/) in the same browser and reopen the study. Keep browser storage intact. The app restores matching failed preview scans from the supplied aerial analysis. The recovered study has 100 older and 297 newer candidate regions before review. For a new survey scan, attach the original TIFFs and use **Aerial · YOLOv8s**. Use **Drone · HLY v2** for close overhead drone images. See the [diagnosis, full TIFF results and recovery guide](docs/releases/v2.9.md).

## Flipped views and sturdier geometry · v2.8

The drone detector now averages four flipped views of every tile. In cross-validation on traced Hong Lok Yuen frames, this raised mean IoU for the shipped v2 setup from 63.1% to 64.2%, improving 7 of 8 frames. A floating-point failure in outline clipping could stop a photo from scanning; outlines are now snapped to a fine grid, and fallbacks keep every photo scannable. See the [v2.8 notes](docs/releases/v2.8.md).

## Whole flights and training labels · v2.7

Open [Batch scan](https://matthew169169.github.io/solar-lens-hk/#batch) to scan a folder of drone photos or survey tiles in one run. Oblique views with sky across the top are skipped automatically. Results rank every photo by coverage and region count, export as CSV, and open in Comparison without rescanning. After reviewing a photo, **Export results → Training labels** saves reviewed outlines, excluded false positives and unreviewed candidates in photo pixels for `research/hly/train_pseudo.py`. The [v2.7 notes](docs/releases/v2.7.md) cover the oblique check, the 16 November TMT/Tai Po flight and the drone model results. The [roadmap](docs/ROADMAP.md) sets out the next phases.

## Review, accuracy and design · v2.6

Detected outlines now follow the model's mask values between grid cells instead of snapping to whole cells. Against the 210 traced outlines on eight Hong Lok Yuen frames, mean aerial IoU rose from 60.3% to 61.1% at the default 0.35 cutoff and improved on every frame. The overestimate of traced area fell from 5.3% to 1.7%. Scaled aerial scans also drop regions under 1 m², and the review filter can list those regions in supplied results so you can exclude them together. The [v2.6 notes](docs/releases/v2.6.md) list the measurements, fixes and design changes. The [decoder check](research/hly/README.md#mask-edge-check) reproduces the comparison from local photos.

## Hong Kong solar records and weather · v2.5

Open [HK solar](https://matthew169169.github.io/solar-lens-hk/#solar) to check a survey date, explore monthly solar radiation or estimate energy for one measured photo. Select a study and filter to reviewed areas before exporting a monthly CSV. The default weather year is 2024, the latest shared year with complete measurements. A photo without a reliable scale can still be checked against the daily records.

[Hong Kong Observatory APIs](https://data.weather.gov.hk/weatherAPI/doc/HKO_Open_Data_API_Documentation.pdf) provide station temperatures, district rainfall, the nine-day forecast and daylight times. The [historical radiation snapshot](https://data.gov.hk/en-data/dataset/hk-hko-rss-daily-global-solar-radiation) runs from January 2016 to November 2026. Use `npm run refresh:solar` to regenerate it. Data © Government of the Hong Kong SAR, Hong Kong Observatory via DATA.GOV.HK.

[Flight check](https://matthew169169.github.io/solar-lens-hk/#flight) now includes an interactive plot of all 114 Hong Lok Yuen frames. Filter by training status or sort by coverage and region count. The [v2.5 review](docs/releases/v2.5.md) records the assumptions, HKO readings, performance measurements, fixes and verification steps.

## Hong Lok Yuen drone analysis · v2.4

Open [Flight check](https://matthew169169.github.io/solar-lens-hk/#flight) to explore eight marked frames from 12 November 2026. Choose a frame and compare the traced and predicted outlines. You can attach the matching original JPEG on your device. The viewer verifies the file locally and clears the photo when switching frames.

In **Comparison**, choose **Drone · HLY v2** (v1 before version 2.7) before uploading an overhead drone photo. This switches the threshold to 0.50. Choose **Aerial · YOLOv8s** for the original aerial survey workflow. Switching models does not overwrite results until you scan. Drone scans use a maximum long edge of 1,536 pixels. JPEG capture dates are read when available. Without a reliable scale the app reports image coverage and withholds metric area. Review connected regions individually before drawing conclusions about module counts.

The new model was trained from scratch on 210 approximate outlines across eight frames. A separate six-frame fit scored 68.3% mean mask IoU on two held-out images. The aerial model reached 64.9% with matched preprocessing and 53.7% at native resolution. These checks cover one flight. The final eight-frame model still needs independent evaluation.

See the [training report, limitations and project plan](research/hly/README.md), [114 flight results](research/hly/flight.csv) and [31 aerial screens](research/hly/aerial.csv). The 11 original public studies remain available. Private flight photographs and GPS tracks stay outside the repository.

## GitHub Pages

Public website: **https://matthew169169.github.io/solar-lens-hk/**. Source: **https://github.com/matthew169169/solar-lens-hk**. The separate Sites deployment retains its private access settings.

Run `npm run deploy:github` after committing and pushing source updates. This verifies the app, builds it, and publishes the `gh-pages` branch in the repository configured by `github-pages.json`, with `/docs` as the publishing directory. It uses GitHub's built-in branch deployment and does not require workflow-write scope. The GitHub CLI must already be authenticated with repository administration access.

The publishing branch contains application source and approved study assets, plus the compiled website under `docs/`. The website also offers `source.tar.gz` as corresponding application source. Uploads are processed in the visitor's browser; they are not sent to GitHub. The user explicitly approved publishing all supplied study previews and derived panel locations on the public Pages website on 23 October 2026. The original giant TIFF collection is excluded.

Pages from a private repository requires an eligible GitHub plan. If it is unavailable, deploy to a separate public web repository while keeping the original source/research repository private. To target another existing repository, use `node scripts/deploy-github-pages.mjs owner/repository` after `npm run build`.

## Presentation

The [20-slide project and function guide (v2.1)](docs/presentations/Solar-Lens-HK-Project-and-Functions.pptx) explains the workflow, current-photo scan controls, measurements, architecture, all 11 study results and limitations. It includes presenter notes and editable result tables/charts. The [v2.2 release notes](docs/releases/v2.2.md) cover review and performance improvements; [v2.3](docs/releases/v2.3.md) explains library cleanup and trial/save choices.

## Run

Requires Node.js 22 or newer.

```sh
npm ci
npm run dev
```

`npm test` runs tests covering flipped views, robust clipping, batch scanning, training labels, mask decoding, measurements, weather feeds, energy scenarios, model outputs, scan identity, imports, persistence and library policy. `npm run build` prepares a static `dist/` directory that can be hosted on any static HTTPS host. `npm run preview` tests that production build locally. `npm run benchmark` compares cached and uncached calculations using all supplied studies. No database server, secret, API key or inference subscription is required. The selected ONNX model is loaded on demand.

## Features

- Upload local GeoTIFF, JPEG, PNG or WebP imagery. GeoTIFF reads use Blob windows and native-pixel-bounded bands, including previews, so the TIFF reader does not allocate an entire giant image before resampling. Detection and preview images remain local.
- Tiled, real YOLOv8s solar segmentation in a Web Worker through ONNX Runtime Web (WASM, one thread, no cross-origin-isolation requirement).
- Non-overlapping tile-core ownership and polygon union avoid double-counting overlapping mask area. Interior holes are preserved.
- Separate older/newer images, editable dates, coverage checks, zoom/pan, native-detail decoding for original uploads, and clickable outlines.
- Manual count overrides, per-area tilt/module dimensions and review notes, candidate exclusion/restoration, missed-area tracing and review status.
- Bulk review, exclusion and restoration, with a 20-step Undo/Redo history for reviews, outlines, calibration, measurement settings and completed detection runs. Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z work outside text fields and dialogs. History is cleared on study/photo replacement and does not survive reload.
- Estimated tile workload before scanning, and source, working resolution, elapsed time and timestamp after a scan. Reversed photo dates, mismatched detectors or thresholds, and substantially different scan resolutions withhold comparison deltas.
- Whole-library backup/restore, validated imports, immediate queued autosaves and retry after a failed save. Matching originals can be reattached without losing reviews or automatically rescanning.
- Net plan-view area, tilt-adjusted panel-face area, and individually labelled area-based module-count estimates.
- Hong Kong 1980 Grid (EPSG:2326), EPSG:3857, EPSG:4326 and WGS84 UTM coordinates; location export to WGS84. Geographic degrees are never interpreted as square metres. Web Mercator area uses a local latitude scale correction.
- CSV, GeoJSON and whole-project JSON exports. Original-place reviews and explicitly saved places autosave in local IndexedDB. Trials stay only in the current tab. Project files do not include original high-resolution photographs; saved previews can be rescanned at their available resolution; reattach originals for full detail.
- Real, unreviewed demo results for all 11 supplied place pairs, with reduced previews. An optional **How it works → Load HAECO example** action opens a separate example study and scans two actual HAECO roof crops. It is separate from the current-photo scan button.
- Responsive comparison, searchable data library, current/all-library maps and methodology views, with linked photo navigation and paginated inventories.

## Current-photo detection (version 2.1)

Detection processes the selected photograph. Its filename is shown beside **Results for**, in the target selector and in progress messages. Neither single-photo scans nor paired scans substitute HAECO or another site. Only the explicitly labelled example loader changes to the example study. Results are committed against captured image identities, so stale results cannot overwrite a replacement image.

## Using the redesigned workspace

1. Click **New study**, name the place, and choose **Trial only** (default) or **Save to data library**. Upload one current photograph, or an older/newer pair, into the photo cards. Trial photos, scans and edits stay in this open tab and are discarded on reload or when changing studies. You can choose **Save to data library** later. **Auto-detect new uploads** runs the model on each newly imported photo; turn it off when you want to calibrate before scanning. Reattaching a matching original preserves reviews and skips automatic detection. Dates can be edited independently. Reading progress appears on each card.
2. GeoTIFF scale and coordinates are read automatically. For ordinary photos, choose **Set scale & location**. Known pixel spacing enables areas; a Hong Kong grid or latitude/longitude anchor also enables locations. Manual calibration assumes a north-up orthophoto.
3. Set study tilt, physical module area, confidence and working resolution. Select the exact filename in **Scan target**, then click **Detect current photo**. The default scope scans only that selected photo; **Both loaded photos** scans the pair. The images and active selection stay fixed during scanning. You can cancel while retaining previous results. The HAECO example is available separately under **How it works** and is never used as a fallback for user-photo detection.
4. Open **Review** on a candidate for a close-up. Enter a physical module count, optional per-area tilt/module dimensions, and a note. Exclude false positives or trace missed areas. Search, sort and paginate the inventory. Select rows or a complete page for bulk actions; Undo and Redo recover recent changes in this study, including a completed rescan that replaced reviews.
5. **Data library** starts with the original 11 supplied pairs. New places appear only after an explicit Save choice. Remove your saved additions individually or with **Remove all added places**; **Removed places** lets you recover them. Original places cannot be removed. Search by place/date/filename, filter supplied or uploaded studies, and reopen edited projects. Saved projects retain their measurement assumptions. Library totals can include overlapping studies and are not a territory-wide inventory.
6. **Panel locations** shows either the current comparison or all library outlines, with older/newer/both date controls. Export measurement CSV, WGS84 GeoJSON, a reopenable project JSON, or filtered library summaries/outlines.

Trials are never automatically persisted, added to the library, pooled into library totals/maps or included in a saved-library backup. **Save to data library** opts the current place into device-local autosaving; reviews of original places also autosave. Wait for **Saved on this device** before closing. A failed write offers **Retry save**; export a copy if device storage remains unavailable. Export one project JSON, or use **Data library → Back up saved work** for all saved studies. **Restore backup** validates the complete file and merges by study ID, keeping the most recently saved record for each ID; retain the original backup if device clocks differ.

Original high-resolution files are not stored in exports or uploaded to a server. Reattach the same original to regain native detail. Identity checks use filename, dimensions and, when recorded, byte size and a SHA-256 digest of the first/last 64 KiB plus size. This is a sampled comparison, not a full-file integrity guarantee; older saved records may only have filename/dimensions. Supplied aerial previews require the original TIFF for a new scan. Reduced copies that would lose earlier full-detail work also require the original. Other eligible preview runs are labelled **reduced preview**. Use original imagery for counting physical modules.

## Measurement meaning

**An AI region is not an individual panel.** The pretrained model segments solar-covered regions. Initial module counts are `round(net projected area / cos(tilt) / module face area)` per region. They are explicitly marked as estimates until a user enters a counted number. The default 0° tilt and 2.2 m² module face area are assumptions, not inferred installation properties. Clear the tilt to leave face area and unreviewed counts unknown. Enter actual module types/dimensions and tilt where known.

Plan area is the net segmentation polygon area in mapped metres, including subtraction of interior holes. It is not a bounding-box area, roof area or an independently surveyed panel measurement. Tilt correction assumes the orthophoto represents a horizontal projection of planar panels. Rooftop displacement, source orthorectification, mask boundaries, occlusion and shadows can affect measurement.

No Hong Kong accuracy guarantee is claimed. There are material false positives in some older imagery. Review candidates and inspect negative areas for missed arrays. Photo filenames provide provisional years, not independently verified flight dates. Different coverage blocks change totals and must be matched before interpreting a comparison. Supplying an arbitrary scale or origin produces invalid measurements.

## Supplied data

The original 22 TIFFs cover 11 places. The newer footprints each cover 750 × 600 m, with 4.95 km² combined non-overlapping coverage. This is not a whole-Hong-Kong inventory. Dates span 2016–2017 and 2025–2026, so pooled results mix photo years.

The old HAECO and Lamma files lack georeferencing. The demo-generation script attempts ORB/RANSAC registration to the newer reference, using held-out matches and spatial-coverage checks. Accepted transforms and residuals are documented in `meta.registration`. Registration residuals are image-agreement evidence, not independently surveyed accuracy. Failed registration remains unknown.

`public/demo/manifest.json` records the original model-weights hash and study list. Pair JSON contains original-pixel polygons, image metadata, inference settings and review status. Reduced JPEGs are navigation previews. Original giant TIFFs are excluded from GitHub and the site. The live older HAECO crop uses the documented approximate registration.

To regenerate demo assets, install the Python dependencies listed below and run from the repository directory:

```sh
python scripts/prepare_demo.py --weights /path/to/solar-best.pt --originals '/path/to/HK Aerial Photo'
```

Python asset tools require `ultralytics`, `torch`, `opencv-python`, `rasterio`, `shapely`, `numpy`, `onnx`, and `pyproj`. These are build/research tools; the published application does not need Python.

## Model provenance

Model: [finloop/yolov8s-seg-solar-panels](https://huggingface.co/finloop/yolov8s-seg-solar-panels), whose model card declares MIT. The card links its solar segmentation training dataset. The YOLO software used to export/prepare assets is [Ultralytics](https://github.com/ultralytics/ultralytics), under AGPL-3.0; the application source is distributed under AGPL-3.0-or-later. Third-party components and imagery retain their own terms. No ownership of the supplied aerial photographs is asserted.

The aerial model uses fixed RGB `[1,3,640,640]` input, `/255` normalization, 114-grey padding, ONNX opset 17 and no embedded NMS. Large weights use half-precision storage followed by Cast to float32; inference activations remain float32. This keeps the file under the hosting asset limit. Its hash and byte size are in `public/models/manifest.json`. The offline demo was generated from the original checkpoint, so small numerical differences from browser outputs are expected; working resolution can also differ.

The browser decodes YOLO segmentation outputs, performs NMS, unions thresholded masks, clips them to tile cores and merges polygons. Confidence is a model score, not a calibrated probability of correctness. Merged polygon confidence is intentionally null.

## Hosting and privacy

The application builds as static files and works on GitHub Pages, Cloudflare Pages, Netlify, or other static HTTPS hosts. Relative build URLs support subpath hosting. Keep all `dist/` files, including `ort/`, `models/` and `demo/`.

Uploaded photo pixels and reviewed project records remain in the browser; no upload or analytics endpoint exists. Opening HK solar requests public HKO data and caches successful responses in the browser session. Station and district choices happen on the device. Fonts load from Google Fonts, and the map requests OpenStreetMap basemap tiles. The host sees ordinary asset requests. Basemap requests disclose the approximate map view to the tile provider. No private photo content is sent with those requests.

The `.openai/hosting.json` file belongs to this project's private Sites deployment. For a separately cloned deployment, use your own host configuration rather than reusing that project identifier. The GitHub repository and Pages website are now public, with the user's explicit approval for the supplied study data; the separate Sites publication remains private.

## Operational limits

- Full-resolution aerial imagery can take several minutes to analyze, depending on file layout and computer speed. Keep the tab open, use a desktop browser, and cancel if needed. Processing is single-threaded WASM in a worker; preview decoding still uses browser resources.
- Before exporting final scientific or planning results, validate precision, recall, count error and area error against independent local examples in both periods.
- “Reviewed” is a workflow flag; it does not certify correctness. Manual counts do not alter the segmented area.
- Project imports validate structure but are intended for files from this application. Unknown coordinates and areas are exported as null/blank, not fabricated values.

## Repository structure

`src/imagery.js`: image/window loading and georeferencing. `src/inference.worker.js`: model execution. `src/postprocess.js`: masks/NMS. `src/detector.js`: tiling and union. `src/geometry.js`: measurements and geographic exports. `src/main.js`: review, comparison, maps and persistence. `scripts/`: reproducible asset preparation. `tests/`: measurement and inference-decoder tests.

`src/measurement-cache.js` caches unchanged measurements and coordinate conversions; feature arrays and edited feature objects are replaced immutably, while rings are shared. `src/project-data.js` validates imports and merges backups. `src/library-policy.js` protects the original place list and enforces explicit saving. `src/library-storage.js` provides transactional saving, recoverable removal and IndexedDB v3 migration. `src/history.js` implements bounded undo/redo. `src/persistence.js` coalesces queued storage writes and retains failed records for retry. Leaflet and GeoTIFF JavaScript load only when needed.

An optional GitHub Actions test/build workflow is provided at `docs/ci.yml.example`. To enable it, an owner with workflow-write permission can copy it to `.github/workflows/ci.yml`. The publishing connection used for the initial release lacks that scope, so automated Actions are not enabled; tests and the production build were run locally.

The initial imagery audit, methodology assessment, CSV study summary and verification images are archived under `research/analysis/`. They document the investigation and initial unreviewed outputs; the app's current model results and review controls are the operational source. The older feasibility report predates implementation and describes the state at that time. Python audit dependencies are recorded in `research/requirements.txt`; the reusable audit script is `scripts/audit_imagery.py`.

Completed future project updates should be tested, committed and pushed to this GitHub repository, as recorded in `AGENTS.md`.

On first opening v2.3, older automatically saved additions (including worked-example studies) move out of the active library into **Removed places**. Original-place reviews remain. Explicitly saved v2.3 places survive future reloads. Opening a project JSON creates a trial copy; restoring a library backup explicitly saves its records. Replacing an original place’s photo with a different file forks a trial so the original entry is preserved. These changes apply separately in each browser and website origin.
