"""Check the labelled frames against the newer HLY aerial survey, without exporting locations."""
import argparse
import csv
import json
from pathlib import Path

import cv2
import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer

HERE = Path(__file__).resolve().parent


def features(image):
    gray = cv2.createCLAHE(clipLimit=2).apply(image)
    points, descriptors = cv2.SIFT_create(nfeatures=25000).detectAndCompute(gray, None)
    if descriptors is not None:
        descriptors = np.sqrt(descriptors / (descriptors.sum(axis=1, keepdims=True) + 1e-9))
    return points, descriptors


def align(rgb, reference):
    keypoints, ref = features(reference)
    if ref is None or len(ref) < 2:
        return None, {'matches': 0}
    index = cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=128))
    index.add([ref])
    index.train()
    points, descriptors = features(rgb)
    if descriptors is None:
        return None, {"matches": 0}
    pairs = index.knnMatch(descriptors, k=2)
    # Several roofs can share descriptors. Reject many-to-one and duplicate
    # coordinate matches before partitioning so RANSAC cannot collapse to a point.
    matches, used, targets = [], set(), set()
    candidates = [(a.distance / b.distance, a) for a, b in pairs if a.distance < .76 * b.distance]
    for _, m in sorted(candidates, key=lambda pair: pair[0]):
        src = tuple(round(c) for c in points[m.queryIdx].pt)
        dst = tuple(round(c) for c in keypoints[m.trainIdx].pt)
        if src not in used and dst not in targets:
            matches.append(m)
            used.add(src)
            targets.add(dst)
    rng = np.random.default_rng(121126)
    rng.shuffle(matches)
    x = np.array([points[m.queryIdx].pt for m in matches], np.float32)
    y = np.array([keypoints[m.trainIdx].pt for m in matches], np.float32)
    stats = dict(matches=len(matches))
    if len(matches) < 30:
        return None, stats
    cut = 3 * len(matches) // 4
    transform, valid = cv2.estimateAffinePartial2D(x[:cut], y[:cut], method=cv2.RANSAC,
                                                  ransacReprojThreshold=12, maxIters=5000)
    if transform is None or not np.isfinite(transform).all() or not .1 < np.linalg.norm(transform[:, 0]) < 3:
        return None, stats
    h, w = rgb.shape
    project = lambda pts: pts @ transform[:, :2].T + transform[:, 2]
    errors = np.linalg.norm(project(x[cut:]) - y[cut:], axis=1)
    good = errors[errors < 12]
    support = x[:cut][valid.ravel().astype(bool)]
    spread = cv2.contourArea(cv2.convexHull(support)) / (w * h)
    stats.update(train_inliers=len(support), support_fraction=round(spread, 3), test_inliers=len(good))
    if len(good):
        stats['median_inlier_error_m'] = round(float(np.median(good)) * .10, 2)
    if len(support) < 20 or len(good) < 6 or len(good) < .4 * len(errors) or spread < .18:
        return None, stats
    if cv2.contourArea(cv2.convexHull(x[cut:][errors < 12])) < .05 * w * h:
        return None, stats
    return transform, stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('photos', type=Path)
    parser.add_argument('tiff', type=Path)
    args = parser.parse_args()
    cv2.setNumThreads(2)
    cv2.setRNGSeed(121126)
    with rasterio.open(args.tiff) as source:
        assert source.shape == (6000, 7500) and source.crs.is_projected and source.crs.linear_units == "metre"
        assert np.isclose(abs(source.transform.determinant), .01)
        ref = cv2.cvtColor(source.read([1, 2, 3]).transpose(1, 2, 0), cv2.COLOR_RGB2GRAY)
        grid = ~source.transform
    project = Transformer.from_crs(4326, 2326, always_xy=True)
    rows = []
    for key in json.loads((HERE/'labels.json').read_text())['frames']:
        photo = args.photos / f'DJI_{int(key):04d}.JPG'
        gps = Image.open(photo).getexif().get_ifd(34853)
        lon, lat = [sum(float(x)*60**(-j) for j,x in enumerate(gps[i])) for i in (4,2)]
        x, y = map(round, grid * project.transform(lon, lat))
        gray = cv2.imread(str(photo), cv2.IMREAD_GRAYSCALE)
        # Only restrict descriptor search. GPS is never used as a corner or a scale.
        roi = ref[max(y-2200, 0):y+2200, max(x-2200, 0):x+2200]
        transform, stats = align(cv2.resize(gray, (2400, 1350), interpolation=cv2.INTER_AREA), roi)
        row = dict(frame=key, **stats, accepted=transform is not None)
        if transform is not None:
            scale = np.linalg.norm(transform[:, 0]) * .10
            row.update(approx_width_m=round(2400 * scale, 1), approx_height_m=round(1350 * scale, 1))
        rows.append(row)
        print(row, flush=True)
    with (HERE/'registration.csv').open('w') as f:
        fields = ['frame','matches','train_inliers','support_fraction','test_inliers',
                  'median_inlier_error_m','accepted','approx_width_m','approx_height_m']
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


if __name__ == '__main__':
    main()
