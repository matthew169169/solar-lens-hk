"""Refine each registration by maximising image correlation (ECC, affine) at 0.4 m per pixel."""
import json, math
from multiprocessing import Pool
import cv2, numpy as np, rasterio
from rasterio.windows import from_bounds
from register import S, TIF, K
G = .4
def prep(g):
    g = cv2.GaussianBlur(g.astype(np.float32), (0, 0), 1.2); m = cv2.GaussianBlur(g, (0, 0), 15); s = np.sqrt(cv2.GaussianBlur((g - m) ** 2, (0, 0), 15)) + 4
    return (g - m) / s
def one(r):
    cv2.setNumThreads(1)
    folder = 'HLY' if r['site'] == 'hly' else 'TMT-TaiPo-2026-11-16'
    d = cv2.imread(str(S / 'flight-data' / folder / f"DJI_{r['key']}.JPG"), cv2.IMREAD_GRAYSCALE)
    W = np.array(r['world']); corners = np.array([[0, 0, 1], [4000, 0, 1], [4000, 2250, 1], [0, 2250, 1]]) @ W.T
    with rasterio.open(S / 'HK Aerial Photo' / TIF[r['site']]) as ds:
        b = ds.bounds; box = (max(b.left, corners[:, 0].min() - 15), max(b.bottom, corners[:, 1].min() - 15), min(b.right, corners[:, 0].max() + 15), min(b.top, corners[:, 1].max() + 15))
        w, h = int((box[2] - box[0]) / G), int((box[3] - box[1]) / G)
        o = cv2.cvtColor(np.moveaxis(ds.read([1, 2, 3], window=from_bounds(*box, ds.transform), out_shape=(3, h, w), resampling=rasterio.enums.Resampling.average), 0, 2), cv2.COLOR_RGB2GRAY)
    f = r['gsd'] / G; ds_ = cv2.resize(d, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    # survey crop px -> small drone px
    A = np.array([[W[0, 0] / G / f, W[0, 1] / G / f, (W[0, 2] - box[0]) / G], [-W[1, 0] / G / f, -W[1, 1] / G / f, (box[3] - W[1, 2]) / G]])
    inv0 = cv2.invertAffineTransform(A); To, Td = prep(o), prep(ds_); mask = np.full(ds_.shape, 255, np.uint8)
    best = None
    for z in (.86, .93, 1, 1.07, 1.14):
        c = np.array([ds_.shape[1], ds_.shape[0]]) / 2; L = inv0.copy(); L[:, :2] *= z; L[:, 2] = c + z * (inv0[:, 2] - c)
        try: cc, M = cv2.findTransformECC(To, Td, L.astype(np.float32), cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 60, 1e-5), mask, 5)
        except cv2.error: continue
        if best is None or cc > best[0]: best = (cc, M)
    if best is None: return {**r, 'ecc': None}
    M = best[1]; scale = 1 / math.sqrt(abs(np.linalg.det(M[:, :2]))); gsd = scale * G * f
    fwd = cv2.invertAffineTransform(M); fw = [[fwd[0, 0] * f * G, fwd[0, 1] * f * G, fwd[0, 2] * G + box[0]], [-fwd[1, 0] * f * G, -fwd[1, 1] * f * G, box[3] - fwd[1, 2] * G]]
    return {**r, 'ecc': round(float(best[0]), 3), 'gsd2': round(gsd, 5), 'takeoff2': round(gsd / K - r['rel'], 1), 'world2': [[float(v) for v in x] for x in fw]}
if __name__ == '__main__':
    R = [r for r in json.load(open('register.json')) if r.get('gsd') and .8 < r['gsd'] / ((r['rel'] + {'hly': 72, 'tmt': -18, 'taipo': -30}[r['site']]) * K) < 1.25 and r['inliers'] >= 8]
    with Pool(6) as pool: Q = list(pool.imap_unordered(one, R))
    Q.sort(key=lambda r: r['key']); json.dump(Q, open('refine.json', 'w'))
    for site in TIF:
        q = [r for r in Q if r['site'] == site and (r['ecc'] or 0) > .25]; v = [r['takeoff2'] for r in q]
        print(site, len(q), 'of', sum(r['site'] == site for r in Q), 'median', np.median(v).round(1) if v else None, 'IQR', np.percentile(v, [25, 75]).round(1) if v else None)
        print('  ', ' '.join(f"{r['key']}:{r['takeoff2']:.0f}/{r['ecc']:.2f}" for r in q))
