"""Save raw ONNX outputs for every 640-pixel tile of the eight traced HLY frames.

decode_check.mjs then runs the browser decoders on these outputs and scores the
assembled masks against the traces. Outputs stay in the local folder you name.

    python research/hly/decode_check.py ../flight-data /tmp/hly-decode
    node research/hly/decode_check.mjs /tmp/hly-decode
"""
import argparse
import json
from pathlib import Path

import numpy as np
from inference import session
from train import read_frames, HOLDOUT, HERE

ROOT = HERE.parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('data', type=Path, help='Local folder with HLY and models subdirectories')
    parser.add_argument('out', type=Path, help='Empty folder for the raw outputs (about 220 MB)')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    frames = read_frames(args.data / 'HLY')
    models = {'aerial': session(ROOT / 'public/models/solar.onnx')}
    if (args.data / 'models/holdout.onnx').exists():
        models['holdout'] = session(args.data / 'models/holdout.onnx')
    tiles = []
    for key, (rgb, truth, _) in frames.items():
        truth.astype(np.uint8).tofile(args.out / f'{key}-truth.bin')
        height, width = rgb.shape[:2]
        for y in range(0, height, 512):
            for x in range(0, width, 512):
                left, top = max(0, x - 64), max(0, y - 64)
                tile = rgb[top:top + 640, left:left + 640]
                padded = np.full((640, 640, 3), 114, np.uint8)
                padded[:tile.shape[0], :tile.shape[1]] = tile
                batch = np.ascontiguousarray(padded.transpose(2, 0, 1)[None], dtype=np.float32) / 255
                for name, model in models.items():
                    # The holdout model never saw 501 or 510; other frames would score its training fit.
                    if name == 'holdout' and key not in HOLDOUT:
                        continue
                    outputs = model.run(None, {model.get_inputs()[0].name: batch})
                    stem = f'{key}-{x}-{y}-{name}'
                    for i, output in enumerate(outputs):
                        output.astype(np.float32).tofile(args.out / f'{stem}-{i}.bin')
                    tiles.append(dict(frame=key, x=x, y=y, left=left, top=top, model=name, file=stem,
                                      dims=[list(o.shape) for o in outputs]))
    (args.out / 'index.json').write_text(json.dumps(dict(width=width, height=height, tiles=tiles)))
    print(len(tiles), 'tiles written to', args.out)


if __name__ == '__main__':
    main()
