"""Train the drone model on photos whose candidate panel regions were each reviewed by eye.

Candidates are the connected regions of three detectors at low cutoffs (drone v1 and v3 with four
flipped views at 0.30, aerial YOLO at 0.20) on the 1,536 x 864 grid. Every candidate was shown on a
crop of the full-resolution photo and marked panel, not panel, or unsure (decisions.json beside the
candidate folders, outside the repository with the photos). Labels:

- solar: accepted regions;
- background: rejected regions and everything outside the candidates;
- no loss: unsure regions and a 3-pixel band around accepted regions, both grown by 3 pixels.

Checks:
1. Cross-validation on the 8 traced Hong Lok Yuen photos, as for v1-v3 (two held out per fold,
   untraced Hong Lok Yuen shots within ten frame numbers of them left out), four flipped views.
2. Village hold-out: fit without the Tai Po photos from 0618 on, then score those photos against the
   reviewed labels (no-loss pixels ignored), next to v1 and v3.
3. With --final, fit on all traced and reviewed photos.

    python research/hly/train_claude_labels.py ../flight-data ../training-work/claude-labels ../training-work/claude-train --final
"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import torch

import train_pseudo as tp
from audit_training import inventory, resize, pseudo_keys, fit, check, BAND, BUFFER, HERE, MODELS

VILLAGE_B = [k for k in tp.OVERHEAD if int(k) >= 618]


def reviewed_label(labels_dir, decisions, key):
    folder = labels_dir / ('tmt' if key in tp.OVERHEAD else 'hly')
    with np.load(folder / f'{key}.npz') as data:
        regions = data['labels']
    count = len(json.loads((folder / f'{key}.json').read_text())['candidates'])
    check(int(regions.max()) == count, f'Candidate count changed for {key}')
    rejected, unsure = (set(decisions[key][part]) for part in ('reject', 'unsure'))
    check(rejected.isdisjoint(unsure) and all(1 <= i <= count for i in rejected | unsure), f'Bad decision ids for {key}')
    accepted = sorted(set(range(1, count + 1)) - rejected - unsure)
    positive = np.isin(regions, accepted).astype(np.uint8)
    kernel = np.ones((BAND, BAND), np.uint8)
    no_loss = (cv2.dilate(positive, kernel) & (1 - positive)) | cv2.dilate(np.isin(regions, sorted(unsure)).astype(np.uint8), kernel)
    weight = np.where(positive.astype(bool) | (no_loss == 0), 1, 0).astype(np.float32)
    return positive, weight


def frames_for(keys, originals, labels):
    return {'x' + k: (originals[k], *labels[k]) for k in keys}


def weighted_score(model, rgb, truth, weight):
    mask, _ = tp.keep_regions(tp.drone_mask(model, rgb, .5, True), 100)
    valid = weight > 0
    found, real = mask.astype(bool) & valid, truth.astype(bool) & valid
    return dict(tp=int(np.count_nonzero(found & real)), found=int(found.sum()), real=int(real.sum()))


def summarise(counts):
    tp_, found, real = (sum(c[k] for c in counts) for k in ('tp', 'found', 'real'))
    return dict(precision=tp_ / max(found, 1), recall=tp_ / max(real, 1), iou=tp_ / max(found + real - tp_, 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('data', type=Path)
    parser.add_argument('labels', type=Path, help='Folder with decisions.json, tmt/ and hly/ candidate files')
    parser.add_argument('out', type=Path)
    parser.add_argument('--final', action='store_true', help='Also fit on all traced and reviewed photos')
    parser.add_argument('--name', default='claude-all')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    cv2.setNumThreads(1)
    torch.set_num_threads(3)
    paths, roles = inventory(args.data)
    decisions = json.loads((args.labels / 'decisions.json').read_text())
    everyone = pseudo_keys(roles)
    check(set(everyone) <= decisions.keys(), f'Not yet reviewed: {sorted(set(everyone) - decisions.keys())}')
    originals = {k: resize(paths[k]) for k in everyone}
    labels = {k: reviewed_label(args.labels, decisions, k) for k in everyone}
    totals = {k: int(labels[k][0].sum()) for k in everyone}
    print('Reviewed photos', len(everyone), 'with panels', sum(v > 0 for v in totals.values()), flush=True)
    traces = {k: (rgb, mask, np.ones(mask.shape, np.float32)) for k, (rgb, mask, _) in tp.read_frames(args.data / 'HLY').items()}
    recorded = {(r['frame'], r['kind']): r['flip4'] for r in json.loads((HERE / 'v2-flip-evaluation.json').read_text())['rows']}
    v3 = {r['frame']: r['yolo_labels'] for r in json.loads((HERE / 'yolo-label-validation.json').read_text())['folds']}
    rows = []
    for fold in tp.FOLDS:
        keys = pseudo_keys(roles, fold)
        fit(args.out, 'fold-' + '-'.join(fold), {k: v for k, v in traces.items() if k not in fold}, frames_for(keys, originals, labels))
        model = tp.session(args.out / f"fold-{'-'.join(fold)}.onnx")
        for k in fold:
            row = dict(frame=k, reviewed_frames=len(keys), v1=recorded[k, 'traced'], v3=v3[k], reviewed=tp.score(model, *traces[k][:2]))
            rows.append(row)
            print(k, 'v1', round(row['v1']['iou'], 4), 'v3', round(row['v3']['iou'], 4), 'reviewed', round(row['reviewed']['iou'], 4), flush=True)
    means = {name: {m: float(np.mean([r[name][m] for r in rows])) for m in ('precision', 'recall', 'iou')} for name in ('v1', 'v3', 'reviewed')}
    wins = sum(r['reviewed']['iou'] > r['v1']['iou'] for r in rows)
    gain = means['reviewed']['iou'] - means['v1']['iou']
    print('traced mean', json.dumps(means), 'wins vs v1', wins, flush=True)

    # Village hold-out: train without the second Tai Po village, test on it against reviewed labels.
    keep = [k for k in everyone if k not in VILLAGE_B]
    fit(args.out, 'without-village-b', traces, frames_for(keep, originals, labels))
    village = {}
    for name, path in [('v1', MODELS / 'hly-v1.onnx'), ('v3', MODELS / 'hly-v3.onnx'), ('reviewed', args.out / 'without-village-b.onnx')]:
        model = tp.session(path)
        village[name] = summarise([weighted_score(model, originals[k], *labels[k]) for k in VILLAGE_B])
        print('village B', name, json.dumps(village[name]), flush=True)

    reviewed = dict(photos=len(everyone), accepted=sum(len(json.loads((args.labels / ('tmt' if k in tp.OVERHEAD else 'hly') / f'{k}.json').read_text())['candidates'])
                                                     - len(decisions[k]['reject']) - len(decisions[k]['unsure']) for k in everyone),
                    rejected=sum(len(decisions[k]['reject']) for k in everyone), unsure=sum(len(decisions[k]['unsure']) for k in everyone))
    result = dict(labeller='every candidate region reviewed by eye (accept, reject, unsure)', reviewed=reviewed, band=BAND,
                  excluded_frame_radius=BUFFER, folds=rows, mean=means, improved_vs_v1=wins, gain_vs_v1=gain,
                  meets_release_rule=bool(gain >= .01 and wins >= 5), village_b=dict(frames=VILLAGE_B, scores=village))
    (args.out / 'claude-label-validation.json').write_text(json.dumps(result, indent=2) + '\n')
    if args.final:
        fit(args.out, args.name, traces, frames_for(everyone, originals, labels))


if __name__ == '__main__':
    main()
