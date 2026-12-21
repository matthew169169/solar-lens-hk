"""Compare model solar density with the user's field counts on six 16 Nov frames.

The field sheets count roof groups with panels, assume 6 x 6 m per group and a
32,500 m2 photo footprint, and report density = groups x 36 / 32,500. A model's
coverage (solar pixels / photo pixels) estimates the same ratio without a scale.

    python research/hly/field_check.py ../flight-data
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

import train_pseudo as tp
from inference import session

HERE = Path(__file__).resolve().parent


def main(data):
    field = json.loads((HERE / 'field-checks.json').read_text())['tmt_taipo_2026_11_16']
    size, area = field['group_size_m'], field['photo_area_m2']
    manual = {k: n * size[0] * size[1] / area for k, n in field['groups'].items()}
    models = {'drone v1': tp.ROOT / 'public/models/hly-v1.onnx', 'drone v2': tp.ROOT / 'public/models/hly-v2.onnx',
              'drone v3': tp.ROOT / 'public/models/hly-v3.onnx', 'drone v4': tp.ROOT / 'public/models/hly-v4.onnx'}
    # v2, v3 and v4 trained on these six photos
    rows = {k: {'groups': field['groups'][k], 'field_density': round(manual[k], 4)} for k in manual}
    for key in manual:
        bgr = cv2.imread(str(data / 'TMT-TaiPo-2026-11-16' / f'DJI_{key}.JPG'))
        rgb = cv2.resize(bgr[:, :, ::-1], (tp.WIDTH, tp.HEIGHT), interpolation=cv2.INTER_AREA)
        for name, path in models.items():
            mask, regions = tp.keep_regions(tp.drone_mask(session(path), rgb, .5, True), 100)
            rows[key][name] = {'density': round(float(mask.mean()), 4), 'regions': regions}
        mask, regions = tp.keep_regions(tp.aerial_mask(session(tp.ROOT / 'public/models/solar.onnx'), rgb, .35), 100)
        rows[key]['aerial at 1536 px'] = {'density': round(float(mask.mean()), 4), 'regions': regions}
    summary = {}
    for name in ('drone v1', 'drone v2', 'drone v3', 'drone v4', 'aerial at 1536 px'):
        dens = np.array([rows[k][name]['density'] for k in rows]); man = np.array([manual[k] for k in rows])
        regs = sum(rows[k][name]['regions'] for k in rows); groups = sum(field['groups'].values())
        summary[name] = {'mean_density': round(float(dens.mean()), 4), 'mean_abs_error': round(float(np.abs(dens - man).mean()), 4),
                         'correlation': round(float(np.corrcoef(dens, man)[0, 1]), 3), 'regions_per_group': round(regs / groups, 3)}
        print(name, summary[name])
    out = {'note': 'Four flipped views for drone models; field density uses the user assumptions above, not ground truth.',
           'field_mean_density': round(float(np.mean(list(manual.values()))), 4), 'frames': rows, 'summary': summary}
    (HERE / 'field-check-results.json').write_text(json.dumps(out, indent=1) + '\n')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
