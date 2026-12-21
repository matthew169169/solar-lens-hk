# Hong Lok Yuen flight check

The 12 November 2026 flight contains 114 distinct JPEGs. The camera date agrees across all 114 files. Eight frames have marked-up references. Two flight tracks and a short video provide flight context only. No originals, location tracks or photo metadata files are distributed here.

## What the model learned

The field sheets give rough roof groups, with an assumed 7 × 13 m per group. These units differ from the connected patches in a segmentation mask and from individual physical modules. For example, the three groups marked on frame 464 imply a rough 273 m² of roof space. They do not establish 273 m² of panels.

I used the circles as a guide to trace 210 approximate regions across the corresponding original JPEGs. [labels.json](labels.json) records the outlines on a 1,088 × 612 reference grid and the original counts separately. A trace can include a narrow roof gap or omit small panels. Unmarked pixels are treated as background, so missing labels can penalize correct predictions. The training input contains clean pixels from the original photos. The marked screenshots, arrows and text never enter the network.

[train.py](train.py) trains a small convolutional encoder and decoder from scratch. It resizes clean frames to 1,536 × 864, samples 128 × 128 crops, oversamples positive areas, and varies crop orientation, scale, brightness and color. Each run uses 1,200 AdamW updates at batch size 8, binary cross entropy plus a soft Dice term, cosine learning-rate decay and seed 121126. The first fit excludes 501 and 510. The final browser model uses all eight frames. The other 106 photos and the aerial surveys have no equivalent manual masks and are used for screening only.

## What changed in the comparison

The two held-out views were scored against approximate traces, using a separate model trained on 464, 469, 478, 488, 542 and 577. This is a small same-flight check. Nearby frames can contain the same roofs, so it cannot establish generalization to other flights, dates or locations.

| Analysis on 501 and 510 | Mean pixel precision | Mean pixel recall | Mean IoU |
| --- | ---: | ---: | ---: |
| Existing aerial detector, native | 75.8% | 64.7% | 53.7% |
| Existing aerial detector, matched scale | 76.9% | 80.7% | 64.9% |
| Drone detector, six-frame training run | 75.2% | 88.3% | 68.3% |

Each metric is the unweighted mean of the two frame scores. Precision measures how much predicted area lies in the trace. Recall measures how much of the trace was found. Intersection over union (IoU) divides shared pixels by the union. Most of the gain over native inference came from resizing and removing small fragments. At the matched settings the drone model recovered more traced area and also covered more background. Review predicted patches outside the reference, particularly shadows and dark roofs.

The evaluation uses a threshold of 0.50. For YOLO it is a box score, followed by a mask cutoff of 0.50. For the drone model it is the pixel sigmoid cutoff. Native YOLO uses 4,000 × 2,250 and a 12-pixel minimum before nearest-neighbor projection to the label grid. The controlled YOLO comparison and drone run use 1,536 × 864 and at least 100 working pixels per connected region. All use 640-pixel tiles with 512-pixel cores. Results from the controlled YOLO comparison are an offline diagnostic. The regular Aerial option retains its existing resolution controls.

| Frame | Field groups | Native aerial IoU | Matched aerial IoU | Held-out drone IoU | Final training IoU |
| --- | ---: | ---: | ---: | ---: | ---: |
| 464 | 3 | 72.3% | 83.3% | — | 85.2% |
| 469 | 11 | 51.2% | 70.1% | — | 62.6% |
| 478 | 27 | 46.6% | 54.6% | — | 66.4% |
| 488 | 21 | 44.5% | 49.2% | — | 66.4% |
| 501 | 13 | 61.1% | 67.9% | 71.4% | 76.2% |
| 510 | 13 | 46.3% | 61.9% | 65.3% | 68.8% |
| 542 | 52 | 45.2% | 54.2% | — | 57.9% |
| 577 | 53 | 38.9% | 42.2% | — | 50.0% |

The last column measures fit on training examples. Frame 469 favors the matched aerial detector even in this comparison. The densely built, wider views 542 and 577 warrant close review. The public model remains opt-in. A new independent flight is needed to evaluate the final eight-frame fit.

## Coverage and alignment

[Frame results](flight.csv) report each photo separately. The final fit covered between 1.583% and 8.816% of the image pixels. Do not sum across overlapping frames. [Detailed scores](results.json) use unsimplified masks. [Viewer paths](overlays.json) are simplified outlines in image coordinates with SHA-256 fingerprints for optional local attachment. A browser check on the eight original files differed from offline mask coverage by at most 0.21 percentage points. Canvas interpolation and contour handling can also change the number of small connected regions.

[Registration checks](registration.csv) compare the eight frames with the 2026 Hong Lok Yuen TIFF. Camera GPS only narrows the search area. The check uses unique RootSIFT correspondences, a similarity transform and a separate validation subset. It rejects degenerate transforms and requires at least 30 matches, 20 fitting inliers, 6 held-out inliers within 1.2 m, at least 40% held-out agreement and sufficient spatial spread in both sets. No frame passed all checks. The frame viewer therefore reports pixel coverage without a map location or a panel-area measurement. The field sheet's rough dimensions do not substitute for orthorectification.

[The aerial screen](aerial.csv) covers all 22 SSD TIFFs and nine supplemental Drive TIFFs. It ran the existing ONNX aerial model across the full extent of each file at a 0.35 box threshold with a 4,096-pixel long-edge limit and a target of 0.20 m/pixel where scale was known. The five larger survey sheets are particularly coarse at about 0.916 m/pixel. Their output is useful for checking file decoding and screening for errors. Large false positives can dominate area estimates. Blank scale and area fields on the older HAECO and Lamma files reflect missing embedded coordinates. The original public library uses a different resolution and registration procedure. It remains unchanged.

The separate TMT and Tai Po field notes assume 6 × 6 m per group. Their six counts total 260 across frames, giving a mean assumed density of 4.8% using 32,500 m² per frame. The three areas listed for the village add to 141,000 m². The sheet's rounded 140,000 m² and 4.7% produce a scenario of 6,580 m². Neither figure validates a detector, installation age or replacement demand. The source frames numbered 585 through 605 are outside this HLY set.

## Mask edge check

Version 2.6 changed how the browser turns model output into outlines. Both models emit a coarse grid of mask logits (160 × 160 cells per aerial tile, 320 × 320 per drone tile). The app now contours the continuous logits with linear interpolation instead of tracing thresholded cells. [decode_check.py](decode_check.py) saves the raw outputs for every tile of the eight traced frames. [decode_check.mjs](decode_check.mjs) runs the previous and current browser decoders on them, assembles frames with 512-pixel cores, a polygon union and a 100-pixel minimum, and scores them against the traces.

| Model and cutoff | Edges | Precision | Recall | Mean IoU | Area ÷ trace |
| --- | --- | ---: | ---: | ---: | ---: |
| Aerial, 0.35 | Whole cells (v2.5) | 73.0% | 77.1% | 60.3% | 1.053 |
| Aerial, 0.35 | Interpolated (v2.6) | 74.9% | 76.4% | 61.1% | 1.017 |
| Aerial, 0.50 | Whole cells (v2.5) | 75.3% | 75.4% | 61.0% | 0.997 |
| Aerial, 0.50 | Interpolated (v2.6) | 77.2% | 74.7% | 61.6% | 0.964 |
| Drone holdout, 0.50, frames 501 and 510 | Whole cells (v2.5) | 74.6% | 88.9% | 68.3% | 1.194 |
| Drone holdout, 0.50, frames 501 and 510 | Interpolated (v2.6) | 75.3% | 88.4% | 68.6% | 1.177 |

Every frame improved in all three comparisons. The other tables in this report were produced before this change and are kept as published.

```sh
python research/hly/decode_check.py ../flight-data /tmp/hly-decode
node research/hly/decode_check.mjs /tmp/hly-decode
```

## HLY v2 · adding the 16 November flight

The 16 November 2026 TMT/Tai Po flight has 68 photos (DJI_0580–0650) and no traced outlines. Forty-six are overhead views of two villages; the rest are oblique scenery, one close-up of a large building and three low passes, all left out. [train_pseudo.py](train_pseudo.py) uses the overhead frames through agreement pseudo-labels:

- **solar:** pixels that both the drone teacher (0.50 cutoff) and the aerial detector (0.35) mark, in regions of at least 60 pixels;
- **background:** pixels that neither marks even at low cutoffs (drone 0.30, aerial 0.20), more than a 3-pixel band away from any such candidate;
- **no loss:** everything in between, such as glass roofs, water heaters and partly covered arrays.

The traced HLY frames keep full weight. Cross-validation holds out two traced frames per fold and trains twice from the same seed: once on the other six traced frames, and once adding the pseudo-labelled flight. Each fold's pseudo-labels come from that fold's own six-frame teacher, so the test frames are never seen. Scores use the v2.6 interpolated decoder at 1,536 × 864 with a 100-pixel minimum.

| Held-out frame | Traced only | + flight, run A | + flight, run B (shipped) |
| --- | ---: | ---: | ---: |
| 501 | 71.7% | 67.5% | 74.0% |
| 510 | 65.5% | 66.9% | 68.9% |
| 464 | 63.3% | 65.8% | 75.5% |
| 469 | 55.9% | 58.5% | 60.1% |
| 478 | 64.8% | 64.3% | 67.0% |
| 488 | 61.0% | 65.6% | 65.7% |
| 542 | 56.4% | 53.7% | 50.6% |
| 577 | 47.9% | 45.0% | 43.0% |
| **Mean IoU** | **60.8%** | **60.9%** | **63.1%** |
| Mean precision | 68.4% | 70.7% | 75.2% |
| Mean recall | 84.9% | 82.6% | 80.1% |

Run A drew half of each training batch from the new flight and ignored a 7-pixel band around low-cutoff candidates. It did not help: 4 of 8 frames improved. Run B drew a quarter of batches from the flight and ignored a 3-pixel band. Before run B, the release rule was set at a mean IoU gain of at least 1 point with at least 5 of 8 frames improving. Run B gained 2.3 points, with 6 of 8 frames improving, so the final model uses its settings. Two configurations were tried on the same eight frames, so treat the gain as encouraging rather than settled.

The two widest, densest views (542 and 577) got worse in both runs, mainly through lower recall. Review those scenes closely. The final `hly-v2.onnx` trains on all eight traced frames plus the flight, with pseudo-labels from `hly-v1` and the aerial detector. Its fit on the traced frames is not a test: 65.9% mean IoU, against 67.0% for v1, which spent all of its training on those frames. The cross-validation above is the evidence. [v2-cross-validation.json](v2-cross-validation.json) records every fold of run B ([run A](v2-run-a-cross-validation.json)), and [hly-v2.json](hly-v2.json) records the model digest and per-frame pseudo-label coverage.

```sh
python research/hly/train_pseudo.py ../flight-data /tmp/hly-cv --share .25 --band 3
python research/hly/train_pseudo.py ../flight-data /tmp/hly-v2 --share .25 --band 3 --folds 0 --final
```

Reviewed photos exported from the app (**Export results → Training labels**) can join training with `--reviewed export.json --reviewed-photos <folder>`. The script checks each photo against its exported fingerprint.

## v2.8 · flipped views and two more configurations

From v2.8 the app averages four flipped views per drone tile, and held-out frames are scored the same way ([flip_check.py](flip_check.py), [v2-flip-evaluation.json](v2-flip-evaluation.json)). For the shipped v2 setup, flips raised mean IoU from 63.1% to 64.2%. For the traced-only setup, they raised it from 60.8% to 64.9%. Under flips, two further configurations of the new flight were tried against a bar fixed in advance: at least 1 point over traced only, with 5 of 8 frames improving.

| Configuration, with flips | Mean IoU | Frames better than traced only |
| --- | ---: | ---: |
| Traced only | 64.9% | |
| v2: share 0.25, 3-pixel band | 64.2% | 5 of 8 |
| Looser labels: aerial agreement at 0.20 | 63.4% | 5 of 8 |
| Second round: v2 fold students as teachers | 64.7% | 5 of 8 |

None passed, so `hly-v2` remains the app model. The two widest, densest frames (542 and 577) lose recall whenever the flight is added. Independent traced or reviewed frames from the 16 November flight are needed to judge it on similar villages. Run the second round with `--teacher-run <run B folder>` and looser labels with `--aerial-positive .2`.

## Replaying HLY v2 and testing all 160 eligible images

The [frame ledger](training-usage.csv) lists **every** local drone JPEG. The two crop columns count samples with nonzero supervision after augmentation and pooling. The replay regenerated the deployed ONNX file byte for byte. Its 54 source photos each contributed at least one crop. The expanded fit used all 160 eligible images. See [fit settings and checksums](fit.json), [validation](expanded-validation.json) and the [release report](../../docs/releases/v2.10.md).

The [v2 screen](v2-screen.csv) measures the deployed model using four views per tile. Blank results indicate skipped photos. The [v2 scores](v2-scores.json) and [outlines](v2-overlays.json) separate predictions from a held-out fold model (`validation`) from predictions on a training image by the shipping weights (`deployed`). The original `flight.csv`, `overlays.json` and `results.json` describe v1. Diagnostic masks use OpenCV area resizing, a 0.50 cutoff and a 100-pixel minimum. Browser canvas resampling and vector contours can change edges, counts and coverage.

### Local reproduction

Use the pinned environment below. Keep the output directory outside the repository. The commands expect the two original JPEG folders under `../flight-data`. The full audit also needs the saved four pairs of fold weights from run B. Generate them with the first training command if necessary. Validation checks the fold models against their saved four-view scores before using them.

```sh
python -m unittest discover -s research/hly
python research/hly/verify_originals.py '../HK Aerial Photo' ../flight-data/aerial
python research/hly/train_pseudo.py ../flight-data ../training-work/run-b --share .25 --band 3
python research/hly/audit_training.py ../flight-data ../training-work/expanded --folds ../training-work/run-b
python research/hly/screen_v2.py ../flight-data ../training-work/run-b ../training-work/expanded
python research/hly/check_candidate.py ../flight-data ../training-work/expanded
```

`inventory.json` stores one digest per flight. In filename order each entry contributes its UTF-8 filename, a zero byte and the binary SHA-256 of the original. The audit checks these digests, duplicate content, capture dates, dimensions, trace identities and view eligibility. Cached masks are tied to the original file and aerial model digests. Use a fresh output directory after changing the aerial decoder. Use `--stage prepare` to validate originals and compute the reusable masks without training. `--stage fit` replays v2 and fits the expanded model. `--stage validate` requires `--folds`.

Every fold has two held-out HLY traces. Its own six-trace teacher generates new labels for the remaining eligible photos. All eight traced photos are excluded from pseudo-labelling. Untraced HLY shots within ten file numbers of either held-out frame are also excluded. The file-number buffer reduces adjacent-view overlap. Other views may still repeat roofs. This test cannot measure performance at an independent site.

### Importing reviewed data

Use **Export results → Training labels** with the original 16∶9 drone photos. A confirmed positive must be reviewed and included. A confirmed false positive must be reviewed and excluded. Every other pixel has zero weight, including pixels outside all reviewed areas. The `complete` flag describes proposal review only. This rule applies to app exports. The historical eight trace masks retain their original background convention so that training remains reproducible.

The importer checks sampled fingerprint, byte length, dimensions, polygon validity and review state. It rejects duplicates, ambiguous legacy exclusions, empty reviews and conflicting labels. Export older partial reviews again if they have excluded outlines without a review flag. Reviewed images supersede corresponding pseudo-labelled copies. A repeated traced image cannot join a validation fold under a new filename. Never use the browser test export as real supervision.


## Field check on the 16 November flight

The user's field-check board counts roof groups with panels on frames 585, 588, 590, 591, 597 and 605 (47, 35, 44, 42, 54 and 38 groups). It assumes 6 × 6 m per group and a 32,500 m² footprint per photo. Density is groups × 36 ÷ 32,500, a mean of 4.8%. Model coverage estimates the same ratio without a scale. [field_check.py](field_check.py) compares them using [field-checks.json](field-checks.json) and writes [field-check-results.json](field-check-results.json).

| Model, four views for drone | Mean density | Mean absolute error | Correlation | Regions per field group |
| --- | ---: | ---: | ---: | ---: |
| Field estimate | 4.80% | | | |
| Drone v1 | 5.35% | 0.67 points | 0.85 | 1.05 |
| Drone v2 | 5.67% | 0.87 points | 0.85 | 1.07 |
| Aerial at 1,536 px | 4.89% | 0.40 points | 0.94 | 1.06 |

The field figures rest on rough assumptions, so this checks agreement with the field method rather than ground truth. Together with the four-view cross-validation (v1 setup 64.9%, v2 64.2%), it led the app back to v1 in version 2.11. `screen_v2.py --model v1` writes the v1 report used by Flight check ([v1-screen.csv](v1-screen.csv), [v1-scores.json](v1-scores.json), [v1-overlays.json](v1-overlays.json)).

## Labelling every untraced photo with YOLO alone

Earlier fits labelled the untraced photos where the drone model and the aerial YOLO model agreed, so the student partly relearned the drone model's own mistakes. [train_yolo_labels.py](train_yolo_labels.py) tried YOLO alone as the labeller for all 152 untraced overhead photos. Solar was YOLO's 0.35 mask in regions of at least 60 pixels; background was outside a 3-pixel band around its 0.20 mask. The run then trained on all 160 photos with the same cross-validation, four views and ±10-frame buffer as the expanded fit.

| Held-out mean, four views | IoU | Precision | Recall | Frames better than v1 |
| --- | ---: | ---: | ---: | ---: |
| v1 (8 traced photos only) | 64.9% | 72.8% | 85.5% | |
| YOLO-labelled, all 160 photos | 59.3% | 69.4% | 82.7% | 3 of 8 |

It lost 5.6 points, with frame 464 falling from 74.7% to 41.2%. YOLO's false positives on drone photos became training targets. Automatic labelling, by agreement or by YOLO alone, has not beaten the eight traced photos. Hand-checked labels are the remaining route. [Results](yolo-label-validation.json)

The user chose this model for the website in version 2.13 as **HLY v3** (`hly-v3.onnx`, [hly-v3.json](hly-v3.json)). On the six field-checked Tai Mei Tuk / Tai Po photos, its density was 0.57 points from the field estimate, against 0.67 for v1. Those photos were in its training set. `screen_v2.py --model v3` writes the v3 report used by Flight check.

### Reviewed labels (HLY v4)

Every candidate region in the 152 untraced overhead photos was reviewed by eye. Candidates are the connected regions of three detectors at low cutoffs (drone v1 and v3 with four flipped views at 0.30, aerial YOLO at 0.20). Each was shown on a crop of the full-resolution photo and marked as a panel, not a panel, or unsure: 3,241 panels, 3,588 not panels and 454 unsure out of 7,283. The candidates and decisions stay with the private photos, outside the repository. [train_claude_labels.py](train_claude_labels.py) builds the labels (unsure regions and a 3-pixel band around panels carry no loss) and runs the checks. [Results](claude-label-validation.json)

| Held-out mean, four views | IoU | Precision | Recall | Frames better than v1 |
| --- | ---: | ---: | ---: | ---: |
| v1 (8 traced photos only) | 64.9% | 72.8% | 85.5% | |
| YOLO labels, all 160 photos (v3) | 59.3% | 69.4% | 82.7% | 3 of 8 |
| Reviewed labels, all 160 photos (v4) | 65.3% | 73.8% | 85.0% | 5 of 8 |

A village hold-out trained without the 21 Tai Po photos from frame 0618 on and scored them against the reviewed labels: 68.4% IoU for the reviewed-label model, 63.1% for v1 and 56.9% for v3. Those labels come from the same review, so this check is not independent of the reviewer. On the six field-checked photos (in its training set), v4's density was 0.99 points from the field estimate, against 0.67 for v1.

The user chose this model for the website in version 2.14 as **HLY v4** (`hly-v4.onnx`, [hly-v4.json](hly-v4.json)). `screen_v2.py --model v4` writes the v4 report used by Flight check.

## Reproduction

Use Python 3.12 and the pinned [analysis dependencies](requirements.txt). Run these commands from the repository root. Keep the original 114 JPEGs in `../flight-data/HLY`, the nine additional TIFFs in `../flight-data/aerial`, and the original 22 TIFFs in `../HK Aerial Photo`. The scripts do not download data.

```sh
python -m pip install -r research/hly/requirements.txt
python research/hly/train.py ../flight-data/HLY ../flight-data/models
python research/hly/evaluate.py ../flight-data
python research/hly/register.py ../flight-data/HLY '../HK Aerial Photo/2026HongLokYuen.tif'
python research/hly/aerial.py '../HK Aerial Photo' ../flight-data/aerial
```

Training exports both ONNX files and local PyTorch checkpoints. Evaluation regenerates the flight tables and overlays. Floating-point differences across machines can change weights and results. To publish an evaluated replacement, copy only the final ONNX into `public/models/hly-v1.onnx`, refresh the drone digest and size in the manifest, then rerun all checks. Keep the test checkpoint and original photographs local.

```sh
npm ci
npm test
npm run build
npm run benchmark
# Optional, with Chrome and Playwright available
node tests/flight.browser.cjs ../flight-data/HLY
```

## Next validation work

1. Collect verified outlines and physical module counts from additional flights at different heights, weather conditions and sites. Label false positives as well as missed arrays.
2. Register overlapping views to a common orthophoto using independent ground control. Assign each roof to only one evaluation split and one inventory record. Preserve unknowns where alignment fails.
3. Lock the test set before tuning the detector or cutoff. Report precision, recall, IoU, absolute area error and count error by site, date and resolution. Compare against the same preprocessing and include uncertainty across independent sites.
4. Review errors on the widest and most shadowed images before changing the default model. Keep a versioned model, reproducible configuration, labelled validation report and browser smoke test with every release.
