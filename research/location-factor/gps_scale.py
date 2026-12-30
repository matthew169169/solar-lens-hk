"""Metres per pixel of drone photos from GPS distance / image shift between overlapping photos."""
from yolo import SOLAR, REPO
import re, json, math
from pathlib import Path
from multiprocessing import Pool
import cv2, numpy as np
from PIL import Image
D = (SOLAR/'flight-data')
FILES = [p for f in ('HLY', 'TMT-TaiPo-2026-11-16') for p in sorted((D / f).glob('DJI_*.JPG')) if not p.name.startswith('._')]
W = 1000
def info(p):
    cv2.setNumThreads(1)
    g = Image.open(p).getexif().get_ifd(0x8825)
    dms = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
    raw = open(p, 'rb').read(200000)
    rel = float(re.search(rb'drone-dji:RelativeAltitude="([^"]*)"', raw).group(1))
    im = cv2.imread(str(p), cv2.IMREAD_REDUCED_GRAYSCALE_4)
    k, d = cv2.SIFT_create(2500).detectAndCompute(im, None)
    return p.stem[4:], dms(g[2]), dms(g[4]), rel, np.float32([x.pt for x in k]), d.astype(np.uint8)
def pair(a):
    (ka, la, oa, ra, pa, da), (kb, lb, ob, rb, pb, db) = a
    cv2.setNumThreads(1)
    m = cv2.BFMatcher().knnMatch(da.astype(np.float32), db.astype(np.float32), k=2)
    good = [x for x, y in m if x.distance < .7 * y.distance]
    if len(good) < 40: return None
    M, inl = cv2.estimateAffinePartial2D(pb[[g.trainIdx for g in good]], pa[[g.queryIdx for g in good]], method=cv2.RANSAC, ransacReprojThreshold=3, maxIters=4000)
    if M is None or inl.sum() < 40: return None
    c = np.array([500, 281.25]); s = float(np.hypot(M[0, 0], M[1, 0])); shift = float(np.hypot(*(M[:, :2] @ c + M[:, 2] - c)))
    north = (lb - la) * 110740; east = (ob - oa) * 111320 * math.cos(math.radians(la))
    return ka, kb, ra, rb, round(s, 4), round(shift * 4, 1), round(math.hypot(north, east), 2), int(inl.sum())
if __name__ == '__main__':
    with Pool(6) as pool:
        ph = pool.map(info, FILES)
        jobs = []
        for i, a in enumerate(ph):
            for b in ph[i + 1:i + 9]:
                d = math.hypot((b[1] - a[1]) * 110740, (b[2] - a[2]) * 111320 * math.cos(math.radians(a[1])))
                if abs(a[3] - b[3]) < 4 and a[3] > 40 and 12 < d < 200: jobs.append((a, b))
        res = [r for r in pool.imap_unordered(pair, jobs, chunksize=4) if r]
    json.dump(sorted(res), open('gps_scale.json', 'w'))
    print(len(jobs), 'pairs tried', len(res), 'matched')
    K = 34.61 / (24 * 4000)
    def rep(name, sel):
        v = [(d / px / K - (ra + rb) / 2) for a, b, ra, rb, s, px, d, n in res if sel(a) and sel(b) and px > 250 and abs(s - 1) < .06]
        if v: print(name, 'n', len(v), 'take-off above scene: median', round(float(np.median(v)), 1), 'IQR', np.round(np.percentile(v, [25, 75]), 1))
    rep('HLY 0470-0525 (61 m)', lambda k: '0470' <= k <= '0525')
    rep('HLY 0542-0579 (204 m)', lambda k: '0542' <= k <= '0579')
    rep('TMT 0585-0594', lambda k: '0585' <= k <= '0594')
    rep('TMT 0595-0611', lambda k: '0595' <= k <= '0611')
    rep('Tai Po 0618-0644', lambda k: '0618' <= k <= '0644')
