"""Register drone photos to the 2026 survey orthophoto (exact 0.10 m scale). GPS and recorded height give the
starting position and scale; SIFT matches are voted on rotation, then a RANSAC similarity gives metres per pixel."""
from yolo import SOLAR, REPO
import re, json, math, sys
from pathlib import Path
from multiprocessing import Pool
import cv2, numpy as np, rasterio, rasterio.warp
from rasterio.windows import from_bounds
from PIL import Image
S = SOLAR; G = .15; K = 34.61 / 96000
TIF = {'hly': '2026HongLokYuen.tif', 'tmt': '2026TMT.tif', 'taipo': '2026Taipo.tif'}
PRIOR = {'hly': 76, 'tmt': -18, 'taipo': -32}
def one(a):
    site, path = a; cv2.setNumThreads(1); key = Path(path).stem[4:]
    g = Image.open(path).getexif().get_ifd(0x8825); dms = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
    rel = float(re.search(rb'drone-dji:RelativeAltitude="([^"]*)"', open(path, 'rb').read(200000)).group(1))
    (e,), (n,) = rasterio.warp.transform('EPSG:4326', 'EPSG:2326', [dms(g[4])], [dms(g[2])])
    H = rel + PRIOR[site]
    if H < 25: return None
    gsd = H * K; half = gsd * 2300 + 25
    with rasterio.open(S / 'HK Aerial Photo' / TIF[site]) as r:
        b = r.bounds
        box = (max(b.left, e - half), max(b.bottom, n - half), min(b.right, e + half), min(b.top, n + half))
        if box[2] - box[0] < 80 or box[3] - box[1] < 80: return None
        w, h = int((box[2] - box[0]) / G), int((box[3] - box[1]) / G)
        o = r.read([1, 2, 3], window=from_bounds(*box, r.transform), out_shape=(3, h, w), resampling=rasterio.enums.Resampling.average)
    o = cv2.cvtColor(np.moveaxis(o, 0, 2), cv2.COLOR_RGB2GRAY)
    d = cv2.imread(path, cv2.IMREAD_GRAYSCALE); f = gsd / G
    d = cv2.resize(d, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    cl = cv2.createCLAHE(2., (8, 8)); d, o = cl.apply(d), cl.apply(o)
    sift = cv2.SIFT_create(9000, contrastThreshold=.02)
    k1, d1 = sift.detectAndCompute(d, None); k2, d2 = sift.detectAndCompute(o, None)
    if d2 is None or len(k2) < 50: return None
    m = cv2.FlannBasedMatcher({'algorithm': 1, 'trees': 4}, {'checks': 48}).knnMatch(d1, d2, k=2)
    good = [x for x, y in m if x.distance < .87 * y.distance and .72 < k2[x.trainIdx].size / k1[x.queryIdx].size < 1.4]
    if len(good) < 25: return None
    da = np.array([(k2[x.trainIdx].angle - k1[x.queryIdx].angle) % 360 for x in good])
    p1 = np.float32([k1[x.queryIdx].pt for x in good]); p2 = np.float32([k2[x.trainIdx].pt for x in good])
    # vote rotation together with the position of the photo centre (scale prior is close to 1)
    c = np.array([d.shape[1], d.shape[0]]) / 2; best = (0, None)
    for a0 in range(0, 360, 8):
        near = np.minimum(np.abs(da - a0), 360 - np.abs(da - a0)) < 12
        if near.sum() < 12: continue
        t = math.radians(a0); R = np.array([[math.cos(t), -math.sin(t)], [math.sin(t), math.cos(t)]])
        ctr = p2[near] - (p1[near] - c) @ R.T
        hist, xe, ye = np.histogram2d(ctr[:, 0], ctr[:, 1], bins=[np.arange(-200, w + 200, 50), np.arange(-200, h + 200, 50)])
        hs = cv2.boxFilter(hist, -1, (2, 2), normalize=False); i = np.unravel_index(hs.argmax(), hs.shape)
        if hs.max() > best[0]:
            q = np.array([xe[i[0]], ye[i[1]]]); sel = np.flatnonzero(near)[(np.abs(ctr - q) < 90).all(1)]; best = (hs.max(), sel)
    if best[1] is None or len(best[1]) < 12: return dict(key=key, site=site, rel=rel, ok=False, votes=int(best[0]))
    M, inl = cv2.estimateAffinePartial2D(p1[best[1]], p2[best[1]], method=cv2.RANSAC, ransacReprojThreshold=7, maxIters=20000, confidence=.999)
    if M is None: return dict(key=key, site=site, rel=rel, ok=False)
    s = float(np.hypot(M[0, 0], M[1, 0])); k = int(inl.sum()); real = s * gsd
    A = M.copy(); A[:, :2] *= f  # full-resolution drone px -> crop px
    world = [[A[0, 0] * G, A[0, 1] * G, A[0, 2] * G + box[0]], [-A[1, 0] * G, -A[1, 1] * G, box[3] - A[1, 2] * G]]
    return dict(key=key, site=site, rel=rel, ok=k >= 20 and .85 < s < 1.18, inliers=k, votes=int(best[0]), gsd=round(real, 5), takeoff=round(real / K - rel, 1), world=world)
if __name__ == '__main__':
    J = []
    for f, lo, hi, site in [('HLY', '0464', '0579', 'hly'), ('TMT-TaiPo-2026-11-16', '0585', '0595', 'tmt'), ('TMT-TaiPo-2026-11-16', '0617', '0644', 'taipo')]:
        J += [(site, str(p)) for p in sorted((S / 'flight-data' / f).glob('DJI_*.JPG')) if not p.name.startswith('._') and lo <= p.stem[4:] <= hi and p.stem[4:] not in ('0628','0629','0630','0631','0632','0633')]
    with Pool(6) as pool: R = [r for r in pool.imap_unordered(one, J) if r]
    R.sort(key=lambda r: r['key']); json.dump(R, open('register.json', 'w'))
    for site in TIF:
        ok = [r for r in R if r['site'] == site and r['ok']]; v = [r['takeoff'] for r in ok]
        print(site, 'registered', len(ok), 'of', sum(r['site'] == site for r in R), 'take-off median', np.median(v) if v else None, 'IQR', np.percentile(v, [25, 75]).round(1) if v else None)
        print('  ', ' '.join(f"{r['key']}:{r['takeoff']:.0f}({r['inliers']})" for r in ok))
