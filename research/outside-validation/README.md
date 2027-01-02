# Validation on outside data, and which values to adjust

2 January 2027 · tested on app version 3.2 · the module size and the 13 × 8 m text were corrected in 3.2.1, station Y is unchanged

**Question.** How does the app perform on panels that are not from this project, and do its values need adjusting?

**Answer.** With no factor at all, the app's total area is within 3% of the recorded size on real French installations and within 4% of the published panel count at HAECO. **The station Y values trained on 13 × 8 m panels are about twice too high and should be replaced.** The detector settings can stay. The automatic module size is less reliable than stated in 3.2.

## Outside data

| Data | What it gives | Photos used |
| --- | --- | --- |
| [BDAPPV](https://zenodo.org/records/7358126), France | Recorded surface, module count and tilt of real installations, with outlines drawn by people | 255 installations, each in a Google photo (about 0.1 m per pixel) and an IGN photo (0.2 m) |
| [Jiang et al.](https://zenodo.org/record/5171712), Jiangsu, China | Drone photos at 0.1 m with outlines drawn by people | 645 |
| [HAECO, 14 February 2025](https://www.swirepacific.com/en/news-hub/haeco-expands-solar-photovoltaic-system-to-generate-the-largest-electricity-output-from-a-single-site-in-hong-kong) | Published panel count: 2,200 on Hangar 1, and [about 6,000](https://avitrader.com/2021/12/21/haeco-and-ecosmart-energy-officially-launched-installation-of-3-mw-solar-panels-on-rooftop-of-aircraft-maintenance-hangars) on Hangars 2 and 3 | The 2025 survey |
| [Buildings Department](https://www.bd.gov.hk/en/safety-inspection/ubw/UBW-in-new-territories-exempted-houses/index_ubw_nteh_intro.html) | A New Territories exempted house may have at most 65.03 m² of roofed-over area | |

Both photo sets are CC BY 4.0; Google's own terms apply to its photos. They were used for testing only and are not in this repository. YOLO's sample training pictures show houses in Arkansas, USA, so overlap with these sets is unlikely. The French sample is balanced by size (10–400 m²), not typical of all installations. Google's photos follow the web-map scale, 0.1493 m × cos(latitude), which was checked against IGN.

## Results

All 1,155 photos were scanned by the real app build, as GeoTIFFs with their true scale. "Found" means the app outlined more than a quarter of the true area, on photos with at least 4 m² of panel.

| | Found | Total area against outlines drawn by people | Total area against recorded size |
| --- | --- | --- | --- |
| France, Google | 87% | −1% | **+3%** (−4 to +9%) |
| France, IGN | 89% | −5% | **+2%** (−6 to +9%) |
| China, all roofs | 83% | −22% | not recorded |
| China, brick / steel roofs | 98% / 97% | +8% / +9% | |
| China, flat concrete roofs | 76% | −34% | |

- **Two errors cancel in the totals.** Roofs that are found come out 13–15% larger than recorded, and about one in eight is missed. One roof is typically 15% off.
- About 10–13% of the outlined area is not panel.
- **The misses** are mostly long parallel rows on flat factory roofs, panels white with glare, and small or dark panels on dark roofs.

**HAECO.** On Hangar 1 the modules repeat every 1.16 × 2.31 m, so the 5,950 m² outlined holds about 2,220 panels against 2,200 published. Hangars 2 and 3 give about 5,690 against about 6,000, from only 8 readable module grids.

## The factor Y

| Factor | France, Google | France, IGN | China | HAECO |
| --- | --- | --- | --- | --- |
| None (Y = 1) | +3% | +2% | −22% | −4% |
| Version 3.0, other place 0.97, HAECO 0.99 | 0% | −1% | −25% | −5% |
| Now, other place 2.06, HAECO 1.02 | **+112%** | **+110%** | **+60%** | −2% |

HAECO is right today only because its continuous arrays count at their own size instead of 13 × 8 m.

**A 13 × 8 m panel does not fit one village house.** It is 104 m², and the legal limit for the whole roof is 65.03 m². At Tai Mei Tuk the current Y makes each counted group about 100 m²; the 3.0 value makes it 46 m². The 3.2 notes called 13 × 8 m "close to a whole roof". That was wrong for a single exempted house: it is more likely two joined houses, or a larger house.

## Automatic module size

The Chinese photos were grouped in sets of 12 to imitate one wide photo. Of 38 sets, 19 passed the app's trust limits, but only 8 of those were within 10% in length. The others were 10–21% too long, which is 21–46% in area. Panels on tilted racks look shorter from above and match another standard module. The high agreement score does not reveal this. The Hong Kong figure in 3.2 (57 of 59 within 10%) came from the photos used to choose the limits.

**What 3.2.1 changes.** Tilt also changes the shape a module seems to have. The app now accepts a result only if the typical module looks 1.58–1.76 times as long as it is wide. Results within 10% in length:

| | Accepted by the shape rule | Refused by it |
| --- | --- | --- |
| Hong Kong, known scale | 43 of 44 | 14 of 15 |
| China, sets of 12 photos | 6 of 6 | 2 of 13 |
| France, random sets of 12 photos | 53%, up to about 23% too long | 24% |

The range was chosen on the Hong Kong and Chinese photos. France is the independent check, and a hard one, because each set mixes many pitched roofs. The rule helps but does not solve the problem, so the app now calls these sizes rough and asks for a marked panel. The cost is small here: by the stored module shapes, 4 of 24 Hong Kong photos that got an automatic scale with theirs removed no longer would.

## Detector settings

Settings were compared on one half of the outside photos and checked on the other, then on the 8 traced Hong Lok Yuen photos.

| Setting | Outside, second half: mean IoU | Hong Lok Yuen: pooled IoU |
| --- | --- | --- |
| Now: score 0.35, more than half of the flipped views agree | 0.707 | 0.546 |
| Score 0.25 | 0.712 | 0.554 |
| At least half of the views agree | 0.728 | 0.550 |

"At least half" finds more French roofs in Google photos (95% against 87%) but brings nothing at Hong Lok Yuen, and it outlines about 10% more area, so every Y would need training again.

## Plan

| Value | Now | Proposed | Why |
| --- | --- | --- | --- |
| **Station Y** | 0.75–2.50 | 3.0 values, 0.36–1.10 (below) | About twice too high on every outside check with separate roofs |
| **Automatic module size** | "Usually within 10%" | Label it rough, up to about 20% in length, and ask for a marked panel | Wrong on tilted racks |
| 13 × 8 m | Trains every Y | Only the starting size in Mark a known panel | Larger than a whole village-house roof |
| Score cutoff 0.35, 0.15 m per pixel | | Keep | No clear gain |
| Agreement between views | More than half | Keep for now | Helps abroad, not here |

| Station | Y now | Y proposed | Current survey now, m² | Proposed, m² |
| --- | --- | --- | --- | --- |
| HAECO | 1.02 | 0.99 | 22,834 | 22,162 |
| Fairview Park | 1.74 | 0.91 | 23,744 | 12,418 |
| Hong Lok Yuen | 1.65 | 1.10 | 11,204 | 7,469 |
| Lamma | 2.50 | 0.91 | 5,725 | 2,084 |
| Sai Kung | 2.16 | 0.95 | 11,524 | 5,068 |
| Tai Po | 1.97 | 1.00 | 10,291 | 5,224 |
| Tai Mei Tuk | 2.28 | 1.04 | 12,985 | 5,923 |
| Yuen Long | 2.42 | 0.99 | 17,054 | 6,977 |
| Cheung Chau | 2.44 | 0.96 | 5,610 | 2,207 |
| Yau Ma Tei | 1.36 | 0.82 | 3,079 | 1,856 |
| Wan Chai (weak) | 0.75 | 0.36 | 1,664 | 798 |
| Any other place | 2.06 | 0.97 | | |
| **All 11 surveys** | | | **125,712** | **72,186** |

The proposed values are the panel area checked by eye ÷ outlined area, measured for [3.0](../../docs/releases/v3.0.md) before this test, so the outside data did not shape them.

## Limits

- Hong Kong has no public photo set with recorded panel sizes, so only HAECO tests a station directly. The other ten are supported by the French and Chinese results, not proven by them.
- The French sizes were entered by the owners. Outlines drawn by people are 4–8% larger than the recorded size.
- Most outside photos are small crops (26–80 m wide). Whole flights may behave differently.
- Marking a known panel was not tested on outside data.

## Run it

`fetch.py` gets the data, `geotiffs_all.py` adds the true scales, `tests/scan.browser.mjs` scans the folders, and `final.py` scores them. `vote.py` compares settings, `modules_out.py` and `hangar_modules.py` test the module size. `detect.py` and `score.py` hold the true outlines and a looser copy of the detector.
