"""Regenerate a drone model's screen and held-out overlays from private originals and fold weights.

v2 uses the run B fold students (traced frames plus the 16 Nov flight). v1 uses the
same run's traced-only fold models, which match v1's training recipe.

python research/hly/screen_v2.py ../flight-data ../training-work/pseudo-cv-b ../training-work/expanded
python research/hly/screen_v2.py ../flight-data ../training-work/pseudo-cv-b ../training-work/v1-screen --model v1
python research/hly/screen_v2.py ../flight-data ../training-work/claude-train ../training-work/v4-screen --model v4
"""
import argparse
import csv
import json
from pathlib import Path

import cv2

from audit_training import inventory, resize, MODELS, check, digest
from evaluate import scores, contours
from train_pseudo import HERE, FOLDS, session, read_frames, keep_regions, drone_mask


def screen(data, folds, out, name='v2'):
    cv2.setNumThreads(1)
    out.mkdir(parents=True, exist_ok=True)
    paths, roles = inventory(data)
    model_path = MODELS / f'hly-{name}.onnx'
    expected = (json.loads((HERE / f'hly-{name}.json').read_text())['sha256'] if name in ('v2', 'v3', 'v4')
                else json.loads((HERE / 'results.json').read_text())['modelSha256'])
    check(digest(model_path) == expected, 'Model mismatch')
    kind = {'v1': 'traced', 'v2': 'pseudo', 'v3': None, 'v4': None}[name]  # fold weights and flip-evaluation rows
    v3 = {r['frame']: r['yolo_labels'] for r in json.loads((HERE / 'yolo-label-validation.json').read_text())['folds']}
    v4 = ({r['frame']: r['reviewed'] for r in json.loads((HERE / 'claude-label-validation.json').read_text())['folds']}
          if name == 'v4' else {})
    model = session(model_path)
    frames = read_frames(data / 'HLY')
    reference = json.loads((HERE / 'v2-flip-evaluation.json').read_text())
    results, overlays = {}, {}
    for fold in FOLDS:
        fold_model = session(folds / f"fold-{'-'.join(fold)}{'-' + kind if kind else ''}.onnx")
        for key in fold:
            rgb, truth, _ = frames[key]
            mask, n = keep_regions(drone_mask(fold_model, rgb, .5, True), 100)
            results[key] = {'validation': scores(mask, truth, n)}
            prior = v3[key] if name == 'v3' else v4[key] if name == 'v4' else next(row['flip4'] for row in reference['rows'] if row['kind'] == kind and row['frame'] == key)
            check(all(round(v, 4) == results[key]['validation'][k] for k, v in prior.items()), f'Fold mismatch {key}')
            overlays[key] = {'validation': contours(mask)}
    print('Checked eight held-out predictions')
    with (out / f'{name}-screen.csv').open('w', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['frame', 'flight', f'{name}_role', 'regions', 'mask_percent'])
        for i, (key, path) in enumerate(paths.items()):
            role = roles[key]
            flight = 'HLY' if path.parent.name == 'HLY' else 'TMT'
            if role not in ('traced', 'pseudo'):
                writer.writerow([key, flight, role, '', ''])
                continue
            rgb = resize(path)
            mask, n = keep_regions(drone_mask(model, rgb, .5, True), 100)
            if role == 'traced':
                trace = str(int(key))
                results[trace]['deployed'] = scores(mask, frames[trace][1], n)
                overlays[trace]['deployed'] = contours(mask)
            # v1 trained on the traces only, so every other eligible photo is screening for it.
            # v3 trained on every eligible photo, with labels from the aerial YOLO model.
            # v4 trained on every eligible photo, with every candidate region reviewed by eye.
            if role == 'pseudo' and name == 'v3':
                role = 'yolo'
            elif role == 'pseudo' and name == 'v4':
                role = 'reviewed'
            elif role == 'pseudo' and (flight == 'HLY' or name == 'v1'):
                role = 'screened'
            writer.writerow([key, flight, role, n, round(100 * float(mask.mean()), 3)])
            if i % 10 == 0:
                print('Scanned', key, n)
    (out / f'{name}-scores.json').write_text(json.dumps(results, indent=2) + '\n')
    (out / f'{name}-overlays.json').write_text(json.dumps(overlays, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('data', 'folds', 'out'):
        parser.add_argument(name, type=Path)
    parser.add_argument('--model', choices=('v1', 'v2', 'v3', 'v4'), default='v2')
    args = parser.parse_args()
    screen(args.data, args.folds, args.out, args.model)
