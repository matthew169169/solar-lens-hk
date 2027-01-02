# Solar Lens HK roadmap

2 January 2027 · updated for [v3.2](releases/v3.2.md)

Solar Lens finds and measures solar panels in Hong Kong photos. Since v3.0 one YOLO model scans every photo and each station has one trained factor Y that turns outlined area into real panel area. Since v3.1 Y is trained on known 13 × 8 m panels. Since v3.2 one marked panel, or the solar modules, measures any photo. The main gaps are station Y values that count half roofs as 13 × 8 m, a measured panel size on the ground, field-marked drone photos at the eight stations that have none, and a stronger Wan Chai, HAECO and Yau Ma Tei.

## Principles

- **Evidence before release.** A model or decoder change ships only if it scores better on frames it never saw. Each release records its numbers, which are reproducible from local data.
- **Unknown stays unknown.** Scale, location and counts are never invented. Any approximation is labelled and opt-in.
- **Local first.** Photos never leave the device. Private flights, GPS tracks and originals stay on the SSD, outside the repository.
- **One project folder.** Data, models, working files and outputs live under `/Volumes/Extreme SSD/solar`. Working files go in `training-work/`.

## Phase 1 · Flights at scale (v2.7) · done

All four items shipped in [v2.7](releases/v2.7.md). The drone model passed its release rule on the second configuration.

| Item | What it delivers | Done when |
| --- | --- | --- |
| Drone model v2 | Train with the 16 Nov TMT/Tai Po flight (46 overhead frames) using agreement pseudo-labels | 4-fold cross-validation on traced HLY frames beats the traced-only baseline, then the app uses it |
| Batch scan | Scan a whole flight folder in one run, skip oblique frames by detecting sky across the top (the DJI gimbal pitch reads 0° on every frame), rank by coverage and region count, export CSV | All 68 TMT/Tai Po photos scan in the browser without running out of memory, and Cancel stops cleanly |
| Open from batch | Open any batch result as a trial study with its outlines, without rescanning | Review, draw and export work on the opened photo |
| Training labels export | Export reviewed outlines in pixel coordinates with image fingerprints, plus a converter that feeds them to training | A reviewed photo round-trips into `train_pseudo.py` as a traced frame |

### Follow-up shipped in v2.8

- The drone model averages four flipped views per tile (+1.1 points of held-out IoU for v2).
- Robust outline clipping and merging, so a geometry error can no longer fail a photo.
- Two more training configurations were scored under flips. Neither beat the traced-only setup. In v2.11 the app returned to HLY v1, after the field check on the 16 Nov flight also favoured it. See the [v2.8 notes](releases/v2.8.md).
- **Next for training:** review 4–6 frames from the 16 Nov flight in the app and export them as training labels. This creates an independent test set for village scenes and real labels for the next model.

## Phase 2 · Measurement for drone photos (scale shipped in v2.15)

| Item | Approach | Risk |
| --- | --- | --- |
| Approximate drone scale · **done in v2.15** | Read DJI `RelativeAltitude` and the 35 mm-equivalent focal length; ground spacing = height above roofs × 34.61 ÷ (f35 × image width), with an adjustable take-off height and calibration from a known area. Checked against climbs, courts and the 2026 survey ([research/drone-scale](../research/drone-scale/README.md)) | The take-off height varies by site (+75 m to −40 m on the 2026 flights) and must be set or calibrated |
| Field-count validation · **done in v2.12** | Compare densities and region counts with the TMT/Tai Po field sheet (six frames, 260 groups) | The sheet's photo area (32,500 m²) is about 20% below the measured footprint |
| Independent drone test set | Trace 4–6 frames from a site that never enters training. Lock them before any tuning | Labelling time |

## Phase 3 · Speed and maintainability (partly shipped in v3.0)

| Item | Approach |
| --- | --- |
| WebGPU inference · **done in v3.0** | The graphics card is tried first, with WASM as the fallback. A 4,000 × 2,250 drone photo takes 2–6 s, against about 40 s on WASM |
| Split `main.js` | Move review, library, map and export into modules with their own tests. No behaviour change |
| Browser checks without Playwright · **done in v3.0** | `tests/scan.browser.mjs` scans real photos in the installed Chrome. `tests/solar.browser.cjs` still needs Playwright |
| CI | Enable `docs/ci.yml.example` once a token with workflow scope is available |

## Phase 4 · Research

- Module-level counting by detecting the panel grid inside each region, instead of area ÷ module size.
- Change detection across survey years with registered footprints.
- Y for more places, and a second date per place to see how much it drifts.
- Panel area confirmed on the ground, or from installation records, for a few roofs per place. This is the only way to test Y independently.
- A better detector for dense city blocks: at Wan Chai only 30% of the outlined area is solar.

## Decisions needed

1. ~~**Approximate drone scale.**~~ Shipped in v2.15 as an automatic, clearly labelled approximation with an adjustable take-off height.
2. **Field sheets.** Share the TMT/Tai Po marked sheets, or confirm they are unavailable.
3. **First Drive link** (`141up7…`) returns "not found". Re-share it if it holds labels or field notes.

### v2.13

At the user's request the drone detector is HLY v3, trained on all 160 overhead drone photos with YOLO labels. It scored 59.3% held-out IoU against 64.9% for v1. Hand-checked labels remain the most promising way to improve the drone model. See the [v2.13 notes](releases/v2.13.md).

### v2.14

At the user's request the drone detector is HLY v4, trained on the same 160 photos with every candidate region reviewed by eye. It scored 65.3% held-out IoU against 64.9% for v1 and 59.3% for v3, the first label set to beat traced-only training, though by less than the one-point release rule. Next: review panels that no detector proposed, and get field checks for a flight it has not seen. See the [v2.14 notes](releases/v2.14.md).

### v2.15

Drone photos get approximate panel area from flight height, camera and an adjustable take-off height, calibrated against climb sequences, tennis courts and the 2026 survey. Next: an orthorectified mosaic per flight would remove the remaining error from slopes and tall buildings. See the [v2.15 notes](releases/v2.15.md).

### v3.2

One panel of known size measures every other panel in a photo, straight down or at an angle, and the solar-module grid does so automatically where it can be read. **Next:** retrain station Y with the group size the modules show, test real angled photos of panels, and use the rulers in batch scan. See the [v3.2 notes](releases/v3.2.md) and the [study](../research/known-panel/README.md).

### v3.1

Y is now the real area of known 13 × 8 m panels ÷ the area YOLO outlines on them, trained and tested at all 11 stations. The panel size can be changed for the whole project. **Next:** mark panel groups on a new flight, which would be the first fully independent test. See the [v3.1 notes](releases/v3.1.md).

### v3.0

At the user's request the project's own drone models are retired. YOLO scans every photo, and each of the 11 places has one factor Y trained on about 3,000 reviewed regions and 160 drone photos. See the [v3.0 notes](releases/v3.0.md) and the [study](../research/location-factor/README.md).
