"""Check private originals, replay HLY v2 and test additional overhead photos.

python research/hly/audit_training.py ../flight-data ../training-work/expanded --folds ../training-work/pseudo-cv-b
Outputs stay local. Only the aggregate report and the frame roles are suitable for publication.
"""
import argparse
import csv
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image

import train_pseudo as tp
from train import HERE, WIDTH, HEIGHT

TMT = 'TMT-TaiPo-2026-11-16'
MODELS = HERE / 'models'  # retired drone models
AERIAL = tp.ROOT / 'public/models/solar.onnx'
STEPS, SHARE, BAND = 1200, .25, 3
BUFFER = 10  # remove adjacent HLY shots on either side of validation views


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def check(condition, message):
    if not condition:
        raise ValueError(message)


def inventory(data):
    reference = json.loads((HERE / 'overlays.json').read_text())
    hly = {row['frame'].zfill(4) for row in csv.DictReader((HERE / 'flight.csv').read_text().splitlines())}
    expected_files = json.loads((HERE / 'inventory.json').read_text())
    paths, hashes, roles = {}, set(), {}
    for folder, expected, date in [('HLY', 114, '2026:11:12'), (TMT, 68, '2026:11:16')]:
        files = sorted((data / folder).glob('DJI_*.JPG'))
        check(len(files) == expected, f'Unexpected count in {folder}')
        identity = hashlib.sha256()
        for path in files:
            key = path.stem[4:]
            sha = digest(path)
            check(key.isdigit() and len(key) == 4 and key not in paths and sha not in hashes, f'Duplicate or invalid {key}')
            hashes.add(sha)
            identity.update(path.name.encode() + b'\0' + bytes.fromhex(sha))
            with Image.open(path) as photo:
                check(photo.size == (4000, 2250), f'Wrong dimensions {key}')
                check(photo.getexif().get_ifd(0x8769).get(0x9003, '').startswith(date), f'Check capture date for {key}')
            top = cv2.imread(str(path), cv2.IMREAD_REDUCED_COLOR_8).astype(np.float32)
            b, g, r = cv2.split(top[:int(len(top) * .12)])
            bright = (b + g + r) / 3
            sky = ((b > r + 8) & (bright > 120)) | ((bright > 200) & (np.abs(b - r) < 25))
            role = 'oblique' if sky.mean() >= .5 else 'pseudo'
            if folder == 'HLY':
                check(key in hly and role == 'pseudo', f'Check HLY frame {key}')
                if str(int(key)) in reference:
                    check(reference[str(int(key))]['sha256'] == sha, f'Trace identity mismatch {key}')
                    role = 'traced'
            else:
                if key == '0645':
                    role = 'close-up'
                elif key in ('0648', '0649', '0650'):
                    role = 'low pass'
                check((role == 'pseudo') == (key in tp.OVERHEAD), f'Check angle of {key}')
            paths[key] = path
            roles[key] = role
        check(expected_files[folder] == dict(count=len(files), sha256=identity.hexdigest()), f'Changed photos in {folder}')
    check({str(int(k)) for k, r in roles.items() if r == 'traced'} == set(tp.LABELS['frames']), 'Incomplete traces')
    check(set(tp.OVERHEAD) <= paths.keys(), 'Missing TMT frames')
    return paths, roles


def resize(path):
    bgr = cv2.imread(str(path))
    check(bgr is not None and bgr.shape[:2] == (2250, 4000), f'Decode failed {path.name}')
    return cv2.resize(bgr[:, :, ::-1], (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)


def prepare(paths, roles, out):
    manifest = json.loads((MODELS / 'manifest.json').read_text())
    # Since 2.11 the live drone model is v1 and v2 is recorded under experiments.
    v2 = next(m for m in manifest['drone']['experiments'] if m['model'] == 'solar-lens/hly-v2')
    for name, meta in [('solar.onnx', manifest), ('hly-v1.onnx', manifest['drone']), ('hly-v2.onnx', v2)]:
        check(digest(MODELS / name) == meta['sha256'], f'Incorrect model {name}')
    aerial = tp.session(AERIAL)
    cache = out / 'masks'
    cache.mkdir(exist_ok=True)
    for i, key in enumerate(k for k, role in roles.items() if role == 'pseudo'):
        dest = cache / f'{key}.npz'
        sha = digest(paths[key])
        if dest.exists():
            with np.load(dest) as saved:
                if str(saved['sha']) == sha and str(saved['model']) == manifest['sha256']:
                    continue
        high, low = tp.aerial_masks(aerial, resize(paths[key]), [.35, .2])
        np.savez_compressed(dest, high=high, low=low, sha=sha, model=manifest['sha256'])
        if i % 10 == 0:
            print('Aerial masks', i + 1, key, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data', type=Path)
    parser.add_argument('out', type=Path)
    parser.add_argument('--folds', type=Path)
    parser.add_argument('--stage', choices=('prepare', 'fit', 'validate', 'all'), default='all')
    args = parser.parse_args()
    if args.stage in ('validate', 'all') and not args.folds:
        parser.error('--folds is required to validate')
    args.out.mkdir(exist_ok=True, parents=True)
    cv2.setNumThreads(1)
    torch.set_num_threads(3)
    paths, roles = inventory(args.data)
    print('Verified', len(paths), 'distinct originals', flush=True)
    prepare(paths, roles, args.out)
    run(args, paths, roles)


def pseudo_keys(roles, holdout=()):
    """The original 46 first, then eligible HLY photos away from test frame numbers."""
    return tp.OVERHEAD + [k for k, role in roles.items() if role == 'pseudo' and k not in tp.OVERHEAD
                          and all(abs(int(k) - int(test)) > BUFFER for test in holdout)]


def label(out, teacher_path, keys, originals):
    model = tp.session(teacher_path)
    frames = {}
    for key in keys:
        with np.load(out / 'masks' / f'{key}.npz') as masks:
            frames['x' + key] = tp.agreement(originals[key], model, masks['high'], masks['low'], BAND)
    return frames


def fit(out, name, traces, pseudo):
    path = out / f'{name}.onnx'
    usage = {}
    print('Fitting', name, len(traces), 'traced and', len(pseudo), 'pseudo-labelled frames', flush=True)
    tp.train({**traces, **pseudo}, STEPS, path, SHARE, usage)
    counts = {key.removeprefix('x').zfill(4): n for key, n in usage.items()}
    check(min(counts.values()) > 0 and len(counts) == len(traces) + len(pseudo), 'A frame contributed no weighted crops')
    result = dict(sha256=digest(path), crops=counts)
    (out / f'{name}.json').write_text(json.dumps(result, indent=1) + '\n')
    print(name, result['sha256'], 'weighted crops', sum(counts.values()), flush=True)
    return result


def final_fits(out, roles, originals, traces):
    published = json.loads((HERE / 'hly-v2.json').read_text())
    pseudo = label(out, MODELS / 'hly-v1.onnx', pseudo_keys(roles), originals)
    coverage = {key[1:]: round(100 * float(mask.mean()), 3) for key, (_, mask, _) in pseudo.items()}
    control = {k: v for k, v in pseudo.items() if k[1:] in tp.OVERHEAD}
    check({k: coverage[k] for k in tp.OVERHEAD} == published['pseudo_coverage'], 'Pseudo-label coverage changed')
    print('Matched all 46 published label coverage values', flush=True)
    replay = fit(out, 'control', traces, control)
    expanded = fit(out, 'expanded', traces, pseudo)
    data = dict(steps=STEPS, share=SHARE, band=BAND, seed=tp.SEED, original=published['sha256'],
                replay=replay['sha256'], candidate=expanded['sha256'])
    (out / 'fit.json').write_text(json.dumps(data, indent=2) + '\n')
    with (out / 'training-usage.csv').open('w', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['frame', 'flight', 'candidate_role', 'pseudo_percent', 'replay_crops', 'candidate_crops'])
        for k, role in roles.items():
            writer.writerow([k, 'HLY' if int(k) < 580 else 'TMT', role, coverage.get(k, ''),
                             replay['crops'].get(k, 0), expanded['crops'].get(k, 0)])


def validate(out, folds, roles, originals, traces):
    recorded = json.loads((HERE / 'v2-flip-evaluation.json').read_text())
    scores = {(row['frame'], row['kind']): row['flip4'] for row in recorded['rows']}
    rows = []
    for fold in tp.FOLDS:
        name = 'fold-' + '-'.join(fold)
        base = {k: v for k, v in traces.items() if k not in fold}
        teacher = folds / f'{name}-traced.onnx'
        for kind in ('traced', 'pseudo'):
            model = tp.session(folds / f'{name}-{kind}.onnx')
            for k in fold:
                check(np.isclose(tp.score(model, *traces[k][:2])['iou'], scores[k, kind]['iou'], atol=1e-5),
                      f'Incorrect fold checkpoint {k} {kind}')
        keys = pseudo_keys(roles, fold)
        print('Labelling', name, len(keys), flush=True)
        frames = label(out, teacher, keys, originals)
        fit(out, name, base, frames)
        del frames
        candidate = tp.session(out / f'{name}.onnx')
        for k in fold:
            row = dict(frame=k, pseudo_frames=len(keys), current=scores[k, 'pseudo'],
                       expanded=tp.score(candidate, *traces[k][:2]))
            rows.append(row)
            print(k, 'current', row['current']['iou'], 'expanded', row['expanded']['iou'], flush=True)
    means = {key: {metric: float(np.mean([r[key][metric] for r in rows])) for metric in ('precision', 'recall', 'iou')}
             for key in ('current', 'expanded')}
    wins = sum(r['expanded']['iou'] > r['current']['iou'] for r in rows)
    gain = means['expanded']['iou'] - means['current']['iou']
    result = dict(excluded_frame_radius=BUFFER, folds=rows, mean=means, improved=wins, gain=gain,
                  meets_release_rule=bool(gain >= .01 and wins >= 5))
    print(means, wins, flush=True)
    (out / 'expanded-validation.json').write_text(json.dumps(result, indent=2) + '\n')


def run(args, paths, roles):
    if args.stage == 'prepare':
        return
    traces = {k: (rgb, mask, np.ones(mask.shape, np.float32))
              for k, (rgb, mask, _) in tp.read_frames(args.data / 'HLY').items()}
    originals = {k: resize(paths[k]) for k in pseudo_keys(roles)}
    if args.stage in ('fit', 'all'):
        final_fits(args.out, roles, originals, traces)
    if args.stage in ('validate', 'all'):
        validate(args.out, args.folds, roles, originals, traces)


if __name__ == '__main__':
    main()
