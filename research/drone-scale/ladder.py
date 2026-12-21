"""Scale ratios between consecutive photos of a vertical climb, from ORB matches + RANSAC similarity."""
import re, sys, json
import cv2, numpy as np
from pathlib import Path
SOLAR = Path(__file__).resolve().parents[3]  # the folder holding solar-web, flight-data and the aerial photos
D = f'{SOLAR}/flight-data/HLY/'
def rel(k):
    raw = open(f'{D}DJI_{k}.JPG', 'rb').read(200000)
    return float(re.search(rb'drone-dji:RelativeAltitude="([^"]*)"', raw).group(1))
def load(k, w=2000):
    im = cv2.imread(f'{D}DJI_{k}.JPG', cv2.IMREAD_GRAYSCALE)
    return cv2.resize(im, (w, int(w * im.shape[0] / im.shape[1])), interpolation=cv2.INTER_AREA)
orb = cv2.ORB_create(8000)
rows = []
for seq in [['0464','0465','0466','0467','0468','0469'], ['0528','0529','0530','0531','0532','0533','0534','0535','0536','0537','0538','0539','0541']]:
    for a, b in zip(seq, seq[1:]):
        ia, ib = load(a), load(b)
        ka, da = orb.detectAndCompute(ia, None); kb, db = orb.detectAndCompute(ib, None)
        m = cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da, db, k=2)
        good = [x[0] for x in m if len(x) == 2 and x[0].distance < .75 * x[1].distance]
        pa = np.float32([ka[g.queryIdx].pt for g in good]); pb = np.float32([kb[g.trainIdx].pt for g in good])
        M, inl = cv2.estimateAffinePartial2D(pa, pb, method=cv2.RANSAC, ransacReprojThreshold=3, maxIters=5000)
        s = float(np.hypot(M[0, 0], M[1, 0])) if M is not None else float('nan')
        rows.append(dict(a=a, b=b, ra=rel(a), rb=rel(b), scale=s, inliers=int(inl.sum()) if inl is not None else 0,
                         shift=[round(float(M[0, 2]), 1), round(float(M[1, 2]), 1)] if M is not None else None))
        print(a, b, round(rel(a), 1), round(rel(b), 1), 'scale b/a', round(s, 4), 'inliers', rows[-1]['inliers'], 'shift', rows[-1]['shift'], flush=True)
# s = (ra + C) / (rb + C)  ->  C = (s*rb - ra) / (1 - s)
for r in rows:
    r['C'] = (r['scale'] * r['rb'] - r['ra']) / (1 - r['scale'])
json.dump(rows, open(sys.argv[1], 'w'), indent=1)
