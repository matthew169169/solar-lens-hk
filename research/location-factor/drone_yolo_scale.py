"""YOLO on the 8 traced photos at several working resolutions, cutoffs and flips. Scores against the traces."""
from yolo import SOLAR, REPO
import sys, json, re
from multiprocessing import Pool
sys.dont_write_bytecode = True
import cv2, numpy as np
import train_pseudo as tp
import yolo
M = None
K = 34.61 / 96000; D = f'{SOLAR}/flight-data/HLY/'
def job(a):
    key, mode, fl = a
    global M; M = M or yolo.session(); m = M
    rel = float(re.search(rb'drone-dji:RelativeAltitude="([^"]*)"', open(f'{D}DJI_0{key}.JPG', 'rb').read(200000)).group(1))
    im = cv2.imread(f'{D}DJI_0{key}.JPG')[:, :, ::-1]; gsd = (rel + 71) * K
    truth = TR[key]
    f = min(1, gsd / mode) if isinstance(mode, float) else min(1, mode / 4000)
    rgb = cv2.resize(im, None, fx=f, fy=f, interpolation=cv2.INTER_AREA) if f < 1 else im
    out = []
    for th, mask in zip((.25, .35, .5), yolo.masks(m, np.ascontiguousarray(rgb), [.25, .35, .5], fl)):
        g = gsd / f; mask, n = tp.keep_regions(mask, max(12, 1 / g ** 2))
        big = cv2.resize(mask, (tp.WIDTH, tp.HEIGHT), interpolation=cv2.INTER_NEAREST) > 0
        t = truth > 0; i = (big & t).sum()
        out.append(dict(key=key, mode=mode, fl=fl, th=th, iou=float(i / (big | t).sum()), p=float(i / max(1, big.sum())), r=float(i / t.sum()), ratio=float(t.sum() / max(1, big.sum())), n=n))
    return out
from pathlib import Path
TR = {k: m for k, (rgb, m, _) in tp.read_frames((SOLAR/'flight-data/HLY')).items()}
if __name__ == '__main__':
    modes = [.08, .10, .125, .16, .20, 1024, 1536, 2048, 3072]
    R = [r for fl in (False, True) for m in modes for k in TR for r in job((k, m, fl))]
    json.dump(R, open('drone_yolo_scale.json', 'w'))
    for fl in (False, True):
        for m in modes:
            for th in (.25, .35, .5):
                q = [r for r in R if r['mode'] == m and r['th'] == th and r['fl'] == fl]; ra = np.array([r['ratio'] for r in q])
                print('flips' if fl else 'plain', m, th, 'IoU %.3f P %.3f R %.3f' % tuple(np.mean([r[k] for r in q]) for k in ('iou', 'p', 'r')), 'true/found %.2f cv %.2f' % (ra.mean(), ra.std() / ra.mean()), ra.round(2))
