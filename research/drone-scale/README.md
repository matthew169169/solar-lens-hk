# Approximate scale for drone photos

Drone JPEGs carry no map scale, so area and panel counts were unavailable for them before version 2.15. DJI photos do record the camera and the height above the take-off point, which gives an approximate scale for straight-down photos:

```
metres per pixel = height above the roofs × 34.61 ÷ (35 mm-equivalent focal length × image width in pixels)
height above the roofs = recorded height above take-off + take-off height above the roofs
```

34.61 mm is the width of a 4:3 frame with a full-frame diagonal, so 34.61 ÷ f35 is sensor width ÷ focal length. For the DJI FC3682 used on both 2026 flights (24 mm equivalent, 4,000 px wide) that is 0.0003606 m per pixel per metre of height: about 0.074 m per pixel at 204 m.

The photo cannot know how high the take-off point was above the roofs. That height turned out to matter a lot, so the app asks for it and can calibrate it from an outline of known size ([src/drone-scale.js](../../src/drone-scale.js)).

## Checks on the 2026 flights

Three independent methods ([validation.json](validation.json)):

| Method | Hong Lok Yuen, 12 Nov | Tai Mei Tuk / Tai Po, 16 Nov |
| --- | --- | --- |
| Climb sequences: the same spot photographed every 20 m of height ([ladder.py](ladder.py)) | Take-off 72 m (0464–0469) and 78–87 m (0528–0541) above the scene | None flown |
| Tennis courts, 23.77 m long ([validation.json](validation.json)) | 233–238 px at 204 m: 0.100–0.102 m per pixel, take-off 74–78 m above the courts | None visible |
| Registration to the 2026 survey orthophoto, 0.10 m per pixel ([ortho_crop.py](ortho_crop.py), [ortho_match.py](ortho_match.py)) | 0469, 0542, 0577: take-off 69–72 m above the scene | 0588, 0590, 0591 (Tai Mei Tuk): −15 to −20 m. 0618, 0644 (Tai Po): −36 to −40 m |

The climb method does not depend on the camera model, and the courts and survey agree with it once the take-off height is included, which supports the formula itself.

The recorded height alone would be badly wrong. At Hong Lok Yuen the drone took off about 75 m above the roofs, so the height above take-off understates the true height by about a quarter and areas by about 45%. On the 16 Nov flight the take-off point was below the villages, so areas would be about 20% too large at Tai Mei Tuk and about 40% too large at Tai Po.

Survey registration failed on two photos with very few matches (0501, 0533); they are marked unusable.

## Limits

- The scale assumes a straight-down photo of roofs at one height. Sloping ground, tall buildings and lens distortion near the edges all add error. Photos that look oblique (sky across the top) get no scale.
- On the field sheet for 16 Nov, the photo ground area of 32,500 m² implies about 0.060 m per pixel. Survey registration measured 0.066–0.068 m per pixel for those Tai Mei Tuk photos, about 40,000 m² per photo. The field densities would be about 20% lower with the measured area.
- Absolute GPS altitude in the photos disagrees with the barometric height by a fixed offset per flight (+45 m at Hong Lok Yuen, −20 m at Tai Mei Tuk) and is not used.
