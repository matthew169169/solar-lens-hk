"""Screen each SSD and supplemental aerial TIFF, without publishing pixels or coordinates."""
import argparse
import csv
import hashlib
import math
from pathlib import Path

import cv2
import numpy as np
import rasterio
from rasterio.enums import Resampling
from inference import predict, session

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def screen(path, model):
    with path.open('rb') as file:
        digest = hashlib.file_digest(file, 'sha256').hexdigest()
    with rasterio.open(path) as src:
        metric = src.crs and src.crs.is_projected and src.crs.linear_units == 'metre'
        native = math.sqrt(abs(src.transform.determinant)) if metric else None
        factor = max(1, max(src.shape) / 4096, .20 / native if native else 1)
        width, height = round(src.width / factor), round(src.height / factor)
        rgb = src.read((1, 2, 3), out_shape=(3, height, width),
                       resampling=Resampling.bilinear).transpose(1, 2, 0)
        pixel = native**2 * src.width * src.height / (width * height) if native else None
        mask, n = predict(model, rgb, threshold=.35, min_area=.3/pixel if pixel else 12)
        return dict(file=path.name, sha256=digest, width=src.width, height=src.height,
                    crs=str(src.crs or '').split('"')[1] if str(src.crs).startswith('PROJCS[') else str(src.crs or ''),
                    scan_width=width, scan_height=height,
                    metres_per_pixel=round(math.sqrt(pixel), 4) if pixel else '',
                    candidate_regions=n, mask_percent=round(float(100*mask.mean()), 4),
                    projected_m2=round(float(mask.sum() * pixel), 1) if pixel else '')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('folders', nargs='+', type=Path)
    p.add_argument('--output', type=Path, default=HERE/'aerial.csv')
    args = p.parse_args()
    model = session(ROOT/'public/models/solar.onnx')
    cv2.setNumThreads(1)
    files = sorted(path for folder in args.folders for path in folder.iterdir()
                   if not path.name.startswith('.') and path.suffix.lower() in ('.tif', '.tiff'))
    if not files:
        p.error('No TIFFs found')
    with args.output.open('w', newline='') as f:
        for i, path in enumerate(files):
            row = screen(path, model)
            if i == 0:
                writer = csv.DictWriter(f, fieldnames=row, lineterminator='\n')
                writer.writeheader()
            writer.writerow(row)
            f.flush()
            print(path.name, row['candidate_regions'], row['metres_per_pixel'], flush=True)
