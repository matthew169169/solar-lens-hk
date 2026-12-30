"""Review sheets for the current survey of each location: every YOLO candidate (cutoff 0.15) with the live 0.35 outline.
For each live detection a GrabCut edge trace at native resolution gives a candidate for its true outline.
yellow = live YOLO outline, cyan = low-cutoff only, magenta = traced edge."""
from yolo import SOLAR, REPO
import json, sys, math
from pathlib import Path
from multiprocessing import Pool
import cv2, numpy as np, rasterio
from rasterio.windows import Window
S = SOLAR; D = S / 'training-work/factor-y'
SITES = {'haeco': '2025HAECO', 'fairviewpark': '2025fairviewpark', 'honglokyuen': '2026HongLokYuen', 'lamma': '2025Lamma', 'saikung': '2025Saikung', 'taipo': '2026Taipo',
         'tmt': '2026TMT', 'yl': '2026YL', 'cheungchau': '2025cheungchau', 'ymt': '2025YMT', 'sheko': '2025sheko'}
def trace(rgb, fg, g):
    """GrabCut around one detection. rgb at g m/px, fg = YOLO mask on the same grid."""
    k = lambda m: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * max(1, round(m / g)) + 1,) * 2)
    core = cv2.erode(fg, k(.5)); near = cv2.dilate(fg, k(1.0))
    if core.sum() < 20: core = cv2.erode(fg, k(.2))
    if core.sum() < 20: return None
    m = np.where(core > 0, cv2.GC_FGD, np.where(fg > 0, cv2.GC_PR_FGD, np.where(near > 0, cv2.GC_PR_BGD, cv2.GC_BGD))).astype(np.uint8)
    try: cv2.grabCut(cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB), m, None, np.zeros((1, 65)), np.zeros((1, 65)), 5, cv2.GC_INIT_WITH_MASK)
    except cv2.error: return None
    out = ((m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD)).astype(np.uint8)
    out = cv2.morphologyEx(out, cv2.MORPH_CLOSE, k(.25)); out = cv2.morphologyEx(out, cv2.MORPH_OPEN, k(.2))
    n, lab, st, _ = cv2.connectedComponentsWithStats(out); keep = np.zeros_like(out)
    for i in range(1, n):
        if st[i, 4] * g * g > .8 and (fg[lab == i] > 0).mean() > .3: keep[lab == i] = 1
    return keep
def site(a):
    name, stem = a; cv2.setNumThreads(1)
    info = json.load(open(D / f'survey/{stem}.json')); z = np.load(D / f'survey/{stem}.npz'); h, w = info['h'], info['w']; g = info['working']
    hi = np.unpackbits(z['hi'])[:h * w].reshape(h, w); lo = np.unpackbits(z['lo'])[:h * w].reshape(h, w) | hi
    n, lab, st, _ = cv2.connectedComponentsWithStats(lo, connectivity=4)
    order = sorted(range(1, n), key=lambda i: -st[i, 4]); out = D / f'review/{name}'; out.mkdir(parents=True, exist_ok=True)
    rows, tiles = [], []
    src = next((S / 'HK Aerial Photo').glob(stem + '.*'))
    with rasterio.open(src) as ds:
        f = ds.width / w; ng = info['native'] or g
        for q, i in enumerate(order, 1):
            x, y, bw, bh, area = st[i]; pad = max(22, int(max(bw, bh) * .22))
            x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(w, x + bw + pad), min(h, y + bh + pad)
            rgb = np.moveaxis(ds.read([1, 2, 3], window=Window(x0 * f, y0 * f, (x1 - x0) * f, (y1 - y0) * f)), 0, 2); H, W = rgb.shape[:2]
            up = lambda m: cv2.resize(m[y0:y1, x0:x1].astype(np.uint8), (W, H), interpolation=cv2.INTER_LINEAR)
            L = up((lab == i)[y0:y1, x0:x1] if False else (lab[y0:y1, x0:x1] == i)) if False else cv2.resize((lab[y0:y1, x0:x1] == i).astype(np.float32), (W, H)) > .5
            F = cv2.resize(((lab[y0:y1, x0:x1] == i) & (hi[y0:y1, x0:x1] > 0)).astype(np.float32), (W, H)) > .5
            T = trace(rgb, F.astype(np.uint8), ng) if F.sum() * ng * ng > 6 and max(W, H) < 1600 else None
            rows.append(dict(id=q, bbox=[int(v) for v in (x, y, bw, bh)], low_m2=round(float(area * g * g), 1), live_m2=round(float(F.sum() * ng * ng), 1), trace_m2=round(float(T.sum() * ng * ng), 1) if T is not None else None))
            s = 176 / max(W, H); v = cv2.resize(rgb, None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)[:, :, ::-1].copy()
            for m, c in ((L, (255, 255, 0)), (T, (255, 0, 255)), (F, (0, 235, 255))):
                if m is None or not m.any(): continue
                cs, _ = cv2.findContours(cv2.resize(m.astype(np.uint8), (v.shape[1], v.shape[0]), interpolation=cv2.INTER_NEAREST), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE); cv2.drawContours(v, cs, -1, c, 1)
            t = np.full((180, 180, 3), 40, np.uint8); t[2:2 + v.shape[0], 2:2 + v.shape[1]] = v
            cv2.rectangle(t, (0, 0), (11 * len(str(q)) + 6, 17), (0, 0, 0) if F.any() else (150, 90, 0), -1); cv2.putText(t, str(q), (2, 13), cv2.FONT_HERSHEY_SIMPLEX, .46, (255, 255, 255), 1, cv2.LINE_AA); tiles.append(t)
    for s in range(0, len(tiles), 48):
        part = tiles[s:s + 48]; sheet = np.full((((len(part) + 7) // 8) * 182, 8 * 182, 3), 255, np.uint8)
        for j, t in enumerate(part): r, c = divmod(j, 8); sheet[r * 182:r * 182 + 180, c * 182:c * 182 + 180] = t
        cv2.imwrite(str(out / f'{s // 48 + 1:02d}.jpg'), sheet, [cv2.IMWRITE_JPEG_QUALITY, 80])
    json.dump(rows, open(out / 'candidates.json', 'w'))
    live = [r['live_m2'] for r in rows if r['live_m2']]; tot = sum(live); cum = np.cumsum([r['live_m2'] for r in rows]) / tot
    return name, 'candidates', len(rows), 'live', len(live), 'live m2', round(tot), 'sheets', math.ceil(len(rows) / 48), '| 95% of live area within first', int(np.argmax(cum > .95)) + 1
if __name__ == '__main__':
    todo = [(k, v) for k, v in SITES.items() if (not sys.argv[1:] or k in sys.argv[1:]) and (D / f'survey/{v}.json').exists()]
    with Pool(5) as p:
        for r in p.imap_unordered(site, todo): print(*r, flush=True)
