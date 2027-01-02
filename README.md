# Solar Lens HK

A working, browser-based solar-photo comparison tool. Upload an older and newer aerial photo, run local AI segmentation, review solar areas, compare panel-count estimates and net area, and export WGS84 locations.

## Real panel size from any photo · v3.2

Mark the 4 corners of one panel whose real size you know. The app then gives every other panel in the photo a real area and a length × width, for drone photos and for ordinary photos with no scale. Photos taken at an angle are straightened first. If enough solar modules are visible, the app reads the scale from their standard sizes by itself.

In tests, angled photos came within 3–4% per roof group of the same roofs seen from straight above, and the automatic module scale was within 10% in length on 57 of 59 photos. The same study found that the station Y values below are probably about twice too high at most stations, because YOLO outlines groups of about 8 × 6 m and Y counts each one as 13 × 8 m. The [validation on outside data](research/outside-validation/README.md) confirms this on French and Chinese photos, and shows that the automatic module scale can be up to about 20% too long in length where panels stand on tilted racks. Version [3.2.1](docs/releases/v3.2.1.md) therefore calls automatic sizes rough. See the [v3.2 notes](docs/releases/v3.2.md) and the [study](research/known-panel/README.md).

## One detector and one trained Y per station · v3.1

Every photo, survey or drone, is scanned by the same YOLO model. The app adds up the area it outlines and multiplies the sum by one trained factor for the station:

```
real panel area = Y × area YOLO outlines in the photo
Y = real area of known 13 × 8 m panels ÷ area YOLO outlines on them
```

| HAECO | Fairview Park | Hong Lok Yuen | Lamma | Sai Kung | Tai Po | Tai Mei Tuk | Yuen Long | Cheung Chau | Yau Ma Tei | Wan Chai | Other place |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1.02 | 1.74 | 1.65 | 2.50 | 2.16 | 1.97 | 2.28 | 2.42 | 2.44 | 1.36 | 0.75 (weak) | 2.06 |

Y was trained on the 11 current surveys and 160 drone photos. Trained without the 14 field-marked photos, it predicted their marked panels within 2% in total and typically 11% off on one photo. Error at a single station is 6–24% in half-against-half tests, 35% at HAECO and 46% at Wan Chai. The 13 × 8 m size is an input: the photos' own scale shows smaller panel groups, about 39–64 m², and the size can be changed for the whole project on the Location factors page. See the [v3.1 notes](docs/releases/v3.1.md) and the [study](research/location-factor/README.md).

The app picks the station from the photo's own coordinates, and you can train your own Y from a panel you know. The project's own drone models (HLY v1–v4) are retired and kept in [research/hly/models](research/hly/models).

## Earlier versions

- [v3.0](docs/releases/v3.0.md): one YOLO detector for every photo, with Y as panel area checked by eye ÷ outlined area.
- [v2.15](docs/releases/v2.15.md): panel area for drone photos from flight height and camera.
- [v2.10](docs/releases/v2.10.md) to [v2.14](docs/releases/v2.14.md): training and field checks of the drone models, retired in 3.0.
- [v2.9](docs/releases/v2.9.md): reduced previews can no longer replace full-detail results with 0.
- [v2.8](docs/releases/v2.8.md): flipped views and sturdier outline geometry.
- [v2.7](docs/releases/v2.7.md): batch scanning and training-label export.
- [v2.6](docs/releases/v2.6.md): review workflow, sharper outlines and design.

## Hong Kong solar records and weather · v2.5

Open [HK solar](https://matthew169169.github.io/solar-lens-hk/#solar) to check a survey date, explore monthly solar radiation or estimate energy for one measured photo. Select a study and filter to reviewed areas before exporting a monthly CSV. The default weather year is 2024, the latest shared year with complete measurements. A photo without a reliable scale can still be checked against the daily records.

[Hong Kong Observatory APIs](https://data.weather.gov.hk/weatherAPI/doc/HKO_Open_Data_API_Documentation.pdf) provide station temperatures, district rainfall, the nine-day forecast and daylight times. The [historical radiation snapshot](https://data.gov.hk/en-data/dataset/hk-hko-rss-daily-global-solar-radiation) runs from January 2016 to November 2026. Use `npm run refresh:solar` to regenerate it. Data © Government of the Hong Kong SAR, Hong Kong Observatory via DATA.GOV.HK.

The [v2.5 review](docs/releases/v2.5.md) records the assumptions, HKO readings, performance measurements, fixes and verification steps.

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

`npm test` runs tests covering the trained factor Y, flipped views, robust clipping, batch scanning, training labels, mask decoding, measurements, weather feeds, energy scenarios, model outputs, scan identity, imports, persistence and library policy. `npm run build` prepares a static `dist/` directory that can be hosted on any static HTTPS host. `npm run preview` tests that production build locally. `npm run benchmark` compares cached and uncached calculations using all supplied studies. No database server, secret, API key or inference subscription is required. The ONNX model is loaded on demand. `node tests/scan.browser.mjs photo.JPG` scans real photos in the installed Chrome after a build.

## Features

- Upload local GeoTIFF, JPEG, PNG or WebP imagery. GeoTIFF reads use Blob windows and native-pixel-bounded bands, including previews, so the TIFF reader does not allocate an entire giant image before resampling. Detection and preview images remain local.
- Tiled, real YOLOv8s solar segmentation in a Web Worker through ONNX Runtime Web: on the graphics card (WebGPU) where the browser supports it, otherwise on the processor (WASM, one thread). Every photo is read at 0.15 m per pixel in four flipped views with a 0.35 score cutoff, the setup each Y was trained on.
- One trained factor Y per place, picked from the photo's coordinates, with your own value or a known panel size as an alternative. Y applies to every included area.
- Non-overlapping tile-core ownership and polygon union avoid double-counting overlapping mask area. Interior holes are preserved.
- Separate older/newer images, editable dates, coverage checks, zoom/pan, native-detail decoding for original uploads, and clickable outlines.
- Manual count overrides, per-area tilt/module dimensions and review notes, candidate exclusion/restoration, missed-area tracing and review status.
- Bulk review, exclusion and restoration, with a 20-step Undo/Redo history for reviews, outlines, calibration, measurement settings and completed detection runs. Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z work outside text fields and dialogs. History is cleared on study/photo replacement and does not survive reload.
- Estimated tile workload before scanning, and source, working resolution, elapsed time and timestamp after a scan. Reversed photo dates, mismatched detectors or thresholds, and substantially different scan resolutions withhold comparison deltas.
- Whole-library backup/restore, validated imports, immediate queued autosaves and retry after a failed save. Matching originals can be reattached without losing reviews or automatically rescanning.
- Net plan-view area, tilt-adjusted panel-face area, and individually labelled area-based module-count estimates.
- Hong Kong 1980 Grid (EPSG:2326), EPSG:3857, EPSG:4326 and WGS84 UTM coordinates; location export to WGS84. Geographic degrees are never interpreted as square metres. Web Mercator area uses a local latitude scale correction.
- CSV, GeoJSON and whole-project JSON exports. Original-place reviews and explicitly saved places autosave in local IndexedDB. Trials stay only in the current tab. Project files do not include original high-resolution photographs; saved previews can be rescanned at their available resolution; reattach originals for full detail.
- Real results for all 11 supplied place pairs, with reduced previews: YOLO outlines × Y on the newer photos, and regions checked by eye on the older ones. An optional **How it works → Load HAECO example** action opens a separate example study and scans two actual HAECO roof crops. It is separate from the current-photo scan button.
- Responsive comparison, searchable data library, current/all-library maps and methodology views, with linked photo navigation and paginated inventories.

## Current-photo detection (version 2.1)

Detection processes the selected photograph. Its filename is shown beside **Results for**, in the target selector and in progress messages. Neither single-photo scans nor paired scans substitute HAECO or another site. Only the explicitly labelled example loader changes to the example study. Results are committed against captured image identities, so stale results cannot overwrite a replacement image.

## Using the redesigned workspace

1. Click **New study**, name the place, and choose **Trial only** (default) or **Save to data library**. Upload one current photograph, or an older/newer pair, into the photo cards. Trial photos, scans and edits stay in this open tab and are discarded on reload or when changing studies. You can choose **Save to data library** later. **Auto-detect new uploads** runs the model on each newly imported photo; turn it off when you want to calibrate before scanning. Reattaching a matching original preserves reviews and skips automatic detection. Dates can be edited independently. Reading progress appears on each card.
2. GeoTIFF scale and coordinates are read automatically. For ordinary photos, choose **Set scale & location**. Known pixel spacing enables areas; a Hong Kong grid or latitude/longitude anchor also enables locations. Manual calibration assumes a north-up orthophoto.
3. Check **Location · factor Y**. It is set from the photo's coordinates when they are within 1.5 km of a trained place; otherwise choose a place or keep **Other place**. **Train Y from a known panel** replaces Y with your own value on this device. Set study tilt and physical module area. Select the exact filename in **Scan target**, then click **Detect current photo**. The default scope scans only that selected photo; **Both loaded photos** scans the pair. The images and active selection stay fixed during scanning. You can cancel while retaining previous results. The HAECO example is available separately under **How it works** and is never used as a fallback for user-photo detection.
4. Open **Review** on a candidate for a close-up. Enter a physical module count, optional per-area tilt/module dimensions, and a note. Exclude false positives or trace missed areas. Search, sort and paginate the inventory. Select rows or a complete page for bulk actions; Undo and Redo recover recent changes in this study, including a completed rescan that replaced reviews.
5. **Data library** starts with the original 11 supplied pairs. New places appear only after an explicit Save choice. Remove your saved additions individually or with **Remove all added places**; **Removed places** lets you recover them. Original places cannot be removed. Search by place/date/filename, filter supplied or uploaded studies, and reopen edited projects. Saved projects retain their measurement assumptions. Library totals can include overlapping studies and are not a territory-wide inventory.
6. **Panel locations** shows either the current comparison or all library outlines, with older/newer/both date controls. Export measurement CSV, WGS84 GeoJSON, a reopenable project JSON, or filtered library summaries/outlines.

Trials are never automatically persisted, added to the library, pooled into library totals/maps or included in a saved-library backup. **Save to data library** opts the current place into device-local autosaving; reviews of original places also autosave. Wait for **Saved on this device** before closing. A failed write offers **Retry save**; export a copy if device storage remains unavailable. Export one project JSON, or use **Data library → Back up saved work** for all saved studies. **Restore backup** validates the complete file and merges by study ID, keeping the most recently saved record for each ID; retain the original backup if device clocks differ.

Original high-resolution files are not stored in exports or uploaded to a server. Reattach the same original to regain native detail. Identity checks use filename, dimensions and, when recorded, byte size and a SHA-256 digest of the first/last 64 KiB plus size. This is a sampled comparison, not a full-file integrity guarantee; older saved records may only have filename/dimensions. Supplied aerial previews require the original TIFF for a new scan. Reduced copies that would lose earlier full-detail work also require the original. Other eligible preview runs are labelled **reduced preview**. Use original imagery for counting physical modules.

## Measurement meaning

**An AI region is not an individual panel.** The pretrained model segments solar-covered regions. Initial module counts are `round(area × Y / cos(tilt) / module face area)` per region. They are explicitly marked as estimates until a user enters a counted number. The default 0° tilt and 2.2 m² module face area are assumptions, not inferred installation properties. Clear the tilt to leave face area and unreviewed counts unknown. Enter actual module types/dimensions and tilt where known.

Area in the image is the net segmentation polygon area in mapped metres, including subtraction of interior holes. Real panel area is that sum × the place's Y. Y is an average for a whole photo, so a single roof can be well off. It rests on a real panel size of 13 × 8 m, which the photos' own scale does not confirm. Neither is an independently surveyed panel measurement. Tilt correction assumes the orthophoto represents a horizontal projection of planar panels. Rooftop displacement, source orthorectification, mask boundaries, occlusion and shadows can affect measurement.

No accuracy is guaranteed. On ten current surveys checked by eye, 88% of the outlined area was solar and 92% of the solar area was found. In the 2016–17 photos almost everything YOLO outlined was not solar, so Y must not be used there. Review candidates and inspect negative areas for missed arrays. Photo filenames provide provisional years, not independently verified flight dates. Different coverage blocks change totals and must be matched before interpreting a comparison. Supplying an arbitrary scale or origin produces invalid measurements.

## Supplied data

The original 22 TIFFs cover 11 places. The newer footprints each cover 750 × 600 m, with 4.95 km² combined non-overlapping coverage. This is not a whole-Hong-Kong inventory. Dates span 2016–2017 and 2025–2026, so pooled results mix photo years.

The old HAECO and Lamma files lack georeferencing. The demo-generation script attempts ORB/RANSAC registration to the newer reference, using held-out matches and spatial-coverage checks. Accepted transforms and residuals are documented in `meta.registration`. Registration residuals are image-agreement evidence, not independently surveyed accuracy. Failed registration remains unknown.

`public/demo/manifest.json` records the original model-weights hash and study list. Pair JSON contains original-pixel polygons, image metadata, inference settings and review status. Reduced JPEGs are navigation previews. Original giant TIFFs are excluded from GitHub and the site. The live older HAECO crop uses the documented approximate registration.

To regenerate the previews and metadata, install the Python dependencies listed below and run from the repository directory:

```sh
python scripts/prepare_demo.py --weights /path/to/solar-best.pt --originals '/path/to/HK Aerial Photo'
```

The outlines and Y are then rebuilt as described in [research/location-factor](research/location-factor/README.md).

Python asset tools require `ultralytics`, `torch`, `opencv-python`, `rasterio`, `shapely`, `numpy`, `onnx`, and `pyproj`. These are build/research tools; the published application does not need Python.

## Model provenance

Model: [finloop/yolov8s-seg-solar-panels](https://huggingface.co/finloop/yolov8s-seg-solar-panels), whose model card declares MIT. The card links its solar segmentation training dataset. The YOLO software used to export/prepare assets is [Ultralytics](https://github.com/ultralytics/ultralytics), under AGPL-3.0; the application source is distributed under AGPL-3.0-or-later. Third-party components and imagery retain their own terms. No ownership of the supplied aerial photographs is asserted.

The aerial model uses fixed RGB `[1,3,640,640]` input, `/255` normalization, 114-grey padding, ONNX opset 17 and no embedded NMS. Large weights use half-precision storage followed by Cast to float32; inference activations remain float32. This keeps the file under the hosting asset limit. Its hash and byte size are in `public/models/manifest.json`. The supplied studies come from the same model file, settings and outline code as the app ([build_studies.mjs](research/location-factor/build_studies.mjs)); areas match a browser scan within about 2%.

The browser decodes YOLO segmentation outputs, performs NMS, averages the mask probability of four flipped views, outlines it at one half, clips to tile cores and merges polygons. Confidence is a model score, not a calibrated probability of correctness. Merged polygon confidence is intentionally null.

## Hosting and privacy

The application builds as static files and works on GitHub Pages, Cloudflare Pages, Netlify, or other static HTTPS hosts. Relative build URLs support subpath hosting. Keep all `dist/` files, including `ort/`, `models/` and `demo/`.

Uploaded photo pixels and reviewed project records remain in the browser; no upload or analytics endpoint exists. Opening HK solar requests public HKO data and caches successful responses in the browser session. Station and district choices happen on the device. Fonts load from Google Fonts, and the map requests OpenStreetMap basemap tiles. The host sees ordinary asset requests. Basemap requests disclose the approximate map view to the tile provider. No private photo content is sent with those requests.

The `.openai/hosting.json` file belongs to this project's private Sites deployment. For a separately cloned deployment, use your own host configuration rather than reusing that project identifier. The GitHub repository and Pages website are now public, with the user's explicit approval for the supplied study data; the separate Sites publication remains private.

## Operational limits

- On the graphics card of a Mac, a drone photo took 2–6 seconds, a 7,500 × 6,000 px survey about 45 seconds and an 18,750 × 15,000 px survey about 2 minutes. Without WebGPU a drone photo took about 40 seconds and a survey takes several minutes. Keep the tab open, use a desktop browser, and cancel if needed.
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
