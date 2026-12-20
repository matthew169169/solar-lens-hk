"""Reconcile the 31 aerial originals against the published inventory without loading their pixels."""
import argparse
import csv
import hashlib
from pathlib import Path

import rasterio

HERE = Path(__file__).resolve().parent


def verify(folders):
    reference = {r['file']: r for r in csv.DictReader((HERE / 'aerial.csv').read_text().splitlines())}
    seen = set()
    for folder in folders:
        for path in sorted(folder.iterdir()):
            if path.name.startswith('.') or path.suffix.lower() not in ('.tif', '.tiff'):
                continue
            if path.name in seen or path.name not in reference:
                raise ValueError(f'Duplicate or unlisted aerial file {path.name}')
            row = reference[path.name]
            with path.open('rb') as stream:
                sha = hashlib.file_digest(stream, 'sha256').hexdigest()
            if sha != row['sha256']:
                raise ValueError(f'Changed file {path.name}')
            with rasterio.open(path) as image:
                crs = str(image.crs or '')
                if crs.startswith('PROJCS['):
                    crs = crs.split('"')[1]
                if (image.width, image.height, crs) != (int(row['width']), int(row['height']), row['crs']):
                    raise ValueError(f'Metadata mismatch for {path.name}')
            seen.add(path.name)
            print('Verified', len(seen), path.name, flush=True)
    if seen != reference.keys():
        raise ValueError(f'Missing aerial originals {reference.keys() - seen}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folders', nargs='+', type=Path)
    verify(parser.parse_args().folders)
