# One factor Y per location

One detector, YOLOv8s, scans every photo. One trained number per station turns its outlined area into real panel area:

```
real panel area = Y × sum of the panel area YOLO outlines in the photo
Y = real area of known 13 × 8 m panels ÷ area YOLO outlines on them, trained at each station
```

Y covers outline size, missed panels and false finds together. It applies to a whole photo, not to one roof.

## Trained values (v3.1)

| Station | Y | 95% range | Panels | Real ÷ outlined on the survey, m² | Survey Y | Drone Y | Typical error |
| --- | --- | --- | --- | --- | --- | --- | --- |
| HAECO · Airport | **1.02** | 0.54–1.40 | 9 | 22,863 ÷ 22,386 | 1.02 | – | 35% |
| Fairview Park | **1.74** | 1.61–1.89 | 222 | 23,768 ÷ 13,646 | 1.74 | – | 6% |
| Hong Lok Yuen | **1.65** | 1.49–1.84 | 2,290 | 12,480 ÷ 6,790 | 1.84 | 1.49 | 9% |
| Lamma Island | **2.50** | 2.13–2.92 | 55 | 5,720 ÷ 2,290 | 2.50 | – | 12% |
| Sai Kung | **2.16** | 1.84–2.56 | 111 | 11,544 ÷ 5,335 | 2.16 | – | 18% |
| Tai Po | **1.97** | 1.71–2.26 | 284 | 11,785 ÷ 5,224 | 2.26 | 1.71 | 19% |
| Tai Mei Tuk · TMT | **2.28** | 2.20–2.38 | 1,010 | 13,520 ÷ 5,695 | 2.37 | 2.20 | 6% |
| Yuen Long | **2.42** | 2.15–2.66 | 164 | 17,056 ÷ 7,047 | 2.42 | – | 8% |
| Cheung Chau | **2.44** | 2.12–2.84 | 54 | 5,616 ÷ 2,299 | 2.44 | – | 12% |
| Yau Ma Tei | **1.36** | 1.03–2.02 | 21 | 3,074 ÷ 2,264 | 1.36 | – | 24% |
| Wan Chai (weak) | **0.75** | 0.38–1.58 | 16 | 1,664 ÷ 2,218 | 0.75 | – | 46% |
| Other place | **2.06** | 1.02–2.50 | | Median of ten stations | | | 20% |

- **Real** = panels × 13 × 8 m, plus continuous arrays over 200 m² at their own size. HAECO's hangar roofs are almost all continuous, so its Y stays near 1.
- **Y** = real ÷ the area YOLO outlines on the same photos. Where there are drone photos, Y is the geometric mean of the survey Y and the drone Y, so one number serves both.
- **95% range**: bootstrap over 20 survey blocks of 150 × 150 m, and over drone photos. It is widened to include both the survey Y and the drone Y.
- **Typical error**: trained on a random half and tested on the other half, median of 500 splits. Where a station has both sources, the larger error is shown. For another place it is the median miss when each station is left out in turn.
- **Wan Chai is weak.** It has 16 panels, and only 30% of what YOLO outlines there is solar. HAECO and Yau Ma Tei are also uncertain, at 35% and 24%.

## Training data

1. **Surveys.** The regions reviewed for v3.0 (below) are joined into panel groups when they are less than 1.5 m apart. A group of 5–200 m² counts as one 13 × 8 m panel.
2. **Drone photos.** 14 photos use the user's own roof-group marks (193 at Hong Lok Yuen, 260 at Tai Mei Tuk). The other 146 use reviewed regions, one region per panel. The photos overlap, so the panel totals count some roofs more than once.
3. **Outlined area** is what YOLO finds with the app's exact settings, false finds included, because that is what a new photo gives.

Counts and areas for every survey block and photo are in [results/train-y.json](results/train-y.json).

## Validation on the field-marked photos

Y was trained again without these 14 photos and then used to predict them ([results/validation.json](results/validation.json)):

| Photo | Station | YOLO, m² | × Y | Predicted, m² | Marked panels × 104 m² | Miss |
| --- | --- | --- | --- | --- | --- | --- |
| DJI_0464 | Hong Lok Yuen | 266 | 1.65 | 439 | 312 | +41% |
| DJI_0469 | Hong Lok Yuen | 823 | 1.65 | 1,357 | 1,144 | +19% |
| DJI_0478 | Hong Lok Yuen | 1,398 | 1.65 | 2,306 | 2,808 | -18% |
| DJI_0488 | Hong Lok Yuen | 880 | 1.65 | 1,451 | 2,184 | -34% |
| DJI_0501 | Hong Lok Yuen | 743 | 1.65 | 1,226 | 1,352 | -9% |
| DJI_0510 | Hong Lok Yuen | 892 | 1.65 | 1,470 | 1,352 | +9% |
| DJI_0542 | Hong Lok Yuen | 3,550 | 1.65 | 5,854 | 5,408 | +8% |
| DJI_0577 | Hong Lok Yuen | 3,794 | 1.65 | 6,257 | 5,512 | +14% |
| DJI_0585 | Tai Mei Tuk | 2,227 | 2.28 | 5,070 | 4,888 | +4% |
| DJI_0588 | Tai Mei Tuk | 1,650 | 2.28 | 3,756 | 3,640 | +3% |
| DJI_0590 | Tai Mei Tuk | 1,720 | 2.28 | 3,917 | 4,576 | -14% |
| DJI_0591 | Tai Mei Tuk | 1,816 | 2.28 | 4,136 | 4,368 | -5% |
| DJI_0597 | Tai Mei Tuk | 2,859 | 2.28 | 6,510 | 5,616 | +16% |
| DJI_0605 | Tai Mei Tuk | 1,874 | 2.28 | 4,268 | 3,952 | +8% |
| **All 14** | | 24,492 | | **48,017** | **47,112** | **+2%** |

The median miss on one photo is 11%. Two cautions:

- The 1.5 m joining rule was chosen because it reproduced these counts (457 groups found, 453 marked), so this is not a fully independent test. A new marked flight would be.
- At Hong Lok Yuen the survey Y (1.84) is too high for these photos and the drone Y from the other photos too low. The small total error partly comes from the two cancelling. A Y from the survey alone would be 23% above the drone result there, 32% at Tai Po and 8% at Tai Mei Tuk. Expect errors of that size at stations that have no drone photos yet.

## The 13 × 8 m size

The real panel size is the user's. Every Y scales with it, and it can be changed for the whole project on the Location factors page. The photos do not confirm it: by the surveys' map scale one panel group covers 39–64 m² of panel at most stations, and the 193 traced groups at Hong Lok Yuen average 73.7 m². A 13 × 8 m rectangle is 104 m² and probably includes gaps between rows. Real area here therefore means the space of 13 × 8 m panels, about 1.4–2.5 times the outlined area outside HAECO and Wan Chai. The field sheets themselves use 7 × 13 m for Hong Lok Yuen and 6 × 6 m for Tai Mei Tuk ([sheetcheck.py](sheetcheck.py)).

## Version 3.0 values

Version 3.0 defined Y as panel area checked by eye ÷ outlined area. Those values run from 0.82 to 1.10, with Wan Chai at 0.36, and are kept in [results/table.json](results/table.json). They answer a different question: how much panel surface is there, by the photo's own scale. Their review is still the base of the training data above.

1. **Candidates.** YOLO ran on each 2025–26 survey at 0.15 m per pixel with score cutoffs down to 0.15. The retired drone model added its own regions, so panels YOLO misses could be found.
2. **Review.** All 2,490 candidates and 461 further regions were looked at on full-resolution crops and marked solar, not solar, partly solar or unclear ([results/decisions.json](results/decisions.json), [decisions-extra.json](results/decisions-extra.json), [partial.json](results/partial.json)). Unclear regions (433 m², 242 m² of it in Yau Ma Tei) are left out.

**Detector settings.** On the eight traced drone photos, four flipped views at 0.16 m per pixel gave a mean IoU of 64.9%, against 60.6% for a single view and 65.3% for the retired HLY v4 on photos it had not trained on ([results/detector-setup.json](results/detector-setup.json)).

## Older photos

Y is trained on 2025–26 photos. In the 2016–17 surveys YOLO outlined about 6,170 m², of which about 115 m² was solar. Panels were rare then, so a current Y would overstate them. The older supplied photos were checked region by region instead ([results/decisions-old.json](results/decisions-old.json)), and the app warns when a photo is much older than the training photo.

## Limits

- The review was done by Claude from the photos. Only the 14 field-marked photos carry counts from the user.
- Counting every group as 104 m² ignores that groups differ in size, so one roof can be well off. Use Y on whole photos.
- Panels that neither detector proposed were never seen, so real area can be slightly low.
- Each survey Y comes from one date. It can drift as new kinds of panel or roof appear.
- Drone areas also depend on the approximate drone scale ([research/drone-scale](../drone-scale/README.md)). Take-off heights were measured by registering drone photos to the 2026 survey and comparing photo pairs: about +73 m at Hong Lok Yuen, −17 m at Tai Mei Tuk and −30 m at Tai Po.

## Reproduce

The scripts expect the survey TIFFs in `HK Aerial Photo/` and the flights in `flight-data/`, next to this repository. Neither is published. Run them from a working folder, in this order:

1. `prob.py`: YOLO probability maps for each survey.
2. `sheets.py`, `sheets2.py`: numbered review sheets. Copy the decisions from `results/` to skip the review.
3. `extra.py`, `truth.py`, `fit.py`: reviewed area and survey Y.
4. `register.py`, `refine.py`, `gps_scale.py`: drone take-off heights.
5. `drone_run.py`, `loose.py`, `dronetruth.py`: drone Y.
6. `table.py`: station details and the v3.0 values.
7. `train_y.py`, `fit_y.py`: panel counts, training, validation and `src/locations.js`.
8. `export_fields.py`, then `node build_studies.mjs`: the supplied studies.

`drone_yolo_scale.py` compares detector settings and `panelsize.py` and `sheetcheck.py` compare panel-group sizes and counts.
