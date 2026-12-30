"""Reviewed panel mask per location (current survey) on the 0.10 m grid, and Y = real panel area / area YOLO outlines.
Review decisions: X not solar, L low-cutoff outline is right, U unsure (left out of both areas), partial = % of the region that is panel."""
import json, sys
from pathlib import Path
import cv2, numpy as np
from sheets import SITES, D
DEC = json.load(open(D / 'decisions.json')); PART = json.load(open(D / 'partial.json'))
def load(name):
    stem = SITES[name]; info = json.load(open(D / f'survey/{stem}.json')); z = np.load(D / f'survey/{stem}.npz'); h, w = info['h'], info['w']
    hi = np.unpackbits(z['hi'])[:h * w].reshape(h, w); lo = np.unpackbits(z['lo'])[:h * w].reshape(h, w) | hi
    n, lab, st, _ = cv2.connectedComponentsWithStats(lo, connectivity=4); order = sorted(range(1, n), key=lambda i: -st[i, 4])
    d = {k: set(DEC[name].get(k, [])) for k in 'XLUF'}; part = {int(k): v / 100 for k, v in PART.get(name, {}).items()}
    lut_t = np.zeros(n, np.uint8); lut_l = np.zeros(n, np.uint8); lut_u = np.zeros(n, np.uint8); lut_p = np.zeros(n, np.float32); lut_id = np.zeros(n, int)
    for q, i in enumerate(order, 1):
        lut_id[i] = q
        if q in d['U']: lut_u[i] = 1
        elif q in d['L']: lut_l[i] = 1; lut_p[i] = part.get(q, 1)
        elif q not in d['X']: lut_t[i] = 1; lut_p[i] = part.get(q, 1)
    unsure = lut_u[lab] > 0; truth = ((lut_t[lab] > 0) & (hi > 0)) | (lut_l[lab] > 0)
    k = np.ones((3, 3), np.uint8); truth = cv2.morphologyEx(truth.astype(np.uint8), cv2.MORPH_CLOSE, k) > 0  # fills the thin gaps between arrays' cells
    return dict(info=info, g=info['working'], truth=truth, share=lut_p[lab], unsure=cv2.dilate(unsure.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0, lab=lab, ids=lut_id[lab], hi=hi > 0)
if __name__ == '__main__':
    G = .15; W, H = 5000, 4000; res = {}
    for name in SITES:
        t = load(name); f = lambda a: cv2.resize(a.astype(np.float32), (W, H), interpolation=cv2.INTER_AREA)
        T = f(t['truth'] * np.maximum(t['share'], (t['share'] == 0) * 1.0)); U = f(t['unsure']) > 0
        P = np.load(f'prob/{SITES[name]}.npz')['p'] / 255.
        row = {'truth_m2': float(T[~U].sum() * G * G), 'live_m2': float((t['hi'] & ~t['unsure']).sum() * t['g'] ** 2)}
        for k, c in enumerate((.15, .25, .35, .5)):
            m = P[k] > .5; m, n = __import__('train_pseudo').keep_regions(m.astype(np.uint8), 1 / G ** 2) if 0 else (m, 0)
            nn, lb, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=4); keep = st[:, 4] >= 1 / G ** 2; keep[0] = False; m = keep[lb] & ~U
            tp = T[m].sum() * G * G; det = m.sum() * G * G; row[f'c{c}'] = dict(det=float(det), tp=float(tp), P=float(tp / det), R=float(tp / row['truth_m2']), IoU=float(tp / (det + row['truth_m2'] - tp)), Y=float(row['truth_m2'] / det), n=int(keep.sum()))
        res[name] = row
        print(f"{name:13s} truth {row['truth_m2']:7.0f}  old-live {row['live_m2']:7.0f} (Y {row['truth_m2']/row['live_m2']:.3f}) |", '  '.join(f"{c}: det {row[f'c{c}']['det']:6.0f} P{row[f'c{c}']['P']:.2f} R{row[f'c{c}']['R']:.2f} Y{row[f'c{c}']['Y']:.3f}" for c in (.15, .25, .35, .5)), flush=True)
    json.dump(res, open('y_v1.json', 'w'), indent=1)
