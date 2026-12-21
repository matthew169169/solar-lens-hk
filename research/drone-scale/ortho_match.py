"""Register each drone photo to its orthophoto crop (SIFT + RANSAC similarity) and derive metres per pixel."""
import json, sys
import cv2, numpy as np
from pathlib import Path
SOLAR = Path(__file__).resolve().parents[3]  # the folder holding solar-web, flight-data and the aerial photos
D = sys.argv[1]
rows = json.load(open(f'{D}/crops.json'))
sift = cv2.SIFT_create(12000)
K = 34.61 / (24 * 4000)  # metres per pixel per metre of height, FC3682 (24 mm equivalent, 4,000 px wide)
for r in rows:
    folder = 'HLY' if r['flight'] == 'HLY' else 'TMT-TaiPo-2026-11-16'
    drone = cv2.imread(f"{SOLAR}/flight-data/{folder}/DJI_{r['key']}.JPG", cv2.IMREAD_GRAYSCALE)
    dw = 2000; dsc = dw / drone.shape[1]; drone = cv2.resize(drone, (dw, int(drone.shape[0] * dsc)), interpolation=cv2.INTER_AREA)
    ortho = cv2.imread(f"{D}/ortho_{r['key']}.png", cv2.IMREAD_GRAYSCALE)
    osc = .5; ortho = cv2.resize(ortho, None, fx=osc, fy=osc, interpolation=cv2.INTER_AREA)
    clahe = cv2.createCLAHE(2.0, (8, 8)); drone, ortho = clahe.apply(drone), clahe.apply(ortho)
    k1, d1 = sift.detectAndCompute(drone, None); k2, d2 = sift.detectAndCompute(ortho, None)
    m = cv2.FlannBasedMatcher({'algorithm': 1, 'trees': 5}, {'checks': 64}).knnMatch(d1, d2, k=2)
    good = [a for a, b in (x for x in m if len(x) == 2) if a.distance < .8 * b.distance]
    if len(good) < 12: print(r['key'], 'too few matches', len(good)); r['ok'] = False; continue
    p1 = np.float32([k1[g.queryIdx].pt for g in good]); p2 = np.float32([k2[g.trainIdx].pt for g in good])
    # Vote on keypoint scale ratio and rotation: true matches share one similarity transform.
    lr = np.log2([k2[g.trainIdx].size / k1[g.queryIdx].size for g in good])
    da = np.array([(k2[g.trainIdx].angle - k1[g.queryIdx].angle) % 360 for g in good])
    hist, xe, ye = np.histogram2d(lr, da, bins=[np.arange(-4, 4.01, .125), np.arange(0, 360.1, 10)])
    i, j = np.unravel_index(np.argmax(hist), hist.shape)
    near = (np.abs(lr - (xe[i] + .0625)) < .2) & (np.minimum(np.abs(da - (ye[j] + 5)), 360 - np.abs(da - (ye[j] + 5))) < 15)
    M, inl = cv2.estimateAffinePartial2D(p1[near], p2[near], method=cv2.RANSAC, ransacReprojThreshold=4, maxIters=20000, confidence=.999)
    n = int(inl.sum()) if inl is not None else 0
    s = float(np.hypot(M[0, 0], M[1, 0])) if M is not None else float('nan')
    J = M[:, :2] if M is not None else np.eye(2)
    r['vote'] = dict(peak=int(hist.max()), scale_mode=round(float(2 ** (xe[i] + .0625)), 3), candidates=int(near.sum()))
    gsd = s * (r['gsd'] / osc) * dsc  # metres per full-resolution drone pixel
    r.update(ok=n >= 40, inliers=n, matches=len(good), gsd=round(gsd, 5), height_above_scene=round(gsd / K, 1),
             offset=round(gsd / K - r['rel'], 1), rotation=round(float(np.degrees(np.arctan2(J[1, 0], J[0, 0]))), 1))
    print(r['flight'], r['key'], 'rel', r['rel'], 'vote', r['vote'], 'inliers', n, '/', len(good), 'm/px', r['gsd'], 'height', r['height_above_scene'], 'offset', r['offset'], flush=True)
json.dump(rows, open(f'{D}/match.json', 'w'), indent=1)
