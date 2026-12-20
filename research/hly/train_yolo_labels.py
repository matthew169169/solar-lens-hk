"""Label every untraced overhead photo with the aerial YOLO model alone, then train on all of them.

Earlier fits (v2, the expanded fit) used labels where the drone model and YOLO agreed, so the
student partly relearned the drone model's own mistakes. Here YOLO, which never saw these
flights, is the only labeller:

- solar: YOLO mask at the 0.35 box cutoff, regions of at least 60 pixels;
- background: pixels outside a 3-pixel band around YOLO's 0.20 mask;
- no loss: the band in between.

The 8 traced Hong Lok Yuen photos keep full weight. Cross-validation holds out two traces per
fold and, like the expanded fit, leaves out untraced Hong Lok Yuen shots within ten frame numbers
of either test photo. Scores use four flipped views and are compared with v1's recipe (traced only).

    python research/hly/train_yolo_labels.py ../flight-data ../training-work/yolo-labels --masks ../training-work/expanded
"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import torch

import train_pseudo as tp
from audit_training import inventory, resize, prepare, pseudo_keys, fit, BAND, BUFFER, HERE


def yolo_labels(rgb, high, low, band=BAND):
    positive, _ = tp.keep_regions(high, 60)
    uncertain = cv2.dilate(low, np.ones((band, band), np.uint8))
    weight = np.where(positive | (uncertain == 0), 1, 0).astype(np.float32)
    return rgb, positive, weight


def label(masks, keys, originals):
    frames = {}
    for key in keys:
        with np.load(masks / 'masks' / f'{key}.npz') as m:
            frames['x' + key] = yolo_labels(originals[key], m['high'], m['low'])
    return frames


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('data', type=Path)
    parser.add_argument('out', type=Path)
    parser.add_argument('--masks', type=Path, required=True, help='Folder whose masks/ holds the cached YOLO masks')
    parser.add_argument('--final', action='store_true', help='Also fit the model on all traced and labelled photos')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    cv2.setNumThreads(1)
    torch.set_num_threads(3)
    paths, roles = inventory(args.data)
    prepare(paths, roles, args.masks)  # reuses cached masks when the photo and model digests match
    traces = {k: (rgb, mask, np.ones(mask.shape, np.float32)) for k, (rgb, mask, _) in tp.read_frames(args.data / 'HLY').items()}
    originals = {k: resize(paths[k]) for k in pseudo_keys(roles)}
    recorded = {(r['frame'], r['kind']): r['flip4'] for r in json.loads((HERE / 'v2-flip-evaluation.json').read_text())['rows']}
    rows = []
    for fold in tp.FOLDS:
        keys = pseudo_keys(roles, fold)
        print('Fold', fold, 'traced', 6, 'YOLO-labelled', len(keys), flush=True)
        frames = label(args.masks, keys, originals)
        fit(args.out, 'fold-' + '-'.join(fold), {k: v for k, v in traces.items() if k not in fold}, frames)
        del frames
        model = tp.session(args.out / f"fold-{'-'.join(fold)}.onnx")
        for k in fold:
            row = dict(frame=k, labelled_frames=len(keys), v1=recorded[k, 'traced'], v2=recorded[k, 'pseudo'],
                       yolo_labels=tp.score(model, *traces[k][:2]))
            rows.append(row)
            print(k, 'v1', round(row['v1']['iou'], 4), 'yolo-labelled', round(row['yolo_labels']['iou'], 4), flush=True)
    means = {key: {m: float(np.mean([r[key][m] for r in rows])) for m in ('precision', 'recall', 'iou')} for key in ('v1', 'v2', 'yolo_labels')}
    wins = sum(r['yolo_labels']['iou'] > r['v1']['iou'] for r in rows)
    gain = means['yolo_labels']['iou'] - means['v1']['iou']
    result = dict(labeller='aerial YOLOv8s only (0.35 positive, 0.20 band)', band=BAND, excluded_frame_radius=BUFFER,
                  folds=rows, mean=means, improved_vs_v1=wins, gain_vs_v1=gain, meets_release_rule=bool(gain >= .01 and wins >= 5))
    (args.out / 'yolo-label-validation.json').write_text(json.dumps(result, indent=2) + '\n')
    print('mean', json.dumps(means), 'wins', wins, 'gain', round(gain, 4), flush=True)
    if args.final:
        keys = pseudo_keys(roles)
        fit(args.out, 'yolo-all', traces, label(args.masks, keys, originals))


if __name__ == '__main__':
    main()
