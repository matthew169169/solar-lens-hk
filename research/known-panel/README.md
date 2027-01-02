# Real size from a known panel, or from the solar modules

> **Correction, 2 January 2027.** The [validation on outside data](../outside-validation/README.md) shows that section 2 is too optimistic for panels on tilted racks, and that 13 × 8 m is larger than the whole roof of one village house (65 m² at most), not equal to it as section 3 says.

Study behind Solar Lens HK 3.2 · 2 January 2027

**Question.** Can one panel of known size in a photo, or the modules themselves, give the real size of every other panel, in drone photos and in ordinary photos with no scale?

**Answer.** Yes. A marked panel measured the other roofs to within a few percent, at camera angles up to 55°. Where enough modules are visible, their grid gives the scale by itself, usually within 10% in length (about 20% in area).

## 1. The marked panel

Straight down, metres per pixel = √(real area ÷ marked pixel area). At an angle, the 4 corners and the lens (from the photo, or 26 mm assumed) give the camera's position over the roof plane. The photo is then straightened and scanned like any other.

Simulated corner clicks with 1.5 px error, 12 × 7 m panel, median area error on another roof (`tilt.py`):

| Height, tilt | Method | 15 m away | 60 m away |
| --- | --- | --- | --- |
| 100 m, 0° | one scale | 1% | 1% |
| 100 m, 0° | corners only, no lens | 4% | 15% |
| 100 m, 40° | one scale | 15% | 49% |
| 100 m, 40° | corners only, no lens | 6% | 23% |
| 100 m, 40° | corners and lens | 1% | 2% |
| 100 m, 40° | corners and a lens 10% wrong | 1% | 5% |

So straight-down photos use one scale and angled photos use the lens.

**Angled photos in the app.** DJI_0648 was re-projected to three camera angles, its metadata removed, and one 12.15 × 7.33 m roof marked by mouse in Chrome (`tilts.py`, `compare.py`):

| Camera angle | Angle the app found | Roof groups matched | Median difference per group from the straight-down photo | Total |
| --- | --- | --- | --- | --- |
| 25° | 26° | 11 | 2.8% | +5.5% |
| 40° | 41° | 11 | 3.8% | +7.5% |
| 55° | 55° | 11 | 2.9% | +2.6% |

The largest differences on one group, 81% and 75%, come from YOLO outlining a different part of an array. The re-projection is flat: real angled photos also show walls and roofs at different heights, which this test does not include. The angled photos in the supplied flights show scenery, so no real angled photo of panels has been tested.

## 2. The solar modules as a ruler

Modules come in a few standard sizes, from 0.99 × 1.65 m to 1.13 × 2.28 m. Inside each YOLO outline, `free.py` finds the repeating step along both sides; the scale that matches most steps to standard sizes wins.

| Survey | Modules against map scale, length | Groups matched | | Survey | Modules against map scale, length | Groups matched |
| --- | --- | --- | --- | --- | --- | --- |
| Fairview Park | +1.4% | 83 of 171 | | Tai Mei Tuk | +0.8% | 82 of 97 |
| Hong Lok Yuen | +2.0% | 23 of 53 | | Yuen Long | +0.8% | 83 of 111 |
| Lamma | −0.1% | 41 of 49 | | Cheung Chau | +0.3% | 27 of 39 |
| Sai Kung | +0.6% | 60 of 89 | | Yau Ma Tei | −0.9% | 13 of 20 |
| Tai Po | +0.2% | 57 of 77 | | Wan Chai | +0.8% | 9 of 19 |
| HAECO | −8.4%, rejected | 97 of 105 | | | | |

An estimate is used only with 5 or more matching groups and a score 1.2 times the next best scale. 59 surveys and drone photos pass: 86% are within 6% and 97% within 10% of their known scale in length, and the worst is 13% off. These limits were chosen on the same photos, and the drone photos' own scale is itself approximate. HAECO fails the second limit, as it should.

**Photos with the scale taken away** (`noscale.py`): of 58 drone photos, 26 passed and 24 of those were within 10%; the worst was 19% off. The other 32 get no scale, and the app asks for a marked panel.

## 3. What this says about 13 × 8 m

On drone photos whose scale the modules confirm (`halves.py`):

| Site | One outlined group, median | Two neighbouring groups together, median |
| --- | --- | --- |
| Hong Lok Yuen | 9.2 × 5.6 m, 37 m² (1,134 groups) | 11.3 × 7.5 m, 82 m² (237 pairs) |
| Tai Mei Tuk | 8.0 × 5.7 m, 38 m² (878 groups) | 13.5 × 6.2 m, 87 m² (9 pairs) |
| Tai Po | 8.4 × 6.2 m, 42 m² (98 groups) | |

Photos in a flight overlap, so the same roof is counted in several of them. The roof marked in DJI_0648 is 12.1 × 7.3 m and YOLO outlines it as two halves. **13 × 8 m is about right for a whole village-house roof, and about twice too large for one outlined group.** The station Y values count each group as 13 × 8 m, so most of them are probably about twice too high. Two examples:

| Method | DJI_0591, Tai Mei Tuk | 2025 Lamma survey |
| --- | --- | --- |
| Outlined area by the photo's own scale | 1,814 m² | 2,288 m² |
| Outlined area by the solar modules | 1,795 m² | 2,290 m² |
| Field sheet, 42 groups × 6 × 6 m | 1,512 m² | not marked |
| Station Y (2.28, 2.50) | 4,136 m² | 5,720 m² |

The station Y values are unchanged in 3.2, because 13 × 8 m is a project setting. The app shows the module check beside them.

## 4. Digital zoom

Four Tai Po photos (DJI_0645, 0648, 0649, 0650) were taken at 2× digital zoom. DJI keeps 24 mm in the focal length, so the app had made their areas 4 times too large. With the zoom included, flight height and modules agree within 8–10% in length on the three with enough modules. None of the four was used to train Y.

## Run it

The scripts run from the private project folder next to the photos (`training-work/ruler`) and reuse `research/location-factor`. Order: `grid.py`, `gridfit.py`, `free.py`, `trust.py 0.6`, `noscale.py 0 1`, `halves.py`, `zoomcheck.py`, `tilt.py`, `maketest.py`, `tilts.py`, `compare.py`. The app's own version is `src/ruler.js` and `src/module-ruler.js`.
