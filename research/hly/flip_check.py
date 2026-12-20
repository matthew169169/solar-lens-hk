"""Score the cross-validation fold models with and without test-time flips.

    python research/hly/flip_check.py <cross-validation folder> ../flight-data


Each 640-pixel tile is run as is and flipped; logits are unflipped and averaged
before the cutoff. Uses the fold models from the shipped run B, so every score
is on traced frames that model never saw."""
import sys
import json
from pathlib import Path
import cv2
import numpy as np
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import train_pseudo as tp
from inference import session
from train import read_frames

RUN = Path(sys.argv[1])  # a train_pseudo.py cross-validation folder
FLIPS = {
    'none': [lambda a: a],
    'flip4': [lambda a: a, lambda a: a[..., ::-1], lambda a: a[..., ::-1, :], lambda a: a[..., ::-1, ::-1]],
}
FLIPS['dihedral8'] = FLIPS['flip4'] + [lambda a, f=f: np.swapaxes(f(a), -1, -2) for f in FLIPS['flip4']]
INVERSE = {
    'none': [lambda a: a],
    'flip4': [lambda a: a, lambda a: a[..., ::-1], lambda a: a[..., ::-1, :], lambda a: a[..., ::-1, ::-1]],
}
INVERSE['dihedral8'] = INVERSE['flip4'] + [lambda a, f=f: f(np.swapaxes(a, -1, -2)) for f in INVERSE['flip4']]


def mask(model, rgb, mode, threshold=.5):
    out = np.zeros(rgb.shape[:2], np.uint8)
    cutoff = np.log(threshold / (1 - threshold))
    name = model.get_inputs()[0].name
    for x, y, left, top, batch in tp.tiles(rgb):
        logits = np.mean([inv(model.run(None, {name: np.ascontiguousarray(f(batch))})[0])[0, 0]
                          for f, inv in zip(FLIPS[mode], INVERSE[mode])], axis=0)
        m = (cv2.resize(logits, (640, 640), interpolation=cv2.INTER_LINEAR) > cutoff).astype(np.uint8)
        dst = out[y:y + 512, x:x + 512]
        dst[:] = m[y - top:y - top + dst.shape[0], x - left:x - left + dst.shape[1]]
    return tp.keep_regions(out, 100)[0]


def score(m, truth):
    tp_ = int(np.count_nonzero(m & truth)); found, traced = int(m.sum()), int(truth.sum())
    return dict(precision=tp_ / max(found, 1), recall=tp_ / traced, iou=tp_ / (found + traced - tp_))


hly = read_frames(Path(sys.argv[2]) / 'HLY')  # local flight-data folder
rows = []
for fold in tp.FOLDS:
    name = '-'.join(fold)
    for kind in ('traced', 'pseudo'):
        model = session(RUN / f'fold-{name}-{kind}.onnx')
        for key in fold:
            rgb, truth, _ = hly[key]
            row = dict(frame=key, kind=kind, **{mode: score(mask(model, rgb, mode), truth) for mode in FLIPS})
            rows.append(row)
            print(json.dumps({'frame': key, 'kind': kind, **{m: round(row[m]['iou'], 4) for m in FLIPS}}), flush=True)
summary = {kind: {mode: {k: round(float(np.mean([r[mode][k] for r in rows if r['kind'] == kind])), 4) for k in ('precision', 'recall', 'iou')}
                  for mode in FLIPS} for kind in ('traced', 'pseudo')}
print(json.dumps(summary, indent=1))
(RUN / 'tta.json').write_text(json.dumps(dict(rows=rows, mean=summary), indent=1))
