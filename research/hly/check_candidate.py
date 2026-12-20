"""Compare current and experimental model coverage on every eligible photo.

Coverage drift can flag regressions for review. It cannot establish accuracy.
"""
import argparse
import csv
import json
from pathlib import Path

import cv2

import train_pseudo as tp
from audit_training import inventory, resize, digest, check


def compare(data, out):
    cv2.setNumThreads(1)
    paths, roles = inventory(data)
    weights = out / 'expanded.onnx'
    check(digest(weights) == json.loads((out / 'fit.json').read_text())['candidate'], 'Unexpected candidate')
    model = tp.session(weights)
    with (tp.HERE / 'v2-screen.csv').open() as stream:
        current = {row['frame']: row for row in csv.DictReader(stream)}
    check(paths.keys() == current.keys(), 'Screen inventory does not match')
    with (out / 'coverage-check.csv').open('w', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['frame', 'flight', 'v2_regions', 'v2_percent', 'expanded_regions', 'expanded_percent'])
        for i, (key, path) in enumerate(paths.items()):
            row = current[key]
            if roles[key] not in ('traced', 'pseudo'):
                check(row['regions'] == '', f'Unexpected screening for {key}')
                continue
            mask, regions = tp.keep_regions(tp.drone_mask(model, resize(path), .5, True), 100)
            writer.writerow([key, row['flight'], int(row['regions']), float(row['mask_percent']), regions,
                             round(100 * float(mask.mean()), 3)])
            if i % 20 == 0 or not regions:
                print(key, regions, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    compare(args.data, args.out)
