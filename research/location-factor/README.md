# One factor Y per location

Version 3.0 uses one detector, YOLOv8s, and one trained number per place:

```
real panel area = Y × sum of the panel area YOLO outlines in the photo
```

Y corrects false finds, missed panels and outline size together. It applies to a whole photo, not to one roof.

## Trained values

| Location | Y | Range | Real ÷ outlined on the survey, m² | Precision | Recall | Half-survey error |
| --- | --- | --- | --- | --- | --- | --- |
| HAECO · Airport | 0.99 | 0.95–1.02 | 22,251 ÷ 22,386 | 0.90 | 0.91 | 2.5% |
| Fairview Park | 0.91 | 0.89–0.93 | 12,455 ÷ 13,646 | 0.86 | 0.95 | 1.6% |
| Hong Lok Yuen | 1.10 | 0.99–1.17 | 7,070 ÷ 6,790 | 0.88 | 0.85 | 3.6% |
| Lamma Island | 0.91 | 0.83–0.96 | 2,088 ÷ 2,290 | 0.89 | 0.98 | 5.4% |
| Sai Kung | 0.95 | 0.90–0.99 | 5,044 ÷ 5,335 | 0.88 | 0.93 | 3.8% |
| Tai Po | 1.00 | 0.93–1.16 | 5,523 ÷ 5,224 | 0.91 | 0.86 | 6.4% |
| Tai Mei Tuk · TMT | 1.04 | 0.97–1.11 | 5,820 ÷ 5,695 | 0.90 | 0.88 | 3.5% |
| Yuen Long | 0.99 | 0.93–1.05 | 6,965 ÷ 7,047 | 0.90 | 0.91 | 4.6% |
| Cheung Chau | 0.96 | 0.91–1.00 | 2,201 ÷ 2,299 | 0.89 | 0.93 | 4.7% |
| Yau Ma Tei | 0.82 | 0.68–0.87 | 1,859 ÷ 2,264 | 0.79 | 0.97 | 7.5% |
| Wan Chai (weak) | 0.36 | 0.14–0.73 | 794 ÷ 2,218 | 0.30 | 0.84 | 55.4% |
| Other place | 0.97 | 0.82–1.10 | Median of the ten reliable locations | | | |

- **Range**: 95% bootstrap over 20 blocks of 150 × 150 m. For the three places with flights it is widened to cover the drone result.
- **Half-survey error**: Y trained on ten random blocks, then used to predict the real area of the other ten. Median of 400 splits.
- **Wan Chai is weak.** YOLO outlined 2,218 m² there and only 30% was solar. The rest was mostly cooling plant, glass and road markings, so its Y depends on a few roofs. This study was called Shek O before 3.0, but its coordinates are in Wan Chai. File names keep `sheko`.
- **Unclear regions** (433 m² in total, 242 m² of it in Yau Ma Tei) are left out of both sides. Counting all or none of them as panels moves Yau Ma Tei's Y between 0.74 and 0.84, inside its range.

## How the real area was measured

1. **Candidates.** YOLO ran on each 2025–26 survey at 0.15 m per pixel with score cutoffs down to 0.15. The retired drone model added its own regions, so panels YOLO misses could be found.
2. **Review.** All 2,490 candidates and 461 further regions were looked at on full-resolution crops and marked solar, not solar, partly solar or unclear ([results/decisions.json](results/decisions.json), [decisions-extra.json](results/decisions-extra.json), [partial.json](results/partial.json)).
3. **Y** = reviewed solar area ÷ area YOLO outlines with the app's exact settings: 0.15 m per pixel, score cutoff 0.35, four flipped views averaged, regions of at least 1 m² ([results/fit.json](results/fit.json)).

**Drone photos.** Hong Lok Yuen, Tai Mei Tuk and Tai Po also have 160 overhead drone photos. Eight are traced by hand. The other 152 use the regions reviewed for 2.14, whose outlines were 1.218 times too large against the traces, so they are corrected by that amount. Y for these places is the geometric mean of the survey Y and the drone Y, so one number serves both kinds of photo.

| Location | Survey Y | Drone Y | Y used |
| --- | --- | --- | --- |
| Hong Lok Yuen | 1.041 | 1.154 | 1.10 |
| Tai Mei Tuk | 1.022 | 1.060 | 1.04 |
| Tai Po | 1.057 | 0.950 | 1.00 |

**Detector settings.** On the eight traced drone photos, four flipped views at 0.16 m per pixel gave a mean IoU of 64.9%, against 60.6% for a single view and 65.3% for the retired HLY v4 on photos it had not trained on ([results/detector-setup.json](results/detector-setup.json)).

## The 13 × 8 m panel

A Y can also be trained from panels of known size: Y = real size ÷ outlined size. In the app this is **Train Y from a known panel**, with 13 × 8 m filled in.

The built-in Y does not use that size, because the photos disagree with it. On the eight field-sheet photos of Hong Lok Yuen, 193 marked roof groups hold 14,221 m² of traced panel, or **73.7 m² per group**. A 13 × 8 m rectangle is 104 m². Counting every group as 104 m² would give Y = 1.63 there and 2.23 at Tai Mei Tuk, where YOLO outlines 46.7 m² per group. The rectangle probably covers the whole roof group, including gaps between rows. Use it if you want the area of roof taken up, not the area of panels. The field sheets themselves say 7 × 13 m for Hong Lok Yuen and 6 × 6 m for Tai Mei Tuk ([sheetcheck.py](sheetcheck.py)).

## Older photos

Y is trained on 2025–26 photos. In the 2016–17 surveys YOLO outlined about 6,170 m², of which about 115 m² was solar. Panels were rare then, so a current Y would overstate them. The older supplied photos were checked region by region instead ([results/decisions-old.json](results/decisions-old.json)), and the app warns when a photo is much older than the training photo.

## Limits

- The review was done by Claude from the photos. Nobody has checked it on the ground, and the same reviewed area both trains Y and scores it, apart from the half-survey test.
- Panels that neither detector proposed were never seen, so real area can be slightly low.
- Each Y comes from one survey date. It can drift as new kinds of panel or roof appear.
- Drone areas also depend on the approximate drone scale ([research/drone-scale](../drone-scale/README.md)). Take-off heights were re-measured here by registering drone photos to the 2026 survey and comparing photo pairs: about +73 m at Hong Lok Yuen, −17 m at Tai Mei Tuk and −30 m at Tai Po.

## Reproduce

The scripts expect the survey TIFFs in `HK Aerial Photo/` and the flights in `flight-data/`, next to this repository. Neither is published. Run them from a working folder, in this order:

1. `prob.py`: YOLO probability maps for each survey.
2. `sheets.py`, `sheets2.py`: numbered review sheets. Copy the decisions from `results/` to skip the review.
3. `extra.py`, `truth.py`, `fit.py`: reviewed area and survey Y.
4. `register.py`, `refine.py`, `gps_scale.py`: drone take-off heights.
5. `drone_run.py`, `loose.py`, `dronetruth.py`: drone Y.
6. `table.py`: writes `src/locations.js`.
7. `export_fields.py`, then `node build_studies.mjs`: the supplied studies.

`drone_yolo_scale.py` compares detector settings and `sheetcheck.py` compares panel-group sizes.
