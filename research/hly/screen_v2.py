"""Regenerate current drone screen and held-out overlays from private originals and fold weights.

python research/hly/screen_v2.py ../flight-data ../training-work/pseudo-cv-b ../training-work/expanded
"""
import argparse
import csv
import json
from pathlib import Path

import cv2

from audit_training import inventory, resize, MODELS, check, digest
from evaluate import scores, contours
from train_pseudo import HERE, FOLDS, session, read_frames, keep_regions, drone_mask


def screen(data, folds, out):
    cv2.setNumThreads(1)
    out.mkdir(parents=True, exist_ok=True)
    paths, roles = inventory(data)
    model_path = MODELS / 'hly-v2.onnx'
    check(digest(model_path) == json.loads((HERE / 'hly-v2.json').read_text())['sha256'], 'Model mismatch')
    model = session(model_path)
    frames = read_frames(data / 'HLY')
    reference = json.loads((HERE / 'v2-flip-evaluation.json').read_text())
    results, overlays = {}, {}
    for fold in FOLDS:
        fold_model = session(folds / f"fold-{'-'.join(fold)}-pseudo.onnx")
        for key in fold:
            rgb, truth, _ = frames[key]
            mask, n = keep_regions(drone_mask(fold_model, rgb, .5, True), 100)
            results[key] = {'validation': scores(mask, truth, n)}
            prior = next(row['flip4'] for row in reference['rows'] if row['kind'] == 'pseudo' and row['frame'] == key)
            check(all(round(v, 4) == results[key]['validation'][k] for k, v in prior.items()), f'Fold mismatch {key}')
            overlays[key] = {'validation': contours(mask)}
    print('Checked eight held-out predictions')
    with (out / 'v2-screen.csv').open('w', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['frame', 'flight', 'v2_role', 'regions', 'mask_percent'])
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
            if flight == 'HLY' and role == 'pseudo':
                role = 'screened'
            writer.writerow([key, flight, role, n, round(100 * float(mask.mean()), 3)])
            if i % 10 == 0:
                print('Scanned', key, n)
    (out / 'v2-scores.json').write_text(json.dumps(results, indent=2) + '\n')
    (out / 'v2-overlays.json').write_text(json.dumps(overlays, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('data', 'folds', 'out'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    screen(args.data, args.folds, args.out)
