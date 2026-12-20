"""Import explicitly reviewed photo regions. Unknown pixels must have zero weight."""
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np

from train import WIDTH, HEIGHT


def fingerprint(path):
    """Match fingerprintSample in src/imagery.js, including files under 128 KiB."""
    size = path.stat().st_size
    with path.open('rb') as stream:
        first = stream.read(65536)
        stream.seek(max(65536, size - 65536))
        last = stream.read()
    return hashlib.sha256(first + last + str(size).encode()).hexdigest()


def rasterize(outlines, width, height):
    result = np.zeros((HEIGHT, WIDTH), np.uint8)
    for outline in outlines:
        polygons = []
        if not isinstance(outline, dict) or not isinstance(outline.get('rings'), list) or not outline['rings']:
            raise ValueError('Expected nonempty polygon rings')
        for ring in outline['rings']:
            points = np.asarray(ring)
            if (points.ndim != 2 or points.shape[1] != 2 or len(points) < 3 or points.dtype.kind not in 'uif'
                    or not np.isfinite(points).all() or np.any(points < 0) or np.any(points > [width, height])):
                raise ValueError('Invalid photo coordinates')
            xy = np.rint(points * [WIDTH / width, HEIGHT / height]).astype(np.int32)
            if cv2.contourArea(xy) == 0:
                raise ValueError('Degenerate ring at training resolution')
            polygons.append(xy)
        cv2.fillPoly(result, polygons, 1)
    return result


def reviewed_mask(item):
    groups = ('positives', 'excluded', 'unreviewed')
    if not all(isinstance(item.get(k), list) for k in groups):
        raise ValueError('Missing label groups')
    if not item['positives'] and not item['excluded']:
        raise ValueError('No reviewed outlines')
    if item.get('complete') is not (not item['unreviewed']):
        raise ValueError('Review state disagrees with label groups')
    for group in groups:
        for feature in item[group]:
            # Older partial exports did not distinguish unreviewed exclusions.
            if group == 'excluded' and not item['complete'] and isinstance(feature, dict) and 'reviewed' not in feature:
                raise ValueError('Re-export legacy partial reviews to confirm excluded outlines')
            if not isinstance(feature, dict) or feature.get('reviewed', group != 'unreviewed') is not (group != 'unreviewed'):
                raise ValueError('Review status conflicts with label group')
    pos, neg, unknown = [rasterize(item[k], item['width'], item['height']) for k in groups]
    # Review completion describes proposed outlines only. Untouched roofs may contain missed arrays.
    if np.any(pos & neg):
        raise ValueError('Conflicting positive and excluded labels')
    weight = (pos | neg) & (1 - unknown)
    if not cv2.erode(weight, np.ones((2, 2), np.uint8)).any():
        raise ValueError('No usable reviewed pixels at training resolution')
    return pos & weight, weight.astype(np.float32)


def reviewed_frames(export, photos):
    """Check local identity and dimensions before applying reviewed labels."""
    data = json.loads(Path(export).read_text())
    if (data.get('kind') != 'solar-lens-training-labels' or data.get('version') != 1
            or not isinstance(data.get('images'), list)):
        raise ValueError('Expected a Solar Lens training-labels export')
    frames = {}
    root = Path(photos).resolve()
    for item in data['images']:
        if not item.get('positives') and not item.get('excluded') and item.get('complete') is False:
            continue  # another period in the same export may have reviews
        name = item.get('name')
        if not isinstance(name, str) or Path(name).name != name or '\\' in name:
            raise ValueError('Expected a plain photo filename')
        path = (root / name).resolve()
        if path.parent != root or not path.is_file() or path.suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp'):
            raise ValueError(f'Expected a matching original drone photo for {name}')
        if path.stat().st_size != item.get('size_bytes') or fingerprint(path) != item.get('sample_fingerprint'):
            raise ValueError(f'Photo identity mismatch for {name}')
        bgr = cv2.imread(str(path))
        if bgr is None or bgr.shape[:2] != (item.get('height'), item.get('width')):
            raise ValueError(f'Incorrect dimensions for {name}')
        if item['width'] * 9 != item['height'] * 16:
            raise ValueError(f'Expected 16:9 drone image for {name}')
        mask, weight = reviewed_mask(item)
        rgb = cv2.resize(bgr[:, :, ::-1], (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)
        key = 'r' + hashlib.sha256(rgb).hexdigest()
        if key in frames:
            raise ValueError(f'Duplicate review for {name}')
        frames[key] = rgb, mask, weight
    if not frames:
        raise ValueError('No verified training outlines in export')
    return frames


def merge_sources(traces, extra, reviews):
    """Use pixel identity at network resolution so renamed copies cannot leak between sets."""
    seen = {hashlib.sha256(rgb).digest() for rgb, _, _ in traces.values()}
    if len(seen) != len(traces):
        raise ValueError('Duplicate traced frame')
    reviewed = {}
    for export in reviews:
        for key, frame in export.items():
            identity = hashlib.sha256(frame[0]).digest()
            if identity in seen or key in reviewed:
                raise ValueError('Review duplicates a trace or another review')
            seen.add(identity)
            reviewed[key] = frame
    remaining = {}
    for key, rgb in extra.items():
        identity = hashlib.sha256(rgb).digest()
        if 'r' + identity.hex() in reviewed:
            continue  # supervision from the original reviewer takes precedence
        if identity in seen:
            raise ValueError(f'Duplicate or held-out image in extra flight {key}')
        seen.add(identity)
        remaining[key] = rgb
    return {**traces, **reviewed}, remaining
