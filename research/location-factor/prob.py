"""The single detector: YOLO at 0.15 m per pixel, four flipped views, mean mask probability. Saves probability maps
(uint8) for box cutoffs .15/.25/.35/.5 so every later comparison reuses them."""
from yolo import SOLAR, REPO
import sys, json, time
import cv2, numpy as np
import yolo, train_pseudo as tp
CUT = (.15, .25, .35, .5)
def tile_probs(model, batch, cutoffs=CUT):
    boxes, proto = sorted(model.run(None, {model.get_inputs()[0].name: batch}), key=lambda a: a.ndim)
    pred = boxes[0].T; out = []
    cand0 = pred[pred[:, 4] >= min(cutoffs)]
    for th in cutoffs:
        f = np.full((160, 160), tp.OUTSIDE, np.float32); cand = cand0[cand0[:, 4] >= th]
        if len(cand):
            b = cand[:, :4].copy(); b[:, :2] -= b[:, 2:] / 2; b[:, 2:] += b[:, :2]; b = b.clip(0, 640); wh = b.copy(); wh[:, 2:] -= b[:, :2]
            for i in cv2.dnn.NMSBoxes(wh.tolist(), cand[:, 4].tolist(), 0., .45)[:300]:
                x1, y1, x2, y2 = b[i] / 4; r = np.s_[int(y1):int(np.ceil(y2)), int(x1):int(np.ceil(x2))]
                f[r] = np.maximum(f[r], np.einsum('i,ijk->jk', cand[i, 5:], proto[0][:, *r]))
        out.append(1 / (1 + np.exp(-f)))
    return np.array(out)
def probs(model, rgb, cutoffs=CUT, flips=True):
    H, W = rgb.shape[:2]; out = np.zeros((len(cutoffs), H, W), np.float32)
    F = tp.FLIPS if flips else tp.FLIPS[:1]
    for x, y, left, top, batch in tp.tiles(rgb):
        p = np.mean([np.ascontiguousarray(f(tile_probs(model, np.ascontiguousarray(f(batch)), cutoffs))) for f in F], 0)
        for k in range(len(cutoffs)):
            v = cv2.resize(p[k], (640, 640), interpolation=cv2.INTER_LINEAR); d = out[k, y:y + 512, x:x + 512]
            d[:] = v[y - top:y - top + d.shape[0], x - left:x - left + d.shape[1]]
    return out
if __name__ == '__main__':
    import rasterio
    from rasterio.enums import Resampling
    from pathlib import Path
    S = SOLAR; G = .15; m = yolo.session()
    import onnxruntime as ort
    hly = ort.InferenceSession(str(REPO / 'research/hly/models/hly-v4.onnx'), providers=['CPUExecutionProvider'])
    files = [S / 'HK Aerial Photo' / f for f in sys.argv[1:]] or [p for p in sorted((S / 'HK Aerial Photo').iterdir(), key=lambda p: (p.name < '2025', p.name)) if p.suffix.lower() == '.tif' and not p.name.startswith('._')]
    for p in files:
        t = time.time(); o = Path('prob') / f'{p.stem}.npz'
        if o.exists(): continue
        with rasterio.open(p) as ds:
            w, h = round(750 / G), round(600 / G)  # every supplied survey covers 750 x 600 m
            rgb = np.moveaxis(ds.read([1, 2, 3], out_shape=(3, h, w), resampling=Resampling.average if ds.width > w else Resampling.bilinear), 0, 2)
        q = probs(m, rgb)
        extra = tp.drone_masks(hly, rgb, [.5], False)[0] if p.name >= '2025' else np.zeros((h, w), np.uint8)
        np.savez_compressed(o, p=(q * 255).round().astype(np.uint8), hly=np.packbits(extra)); cv2.imwrite(f'prob/{p.stem}.jpg', rgb[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, 92])
        print(p.stem, [int((q[k] > .5).sum() * G * G) for k in range(4)], round(time.time() - t), 's', flush=True)
