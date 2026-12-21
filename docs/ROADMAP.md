# Solar Lens HK roadmap

20 December 2026 · updated through the [v2.10 training audit](releases/v2.10.md)

Solar Lens finds and measures candidate panels in Hong Kong photos. Batch scanning and reviewed-label exports are available. The two-flight audit verifies what reached training. Remaining priorities include independently traced test images and calibrated drone measurements. Version 2.9 addressed empty survey scans and 2.10 updated model validation and training safeguards.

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

## Phase 2 · Measurement for drone photos (planned)

| Item | Approach | Risk |
| --- | --- | --- |
| Approximate drone scale (opt-in) | Read DJI XMP `RelativeAltitude`, `GimbalPitchDegree` and the camera model. For nadir frames, ground spacing = sensor width × altitude ÷ (focal length × image width). Label it "approximate · from flight altitude" and show a ± range for roof height | Take-off altitude differs from roof level. A 10 m roof error at 60 m altitude changes area by about 30%. Needs a decision before it ships |
| Field-count validation | Compare region counts with the TMT/Tai Po field sheet (six frames, 260 groups) | The sheets are not yet in the project folder |
| Independent drone test set | Trace 4–6 frames from a site that never enters training. Lock them before any tuning | Labelling time |

## Phase 3 · Speed and maintainability (v3.0)

| Item | Approach |
| --- | --- |
| WebGPU inference | Try the ONNX Runtime WebGPU provider first and fall back to WASM. Benchmark the HAECO sample and a 4000 × 2250 drone frame |
| Split `main.js` | Move review, library, map and export into modules with their own tests. No behaviour change |
| Browser checks without Playwright | Make the `tests/*.browser.cjs` smoke tests runnable in CI, or keep a documented manual checklist |
| CI | Enable `docs/ci.yml.example` once a token with workflow scope is available |

## Phase 4 · Research

- Module-level counting by detecting the panel grid inside each region, instead of area ÷ module size.
- Change detection across survey years with registered footprints.
- A larger, multi-site drone model once 3 or more flights have traced or reviewed labels.

## Decisions needed

1. **Approximate drone scale.** Ship it as an opt-in approximation, or keep drone photos unscaled until orthorectified?
2. **Field sheets.** Share the TMT/Tai Po marked sheets, or confirm they are unavailable.
3. **First Drive link** (`141up7…`) returns "not found". Re-share it if it holds labels or field notes.

### v2.13

At the user's request the drone detector is HLY v3, trained on all 160 overhead drone photos with YOLO labels. It scored 59.3% held-out IoU against 64.9% for v1. Hand-checked labels remain the most promising way to improve the drone model. See the [v2.13 notes](releases/v2.13.md).

### v2.14

At the user's request the drone detector is HLY v4, trained on the same 160 photos with every candidate region reviewed by eye. It scored 65.3% held-out IoU against 64.9% for v1 and 59.3% for v3, the first label set to beat traced-only training, though by less than the one-point release rule. Next: review panels that no detector proposed, and get field checks for a flight it has not seen. See the [v2.14 notes](releases/v2.14.md).
