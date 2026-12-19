"""Run both models on labelled frames and screen the complete flight without pooling roofs."""
import argparse
from pathlib import Path
import json
import hashlib

import cv2
import numpy as np
from inference import predict, session
from train import read_frames, HOLDOUT, LABELS, HERE, WIDTH, HEIGHT

ROOT = HERE.parents[1]


def scores(mask, truth, regions):
    tp = int(np.count_nonzero(mask & truth))
    detected, annotated = int(mask.sum()), int(truth.sum())
    return dict(regions=regions, coverage=round(100 * detected / truth.size, 3),
                precision=round(tp/max(detected, 1), 4), recall=round(tp/annotated, 4),
                iou=round(tp/(detected + annotated - tp), 4))


def contours(mask):
    # Compact image-space paths for the web viewer. Metrics use unsimplified masks.
    outlines, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    polygons = (cv2.approxPolyDP(r, 1.25, True) for r in outlines)
    return [p.flatten().tolist() for p in polygons if len(p) >= 3]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data', type=Path, help='Local folder with HLY and models subdirectories')
    parser.add_argument('--baseline-only', action='store_true')
    args = parser.parse_args()
    models = args.data / 'models'
    photos = args.data / 'HLY'
    frames = read_frames(photos)
    cv2.setNumThreads(1)
    yolo_file = ROOT / 'public/models/solar.onnx'
    baseline = session(yolo_file)
    results = []
    overlays = {}
    for key, (rgb, truth, _) in frames.items():
        photo = photos / f'DJI_{int(key):04d}.JPG'
        cache = models / (key + '-' + hashlib.sha256(yolo_file.read_bytes() + photo.read_bytes()).hexdigest() + '.npz')
        if not cache.exists():
            mask, n = predict(baseline, cv2.imread(str(photo))[:, :, ::-1])
            np.savez_compressed(cache, mask=mask, n=n)
        with np.load(cache) as data:
            reference = cv2.resize(data['mask'], (WIDTH, HEIGHT), interpolation=cv2.INTER_NEAREST)
            row = dict(frame=key, groups=LABELS['frames'][key]['groups'],
                       baseline=scores(reference, truth, int(data['n'])))
        # Control for both resize and minimum patch area as a separate comparison.
        matched, count = predict(baseline, rgb, min_area=100)
        row['matched'] = scores(matched, truth, count)
        overlays[key] = dict(baseline=contours(reference), matched=contours(matched), traced=contours(truth),
                             sha256=hashlib.sha256(photo.read_bytes()).hexdigest())
        results.append(row)
        print(row, flush=True)
    if args.baseline_only:
        return
    held = session(models / 'holdout.onnx')
    final = session(models / 'hly-v1.onnx')
    for row in results:
        key = row['frame']
        rgb, truth, _ = frames[key]
        def evaluate(model, name):
            binary, n = predict(model, rgb, drone=True, min_area=100)
            overlays[key][name] = contours(binary)
            return scores(binary, truth, n)
        if key in HOLDOUT:
            row['holdout'] = evaluate(held, 'holdout')
        row['refit'] = evaluate(final, 'refit')
        row['tracedCoverage'] = round(float(100 * truth.mean()), 3)
        print(row, flush=True)
    (HERE / 'overlays.json').write_text(json.dumps(overlays, separators=(',', ':')) + '\n')
    unique = set()
    report = ['frame,regions,mask_percent,used_for_final_fit']
    for file in sorted(photos.glob('DJI_*.JPG')):
        digest = hashlib.sha256(file.read_bytes()).digest()
        if digest in unique:
            raise ValueError(f'Duplicate content in {file.name}')
        unique.add(digest)
        key = str(int(file.stem[4:]))
        rgb = cv2.imread(str(file))[:, :, ::-1]
        if rgb.shape[:2] != (2250, 4000):
            raise ValueError(file.name)
        mask, n = predict(final, cv2.resize(rgb, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA),
                          drone=True, min_area=100)
        report.append(f'{key},{n},{100 * mask.mean():.3f},{key in frames}')
    (HERE / 'flight.csv').write_text('\n'.join(report) + '\n')
    (HERE / 'results.json').write_text(json.dumps(dict(frames=results, scanned=len(unique),
        modelSha256=hashlib.sha256((models / 'hly-v1.onnx').read_bytes()).hexdigest()), indent=2) + '\n')


if __name__ == '__main__':
    main()
