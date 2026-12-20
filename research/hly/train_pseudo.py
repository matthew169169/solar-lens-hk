"""Add unlabelled overhead flights to drone training with agreement pseudo-labels.

Pixels that both the drone teacher (0.50) and the aerial detector (0.35) mark as
solar become positives. Pixels that neither marks even at low cutoffs (drone 0.30,
aerial 0.20), more than a few pixels from any candidate, become negatives. The
uncertain band in between carries no loss. The traced HLY frames keep full weight.

Cross-validation trains each fold twice from the same seed: once on six traced
frames, then again with the pseudo-labelled flight. The pseudo-labels for a fold
come from that fold's own six-frame teacher, so its two test frames are never seen.
With --teacher-run, each fold's teacher is instead an earlier run's fold student
(a second self-training round). Held-out frames are scored as the app scans them
since v2.8: interpolated edges and four flipped views averaged per tile.

    python research/hly/train_pseudo.py ../flight-data /tmp/hly-pseudo --extra TMT-TaiPo-2026-11-16
"""
import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
import torch
from torch import nn

from train import FlightNet, read_frames, LABELS, WIDTH, HEIGHT, SEED, HERE
from inference import session

ROOT = HERE.parents[1]
FOLDS = [('501', '510'), ('464', '469'), ('478', '488'), ('542', '577')]
# Overhead frames from the 16 November flight. Obliques, the close-up of a large
# building (0645) and the low passes (0648-0650) are left out.
OVERHEAD = [f'{n:04d}' for n in [*range(585, 607), 609, 610, 611, *range(618, 628), *range(634, 645)]]
OUTSIDE = -20


def tiles(rgb):
    height, width = rgb.shape[:2]
    for y in range(0, height, 512):
        for x in range(0, width, 512):
            left, top = max(0, x - 64), max(0, y - 64)
            tile = rgb[top:top + 640, left:left + 640]
            padded = np.full((640, 640, 3), 114, np.uint8)
            padded[:tile.shape[0], :tile.shape[1]] = tile
            batch = np.ascontiguousarray(padded.transpose(2, 0, 1)[None], dtype=np.float32) / 255
            yield x, y, left, top, batch


FLIPS = [lambda a: a, lambda a: a[..., ::-1], lambda a: a[..., ::-1, :], lambda a: a[..., ::-1, ::-1]]


def drone_mask(model, rgb, threshold, flips=False):
    """Interpolated drone mask, as in the browser decoder. With flips, each tile also
    runs mirrored left-right, top-bottom and both; logits are unflipped and averaged (v2.8)."""
    out = np.zeros(rgb.shape[:2], np.uint8)
    cutoff = np.log(threshold / (1 - threshold))
    name = model.get_inputs()[0].name
    for x, y, left, top, batch in tiles(rgb):
        views = FLIPS if flips else FLIPS[:1]
        logits = np.mean([f(model.run(None, {name: np.ascontiguousarray(f(batch))})[0])[0, 0] for f in views], axis=0)
        mask = (cv2.resize(logits, (640, 640), interpolation=cv2.INTER_LINEAR) > cutoff).astype(np.uint8)
        dst = out[y:y + 512, x:x + 512]
        dst[:] = mask[y - top:y - top + dst.shape[0], x - left:x - left + dst.shape[1]]
    return out


def aerial_mask(model, rgb, threshold):
    """Interpolated YOLO mask union, as in the v2.6 browser decoder."""
    out = np.zeros(rgb.shape[:2], np.uint8)
    for x, y, left, top, batch in tiles(rgb):
        boxes, proto = sorted(model.run(None, {model.get_inputs()[0].name: batch}), key=lambda a: a.ndim)
        pred = boxes[0].T
        cand = pred[pred[:, 4] >= threshold]
        field = np.full((160, 160), OUTSIDE, np.float32)
        if len(cand):
            xyxy = cand[:, :4].copy()
            xyxy[:, :2] -= xyxy[:, 2:] / 2
            xyxy[:, 2:] += xyxy[:, :2]
            xyxy = xyxy.clip(0, 640)
            xywh = xyxy.copy()
            xywh[:, 2:] -= xyxy[:, :2]
            for i in cv2.dnn.NMSBoxes(xywh.tolist(), cand[:, 4].tolist(), 0., .45)[:300]:
                x1, y1, x2, y2 = xyxy[i] / 4
                region = np.s_[int(y1):int(np.ceil(y2)), int(x1):int(np.ceil(x2))]
                field[region] = np.maximum(field[region], np.einsum('i,ijk->jk', cand[i, 5:], proto[0][:, *region]))
        mask = (cv2.resize(field, (640, 640), interpolation=cv2.INTER_LINEAR) > 0).astype(np.uint8)
        dst = out[y:y + 512, x:x + 512]
        dst[:] = mask[y - top:y - top + dst.shape[0], x - left:x - left + dst.shape[1]]
    return out


def keep_regions(mask, min_area):
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)
    keep = stats[:, cv2.CC_STAT_AREA] >= min_area
    keep[0] = False
    return keep[labels].astype(np.uint8), int(keep.sum())


def read_extra(folder):
    frames = {}
    for key in OVERHEAD:
        bgr = cv2.imread(str(folder / f'DJI_{key}.JPG'))
        if bgr is None or bgr.shape[:2] != (2250, 4000):
            raise ValueError(f'Expected original 4000 × 2250 DJI frame {key}')
        frames[key] = cv2.resize(bgr[:, :, ::-1], (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)
    return frames


def pseudo_labels(extra, teacher, aerial, band=7, aerial_cut=.35):
    labelled = {}
    for key, rgb in extra.items():
        drone_hi = drone_mask(teacher, rgb, .5)
        aerial_hi = aerial_mask(aerial, rgb, aerial_cut)
        positive, _ = keep_regions(drone_hi & aerial_hi, 60)
        candidates = drone_mask(teacher, rgb, .3) | aerial_mask(aerial, rgb, .2)
        uncertain = cv2.dilate(candidates, np.ones((band, band), np.uint8))
        weight = np.where(positive | (uncertain == 0), 1, 0).astype(np.float32)
        labelled[key] = rgb, positive, weight
    return labelled


def fingerprint(path):
    """The app's sampled identity: SHA-256 of the first and last 64 KiB plus the size."""
    data = path.read_bytes()
    size = len(data)
    return hashlib.sha256(data[:65536] + data[max(65536, size - 65536):] + str(size).encode()).hexdigest()


def reviewed_frames(export, photos):
    """Frames reviewed in the app (Export -> Training labels), as fully weighted traced frames.

    Reviewed positives are solar, excluded outlines are background. When every candidate
    was reviewed (complete), the rest of the photo is background too; otherwise only the
    reviewed outlines carry loss. Unreviewed candidates never become negatives."""
    data = json.loads(Path(export).read_text())
    if data.get('kind') != 'solar-lens-training-labels' or data.get('version') != 1:
        raise ValueError('Expected a Solar Lens training-labels export')
    frames = {}
    for item in data['images']:
        path = Path(photos) / item['name']
        if not path.exists() or (item.get('sample_fingerprint') and fingerprint(path) != item['sample_fingerprint']):
            print('Skipping', item['name'], '(photo missing or does not match the export)', flush=True)
            continue
        if item['width'] * 9 != item['height'] * 16:
            print('Skipping', item['name'], '(training uses 16:9 frames)', flush=True)
            continue
        bgr = cv2.imread(str(path))
        rgb = cv2.resize(bgr[:, :, ::-1], (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)
        scale = WIDTH / item['width']
        fill = lambda outlines, value, target: [cv2.fillPoly(target, [np.rint(np.array(r) * scale).astype(np.int32) for r in o['rings']], value) for o in outlines]
        mask = np.zeros((HEIGHT, WIDTH), np.uint8)
        fill(item['positives'], 1, mask)
        weight = np.full((HEIGHT, WIDTH), 1 if item['complete'] else 0, np.float32)
        fill(item['positives'] + item['excluded'], 1, weight)
        if item['complete']:
            edge = cv2.dilate(mask, np.ones((5, 5), np.uint8)) - cv2.erode(mask, np.ones((5, 5), np.uint8))
            weight[edge > 0] = 0  # traced edges are approximate
        frames['r' + path.stem] = rgb, mask, weight
        print('Reviewed frame', item['name'], f"{len(item['positives'])} positives, {len(item['excluded'])} excluded, complete={item['complete']}", flush=True)
    return frames


def batch(frames, rng, size=128):
    images, targets, weights = [], [], []
    for _ in range(8):
        rgb, mask, weight, positives = frames[rng.integers(len(frames))]
        if len(positives) and rng.random() < .6:
            y, x = positives[rng.integers(len(positives))] + rng.integers(-38, 39, 2)
        else:
            y, x = rng.integers(0, [HEIGHT, WIDTH])
        m = cv2.getRotationMatrix2D((float(x), float(y)), rng.uniform(0, 360), rng.uniform(.72, 1.4))
        m[:, 2] += [size / 2 - x, size / 2 - y]
        if rng.random() < .5:
            m[0] *= -1
            m[0, 2] += size - 1
        warp = lambda a, flags: cv2.warpAffine(a, m, (size, size), flags=flags, borderMode=cv2.BORDER_REFLECT_101)
        crop = warp(rgb, cv2.INTER_LINEAR)
        gain = rng.uniform(.8, 1.2) * rng.uniform(.95, 1.05, 3)
        images.append(np.clip(crop * (gain / 255) + rng.uniform(-.05, .05), 0, 1))
        targets.append(warp(mask, cv2.INTER_NEAREST))
        weights.append(warp(weight, cv2.INTER_NEAREST))
    tensor = lambda a: torch.from_numpy(np.array(a, np.float32))[:, None]
    inputs = torch.from_numpy(np.array(images, np.float32)).permute(0, 3, 1, 2)
    target, weight = tensor(targets), tensor(weights)
    # Half-resolution targets; a pooled cell keeps weight only if every pixel had it.
    return inputs, nn.functional.avg_pool2d(target, 2), -nn.functional.max_pool2d(-weight, 2)


def train(frames, steps, dest, extra_share):
    """frames: {key: (rgb, mask, weight)}. extra_share: probability of drawing a pseudo frame."""
    torch.manual_seed(SEED)
    rng = np.random.default_rng(SEED)
    traced = [(rgb, m, w, np.argwhere(m)) for k, (rgb, m, w) in frames.items() if not k.startswith('x')]  # HLY and reviewed ('r') frames
    pseudo = [(rgb, m, w, np.argwhere(m)) for k, (rgb, m, w) in frames.items() if k.startswith('x')]
    net = FlightNet().to(memory_format=torch.channels_last)
    optimizer = torch.optim.AdamW(net.parameters(), lr=.002)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, steps, eta_min=.0001)
    for step in range(1, steps + 1):
        pool = pseudo if pseudo and rng.random() < extra_share else traced
        inputs, target, weight = batch(pool, rng)
        logits = net(inputs)
        p = logits.sigmoid() * weight
        dice = (2 * (p * target).sum() + 1) / (p.sum() + (target * weight).sum() + 1)
        bce = nn.functional.binary_cross_entropy_with_logits(logits, target, weight=weight, reduction='sum')
        loss = bce / weight.sum().clamp(min=1) + .45 * (1 - dice)
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        schedule.step()
    net.eval()
    torch.save(net.state_dict(), dest.with_suffix('.pt'))
    torch.onnx.export(net, torch.zeros(1, 3, 640, 640), str(dest), input_names=['rgb'],
                      output_names=['logits'], opset_version=17, dynamo=False)
    return dest


def score(model, rgb, truth, flips=True):
    mask, regions = keep_regions(drone_mask(model, rgb, .5, flips), 100)
    tp = int(np.count_nonzero(mask & truth))
    found, traced = int(mask.sum()), int(truth.sum())
    return dict(precision=tp / max(found, 1), recall=tp / traced, iou=tp / (found + traced - tp), regions=regions)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('data', type=Path, help='Local folder with HLY and the extra flight subfolder')
    parser.add_argument('out', type=Path)
    parser.add_argument('--extra', default='TMT-TaiPo-2026-11-16')
    parser.add_argument('--steps', type=int, default=1200)
    parser.add_argument('--share', type=float, default=.5, help='Share of batches drawn from pseudo-labelled frames')
    parser.add_argument('--folds', type=int, default=len(FOLDS))
    parser.add_argument('--band', type=int, default=7, help='Dilation (pixels) of low-cutoff candidates that carries no loss')
    parser.add_argument('--final', action='store_true', help='Also train the eight-frame model with the extra flight')
    parser.add_argument('--reviewed', type=Path, action='append', default=[], help='Training-labels export from the app (repeatable)')
    parser.add_argument('--reviewed-photos', type=Path, help='Folder holding the original photos named in the exports')
    parser.add_argument('--aerial-positive', type=float, default=.35, help='Aerial cutoff that must agree with the drone teacher for a positive')
    parser.add_argument('--teacher-run', type=Path, help='Self-training round: use fold-*-pseudo.onnx from this earlier run as each fold teacher')
    parser.add_argument('--final-teacher', type=Path, default=ROOT / 'public/models/hly-v1.onnx')
    parser.add_argument('--final-name', default='hly-v2')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    cv2.setNumThreads(1)
    torch.set_num_threads(3)
    hly = {k: (rgb, truth, np.ones(truth.shape, np.float32)) for k, (rgb, truth, _) in read_frames(args.data / 'HLY').items()}
    extra = read_extra(args.data / args.extra)
    reviewed = {}
    for export in args.reviewed:
        reviewed.update(reviewed_frames(export, args.reviewed_photos or args.data / args.extra))
    hly_only = dict(hly)
    hly = {**hly, **reviewed}
    aerial = session(ROOT / 'public/models/solar.onnx')
    results = []
    for fold in FOLDS[:args.folds]:
        name = '-'.join(fold)
        base = {k: v for k, v in hly.items() if k not in fold}  # reviewed frames always train
        # 'traced' scores the fold teacher: a six-frame traced model, or the earlier round's student.
        teacher_path = (args.teacher_run / f'fold-{name}-pseudo.onnx' if args.teacher_run
                        else train(base, args.steps, args.out / f'fold-{name}-traced.onnx', 0))
        teacher = session(teacher_path)
        labelled = pseudo_labels(extra, teacher, aerial, args.band, args.aerial_positive)
        mixed = {**base, **{'x' + k: v for k, v in labelled.items()}}
        student = session(train(mixed, args.steps, args.out / f'fold-{name}-pseudo.onnx', args.share))
        for key in fold:
            rgb, truth, _ = hly_only[key]
            row = dict(frame=key, traced=score(teacher, rgb, truth), pseudo=score(student, rgb, truth))
            results.append(row)
            print(json.dumps(row), flush=True)
    if results:
        summary = {kind: {m: round(float(np.mean([r[kind][m] for r in results])), 4) for m in ('precision', 'recall', 'iou')}
                   for kind in ('traced', 'pseudo')}
        print('mean', json.dumps(summary), flush=True)
        (args.out / 'cross-validation.json').write_text(json.dumps(dict(steps=args.steps, share=args.share, band=args.band, aerial_positive=args.aerial_positive,
                                                                       teacher=str(args.teacher_run or 'six traced frames'), folds=results, mean=summary,
                                                                       extra_frames=OVERHEAD), indent=1))
    if args.final:
        labelled = pseudo_labels(extra, session(args.final_teacher), aerial, args.band, args.aerial_positive)
        coverage = {k: round(100 * float(m.mean()), 3) for k, (_, m, _) in labelled.items()}
        final = train({**hly, **{'x' + k: v for k, v in labelled.items()}}, args.steps, args.out / f'{args.final_name}.onnx', args.share)
        digest = hashlib.sha256(final.read_bytes()).hexdigest()
        (args.out / f'{args.final_name}.json').write_text(json.dumps(dict(sha256=digest, bytes=final.stat().st_size, teacher=args.final_teacher.name,
                                                                         steps=args.steps, share=args.share, band=args.band, aerial_positive=args.aerial_positive,
                                                                         pseudo_coverage=coverage), indent=1))
        print(f'{args.final_name}.onnx', digest, flush=True)


if __name__ == '__main__':
    main()
